-- Atomic scheduled settlement persistence. The lease row lock serializes
-- takeover with this transaction. Never overwrite a settled prediction.
CREATE FUNCTION public.persist_worker_settlements(p_owner_token uuid,p_updates jsonb,p_audits jsonb,p_windows jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE expires_at timestamptz; written integer; affected text[];
BEGIN
  SELECT locked_until INTO expires_at FROM public.worker_leases
    WHERE name='kalshi-desk-minute-worker' AND owner_token=p_owner_token FOR UPDATE;
  IF NOT FOUND OR expires_at IS NULL OR expires_at<=pg_catalog.clock_timestamp() THEN
    RAISE EXCEPTION 'Settlement lease unavailable' USING ERRCODE='55000';
  END IF;
  IF p_updates IS NULL OR p_audits IS NULL OR p_windows IS NULL
     OR pg_catalog.jsonb_typeof(p_updates)<>'array' OR pg_catalog.jsonb_typeof(p_audits)<>'array'
     OR pg_catalog.jsonb_typeof(p_windows)<>'array' THEN
    RAISE EXCEPTION 'Invalid settlement batch' USING ERRCODE='22023';
  END IF;
  IF pg_catalog.jsonb_array_length(p_updates)>400 OR pg_catalog.jsonb_array_length(p_windows)>40
     OR pg_catalog.jsonb_array_length(p_audits)>40 THEN
    RAISE EXCEPTION 'Settlement batch exceeds limit' USING ERRCODE='22023';
  END IF;
  IF (SELECT count(DISTINCT id) FROM pg_catalog.jsonb_populate_recordset(NULL::public.records,p_updates))<>pg_catalog.jsonb_array_length(p_updates)
     OR (SELECT count(DISTINCT ticker) FROM pg_catalog.jsonb_populate_recordset(NULL::public.oracle_audit,p_audits))<>pg_catalog.jsonb_array_length(p_audits)
     OR (SELECT count(DISTINCT ticker) FROM pg_catalog.jsonb_populate_recordset(NULL::public.kalshi_windows,p_windows))<>pg_catalog.jsonb_array_length(p_windows) THEN
    RAISE EXCEPTION 'Duplicate or missing settlement identifiers' USING ERRCODE='22023';
  END IF;
  -- Validate every requested update against its persisted capture and matching
  -- final evidence. Reject missing/changed terms instead of repairing history.
  IF EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_populate_recordset(NULL::public.records,p_updates) u
    LEFT JOIN public.records r ON r.id=u.id
    LEFT JOIN pg_catalog.jsonb_populate_recordset(NULL::public.kalshi_windows,p_windows) w ON w.ticker=r.ticker
    LEFT JOIN pg_catalog.jsonb_populate_recordset(NULL::public.oracle_audit,p_audits) a ON a.ticker=r.ticker
    WHERE r.id IS NULL OR w.ticker IS NULL OR a.ticker IS NULL
      OR u.official_result IS NULL OR u.official_result NOT IN ('YES','NO')
      OR u.official_direction IS NULL OR u.official_direction NOT IN ('UP','DOWN')
      OR u.settled_at IS NULL OR u.settled_at<r.window_end OR u.settled_at>pg_catalog.clock_timestamp()
      OR w.close_time IS DISTINCT FROM r.window_end OR w.open_time IS DISTINCT FROM r.window_start
      OR w.close_time IS DISTINCT FROM w.open_time+interval '15 minutes'
      OR w.asset IS DISTINCT FROM r.asset OR w.strike IS NULL OR w.strike IS DISTINCT FROM r.reference
      OR w.rules_sha256 IS NULL OR w.rules_sha256 !~ '^[a-f0-9]{64}$' OR w.rules_sha256 IS DISTINCT FROM r.rules_sha256
      OR w.result IS DISTINCT FROM pg_catalog.lower(u.official_result)
      OR w.yes_direction IS NULL OR w.yes_direction NOT IN ('UP','DOWN')
      OR u.official_direction IS DISTINCT FROM (CASE WHEN u.official_result='YES' THEN w.yes_direction WHEN w.yes_direction='UP' THEN 'DOWN' ELSE 'UP' END)
      OR a.result IS DISTINCT FROM u.official_result OR a.rules_sha256 IS DISTINCT FROM w.rules_sha256
      OR a.response->>'ticker' IS DISTINCT FROM w.ticker OR a.response->>'result' IS DISTINCT FROM w.result
      OR a.response->>'status' IS DISTINCT FROM 'finalized' OR a.response->>'market_type' IS DISTINCT FROM 'binary'
      OR a.source_url IS NULL
  ) THEN RAISE EXCEPTION 'Settlement evidence mismatch' USING ERRCODE='22023'; END IF;
  WITH changed AS (
    UPDATE public.records r SET official_result=u.official_result, official_direction=u.official_direction,
      settled_at=u.settled_at,net_pnl=u.net_pnl,outcome_class=u.outcome_class
    FROM pg_catalog.jsonb_populate_recordset(NULL::public.records,p_updates) u
    WHERE r.id=u.id AND r.official_result='PENDING'
    RETURNING r.ticker
  )
  SELECT count(*)::integer,coalesce(pg_catalog.array_agg(DISTINCT ticker),ARRAY[]::text[]) INTO written,affected FROM changed;
  -- Persist evidence only for tickers actually graded. Repeated requests must
  -- not append duplicate evidence or modify an existing conflicting window.
  INSERT INTO public.kalshi_windows(ticker,asset,series,open_time,close_time,strike,result,expiration_value,yes_direction,rules_sha256)
    SELECT w.ticker,w.asset,w.series,w.open_time,w.close_time,w.strike,w.result,w.expiration_value,w.yes_direction,w.rules_sha256
    FROM pg_catalog.jsonb_populate_recordset(NULL::public.kalshi_windows,p_windows) w
    WHERE w.ticker=ANY(affected) ON CONFLICT(ticker) DO NOTHING;
  IF EXISTS (
    SELECT 1 FROM public.kalshi_windows old
    JOIN pg_catalog.jsonb_populate_recordset(NULL::public.kalshi_windows,p_windows) w USING(ticker)
    WHERE old.ticker=ANY(affected) AND
    (old.asset,old.series,old.open_time,old.close_time,old.strike,old.result,old.expiration_value,old.yes_direction,old.rules_sha256)
    IS DISTINCT FROM (w.asset,w.series,w.open_time,w.close_time,w.strike,w.result,w.expiration_value,w.yes_direction,w.rules_sha256)
  ) THEN RAISE EXCEPTION 'Existing settlement window conflicts with evidence' USING ERRCODE='22023'; END IF;
  INSERT INTO public.oracle_audit(ticker,source_url,result,rules_sha256,response)
    SELECT a.ticker,a.source_url,a.result,a.rules_sha256,a.response
    FROM pg_catalog.jsonb_populate_recordset(NULL::public.oracle_audit,p_audits) a
    WHERE a.ticker=ANY(affected) AND NOT EXISTS (
      SELECT 1 FROM public.oracle_audit old WHERE old.ticker=a.ticker AND old.result=a.result
        AND old.rules_sha256=a.rules_sha256 AND old.response=a.response
    );
  IF expires_at<=pg_catalog.clock_timestamp() THEN
    RAISE EXCEPTION 'Settlement lease expired during persistence' USING ERRCODE='55000';
  END IF;
  RETURN written;
END;
$$;
REVOKE ALL ON FUNCTION public.persist_worker_settlements(uuid,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.persist_worker_settlements(uuid,jsonb,jsonb,jsonb) TO service_role;
