-- RESEARCH ONLY: final prospective per-window export. SELECT only.
-- Fixed observation interval [2027-01-02T10:00Z,2027-02-02T10:00Z).
-- Fixed label cutoff 2027-02-02T10:00Z; no post-cutoff labels admitted.
-- Returns NO ROWS before cutoff. Do not execute until the study ends.
-- This file does not infer a market was open merely because a calendar slot exists.
WITH bounds AS (
  SELECT '2027-01-02 10:00:00+00'::timestamptz AS start_at,
         '2027-02-02 10:00:00+00'::timestamptz AS end_at
), cfg AS (
  SELECT * FROM bounds WHERE statement_timestamp() >= end_at
), catalog(asset, series, last_verified_status) AS (
  VALUES ('BTC','KXBTC15M','listed'),('ETH','KXETH15M','listed'),
    ('SOL','KXSOL15M','listed'),('XRP','KXXRP15M','listed'),('DOGE','KXDOGE15M','listed'),
    ('BNB','KXBNB15M','listed'),('HYPE','KXHYPE15M','listed'),('NEAR','KXNEAR15M','listed'),('ZEC','KXZEC15M','listed'),
    ('ADA','KXADA15M','unavailable'),('BCH','KXBCH15M','unavailable'),('TON','KXTON15M','unavailable'),
    ('GOLD','KXGOLD15M','listed'),('SILVER','KXSILVER15M','listed'),('OIL','KXWTI15M','listed'),
    ('BRENT','KXBRENT15M','listed'),('NATURAL GAS','KXNATGAS15M','listed'),('COPPER','KXCOPPER15M','listed'),
    ('PLATINUM','KXPLATINUM15M','listed'),('PALLADIUM','KXPALLADIUM15M','listed'),('COFFEE','KXCOFFEE15M','unavailable')
), marks AS (
  SELECT r.*, c.series,
    count(*) FILTER(WHERE r.captured_at<cfg.end_at) OVER (PARTITION BY c.series,r.window_start,r.minute) as duplicate_mark_count
  FROM public.records r JOIN catalog c ON c.asset=r.asset
  CROSS JOIN cfg WHERE r.kind='prediction' AND r.minute IN (3,6,9,12)
    AND r.window_start >= cfg.start_at AND r.window_start < cfg.end_at
), windows AS (
  SELECT series,window_start,count(*) recorded_marks,bool_or(duplicate_mark_count>1) ambiguous,
         count(DISTINCT ticker) FILTER(WHERE captured_at<cfg.end_at)>1 AS mixed_tickers,
         bool_or(COALESCE(captured_at<cfg.end_at,false) AND COALESCE(inputs ? 'targetReference',false)) AS explicit_target_lineage,
         window_start=date_bin(interval '15 min',window_start,'1970-01-01 00:00:00+00'::timestamptz) AS on_grid,
         bool_or(COALESCE(captured_at<cfg.end_at,false)) AS captured_by_cutoff
  FROM marks CROSS JOIN cfg GROUP BY series,window_start
), ontime AS (
  SELECT m.*,q.fresh_venues
  FROM marks m JOIN windows w USING(series,window_start) CROSS JOIN cfg
  CROSS JOIN LATERAL (
    SELECT count(*) as fresh_venues FROM (
      SELECT p->>'source' as source FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(m.inputs->'sources')='array' THEN m.inputs->'sources' ELSE '[]'::jsonb END
      ) p WHERE p->>'source' IN ('coinbase','kraken','bitstamp')
      GROUP BY p->>'source'
      HAVING count(*)=1 AND bool_and(
        CASE WHEN jsonb_typeof(p->'price')='number' AND jsonb_typeof(p->'eventAt')='number'
          AND jsonb_typeof(p->'receivedAt')='number' AND jsonb_typeof(p->'latencyMs')='number'
        THEN (p->>'price')::numeric > 0
          AND (p->>'eventAt')::numeric <= (p->>'receivedAt')::numeric
          AND (p->>'receivedAt')::numeric <= extract(epoch from m.captured_at)*1000
          AND extract(epoch from m.captured_at)*1000-(p->>'eventAt')::numeric BETWEEN 0 AND 4000
          AND (p->>'latencyMs')::numeric BETWEEN 0 AND 4000
        ELSE false END)
    ) v
  ) q
  WHERE w.on_grid AND NOT w.ambiguous AND NOT w.mixed_tickers AND NOT w.explicit_target_lineage AND NOT m.missed
    AND split_part(m.ticker,'-',1)=m.series AND char_length(m.ticker)>char_length(m.series)+1
    AND m.p_up_baseline BETWEEN 0 AND 1 AND m.reference>0 AND m.reference<'Infinity'::float8
    AND m.spot>0 AND m.spot<'Infinity'::float8
    AND m.rules_sha256 ~ '^[0-9a-fA-F]{64}$'
    AND m.window_end=m.window_start+interval '15 min'
    AND m.scheduled_at=m.window_start+m.minute*interval '1 min'
    AND m.captured_at BETWEEN m.scheduled_at AND m.scheduled_at+interval '5 seconds'
    AND m.window_end<=cfg.end_at AND m.captured_at<m.window_end AND q.fresh_venues>=2
), eligible AS MATERIALIZED (
  SELECT o.*,row_number() over(partition by series,window_start order by minute) AS earliest_rank
  FROM ontime o
), first_eligible AS MATERIALIZED (
  -- Crucial: choose the first mark without any settlement/label requirement.
  SELECT * FROM eligible WHERE earliest_rank=1
), prelabel_pairs AS MATERIALIZED (
  SELECT e.series,e.window_start,e.id first_id,l.id late_id
  FROM first_eligible e JOIN eligible l USING(series,window_start)
  WHERE e.minute IN (3,6,9) AND l.minute=12
    AND l.ticker=e.ticker AND l.reference=e.reference AND l.rules_sha256=e.rules_sha256
), outcome AS (
  -- Labels are attached only AFTER earliest mark and potential pair are fixed.
  SELECT e.id, CASE WHEN e.official_direction='UP' THEN 1 ELSE 0 END AS y,
    e.settled_at,k.fetched_at AS kalshi_fetched_at, a.oracle_received_at
  FROM eligible e JOIN public.kalshi_windows k ON k.ticker=e.ticker AND k.series=e.series
    AND k.asset=e.asset AND k.open_time=e.window_start AND k.close_time=e.window_end
    AND k.strike=e.reference AND k.rules_sha256=e.rules_sha256
    AND upper(k.result)=e.official_result AND k.yes_direction IN ('UP','DOWN')
    AND e.official_direction=CASE WHEN e.official_result='YES' THEN k.yes_direction
      WHEN k.yes_direction='UP' THEN 'DOWN' ELSE 'UP' END
  CROSS JOIN cfg
  CROSS JOIN LATERAL (
    SELECT min(a.received_at) AS oracle_received_at FROM public.oracle_audit a
    WHERE a.ticker=e.ticker AND a.rules_sha256=e.rules_sha256
      AND upper(a.result)=e.official_result
      AND a.received_at>=e.window_end AND a.received_at<=cfg.end_at
  ) a
  WHERE e.official_result IN ('YES','NO') AND e.official_direction IN ('UP','DOWN')
    AND e.settled_at>=e.window_end AND e.settled_at<=cfg.end_at
    AND k.fetched_at>=e.window_end AND k.fetched_at<=cfg.end_at
    AND a.oracle_received_at IS NOT NULL
), mark_counts AS (
  SELECT series,window_start,minute,count(*) AS recorded_rows,
    count(*) FILTER(WHERE captured_at<cfg.end_at) AS captured_by_cutoff_rows,
    count(*) FILTER(WHERE missed AND captured_at<cfg.end_at) AS missed_by_cutoff_rows,
    count(*) FILTER(WHERE captured_at<cfg.end_at AND COALESCE(inputs ? 'targetReference',false)) AS explicit_target_lineage_rows
  FROM marks CROSS JOIN cfg GROUP BY series,window_start,minute
), mark_payloads AS (
  -- Build all mark buckets in one set join, not a per-window rescan.
  SELECT w.series,w.window_start,jsonb_agg(jsonb_build_object(
    'minute',g.minute,'recorded_rows',COALESCE(c.recorded_rows,0),
    'captured_by_cutoff_rows',COALESCE(c.captured_by_cutoff_rows,0),
    'missed_by_cutoff_rows',COALESCE(c.missed_by_cutoff_rows,0),
    'explicit_target_lineage_rows',COALESCE(c.explicit_target_lineage_rows,0),
    'eligible',e.id IS NOT NULL,'ticker',e.ticker,'reference',e.reference,
    'rules_sha256',e.rules_sha256,'captured_at',e.captured_at,'fresh_venues',e.fresh_venues,
    'model_version',e.model_version,'p',e.p_up_baseline,'y',o.y,
    'settled_at',o.settled_at,'kalshi_fetched_at',o.kalshi_fetched_at,
    'oracle_received_at',o.oracle_received_at
  ) ORDER BY g.minute) items
  FROM windows w CROSS JOIN unnest(ARRAY[3,6,9,12]) g(minute)
  LEFT JOIN mark_counts c ON c.series=w.series AND c.window_start=w.window_start AND c.minute=g.minute
  LEFT JOIN eligible e ON e.series=w.series AND e.window_start=w.window_start AND e.minute=g.minute
  LEFT JOIN outcome o ON o.id=e.id
  GROUP BY w.series,w.window_start
), window_payloads AS (
  SELECT w.series,w.window_start,jsonb_build_object(
    'on_grid',w.on_grid,'ambiguous',w.ambiguous,'mixed_tickers',w.mixed_tickers,
    'explicit_target_lineage',w.explicit_target_lineage,
    'captured_by_cutoff',w.captured_by_cutoff,'recorded_rows',w.recorded_marks,
    'first_minute',f.minute,'prelabel_pair',p.first_id IS NOT NULL,
    'pair_y',CASE WHEN p.first_id IS NOT NULL AND a.y=b.y THEN a.y END,
    'marks',m.items
  ) payload
  FROM windows w JOIN mark_payloads m USING(series,window_start)
  LEFT JOIN first_eligible f USING(series,window_start)
  LEFT JOIN prelabel_pairs p USING(series,window_start)
  LEFT JOIN outcome a ON a.id=p.first_id
  LEFT JOIN outcome b ON b.id=p.late_id
), volume AS (
  SELECT series,count(*) recorded_windows_export,
    count(*) FILTER(WHERE on_grid AND captured_by_cutoff) captured_grid_windows,
    count(*) FILTER(WHERE NOT on_grid) off_grid_windows,
    count(*) FILTER(WHERE ambiguous OR mixed_tickers) ambiguous_windows
  FROM windows GROUP BY series
), favorite AS (
  SELECT m.series,count(*) FILTER(WHERE m.captured_at<cfg.end_at) favorite_rows_by_cutoff,
    count(DISTINCT m.window_start) FILTER(WHERE m.captured_at<cfg.end_at
      AND m.window_start=date_bin(interval '15 min',m.window_start,'1970-01-01 00:00:00+00'::timestamptz)) favorite_grid_windows,
    count(*) FILTER(WHERE m.captured_at<cfg.end_at AND m.skip_reason IS NULL
      AND m.quote_at BETWEEN m.window_start AND m.captured_at AND m.captured_at-m.quote_at<=interval '4 seconds'
      AND m.captured_at<m.window_end AND upper(m.official_result) IN ('YES','NO')
      AND m.settled_at>=m.window_end AND m.settled_at<=cfg.end_at) favorite_fresh_recorded_settlements
  FROM public.market_favorite_paper m CROSS JOIN cfg
  WHERE m.window_start>=cfg.start_at AND m.window_start<cfg.end_at GROUP BY m.series
), output AS (
  SELECT 'series_summary'::text record_type,c.series,NULL::timestamptz window_start,
    jsonb_build_object('asset',c.asset,'last_verified_catalog_status',c.last_verified_status,
      'catalog_as_of','2026-12-31','study_start',cfg.start_at,'study_cutoff',cfg.end_at,
      'calendar_slots',(extract(epoch from cfg.end_at-cfg.start_at)/900)::int,
      'recorded_windows_export',COALESCE(v.recorded_windows_export,0),
      'captured_grid_windows',COALESCE(v.captured_grid_windows,0),
      'absent_model_calendar_slots',(extract(epoch from cfg.end_at-cfg.start_at)/900)::int-COALESCE(v.captured_grid_windows,0),
      'off_grid_windows',COALESCE(v.off_grid_windows,0),'ambiguous_windows',COALESCE(v.ambiguous_windows,0),
      'favorite_rows_by_cutoff',COALESCE(b.favorite_rows_by_cutoff,0),
      'favorite_grid_windows',COALESCE(b.favorite_grid_windows,0),
      'favorite_fresh_recorded_settlements',COALESCE(b.favorite_fresh_recorded_settlements,0)) payload
  FROM catalog c CROSS JOIN cfg LEFT JOIN volume v USING(series) LEFT JOIN favorite b USING(series)
  UNION ALL
  SELECT 'observed_window',w.series,w.window_start,w.payload FROM window_payloads w
)
SELECT record_type,series,window_start,payload FROM output
-- For limited export tools, paginate only this outer projection (never CTE eligibility/cutoff),
-- preserving all summary rows once and every observed window once; verify complete counts offline.
ORDER BY record_type DESC,series,window_start NULLS FIRST;
