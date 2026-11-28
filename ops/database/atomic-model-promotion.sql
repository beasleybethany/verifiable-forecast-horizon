-- Staging-only until migration journal and production backup/cutover are verified.
-- Atomic candidate, validation evidence, model-state transition and event recording.
BEGIN;
CREATE OR REPLACE FUNCTION public.persist_model_validation(
  p_candidate jsonb, p_validation jsonb, p_promote boolean,
  p_expected_production uuid, p_expected_previous uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_asset text := p_candidate->>'asset';
  v_version text := p_candidate->>'version';
  v_samples integer := (p_candidate->>'n_samples')::integer;
  v_passed boolean := (p_validation->>'passed')::boolean;
  v_id uuid;
  v_prod uuid;
  v_prev uuid;
  v_at timestamptz := clock_timestamp();
BEGIN
  IF v_asset IS NULL OR v_asset NOT IN ('BTC','ETH','SOL','XRP','DOGE')
     OR v_version IS NULL OR v_version = '' OR v_samples IS NULL OR v_samples <= 0
     OR (p_validation->>'n_samples')::integer IS DISTINCT FROM v_samples
     OR v_passed IS NULL OR p_promote IS NULL OR (p_promote AND NOT v_passed)
     OR jsonb_typeof(p_validation->'folds') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_validation->'folds') = 0
     OR jsonb_typeof(p_candidate->'params') IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_candidate->'metrics') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid candidate or validation evidence';
  END IF;
  -- Serialize all model-state writes, including writers not yet using this RPC.
  LOCK TABLE public.models IN SHARE ROW EXCLUSIVE MODE;
  SELECT id INTO v_prod FROM public.models WHERE asset = v_asset AND status = 'current_production';
  SELECT id INTO v_prev FROM public.models WHERE asset = v_asset AND status = 'previous_production';
  IF v_prod IS DISTINCT FROM p_expected_production OR v_prev IS DISTINCT FROM p_expected_previous THEN
    RAISE EXCEPTION 'Model state changed during training';
  END IF;
  INSERT INTO public.models (asset,version,feature_version,status,validated,train_start,train_end,n_samples,params,metrics,notes)
  VALUES (v_asset,v_version,p_candidate->>'feature_version',CASE WHEN v_passed THEN 'experimental' ELSE 'rejected' END,
          false,(p_candidate->>'train_start')::timestamptz,(p_candidate->>'train_end')::timestamptz,v_samples,
          p_candidate->'params',p_candidate->'metrics','Validation evidence persisted atomically')
  RETURNING id INTO v_id;
  INSERT INTO public.validation_runs (model_id,asset,n_samples,n_excluded,folds,model_brier,baseline_brier,model_logloss,baseline_logloss,brier_improvement,calibration,false_signal_model,false_signal_baseline,passed,gate_reasons)
  VALUES (v_id,v_asset,v_samples,(p_validation->>'n_excluded')::integer,p_validation->'folds',
          (p_validation->>'model_brier')::double precision,(p_validation->>'baseline_brier')::double precision,
          (p_validation->>'model_logloss')::double precision,(p_validation->>'baseline_logloss')::double precision,
          (p_validation->>'brier_improvement')::double precision,p_validation->'calibration',
          (p_validation->>'false_signal_model')::double precision,(p_validation->>'false_signal_baseline')::double precision,
          v_passed,ARRAY(SELECT jsonb_array_elements_text(p_validation->'gate_reasons')));
  UPDATE public.models SET validated=v_passed WHERE id=v_id;
  INSERT INTO public.model_events(asset,model_id,event,reason,evidence)
  VALUES(v_asset,v_id,CASE WHEN v_passed THEN 'validated' ELSE 'rejected' END,'Walk-forward validation evidence stored',p_candidate->'metrics');
  IF p_promote THEN
    IF v_prev IS NOT NULL THEN
      UPDATE public.models SET status='retired',status_changed_at=v_at WHERE id=v_prev;
      INSERT INTO public.model_events(asset,model_id,event,reason) VALUES(v_asset,v_prev,'retired','Replaced rollback target');
    END IF;
    IF v_prod IS NOT NULL THEN
      UPDATE public.models SET status='previous_production',status_changed_at=v_at WHERE id=v_prod;
      INSERT INTO public.model_events(asset,model_id,event,reason) VALUES(v_asset,v_prod,'demoted','Preserved rollback target');
    END IF;
    UPDATE public.models SET status='current_production',promoted_at=v_at,status_changed_at=v_at WHERE id=v_id;
    INSERT INTO public.model_events(asset,model_id,event,reason) VALUES(v_asset,v_id,'promoted','Validated model promoted atomically');
  END IF;
  RETURN jsonb_build_object('id',v_id,'promoted',p_promote,'validated',v_passed);
END;
$$;
REVOKE ALL ON FUNCTION public.persist_model_validation(jsonb,jsonb,boolean,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.persist_model_validation(jsonb,jsonb,boolean,uuid,uuid) TO service_role;
COMMIT;
