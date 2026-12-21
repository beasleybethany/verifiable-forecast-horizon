-- Verification only. Run after migrations on a disposable database.
BEGIN;
DO $$
BEGIN
  IF has_table_privilege('anon','public.market_favorite_paper','SELECT')
    OR has_table_privilege('authenticated','public.market_favorite_paper','INSERT')
    OR NOT has_column_privilege('service_role','public.market_favorite_paper','official_result','UPDATE')
    OR has_column_privilege('service_role','public.market_favorite_paper','ask_units','UPDATE')
  THEN RAISE EXCEPTION 'Benchmark ledger grants are incorrect'; END IF;
END $$;
INSERT INTO public.market_favorite_paper (
  series,asset,window_start,window_end,captured_at,quote_at,policy,ticker,rules_hash,side,ask_units,fee_units
) VALUES
 ('CHECK','TEST','2026-12-21T15:45Z','2026-12-21T16:00Z','2026-12-21T15:56:33Z','2026-12-21T15:56:31Z','test','CHECK-A','hash','YES',9150,100),
 ('CHECK2','TEST2','2026-12-21T15:45Z','2026-12-21T16:00Z','2026-12-21T15:56:33Z','2026-12-21T15:56:33Z','test','CHECK2-A','hash','YES',9150,100);
DO $$
BEGIN
  BEGIN
    UPDATE public.market_favorite_paper SET fee_units=1000 WHERE series='CHECK';
    RAISE EXCEPTION 'Benchmark accepted a stake over $1';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE public.market_favorite_paper SET quote_at='2026-12-21T15:56:27Z' WHERE series='CHECK';
    RAISE EXCEPTION 'Benchmark accepted a stale quote';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.market_favorite_paper (series,asset,window_start,window_end,captured_at,policy,skip_reason)
      VALUES ('CHECK','TEST','2026-12-21T15:45Z','2026-12-21T16:00Z','2026-12-21T15:56:33Z','test','unavailable');
    RAISE EXCEPTION 'Benchmark accepted a duplicate window';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;
UPDATE public.market_favorite_paper SET official_result='YES',settled_at='2026-12-21T16:06Z' WHERE series='CHECK';
UPDATE public.market_favorite_paper SET official_result='NO',settled_at='2026-12-21T16:06Z' WHERE series='CHECK2';
DO $$
BEGIN
  IF (SELECT pnl_units FROM public.market_favorite_paper WHERE series='CHECK') IS DISTINCT FROM 750
    OR (SELECT pnl_units FROM public.market_favorite_paper WHERE series='CHECK2') IS DISTINCT FROM -9250
  THEN RAISE EXCEPTION 'Benchmark fee-adjusted win/loss calculation is wrong'; END IF;
END $$;
ROLLBACK;
