-- Read-only checkpoint edge reconciliation. No provider calls or database writes.
-- Default: the four closed quarter-hours of the previous clock hour.
-- For historical verification, replace the three timestamps in bounds;
-- keep the export's actual as_of cutoff so later records are not included.
with bounds as (
  select date_trunc('hour', now()) - interval '45 minutes' as first_end,
         date_trunc('hour', now()) as last_end, now() as as_of
), r as (
  select asset, minute, kind, gate, direction, probability::numeric as p_yes,
         case when jsonb_typeof(inputs->'pUp') = 'number' then (inputs->>'pUp')::numeric end as p_up,
         yes_ask::numeric, no_ask::numeric, edge::numeric, would_side,
         inputs->>'feeSource' as fee_source,
         case when jsonb_typeof(inputs->'slippageAllowance') = 'number' then (inputs->>'slippageAllowance')::numeric end as buffer
  from public.records cross join bounds
  where window_end between first_end and last_end and captured_at < as_of
    and kind in ('prediction', 'paper') and edge is not null
), valid as (
  select *,
    case when yes_ask > 0 and yes_ask < 1 and
      fee_source in ('verified schedule','default allowance') and buffer >= 0
      and p_yes between 0 and 1
      then p_yes - yes_ask - case when fee_source='verified schedule'
        then ceil(.07*yes_ask*(1-yes_ask)*100-.000000001)/100 else .02 end-buffer end as e_yes,
    case when no_ask > 0 and no_ask < 1 and
      fee_source in ('verified schedule','default allowance') and buffer >= 0
      and p_yes between 0 and 1
      then 1-p_yes-no_ask-case when fee_source='verified schedule'
        then ceil(.07*no_ask*(1-no_ask)*100-.000000001)/100 else .02 end-buffer end as e_no
  from r
), scored as (
  select *, greatest(e_yes,e_no) as recomputed,
    case when e_yes is not null and (e_no is null or e_yes>=e_no) then 'YES'
         when e_no is not null then 'NO' end as computed_side,
    case when p_up not between 0 and 1 or p_up is null or p_yes not between 0 and 1 or p_yes is null then 'unknown'
         when abs(p_yes-p_up)<=.000000001 and abs(p_yes-(1-p_up))<=.000000001 then 'ambiguous'
         when abs(p_yes-p_up)<=.000000001 then 'same'
         when abs(p_yes-(1-p_up))<=.000000001 then 'inverted'
         else 'inconsistent' end as mapping
  from valid
)
select count(*) as recorded_edge_rows,
       count(*) filter(where recomputed is not null) as recomputable,
       count(*) filter(where recomputed is null) as unverified_edges,
       count(*) filter(where recomputed is not null and abs(edge-recomputed)>.000000001) as mismatched_edge,
       count(*) filter(where computed_side is not null and would_side is distinct from computed_side) as mismatched_best_side,
       count(*) filter(where mapping='same') as same_mapping,
       count(*) filter(where mapping='inverted') as inverted_mapping,
       count(*) filter(where mapping in ('inconsistent','unknown','ambiguous')) as mapping_unverified_or_ambiguous,
       count(*) filter(where p_up between 0 and 1 and direction is distinct from case when p_up>=.5 then 'UP' else 'DOWN' end) as mismatched_lean,
       -- A cheaper side can have greater EV than the more probable direction.
       count(*) filter(where recomputed>0 and
         ((mapping='same' and ((direction='UP' and computed_side='NO') or (direction='DOWN' and computed_side='YES')))
          or (mapping='inverted' and ((direction='UP' and computed_side='YES') or (direction='DOWN' and computed_side='NO'))))) as positive_edge_opposite_lean,
       count(*) filter(where edge>=.065) as at_least_configured_min_edge,
       count(*) filter(where edge>=.065 and gate='window') as blocked_by_window,
       count(*) filter(where edge>=.065 and gate='validation') as blocked_by_validation,
       count(*) filter(where edge>=.065 and gate is distinct from 'window' and gate is distinct from 'validation') as other_or_unblocked,
       count(*) filter(where p_up in (.01,.99)) as at_probability_bounds
from scored;
