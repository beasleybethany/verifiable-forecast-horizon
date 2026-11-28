-- Atomic checkpoint/diagnostic persistence for the authenticated worker.
-- The row lock prevents takeover until this transaction ends. No owner token is
-- returned to clients; no historical rows are updated by this function.
CREATE FUNCTION public.persist_worker_checkpoints(p_owner_token uuid, p_rows jsonb, p_quality jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  expires_at timestamptz;
  written integer;
  quality_count integer;
  inserted_assets text[];
BEGIN
  SELECT locked_until INTO expires_at FROM public.worker_leases
    WHERE name='kalshi-desk-minute-worker' AND owner_token=p_owner_token FOR UPDATE;
  IF NOT FOUND OR expires_at IS NULL OR expires_at <= pg_catalog.clock_timestamp() THEN
    RAISE EXCEPTION 'Checkpoint lease unavailable' USING ERRCODE='55000';
  END IF;
  IF p_rows IS NULL OR p_quality IS NULL OR pg_catalog.jsonb_typeof(p_rows) <> 'array'
    OR pg_catalog.jsonb_typeof(p_quality) <> 'array' THEN
    RAISE EXCEPTION 'Invalid checkpoint batch' USING ERRCODE='22023';
  END IF;
  IF pg_catalog.jsonb_array_length(p_rows) > 32 OR pg_catalog.jsonb_array_length(p_quality) > 8 THEN
    RAISE EXCEPTION 'Checkpoint batch exceeds limit' USING ERRCODE='22023';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_populate_recordset(NULL::public.records,p_rows) r
    WHERE r.kind IS DISTINCT FROM 'prediction' OR r.minute IS NULL OR r.minute NOT IN (3,6,9,12)
      OR r.asset IS NULL OR r.asset NOT IN ('BTC','ETH','SOL','XRP','DOGE')
      OR r.window_end IS DISTINCT FROM r.window_start + interval '15 minutes'
      OR r.scheduled_at IS DISTINCT FROM r.window_start + pg_catalog.make_interval(mins => r.minute::integer)
      OR r.captured_at IS NULL OR r.captured_at < r.scheduled_at
      OR r.captured_at > pg_catalog.clock_timestamp()
      OR (r.captured_at > r.scheduled_at + interval '5 seconds' AND (r.direction IS NOT NULL OR r.probability IS NOT NULL OR r.side IS NOT NULL))
  ) THEN RAISE EXCEPTION 'Invalid checkpoint identity or timing' USING ERRCODE='22023'; END IF;
  WITH inserted AS (
    INSERT INTO public.records (ticker, asset, kind, minute, window_start, window_end, scheduled_at, captured_at, missed, probability, edge, signal, reason, quality, model_version, direction, side, entry_price, fees, yes_ask, no_ask, spot, reference, rules_sha256, inputs, p_up_calibrated, p_up_baseline, model_id, model_validated, features, regime_vol, regime_liq, gate, would_side, would_edge)
    SELECT r.ticker, r.asset, r.kind, r.minute, r.window_start, r.window_end, r.scheduled_at, r.captured_at, r.missed, r.probability, r.edge, r.signal, r.reason, r.quality, r.model_version, r.direction, r.side, r.entry_price, r.fees, r.yes_ask, r.no_ask, r.spot, r.reference, r.rules_sha256, r.inputs, r.p_up_calibrated, r.p_up_baseline, r.model_id, coalesce(r.model_validated,false), r.features, r.regime_vol, r.regime_liq, r.gate, r.would_side, r.would_edge FROM pg_catalog.jsonb_populate_recordset(NULL::public.records,p_rows) r
    ON CONFLICT (ticker,minute,kind) DO NOTHING
    RETURNING asset
  )
  SELECT count(*)::integer, coalesce(pg_catalog.array_agg(DISTINCT asset),ARRAY[]::text[])
  INTO written,inserted_assets FROM inserted;
  INSERT INTO public.data_quality (asset,at,providers,disagreement_pct,missing_candles_60,score)
    SELECT q.asset,q.at,q.providers,q.disagreement_pct,q.missing_candles_60,q.score
    FROM pg_catalog.jsonb_populate_recordset(NULL::public.data_quality,p_quality) q
    WHERE q.asset=ANY(inserted_assets);
  GET DIAGNOSTICS quality_count = ROW_COUNT;
  -- A slow transaction is rolled back rather than recording a post-expiry write.
  IF expires_at <= pg_catalog.clock_timestamp() THEN
    RAISE EXCEPTION 'Checkpoint lease expired during persistence' USING ERRCODE='55000';
  END IF;
  RETURN pg_catalog.jsonb_build_object('written',written,'quality',quality_count);
END;
$$;
REVOKE ALL ON FUNCTION public.persist_worker_checkpoints(uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.persist_worker_checkpoints(uuid,jsonb,jsonb) TO service_role;
