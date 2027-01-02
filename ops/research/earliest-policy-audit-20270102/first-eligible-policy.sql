-- RESEARCH ONLY. Retrospective descriptive; not a model-promotion gate.
-- Frozen UTC sample window; prospective rerun requires new preregistration.
-- No current/historical endpoint requests, no SQL mutations, no schedule.
WITH cfg AS (
  SELECT '2026-12-28 13:00:00+00'::timestamptz AS start_at,
         '2027-01-02 08:00:00+00'::timestamptz AS end_at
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
    count(*) OVER (PARTITION BY c.series,r.window_start,r.minute) as duplicate_mark_count
  FROM public.records r JOIN catalog c ON c.asset=r.asset AND c.series=split_part(r.ticker,'-',1)
  CROSS JOIN cfg WHERE r.kind='prediction' AND r.minute IN (3,6,9,12)
    AND r.window_start >= cfg.start_at AND r.window_end <= cfg.end_at
), windows AS (
  SELECT series,window_start,count(*) recorded_marks,bool_or(duplicate_mark_count<>1) ambiguous,
         count(DISTINCT ticker)<>1 AS mixed_tickers
  FROM marks GROUP BY series,window_start
), ontime AS (
  SELECT m.*,q.fresh_venues
  FROM marks m JOIN windows w USING(series,window_start)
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
  WHERE NOT w.ambiguous AND NOT w.mixed_tickers AND NOT m.missed
    AND m.p_up_baseline BETWEEN 0 AND 1 AND m.reference>0 AND m.spot>0
    AND m.rules_sha256 ~ '^[0-9a-fA-F]{64}$'
    AND m.window_end=m.window_start+interval '15 min'
    AND m.scheduled_at=m.window_start+m.minute*interval '1 min'
    AND m.captured_at BETWEEN m.scheduled_at AND m.scheduled_at+interval '5 seconds'
    AND m.captured_at<m.window_end AND q.fresh_venues>=2
), eligible AS (
  SELECT o.*,row_number() over(partition by series,window_start order by minute) AS earliest_rank
  FROM ontime o
), outcome AS (
  SELECT e.*, CASE WHEN e.official_direction='UP' THEN 1.0 ELSE 0.0 END AS y,
    -- NOT midpoint: raw checkpoint records do not retain bid or quote-observation time.
    CASE WHEN e.yes_ask>0 AND e.yes_ask<1 AND e.no_ask>0 AND e.no_ask<1
           AND e.yes_ask+e.no_ask>=1 AND k.yes_direction IN ('UP','DOWN')
      THEN CASE WHEN k.yes_direction='UP' THEN e.yes_ask/(e.yes_ask+e.no_ask)
        ELSE e.no_ask/(e.yes_ask+e.no_ask) END END AS ask_proxy
  FROM eligible e JOIN public.kalshi_windows k ON k.ticker=e.ticker AND k.series=e.series
    AND k.asset=e.asset AND k.open_time=e.window_start AND k.close_time=e.window_end
    AND k.strike=e.reference AND k.rules_sha256=e.rules_sha256
    AND upper(k.result)=e.official_result AND k.yes_direction IN ('UP','DOWN')
    AND e.official_direction=CASE WHEN e.official_result='YES' THEN k.yes_direction
      WHEN k.yes_direction='UP' THEN 'DOWN' ELSE 'UP' END
  CROSS JOIN cfg WHERE e.official_result IN ('YES','NO') AND e.official_direction IN ('UP','DOWN')
    AND e.settled_at>=e.window_end AND e.settled_at<=cfg.end_at
    AND EXISTS (SELECT 1 FROM public.oracle_audit a WHERE a.ticker=e.ticker
      AND a.rules_sha256=e.rules_sha256 AND upper(a.result)=e.official_result
      AND a.received_at>=e.window_end AND a.received_at<=cfg.end_at)
), firsts AS (
  SELECT series,count(*) FILTER (WHERE earliest_rank=1) first_eligible,
    count(*) FILTER (WHERE earliest_rank=1 AND minute=3) first_min3,
    count(*) FILTER (WHERE earliest_rank=1 AND minute=6) first_min6,
    count(*) FILTER (WHERE earliest_rank=1 AND minute=9) first_min9,
    count(*) FILTER (WHERE earliest_rank=1 AND minute=12) first_min12
  FROM eligible GROUP BY series
), scored AS (
  SELECT series,count(*) FILTER (WHERE earliest_rank=1) scored_first,
    count(*) FILTER (WHERE earliest_rank=1 AND ask_proxy IS NOT NULL) paired_first_ask_proxy,
    avg(power(p_up_baseline-y,2)) FILTER (WHERE earliest_rank=1 AND ask_proxy IS NOT NULL) first_brier_same_pairs,
    avg(power(ask_proxy-y,2)) FILTER (WHERE earliest_rank=1 AND ask_proxy IS NOT NULL) ask_proxy_brier_same_pairs,
    avg(-(y*ln(greatest(1e-6,least(1-1e-6,p_up_baseline)))+
          (1-y)*ln(greatest(1e-6,least(1-1e-6,1-p_up_baseline)))))
       FILTER (WHERE earliest_rank=1 AND ask_proxy IS NOT NULL) first_logloss_same_pairs
  FROM outcome GROUP BY series
), paired12 AS (
  SELECT a.series,count(*) n_first_vs_min12,
    avg(power(a.p_up_baseline-a.y,2)) first_brier,
    avg(power(b.p_up_baseline-b.y,2)) min12_brier
  FROM outcome a JOIN outcome b ON b.ticker=a.ticker AND b.series=a.series AND b.minute=12
  WHERE a.earliest_rank=1 AND a.minute<12 GROUP BY a.series
), volume AS (
  SELECT series,count(*) recorded_windows,count(*) FILTER (WHERE ambiguous OR mixed_tickers) ambiguous_windows
  FROM windows GROUP BY series
), favorite AS (
  SELECT m.series,count(*) favorite_rows,
    count(*) FILTER (WHERE m.skip_reason IS NULL AND m.quote_at BETWEEN m.window_start AND m.captured_at
      AND m.captured_at-m.quote_at<=interval '4s' AND m.captured_at<m.window_end
      AND upper(m.official_result) IN ('YES','NO') AND m.settled_at<=cfg.end_at) AS favorite_fresh_settled
  FROM public.market_favorite_paper m CROSS JOIN cfg
  WHERE m.window_start>=cfg.start_at AND m.window_end<=cfg.end_at GROUP BY m.series
)
SELECT cfg.start_at,cfg.end_at,c.asset,c.series,c.last_verified_status,
  COALESCE(v.recorded_windows,0) recorded_windows,COALESCE(v.ambiguous_windows,0) ambiguous_windows,
  COALESCE(f.first_eligible,0) first_eligible,COALESCE(f.first_min3,0) first_min3,
  COALESCE(f.first_min6,0) first_min6,COALESCE(f.first_min9,0) first_min9,COALESCE(f.first_min12,0) first_min12,
  COALESCE(v.recorded_windows,0)-COALESCE(f.first_eligible,0) no_eligible_or_ambiguous,
  COALESCE(s.scored_first,0) scored_first,COALESCE(s.paired_first_ask_proxy,0) paired_first_ask_proxy,
  round(s.first_brier_same_pairs::numeric,6) first_brier_same_pairs,
  round(s.ask_proxy_brier_same_pairs::numeric,6) ask_proxy_brier_same_pairs,
  round(s.first_logloss_same_pairs::numeric,6) first_logloss_same_pairs,
  COALESCE(p.n_first_vs_min12,0) n_first_vs_min12,
  round(p.first_brier::numeric,6) first_brier_vs_min12_pairs,round(p.min12_brier::numeric,6) min12_brier_vs_first_pairs,
  COALESCE(b.favorite_rows,0) favorite_rows,COALESCE(b.favorite_fresh_settled,0) favorite_fresh_settled
FROM catalog c CROSS JOIN cfg LEFT JOIN volume v USING(series) LEFT JOIN firsts f USING(series)
LEFT JOIN scored s USING(series) LEFT JOIN paired12 p USING(series) LEFT JOIN favorite b USING(series)
ORDER BY c.asset;
