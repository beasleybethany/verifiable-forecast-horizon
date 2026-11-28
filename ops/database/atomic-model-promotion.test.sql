BEGIN;
DO $$
BEGIN
  IF has_function_privilege('anon','public.persist_model_validation(jsonb,jsonb,boolean,uuid,uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.persist_model_validation(jsonb,jsonb,boolean,uuid,uuid)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.persist_model_validation(jsonb,jsonb,boolean,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected promotion RPC permissions';
  END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE
  c jsonb := '{"asset":"BTC","version":"ci-atomic-1","feature_version":"ci","n_samples":600,"params":{},"metrics":{}}';
  v jsonb := '{"n_samples":600,"n_excluded":0,"passed":true,"folds":[{}],"gate_reasons":[]}';
  first_id uuid;
  second_id uuid;
  failed boolean;
BEGIN
  first_id := (public.persist_model_validation(c,v,true,NULL,NULL)->>'id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.models WHERE id=first_id AND validated AND status='current_production')
     OR NOT EXISTS (SELECT 1 FROM public.validation_runs WHERE model_id=first_id AND passed)
     OR NOT EXISTS (SELECT 1 FROM public.model_events WHERE model_id=first_id AND event='promoted') THEN
    RAISE EXCEPTION 'First promotion missing evidence';
  END IF;
  c := jsonb_set(c,'{version}','"ci-atomic-2"');
  second_id := (public.persist_model_validation(c,v,true,first_id,NULL)->>'id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.models WHERE id=first_id AND status='previous_production')
     OR NOT EXISTS (SELECT 1 FROM public.models WHERE id=second_id AND status='current_production') THEN
    RAISE EXCEPTION 'Rollback target not preserved';
  END IF;
  failed := false;
  BEGIN
    PERFORM public.persist_model_validation(jsonb_set(c,'{version}','"ci-atomic-stale"'),v,true,first_id,NULL);
  EXCEPTION WHEN OTHERS THEN failed:=true;
  END;
  IF NOT failed OR EXISTS (SELECT 1 FROM public.models WHERE version='ci-atomic-stale') THEN RAISE EXCEPTION 'Stale state not rejected'; END IF;
  failed := false;
  BEGIN
    PERFORM public.persist_model_validation(jsonb_set(c,'{version}','"ci-atomic-invalid"'),v-'n_excluded',true,second_id,first_id);
  EXCEPTION WHEN OTHERS THEN failed:=true;
  END;
  IF NOT failed OR EXISTS (SELECT 1 FROM public.models WHERE version='ci-atomic-invalid')
     OR NOT EXISTS (SELECT 1 FROM public.models WHERE id=second_id AND status='current_production') THEN
    RAISE EXCEPTION 'Failed evidence write did not roll back';
  END IF;
  failed := false;
  BEGIN
    PERFORM public.persist_model_validation(jsonb_set(c,'{version}','"ci-atomic-rejected"'),jsonb_set(v,'{passed}','false'),true,second_id,first_id);
  EXCEPTION WHEN OTHERS THEN failed:=true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'Rejected candidate promoted'; END IF;
END $$;
ROLLBACK;
