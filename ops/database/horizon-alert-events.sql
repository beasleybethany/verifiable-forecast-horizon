-- Proposed additive migration. DO NOT run on production before backup,
-- isolated staging checks, permissions verification, rollback drill and release approval.
BEGIN;
CREATE TABLE public.horizon_alert_events (
  event_id text PRIMARY KEY CHECK (length(event_id) BETWEEN 6 AND 190),
  kind text NOT NULL CHECK (kind IN ('test','signal','health','command')),
  status text NOT NULL CHECK (status IN ('reserved','sent','failed','unknown')),
  error_code text CHECK (error_code IN ('provider_rejected','delivery_unknown','ledger_unavailable')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  CHECK ((status='sent') = (sent_at IS NOT NULL))
);
CREATE INDEX horizon_alert_events_created_at_idx ON public.horizon_alert_events (created_at DESC);
CREATE INDEX horizon_alert_events_sent_at_idx ON public.horizon_alert_events (sent_at DESC) WHERE status='sent';
ALTER TABLE public.horizon_alert_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.horizon_alert_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.horizon_alert_events TO service_role;
GRANT UPDATE (status,error_code,sent_at,updated_at) ON TABLE public.horizon_alert_events TO service_role;
CREATE FUNCTION public.prevent_horizon_alert_replay() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF OLD.status <> 'reserved' OR NEW.status NOT IN ('sent','failed','unknown') THEN
    RAISE EXCEPTION 'Alert event is terminal or invalid';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.prevent_horizon_alert_replay() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER horizon_alerts_terminal_guard BEFORE UPDATE ON public.horizon_alert_events
FOR EACH ROW EXECUTE FUNCTION public.prevent_horizon_alert_replay();
COMMIT;
-- Rollback is disabling the new code/feature and leaving the additive ledger intact.
-- Do not drop or rewrite audit records.
