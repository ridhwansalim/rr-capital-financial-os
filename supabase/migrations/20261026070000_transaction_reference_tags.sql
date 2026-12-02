-- Reference-only people links. They never grant access or create an obligation.
CREATE TABLE public.transaction_reference_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  contact_id uuid REFERENCES public.contacts(id) ON DELETE CASCADE,
  CHECK ((profile_id IS NOT NULL)::int + (contact_id IS NOT NULL)::int = 1)
);
CREATE UNIQUE INDEX transaction_reference_profile_key ON public.transaction_reference_tags(transaction_id, profile_id) WHERE profile_id IS NOT NULL;
CREATE UNIQUE INDEX transaction_reference_contact_key ON public.transaction_reference_tags(transaction_id, contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX transaction_reference_owner_idx ON public.transaction_reference_tags(owner_id, transaction_id);
ALTER TABLE public.transaction_reference_tags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.transaction_reference_tags FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.transaction_reference_tags TO authenticated;
CREATE POLICY reference_tags_owner_read ON public.transaction_reference_tags FOR SELECT TO authenticated USING (owner_id = (SELECT auth.uid()));

CREATE TABLE private.transaction_reference_requests (
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  PRIMARY KEY (owner_id, request_id)
);
ALTER TABLE private.transaction_reference_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.transaction_reference_requests FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.post_ledger_transaction_with_references(
  p_request_id uuid, p_from_account_id uuid, p_to_account_id uuid,
  p_amount numeric, p_fee_amount numeric, p_description text, p_created_at timestamptz,
  p_reference_tags jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_owner uuid := private.require_user();
  v_request uuid;
  v_transaction uuid;
  v_item jsonb;
  v_payload jsonb;
  v_previous jsonb;
  v_contact uuid;
  v_profile uuid;
  v_name text;
BEGIN
  IF p_request_id IS NULL OR jsonb_typeof(p_reference_tags) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A request ID and reference tag array are required' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_reference_tags) NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Choose between 1 and 20 reference tags' USING ERRCODE = '22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_reference_tags) LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object' OR (v_item->>'kind') NOT IN ('profile','contact','new') OR v_item->>'kind' IS NULL THEN
      RAISE EXCEPTION 'Invalid reference tag' USING ERRCODE = '22023';
    END IF;
    IF (v_item->>'kind') = 'new' THEN
      IF length(btrim(coalesce(v_item->>'name',''))) NOT BETWEEN 1 AND 100 OR v_item ? 'id'
        OR (v_item - 'kind' - 'name') <> '{}'::jsonb OR jsonb_typeof(v_item->'name') IS DISTINCT FROM 'string' THEN
        RAISE EXCEPTION 'Invalid new contact reference' USING ERRCODE = '22023';
      END IF;
    ELSE
      IF jsonb_typeof(v_item->'id') IS DISTINCT FROM 'string' OR (v_item - 'kind' - 'id') <> '{}'::jsonb THEN
        RAISE EXCEPTION 'Invalid person reference' USING ERRCODE = '22023';
      END IF;
      PERFORM (v_item->>'id')::uuid;
    END IF;
  END LOOP;
  SELECT jsonb_agg(item ORDER BY item::text) INTO v_payload FROM (
    SELECT DISTINCT CASE WHEN value->>'kind' = 'new'
      THEN jsonb_build_object('kind','new','name',btrim(value->>'name'))
      ELSE jsonb_build_object('kind',value->>'kind','id',((value->>'id')::uuid)::text) END AS item
    FROM jsonb_array_elements(p_reference_tags)
  ) canonical;
  IF jsonb_array_length(v_payload) <> jsonb_array_length(p_reference_tags) THEN
    RAISE EXCEPTION 'Duplicate reference tags' USING ERRCODE = '22023';
  END IF;

  -- Preserve parsed-SMS/notification deduplication as well as offline replay.
  v_request := private.parsed_suggestion_ledger_request(p_request_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(v_owner::text || v_request::text, 0));
  SELECT payload INTO v_previous FROM private.transaction_reference_requests WHERE owner_id=v_owner AND request_id=v_request;
  IF FOUND THEN
    IF v_previous IS DISTINCT FROM v_payload THEN
      RAISE EXCEPTION 'Request ID was already used for different reference tags' USING ERRCODE = '23505';
    END IF;
    -- The existing checked routine still compares every financial field.
    RETURN private.post_ledger_transaction_checked(v_request,p_from_account_id,p_to_account_id,p_amount,p_fee_amount,p_description,p_created_at,NULL,NULL,NULL,NULL);
  END IF;
  IF EXISTS (SELECT 1 FROM public.transactions WHERE owner_id=v_owner AND client_request_id=v_request) THEN
    RAISE EXCEPTION 'This entry was already posted without these reference tags' USING ERRCODE = '23505';
  END IF;
  -- Validate every reference before creating the single financial entry.
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_payload) LOOP
    IF v_item->>'kind' = 'profile' THEN
      IF (v_item->>'id')::uuid = v_owner OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=(v_item->>'id')::uuid) THEN
        RAISE EXCEPTION 'Choose another registered person' USING ERRCODE = '22023';
      END IF;
    ELSIF v_item->>'kind' = 'contact' THEN
      IF NOT EXISTS (SELECT 1 FROM public.contacts WHERE id=(v_item->>'id')::uuid AND owner_id=v_owner) THEN
        RAISE EXCEPTION 'Contact does not belong to you' USING ERRCODE = '42501';
      END IF;
    END IF;
  END LOOP;
  v_transaction := private.post_ledger_transaction_checked(v_request,p_from_account_id,p_to_account_id,p_amount,p_fee_amount,p_description,p_created_at,NULL,NULL,NULL,NULL);
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_payload) LOOP
    v_contact := NULL; v_profile := NULL;
    IF v_item->>'kind' = 'profile' THEN v_profile := (v_item->>'id')::uuid;
    ELSIF v_item->>'kind' = 'contact' THEN v_contact := (v_item->>'id')::uuid;
    ELSE
      v_name := btrim(v_item->>'name');
      SELECT id INTO v_contact FROM public.contacts WHERE owner_id=v_owner AND lower(btrim(name))=lower(v_name) ORDER BY id LIMIT 1;
      IF v_contact IS NULL THEN INSERT INTO public.contacts(owner_id,name) VALUES(v_owner,v_name) RETURNING id INTO v_contact; END IF;
    END IF;
    INSERT INTO public.transaction_reference_tags(transaction_id,owner_id,profile_id,contact_id) VALUES(v_transaction,v_owner,v_profile,v_contact) ON CONFLICT DO NOTHING;
  END LOOP;
  INSERT INTO private.transaction_reference_requests(owner_id,request_id,transaction_id,payload) VALUES(v_owner,v_request,v_transaction,v_payload);
  RETURN v_transaction;
