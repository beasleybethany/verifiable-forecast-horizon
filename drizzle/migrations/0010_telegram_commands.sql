-- Dedicated private replay ledger for owner-authorized, read-only Telegram commands.
-- Never store private chat contents, user identifiers, tokens or financial data.
CREATE TABLE IF NOT EXISTS public.horizon_telegram_updates (
  update_id bigint PRIMARY KEY CHECK (update_id >= 0),
  command text NOT NULL CHECK (command IN ('help','status','signal','results','misses','quiet','test')),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL CHECK (status IN ('reserved','sent','failed','unknown','rate_limited')),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS horizon_telegram_updates_received_idx ON public.horizon_telegram_updates(received_at);
ALTER TABLE public.horizon_telegram_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.horizon_telegram_updates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.horizon_telegram_updates TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_horizon_telegram_update(p_update_id bigint, p_command text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_status text;
BEGIN
  IF p_update_id IS NULL OR p_update_id < 0 OR
     p_command IS NULL OR p_command NOT IN ('help','status','signal','results','misses','quiet','test') THEN
    RAISE EXCEPTION 'invalid command reservation';
  END IF;
  -- Serialize just the short reservation, never the network reply.
  PERFORM pg_catalog.pg_advisory_xact_lock(17349016, 1001);
  IF EXISTS (SELECT 1 FROM public.horizon_telegram_updates WHERE update_id=p_update_id) THEN
    RETURN 'duplicate';
  END IF;
  IF (SELECT count(*) FROM public.horizon_telegram_updates WHERE
      received_at > pg_catalog.clock_timestamp() - interval '60 seconds' AND status <> 'rate_limited') >= 5 THEN
    v_status := 'rate_limited';
  ELSE
    v_status := 'reserved';
  END IF;
  INSERT INTO public.horizon_telegram_updates(update_id, command,status)
  VALUES(p_update_id,p_command,v_status);
  RETURN v_status;
END $$;
REVOKE ALL ON FUNCTION public.reserve_horizon_telegram_update(bigint,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_horizon_telegram_update(bigint,text) TO service_role;
