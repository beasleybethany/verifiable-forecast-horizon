-- RESEARCH ONLY / read-only. Evaluate recorded availability, never infer a
-- contract was open from a calendar slot. Run once; no scheduler or write path.
-- Freeze a UTC cutoff before use; this is a rolling descriptive audit, not a holdout.
WITH config AS (
  SELECT date_trunc('minute', now()) AS cutoff
), catalog(asset,series) AS (
  VALUES ('BTC','KXBTC15M'), ('ETH','KXETH15M'), ('SOL','KXSOL15M'),
    ('XRP','KXXRP15M'), ('DOGE','KXDOGE15M'), ('BNB','KXBNB15M'),
    ('HYPE','KXHYPE15M'), ('NEAR','KXNEAR15M'), ('ZEC','KXZEC15M'),
    ('ADA','KXADA15M'), ('BCH','KXBCH15M'), ('TON','KXTON15M'),
    ('GOLD','KXGOLD15M'), ('SILVER','KXSILVER15M'), ('OIL','KXWTI15M'),
    ('BRENT','KXBRENT15M'), ('NATURAL GAS','KXNATGAS15M'),
    ('COPPER','KXCOPPER15M'), ('PLATINUM','KXPLATINUM15M'),
    ('PALLADIUM','KXPALLADIUM15M'), ('COFFEE','KXCOFFEE15M')
), marks AS (
  SELECT c.series,r.window_start,r.minute,
    count(*) AS n,
    bool_and(NOT r.missed AND r.p_up_baseline IS NOT NULL
      AND r.p_up_baseline BETWEEN 0 AND 1
      AND r.rules_sha256 ~ '^[0-9a-fA-F]{64}$'
      AND r.captured_at >= r.window_start + r.minute * interval '1 min'
      AND r.captured_at <= r.window_start + r.minute * interval '1 min' + interval '5 seconds'
      AND r.captured_at < r.window_end) AS eligible
  FROM public.records r
  JOIN catalog c ON r.asset=c.asset AND split_part(r.ticker,'-',1)=c.series
  CROSS JOIN config cfg
  WHERE r.kind='prediction' AND r.minute IN (3,6,9,12)
    AND r.window_end > cfg.cutoff-interval '24 hours'
    AND r.window_end <= cfg.cutoff
    AND r.window_end=r.window_start+interval '15 minutes'
  GROUP BY c.series,r.window_start,r.minute
), windows AS (
  SELECT series,window_start,
    min(minute) FILTER (WHERE n=1 AND eligible) AS first_min,
    bool_or(n<>1) AS ambiguous
  FROM marks GROUP BY series,window_start
), prediction AS (
  SELECT series,count(*) AS recorded_windows,
    count(*) FILTER (WHERE NOT ambiguous AND first_min=3) AS first_3,
    count(*) FILTER (WHERE NOT ambiguous AND first_min=6) AS first_6,
    count(*) FILTER (WHERE NOT ambiguous AND first_min=9) AS first_9,
    count(*) FILTER (WHERE NOT ambiguous AND first_min=12) AS first_12,
    count(*) FILTER (WHERE NOT ambiguous AND first_min IS NULL) AS no_eligible_estimate,
    count(*) FILTER (WHERE ambiguous) AS ambiguous_windows
  FROM windows GROUP BY series
), market AS (
  SELECT m.series,count(*) AS recorded_market_windows,
    count(*) FILTER (WHERE m.skip_reason IS NULL AND m.quote_at IS NOT NULL
      AND m.quote_at >= m.window_start AND m.quote_at <= m.captured_at
      AND m.captured_at-m.quote_at <= interval '4 seconds'
      AND m.captured_at < m.window_end) AS usable_market_quotes,
    min(extract(epoch FROM m.quote_at-m.window_start)/60)
      FILTER (WHERE m.skip_reason IS NULL AND m.quote_at IS NOT NULL
        AND m.quote_at >= m.window_start AND m.quote_at <= m.captured_at
        AND m.captured_at-m.quote_at <= interval '4 seconds'
        AND m.captured_at < m.window_end) AS earliest_market_quote_min
  FROM public.market_favorite_paper m CROSS JOIN config cfg
  WHERE m.window_end > cfg.cutoff-interval '24 hours' AND m.window_end <= cfg.cutoff
  GROUP BY m.series
)
SELECT cfg.cutoff AS evidence_cutoff_utc,c.asset,c.series,
  coalesce(p.recorded_windows,0) AS recorded_model_windows,
  coalesce(p.first_3,0) AS first_3,coalesce(p.first_6,0) AS first_6,
  coalesce(p.first_9,0) AS first_9,coalesce(p.first_12,0) AS first_12,
  coalesce(p.no_eligible_estimate,0) AS no_eligible_estimate,
  coalesce(p.ambiguous_windows,0) AS ambiguous_windows,
  coalesce(m.recorded_market_windows,0) AS recorded_market_windows,
  coalesce(m.usable_market_quotes,0) AS usable_market_quotes,
  round(m.earliest_market_quote_min::numeric,3) AS earliest_market_quote_min,
  CASE WHEN p.recorded_windows IS NULL THEN 'NO RECORDED MODEL WINDOWS'
    ELSE 'RECORDED BASELINE ONLY; NOT MODEL VALIDATION' END AS evidence_scope
FROM catalog c CROSS JOIN config cfg
LEFT JOIN prediction p USING(series)
LEFT JOIN market m USING(series)
ORDER BY c.asset;
