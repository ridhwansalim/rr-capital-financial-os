CREATE OR REPLACE FUNCTION public.sync_recent_searches(p_action text DEFAULT 'read', p_terms text[] DEFAULT '{}')
RETURNS TABLE(queries text[], revision bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_owner uuid := auth.uid();
  v_existing text[];
  v_candidates text[];
  v_result text[];
BEGIN
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('read', 'remember', 'import', 'clear') THEN
    RAISE EXCEPTION 'Invalid search history action' USING ERRCODE = '22023';
  END IF;
  IF cardinality(p_terms) > 5 THEN
    RAISE EXCEPTION 'At most five search terms are accepted' USING ERRCODE = '22023';
  END IF;
  IF p_action = 'import' AND EXISTS(SELECT 1 FROM private.owner_data_resets WHERE owner_id=v_owner AND preferences_reset_at IS NOT NULL) THEN p_action := 'read'; END IF;
  IF p_action = 'read' THEN
    RETURN QUERY SELECT h.queries,h.revision FROM public.user_search_history h WHERE h.owner_id=v_owner;
    IF NOT FOUND THEN RETURN QUERY SELECT '{}'::text[],0::bigint; END IF;
    RETURN;
  END IF;
  INSERT INTO public.user_search_history(owner_id) VALUES (v_owner)
    ON CONFLICT (owner_id) DO NOTHING;
  SELECT h.queries INTO v_existing FROM public.user_search_history h
    WHERE h.owner_id = v_owner FOR UPDATE;
  IF p_action = 'clear' THEN v_candidates := '{}';
  ELSIF p_action = 'remember' THEN v_candidates := coalesce(p_terms, '{}') || v_existing;
  ELSIF p_action = 'import' THEN v_candidates := v_existing || coalesce(p_terms, '{}');
  ELSE v_candidates := v_existing;
  END IF;
  SELECT coalesce(array_agg(t.term ORDER BY t.first_position), '{}') INTO v_result
  FROM (
    SELECT DISTINCT ON (lower(n.term)) n.term, n.position AS first_position
    FROM (
      SELECT left(regexp_replace(btrim(u.term), '\s+', ' ', 'g'), 100) AS term, u.position
      FROM unnest(v_candidates) WITH ORDINALITY AS u(term, position)
    ) n
    WHERE length(n.term) >= 2
    ORDER BY lower(n.term), n.position
  ) t;
  v_result := v_result[1:5];
  UPDATE public.user_search_history h
    SET queries = v_result, revision = h.revision + 1, updated_at = clock_timestamp()
    WHERE h.owner_id = v_owner AND h.queries IS DISTINCT FROM v_result;
  RETURN QUERY SELECT h.queries, h.revision FROM public.user_search_history h WHERE h.owner_id = v_owner;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_recent_searches(text, text[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sync_recent_searches(text, text[]) TO authenticated;
