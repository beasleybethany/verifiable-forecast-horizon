WITH params AS(SELECT now() audited_at), late AS (
  SELECT id,started_at,finished_at,ok,error,steps->'result' result,
     date_trunc('minute',started_at) scheduled,
     to_timestamp(floor(extract(epoch from started_at)/900)*900) window_start,
     (extract(minute from started_at at time zone 'UTC')::int%15) mark
  FROM worker_runs,params WHERE task='paper_checkpoint'
  AND started_at>audited_at-interval '12 hours'
  AND extract(second from started_at at time zone 'UTC')>5
  AND extract(minute from started_at at time zone 'UTC')::int%15 IN (3,6,9,12)
), joined AS (
  SELECT l.*,p.started_at precise_started,p.finished_at precise_finished,p.ok precise_ok,p.steps->'result' precise_result,
   r.rows_now,r.expected_rows,r.valid_asof,r.current_good,r.same_asset_tickers,r.captured_latest,
   case when l.result->>'alreadyCaptured'='true' then 'skipped-confirmed'
     when r.rows_now=r.expected_rows and r.valid_asof=r.expected_rows and r.same_asset_tickers=5 and r.current_good=5
     and p.ok and p.finished_at<=l.started_at-interval '1 second' and COALESCE((p.steps->'result'->>'written')::int,0)>=5
     then 'complete retrospective + prior timely receipt; fallback reason unknown'
     when r.current_good<5 then 'not complete timely current receipt; retain recovery'
     when r.rows_now<>r.expected_rows OR r.valid_asof<>r.expected_rows or r.same_asset_tickers<>5 then 'incomplete/invalid due receipts; retain recovery'
     else 'complete retrospective but prior timely durable receipt unknown' end as classification
  FROM late l
  LEFT JOIN LATERAL (
    SELECT * FROM worker_runs p WHERE p.task='paper_checkpoint' AND p.started_at>=l.scheduled
    AND p.started_at<l.scheduled+interval '5 seconds' AND p.finished_at<=l.started_at ORDER BY p.started_at DESC LIMIT 1
  ) p ON TRUE
  LEFT JOIN LATERAL(
    SELECT count(*) rows_now, (SELECT count(*)*5 FROM unnest(ARRAY[3,6,9,11,12]) m WHERE m<=l.mark) expected_rows,
      count(*) FILTER(WHERE valid) valid_asof,
      count(*) FILTER(WHERE valid AND minute=l.mark AND missed=false AND captured_at<=scheduled_at+interval '5 seconds') current_good,
      (SELECT count(*) FROM (SELECT asset FROM records rr WHERE rr.window_start=l.window_start AND rr.kind IN ('paper','prediction') AND rr.minute<=l.mark GROUP BY asset HAVING count(DISTINCT rr.ticker)=1) x) same_asset_tickers,
      max(captured_at) captured_latest
    FROM (SELECT rr.*,
      rr.asset IN ('BTC','ETH','SOL','XRP','DOGE') AND rr.ticker LIKE 'KX'||rr.asset||'15M-%'
      AND char_length(rr.ticker)>char_length('KX'||rr.asset||'15M-')
      AND rr.minute IN(3,6,9,11,12) AND rr.kind=CASE WHEN rr.minute=11 THEN 'paper' ELSE 'prediction' END
      AND rr.window_end=l.window_start+interval '15 minutes' AND rr.scheduled_at=l.window_start+rr.minute*interval '1 minute'
      AND rr.captured_at>=rr.scheduled_at AND rr.captured_at<=l.started_at
      AND rr.reference>0 AND rr.rules_sha256~'^[0-9A-Fa-f]{64}$'
      AND (SELECT count(*) FROM records dd WHERE dd.window_start=l.window_start AND dd.asset=rr.asset AND dd.minute=rr.minute AND dd.kind IN ('paper','prediction'))=1
      AS valid
      FROM records rr WHERE rr.window_start=l.window_start AND rr.kind IN ('paper','prediction') AND rr.minute<=l.mark
    ) z
  ) r ON TRUE
) SELECT classification,count(*) n,count(*) filter(where ok) ok,count(*) filter(where error like '%429%') n429,
  min(started_at) first,max(started_at) latest,
  jsonb_agg(jsonb_build_object('started',started_at,'precise_finished',precise_finished,'expected',expected_rows,'valid',valid_asof,'current',current_good,'last_capture',captured_latest,'ok',ok,'is429',coalesce(error like '%429%',false)) ORDER BY started_at DESC) FILTER (WHERE started_at>now()-interval '2 hours') recent_examples
FROM joined GROUP BY classification ORDER BY classification;
