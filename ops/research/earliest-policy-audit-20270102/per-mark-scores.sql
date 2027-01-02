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
), all_marks AS (
 SELECT series,minute,count(*) recorded,count(*) filter(where missed) missed
 FROM marks GROUP BY series,minute
), eligible_marks AS (SELECT series,minute,count(*) eligible FROM eligible GROUP BY series,minute),
 pairs AS (SELECT series,minute,y,p_up_baseline p,ask_proxy q FROM outcome WHERE ask_proxy IS NOT NULL),
 metric AS (
 SELECT series,minute,count(*) n,
   avg(power(p-y,2)) baseline_brier,avg(power(q-y,2)) ask_proxy_brier,
   avg(-(y*ln(greatest(1e-6,least(1-1e-6,p)))+(1-y)*ln(greatest(1e-6,least(1-1e-6,1-p))))) baseline_logloss,
   avg(-(y*ln(greatest(1e-6,least(1-1e-6,q)))+(1-y)*ln(greatest(1e-6,least(1-1e-6,1-q))))) ask_proxy_logloss,
   count(*) FILTER(WHERE p<=.3 OR p>=.7) high_confidence_n,
   count(*) FILTER(WHERE (p<=.3 AND y=1) OR (p>=.7 AND y=0)) high_confidence_wrong
 FROM pairs GROUP BY series,minute
), bins AS (
 SELECT series,minute,least(floor(p*10),9) bin,count(*) n,avg(p) pbar,avg(y) ybar
 FROM pairs GROUP BY series,minute,bin
), calibration AS (
 SELECT series,minute,sum(n*abs(pbar-ybar))/sum(n) baseline_ece
 FROM bins GROUP BY series,minute
)
SELECT m.series,m.minute,m.recorded,m.missed,COALESCE(e.eligible,0) eligible,
 COALESCE(t.n,0) paired_n,round(t.baseline_brier::numeric,6) baseline_brier,round(t.ask_proxy_brier::numeric,6) ask_proxy_brier,
 round(t.baseline_logloss::numeric,6) baseline_logloss,round(t.ask_proxy_logloss::numeric,6) ask_proxy_logloss,
 round(c.baseline_ece::numeric,6) baseline_ece,COALESCE(t.high_confidence_n,0) high_confidence_n,
 COALESCE(t.high_confidence_wrong,0) high_confidence_wrong
FROM all_marks m LEFT JOIN eligible_marks e USING(series,minute) LEFT JOIN metric t USING(series,minute)
LEFT JOIN calibration c USING(series,minute) ORDER BY m.series,m.minute;
