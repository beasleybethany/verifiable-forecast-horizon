-- Align daily/weekly review scoring with the canonical dashboard checkpoint population.
-- This is a forward-only function replacement; historical prediction rows are preserved.
CREATE OR REPLACE FUNCTION public.review_stats(p_start timestamptz, p_end timestamptz)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH r AS (
    SELECT *,
      (official_direction = 'UP')::int AS y,
      COALESCE(p_up_calibrated, p_up_baseline) AS pm
    FROM public.records
    WHERE window_end >= p_start
      AND window_end < p_end
      AND kind = 'prediction'
  ),
  -- Match TrackRecord.summarize: only canonical, non-missed, officially
  -- settled checkpoints with valid predicted and official directions count.
  s AS (
    SELECT *
    FROM r
    WHERE minute IN (3, 6, 9, 12)
      AND NOT missed
      AND official_result IN ('YES', 'NO')
      AND direction IN ('UP', 'DOWN')
      AND official_direction IN ('UP', 'DOWN')
  )
  SELECT jsonb_build_object(
    'issued', (SELECT count(*) FROM r WHERE NOT missed),
    'missed', (SELECT count(*) FROM r WHERE missed),
    'pending', (SELECT count(*) FROM r WHERE official_result = 'PENDING'),
    'settled', (SELECT count(*) FROM s),
    'windows_settled', (SELECT count(DISTINCT ticker) FROM s),
    'signals', (SELECT count(*) FROM r WHERE signal LIKE 'ENTER%' OR signal LIKE 'BUY%'),
    'signals_won', (SELECT count(*) FROM r WHERE (signal LIKE 'ENTER%' OR signal LIKE 'BUY%') AND net_pnl > 0),
    'paper_pnl', (SELECT COALESCE(sum(net_pnl), 0) FROM r),
    'blocked', (SELECT count(*) FROM r WHERE outcome_class IN ('Missed Opportunity','Valid NO SIGNAL')),
    'by_asset', (SELECT COALESCE(jsonb_agg(x ORDER BY x.asset), '[]'::jsonb) FROM (
      SELECT asset, count(*) n, count(*) FILTER (WHERE direction = official_direction) right_n,
        avg(power(p_up_calibrated - y, 2)) FILTER (WHERE p_up_calibrated IS NOT NULL) brier_model,
        avg(power(p_up_baseline - y, 2)) FILTER (WHERE p_up_baseline IS NOT NULL) brier_baseline,
        COALESCE(sum(net_pnl), 0) pnl, count(*) FILTER (WHERE net_pnl IS NOT NULL) trades
      FROM s GROUP BY asset) x),
    'by_class', (SELECT COALESCE(jsonb_object_agg(k, n), '{}'::jsonb) FROM (SELECT COALESCE(outcome_class, 'Unclassified') k, count(*) n FROM r WHERE official_result <> 'PENDING' GROUP BY 1) x),
    'by_model', (SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) FROM (
      SELECT model_version, count(*) n, count(*) FILTER (WHERE direction = official_direction) right_n,
        avg(power(pm - y, 2)) brier, COALESCE(sum(net_pnl), 0) pnl
      FROM s GROUP BY model_version) x),
    'by_regime', (SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) FROM (
      SELECT COALESCE(regime_vol, 'unknown') regime_vol, COALESCE(regime_liq, 'unknown') regime_liq, count(*) n,
        count(*) FILTER (WHERE direction = official_direction) right_n, avg(power(pm - y, 2)) brier
      FROM s GROUP BY 1, 2) x),
    'worker_runs', (SELECT COALESCE(jsonb_object_agg(task, n), '{}'::jsonb) FROM (SELECT task, count(*) n FROM public.worker_runs WHERE started_at >= p_start AND started_at < p_end AND ok GROUP BY task) w),
    'errors_opened', (SELECT count(*) FROM public.error_logs WHERE first_seen >= p_start AND first_seen < p_end),
    'high_errors', (SELECT COALESCE(jsonb_agg(jsonb_build_object('category', category, 'asset', asset, 'message', message, 'status', status)), '[]'::jsonb) FROM public.error_logs WHERE severity = 'high' AND last_seen >= p_start AND first_seen < p_end),
    'drift_alerts', (SELECT COALESCE(jsonb_agg(jsonb_build_object('asset', asset, 'kind', kind, 'message', message, 'active', active)), '[]'::jsonb) FROM public.drift_alerts WHERE raised_at < p_end AND (cleared_at IS NULL OR cleared_at >= p_start)),
    'model_events', (SELECT COALESCE(jsonb_agg(jsonb_build_object('at', at, 'asset', asset, 'event', event, 'reason', reason) ORDER BY at), '[]'::jsonb) FROM public.model_events WHERE at >= p_start AND at < p_end)
  );
$$;

REVOKE ALL ON FUNCTION public.review_stats(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_stats(timestamptz, timestamptz) TO service_role;
