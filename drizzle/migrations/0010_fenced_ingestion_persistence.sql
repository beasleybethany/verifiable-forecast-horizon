-- Keep immutable historical provider rows, returning actual insert counts.
-- Serialize the scheduled writer with lease takeover. No existing rows change.
CREATE FUNCTION public.persist_worker_ingestion(p_owner_token uuid,p_candles jsonb,p_windows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE expires_at timestamptz; candle_count integer; window_count integer;
BEGIN
  SELECT locked_until INTO expires_at FROM public.worker_leases
    WHERE name='kalshi-desk-minute-worker' AND owner_token=p_owner_token FOR UPDATE;
  IF NOT FOUND OR expires_at IS NULL OR expires_at<=pg_catalog.clock_timestamp() THEN
    RAISE EXCEPTION 'Ingestion lease unavailable' USING ERRCODE='55000';
  END IF;
  IF p_candles IS NULL OR p_windows IS NULL OR pg_catalog.jsonb_typeof(p_candles)<>'array'
    OR pg_catalog.jsonb_typeof(p_windows)<>'array' THEN
    RAISE EXCEPTION 'Invalid ingestion batch' USING ERRCODE='22023';
  END IF;
  IF pg_catalog.jsonb_array_length(p_candles)>5000 OR pg_catalog.jsonb_array_length(p_windows)>4000 THEN
    RAISE EXCEPTION 'Ingestion batch exceeds limit' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.candles(asset,source,t,o,h,l,c,v)
    SELECT c.asset,c.source,c.t,c.o,c.h,c.l,c.c,c.v FROM pg_catalog.jsonb_populate_recordset(NULL::public.candles,p_candles) c
    ON CONFLICT(asset,source,t) DO NOTHING;
  GET DIAGNOSTICS candle_count=ROW_COUNT;
  INSERT INTO public.kalshi_windows(ticker,asset,series,open_time,close_time,strike,result,expiration_value,yes_direction,rules_sha256)
    SELECT w.ticker,w.asset,w.series,w.open_time,w.close_time,w.strike,w.result,w.expiration_value,w.yes_direction,w.rules_sha256
    FROM pg_catalog.jsonb_populate_recordset(NULL::public.kalshi_windows,p_windows) w
    ON CONFLICT(ticker) DO NOTHING;
  GET DIAGNOSTICS window_count=ROW_COUNT;
  IF expires_at<=pg_catalog.clock_timestamp() THEN
    RAISE EXCEPTION 'Ingestion lease expired during persistence' USING ERRCODE='55000';
  END IF;
  RETURN pg_catalog.jsonb_build_object('candles',candle_count,'windows',window_count);
END;
$$;
REVOKE ALL ON FUNCTION public.persist_worker_ingestion(uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.persist_worker_ingestion(uuid,jsonb,jsonb) TO service_role;
