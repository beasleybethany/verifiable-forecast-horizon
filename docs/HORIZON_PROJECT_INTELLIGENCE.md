# Horizon Observatory: project intelligence and release history

Evidence checkpoint: 2026-12-31 17:10 UTC (11:10 CST). This is a dated engineering record, not a live status endpoint. Recheck the GitHub and Render records before release. Earlier snapshots remain historical; new independently verified evidence supersedes them.

## What the dashboard means

- **Forecast**: the current 15-minute contract, target and close time, a freshness-labeled quote and the reason for WAIT or NO SIGNAL. A research probability is not a measured win rate or a qualified entry.
- **Markets**: 21 individual listed crypto and commodity series. Five crypto assets have Horizon research models; the other 16 are market-data-only. A missing open contract is different from an unsupported model. Kalshi market-implied prices are not Horizon forecasts.
- **Results**: separate model and simulated market-favorite performance, scored against official Kalshi outcomes. Simulated net results include the existing conservative estimated costs. Correct direction does not establish profitability.
- **More**: detailed evidence, system health, research and settings. The site is research/paper-only. It never submits live or demo orders.

## Governance reference (Owner-provided Project Intelligence System v4)

The engineering team uses evidence before conclusions: official contract metadata/API and SQL, exact Git/CI logs, vendor documentation, dated reports, then hypotheses or scraped HTML. Identify LOCAL, CI and LIVE separately; label VERIFIED, UNVERIFIED, BLOCKED or FAILED. Missing evidence is NOT AVAILABLE, not a guess. Preserve superseded entries, timestamps, and exact commit/deploy IDs. Read-only advisor instructions are documentation, not a runtime service or permissions grant.

Maintain the existing single scheduler, free infrastructure, strict 4-second freshness cutoff, fail-closed WAIT/NO SIGNAL, no fabricated/backfilled MISSING forecasts, and inline OFFICIAL/PROXY/STALE/MISSING/SIMULATED/research-only provenance. Validate per-ticker official settlement and tie rules; neither a generic 60-second crypto average nor a generic commodity candle assumption is authoritative for every series. Preserve original fee/risk rules, credentials, permissions, and official data. No unapproved purchases, live/demo orders, destructive changes, experimental feed/model promotions or outbound messages. Offline PR #322 is not a production component.

## Release and quantitative evidence

Each scoped fix: verify base, unit tests with zero skips, DB integration + unauthorized worker 401, five routes at both 390×844 and 375×667 (TLS, zero overflow, >=44px controls, no unexpected console/network errors, freshness labels, WAIT suppression and visibility resync), TypeScript, lint without new warnings, production build, focused regressions. Exact-head CI/Verify and deployment SHA must be verified. Live HTTP/health, real mobile smoke, scheduled checkpoint and invariant checks must follow. A passing test timeout is not necessarily observed end-to-end latency. No test is disabled to obtain a pass.

Research: predefine hypothesis, metric and thresholds; chronological unseen per-asset × checkpoint splits, purge/embargo overlaps, retain untouched final holdout. Report eligible samples and independent contracts; Brier and skill, log loss, calibration ECE, missed/false-signal rates, post-fee simulated value versus baseline and Kalshi implied probabilities, block-bootstrap uncertainty (or sample insufficient), regime breakdown and multiple-comparison adjustment. Do not pool assets or time points as independent. Candidate improvements remain research-only until explicitly reviewed.

## Historical evidence and supersession (2026-12-31)

- Earlier 08:07Z static scrape implied a Horizon CI failure on 1b252a4; independent CI 52926182053 and Verify 52926182084 passed 868/868 tests. The red commit badge was legacy Vercel, not a failing Horizon test. A 0/3 pre-hydration scrape was not proof of a live outage. The 02:18 CST report recorded Render 38f7aa2 (dep-dcr0fvqvcj2c739sc1m0), before the owner's specifically authorized 1b252a4 deploy. That historical source supersedes the initial claim but is itself superseded for current deployment state.
- **#335 stage timing:** main 2a3658dac155106b7b28b28ba97afa65fe7ca5b4, Render dep-dcr7pcegekts7393l86g, live 16:03:39Z. CI/Verify 52995231806/52995231876; [live smoke](https://github.com/beasleybethany/verifiable-forecast-horizon/actions/runs/52996346274) 10/10. Worker captures 16:06 and 16:09 each five, zero missed.
- **#334 official exact-tie settlement:** main 3ac2fb4034ac6de9cf93e79147d2fc6e9442c9af, Render dep-dcr7vgp42hec73dej4m0, live 16:16:51Z. CI/Verify 52996936663/52996936656; [live smoke](https://github.com/beasleybethany/verifiable-forecast-horizon/actions/runs/52998085242) 10/10. 15 Dec28 delayed NO records settled independently at 16:15:02Z; older exact XRP ties await scheduled sweep. No manual official-data rewrite.
- **#330 DB-only health:** main 2e267fcfe3a20ada8edb595b65518a78c09100cd, Render dep-dcr85df40ujc73ejbjf0 live 16:29:19Z. CI/Verify 52998699682/52998699818 and [live smoke](https://github.com/beasleybethany/verifiable-forecast-horizon/actions/runs/53000314552) 10/10. HTTPS /api/health 200/no-store, reused connection 238–280ms observed, fresh TLS total 1.2–1.7s. No Render health-check setting change. The historical 350ms unit timeout is not a network latency measurement.
- **#328 21 series:** main d09c347d201460dc3764c8db35f38bca8f84a8ea, Render dep-dcr8dbvlk1mc738ikcr0 live 16:46:40Z; CI/Verify 53001599486/53001599604. [Live smoke](https://github.com/beasleybethany/verifiable-forecast-horizon/actions/runs/53002522019) 10/10; actual Markets SSR 21 cards, all expanded groups exercised, two checkpoints 5/5 zero missed. No model promotion.
- **#333 optional Kalshi read pacing:** main 5afabfc3e6f874783a49d156c7dae1bc97717022, Render dep-dcr8ivdg1s2s73ec3eig live 16:58:24Z. CI/Verify 53003232017/53003231998. LIVE 17:03/06/09 all five scheduled prediction rows, zero missed (2/5 feed-blocked each), database 0 duplicate (ticker, minute, kind), 0 missed with nonnull probabilities, 0 worker 429 mentions after deployment. **Live mobile certification incomplete**: [smoke run 53004335028](https://github.com/beasleybethany/verifiable-forecast-horizon/actions/runs/53004335028) two attempts logged nine passing routes/viewports, 375px System Health diagnostics open/close timeout. No other release should be certified on the basis of these failed attempts. Corrective draft #340 and readability draft #339 are pending exact gates.

## Memory records to maintain

PROJECT_STATE (exact Git/Render state), ARCHITECTURE (actual tables, routes, workers and provenance), INCIDENTS (symptoms, confirmed causes and corrections), DECISIONS (constraints and owner choices), RELEASE_HISTORY (gates, deploy and soak), RESEARCH_LEDGER (experiments and rejected models), BACKLOG (priority and acceptance criteria), SECURITY_REGISTER (redacted evidence), LESSONS (false positives and prevention).

## Uploaded reference artifacts

The owner supplied duplicate v4 core/reference documents and older dated snapshots. Their useful engineering principles and historical supersession are included above, without overwriting the running system. Optional local OpenAI/Gemini CLI is not installed or invoked: it requires credentials and billable provider API calls and is not part of Render. Older plugin ZIPs and the quarantined Demo ZIP are not installed or extracted into production. Do not upload private logs, secrets or credentials into this public repository. Existing installed plugins and offline PR #322 remain separate.