END $$;
REVOKE ALL ON FUNCTION public.post_ledger_transaction_with_references(uuid,uuid,uuid,numeric,numeric,text,timestamptz,jsonb) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.post_ledger_transaction_with_references(uuid,uuid,uuid,numeric,numeric,text,timestamptz,jsonb) TO authenticated;

CREATE FUNCTION public.list_transaction_reference_tags()
RETURNS TABLE(transaction_id uuid, profile_id uuid, contact_id uuid, name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE v_owner uuid := private.require_user();
BEGIN
  RETURN QUERY SELECT r.transaction_id,r.profile_id,r.contact_id,
    coalesce(c.name,nullif(p.full_name,''),nullif(p.username,''),'Registered person')::text
    FROM public.transaction_reference_tags r
    JOIN public.transactions t ON t.id=r.transaction_id AND t.owner_id=v_owner
    LEFT JOIN public.contacts c ON c.id=r.contact_id AND c.owner_id=v_owner
    LEFT JOIN public.profiles p ON p.id=r.profile_id
    WHERE r.owner_id=v_owner ORDER BY r.transaction_id,r.id;
END $$;
REVOKE ALL ON FUNCTION public.list_transaction_reference_tags() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.list_transaction_reference_tags() TO authenticated;

-- Preserve reference links when an owned contact is merged into a profile.
CREATE OR REPLACE FUNCTION private.merge_shadow_contact(
  p_contact_id uuid, p_profile_id uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_user uuid := private.require_user();
BEGIN
  IF p_profile_id IS NULL OR p_profile_id = v_user
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_profile_id) THEN
    RAISE EXCEPTION 'Selected profile is unavailable' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.contacts
   WHERE id = p_contact_id AND owner_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contact is unavailable' USING ERRCODE = '42501';
  END IF;
  UPDATE public.transactions
     SET tagged_profile_id = p_profile_id, contact_id = NULL
   WHERE owner_id = v_user AND contact_id = p_contact_id;
  UPDATE public.obligations
     SET profile_id = p_profile_id, contact_id = NULL, shadow_contact_id = NULL
   WHERE owner_id = v_user
     AND (contact_id = p_contact_id OR shadow_contact_id = p_contact_id);
  UPDATE public.recurring_emis
     SET counterparty_profile_id = p_profile_id, shadow_contact_id = NULL
   WHERE owner_id = v_user AND shadow_contact_id = p_contact_id
     AND type IN ('lent', 'borrowed');
  DELETE FROM public.transaction_reference_tags c USING public.transaction_reference_tags p
    WHERE c.owner_id=v_user AND c.contact_id=p_contact_id AND p.owner_id=v_user
      AND p.transaction_id=c.transaction_id AND p.profile_id=p_profile_id;
  UPDATE public.transaction_reference_tags SET profile_id=p_profile_id,contact_id=NULL
    WHERE owner_id=v_user AND contact_id=p_contact_id;
  DELETE FROM public.contacts WHERE id = p_contact_id AND owner_id = v_user;
END;
$$;
-- An audit-safe correction replaces the ledger row; retain its reference links.
CREATE FUNCTION private.copy_corrected_transaction_references() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
BEGIN
  IF NEW.action = 'REPLACE' AND NEW.replacement_transaction_id IS NOT NULL THEN
    INSERT INTO public.transaction_reference_tags(transaction_id,owner_id,profile_id,contact_id)
      SELECT NEW.replacement_transaction_id,r.owner_id,r.profile_id,r.contact_id
      FROM public.transaction_reference_tags r
      JOIN public.transactions t ON t.id=NEW.replacement_transaction_id AND t.owner_id=NEW.owner_id
      WHERE r.transaction_id=NEW.original_transaction_id AND r.owner_id=NEW.owner_id
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.copy_corrected_transaction_references() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER copy_corrected_transaction_references AFTER INSERT ON private.transaction_corrections
FOR EACH ROW EXECUTE FUNCTION private.copy_corrected_transaction_references();

NOTIFY pgrst, 'reload schema';
