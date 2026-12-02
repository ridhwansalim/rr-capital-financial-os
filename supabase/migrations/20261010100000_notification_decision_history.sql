CREATE TABLE public.notification_history_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_profile_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'request_accepted', 'request_declined',
    'proxy_emi_activated', 'proxy_emi_declined',
    'repayment_completed', 'repayment_declined',
    'joint_invite_accepted', 'joint_invite_declined'
  )),
  source_table text NOT NULL CHECK (source_table IN ('obligations', 'recurring_emis', 'settlements', 'account_members')),
  source_id uuid NOT NULL,
  title text NOT NULL,
  detail text NOT NULL DEFAULT '',
  href text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  dismissed_at timestamptz
);

CREATE UNIQUE INDEX notification_history_events_once_idx
  ON public.notification_history_events(recipient_id, source_table, source_id, event_type);
CREATE INDEX notification_history_events_recipient_recent_idx
  ON public.notification_history_events(recipient_id, created_at DESC)
  WHERE dismissed_at IS NULL;

ALTER TABLE public.notification_history_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notification_history_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.notification_history_events TO authenticated;
GRANT UPDATE (read_at, dismissed_at) ON TABLE public.notification_history_events TO authenticated;

CREATE POLICY notification_history_events_read_own
  ON public.notification_history_events FOR SELECT TO authenticated
  USING (recipient_id = (SELECT auth.uid()));
CREATE POLICY notification_history_events_update_own
  ON public.notification_history_events FOR UPDATE TO authenticated
  USING (recipient_id = (SELECT auth.uid()))
  WITH CHECK (recipient_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION private.capture_notification_history_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_recipient uuid;
  v_actor uuid;
  v_type text;
  v_title text;
  v_detail text := '';
  v_href text;
  v_account_name text;
BEGIN
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;

  CASE TG_TABLE_NAME
    WHEN 'obligations' THEN
      IF NEW.status NOT IN ('ACCEPTED', 'DECLINED') THEN RETURN NEW; END IF;
      v_recipient := NEW.owner_id;
      v_actor := CASE
        WHEN NEW.creditor_profile_id = NEW.owner_id THEN NEW.debtor_profile_id
        WHEN NEW.debtor_profile_id = NEW.owner_id THEN NEW.creditor_profile_id
        ELSE NULL
      END;
      v_type := CASE WHEN NEW.status = 'ACCEPTED' THEN 'request_accepted' ELSE 'request_declined' END;
      v_title := CASE WHEN NEW.status = 'ACCEPTED' THEN 'accepted your P2P request' ELSE 'declined your P2P request' END;
      v_detail := COALESCE(NULLIF(NEW.description, ''), 'Debt or transfer request');
      v_href := '/debts';
    WHEN 'recurring_emis' THEN
      IF NEW.status NOT IN ('ACTIVE', 'DECLINED') THEN RETURN NEW; END IF;
      v_recipient := NEW.owner_id;
      v_actor := NEW.counterparty_profile_id;
      v_type := CASE WHEN NEW.status = 'ACTIVE' THEN 'proxy_emi_activated' ELSE 'proxy_emi_declined' END;
      v_title := CASE WHEN NEW.status = 'ACTIVE' THEN 'accepted your Proxy EMI request' ELSE 'declined your Proxy EMI request' END;
      v_detail := COALESCE(NULLIF(NEW.name, ''), 'Proxy EMI request');
      v_href := '/chittis';
    WHEN 'settlements' THEN
      IF NEW.status NOT IN ('COMPLETED', 'DECLINED') THEN RETURN NEW; END IF;
      v_recipient := NEW.initiator_id;
      v_actor := NEW.counterparty_profile_id;
      v_type := CASE WHEN NEW.status = 'COMPLETED' THEN 'repayment_completed' ELSE 'repayment_declined' END;
      v_title := CASE WHEN NEW.status = 'COMPLETED' THEN 'completed your repayment' ELSE 'declined your repayment request' END;
      SELECT COALESCE(NULLIF(o.description, ''), 'Repayment request') INTO v_detail
        FROM public.obligations AS o WHERE o.id = NEW.obligation_id;
      v_href := '/debts';
    WHEN 'account_members' THEN
      IF NEW.status NOT IN ('ACCEPTED', 'DECLINED') THEN RETURN NEW; END IF;
      v_recipient := NEW.invited_by;
      v_actor := NEW.profile_id;
      v_type := CASE WHEN NEW.status = 'ACCEPTED' THEN 'joint_invite_accepted' ELSE 'joint_invite_declined' END;
      v_title := CASE WHEN NEW.status = 'ACCEPTED' THEN 'accepted your joint account invitation' ELSE 'declined your joint account invitation' END;
      SELECT a.name INTO v_account_name FROM public.accounts AS a WHERE a.id = NEW.account_id;
      v_detail := COALESCE(v_account_name, 'Shared account');
      v_href := '/accounts/' || NEW.account_id::text;
    ELSE
      RETURN NEW;
  END CASE;

  IF v_recipient IS NULL OR v_actor IS NULL OR v_recipient = v_actor THEN RETURN NEW; END IF;

  INSERT INTO public.notification_history_events(
    recipient_id, actor_profile_id, event_type, source_table, source_id, title, detail, href
  ) VALUES (
    v_recipient, v_actor, v_type, TG_TABLE_NAME, NEW.id, v_title, COALESCE(v_detail, ''), v_href
  ) ON CONFLICT (recipient_id, source_table, source_id, event_type) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.capture_notification_history_event()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER obligations_notification_history_event
  AFTER UPDATE OF status ON public.obligations
  FOR EACH ROW EXECUTE FUNCTION private.capture_notification_history_event();
CREATE TRIGGER recurring_emis_notification_history_event
  AFTER UPDATE OF status ON public.recurring_emis
  FOR EACH ROW EXECUTE FUNCTION private.capture_notification_history_event();
CREATE TRIGGER settlements_notification_history_event
  AFTER UPDATE OF status ON public.settlements
  FOR EACH ROW EXECUTE FUNCTION private.capture_notification_history_event();
CREATE TRIGGER account_members_notification_history_event
  AFTER UPDATE OF status ON public.account_members
  FOR EACH ROW EXECUTE FUNCTION private.capture_notification_history_event();
