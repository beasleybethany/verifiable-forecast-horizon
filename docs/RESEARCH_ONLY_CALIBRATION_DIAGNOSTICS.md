# Research only: calibration and window-block diagnostic candidate

This isolated evaluator is not imported by application pages, workers, or model training. It performs no data access, persistence, alerts, order execution, promotion, or configuration changes. Keep this PR Draft until Bethany reviews real unseen results. Unit examples are synthetic and demonstrate arithmetic/eligibility only.

Freeze the model version, inputs and holdout manifest before evaluation. Supply confirmed label availability cutoff, explicit embargo covering feature overlap and settlement delays, frozen holdout boundaries and evidence-as-of timestamp. A manifest is not proof of historical availability: verify it from recorded source evidence. If that evidence is not available, report NOT AVAILABLE rather than constructing rows. Do not tune on this final holdout.

Group independently by asset × canonical prediction checkpoint × frozen model version. Keep all matched model/baseline rows together; compare Kalshi-implied YES converted to UP only on identical eligible rows with fresh verified quote evidence. Never pool asset/checkpoint scores or invent missing data. Report fixed-bin ECE, reliability bins, raw Brier, log loss with documented numerical floor, the exact Murphy decomposition of **binned** forecasts, separate raw-minus-binned residual, paired Brier skill and seeded paired UTC-day bootstrap intervals. Five independent days is only a minimum to compute a diagnostic interval; it does not satisfy the existing larger sample or accuracy promotion requirements. Days are a conservative block, not proof of independence across regimes. Preserve existing promotion gates and conservative fees/risk; this code does not evaluate simulated profit or qualify any forecast. 

References (ideas only, no third-party package or copied runtime code):
- https://github.com/farhad-arjmand/forecast-calibration
- https://github.com/m-sanchez/calibrated
- https://journals.ametsoc.org/doi/abs/10.1175/1520-0450%281973%29012%3C0595%3AANVPOT%3E2.0.CO%3B2
