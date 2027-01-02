# Horizon Observatory — January 2, 2027 engineering evidence register

**As-of 08:29 UTC / 02:29 CST. Status: Operational with limitations.** This is an interim register, not a final release attestation. Research-only/paper-only; production execution disabled. Do not interpret modeled direction, market favorite or historical directional accuracy as profitability.

## Scope and baseline

- Canonical production: https://horizon-observatory.onrender.com/; repository: https://github.com/beasleybethany/verifiable-forecast-horizon; Render Free single service, `main`, auto-deploy after checks pass. No paid upgrade, additional scheduler, additional live polling or schema mutation in this cycle.
- Last independently verified LIVE SHA e08fd209c9586f6e58f3043a0181b50998aee428, deploy dep-dcsarr0m7kps73bm2l20, 07:58:18Z. Latest main 5ccbacf0ff53963f620d61ddc92158753c5efbe1 (not yet deployed at this snapshot). Legacy Vercel Deployments status failed; GitHub CI/Verify separate.
- LIVE 14/14 HTTP200 and no-store; all canonical URLs exact Render, nine public sitemap URLs, five personal/owner shells noindex,nofollow, /robots.txt HTTP200. Invalid route `/not-a-page` and invalid desk section HTTP404. Desktop Chromium 1363×936 all 14 + 404 rendered, no document horizontal overflow. New user evaluation Home Bitcoin→Gold (market data only)→Bitcoin; WAIT/NO SIGNAL with unavailable fresh quote, stale ask hidden. This is not full interaction coverage.
- Warm health measured same-process curl reused 198.895ms and 207.681ms; fresh external connection 1.633804s (TLS 1.370581s). Warm target <500ms passes for reuse, not fresh TLS. Hashed CSS/JS Cache-Control: public,max-age=31536000,immutable. No artificial keepalive.

## Findings and repairs

| ID | Severity | Evidence and correction | Status |
|---|---|---|---|
| 362 | Medium | Generic ARIA role/name invalid; seven named groups now correct, countdown timer announces off; 969 unit tests. | LIVE prior validation |
| 363 | Medium | Missing sitemap/robots pointer, owner noindex/canonical; 9-indexable URLs, 5 non-indexable. CI 53268620248 / Verify 53268620243 / Layout 53268620229. | LIVE |
| 364 | Medium | Three localhost smoke scripts falsely claimed TLS verification; now null (not applicable) and explicit same-origin HTTPS requirement for LIVE. CI 53270117227 / Verify 53270117247 / Layout 53270117192; 972 unit + 3 transport tests. | MERGED, pending LIVE combined release |
| 365 | High latent | `src/lib/desk/settle.server.ts`: ignored Supabase returned insert/upsert/history/post errors after settlement RPC. Durable sanitized worker failure and no replay; not atomic, no historical corruption observed. Failing-first 7 fail/31 pass; 96/96 focus after. CI 53270666242 / Verify 53270666258 / Layout 53270666275; 980/980. | MERGED, pending LIVE |
| 366 | Medium | Production webpage revision meta unavailable; `vite.independent.config.ts` lacked strict clean checkout helper. Actual LOCAL built SSR exact SHA, CI checkout metadata exact. CI 53271054243 / Verify 53271054262 / Layout 53271054269 / Independent build 53271054254; 980/980. | MERGED, pending LIVE |
| 367 | Medium | Measured standalone Home/Alerts/Methodology/404 control heights 17–36px. Eight controls changed to 44px minimum with focus; source regression + actual 14 viewport-path cases including 404. Initial TS2532 fixed, fresh exact CI 53271453908 / Verify 53271453859 / Layout 53271453917; 987/987. | MERGED, pending LIVE |
| 368 | Medium | PENDING displayed “Not finalized” or “Awaiting official result” despite finalized contracts withheld by research integrity. Clarified recorded outcome/withheld grade; existing tie band unchanged. Failing-first 3/78 failed then 78/78 pass. CI 53271809125 / Verify 53271809258 / Layout 53271809152, 989/989, 137 files, lint 0 errors/16 pre-existing warnings, actual checkout SHA match, 401 worker, 3 transport +10 five-route +14 targeted +28 shells +10 automated axe cases. | MERGED, pending LIVE |
| 369 | Low/UX | Generic Lovable favicon, absent manifest icons/Apple touch, old social art. Original vector + correctly sized PNG180/192/512, multi-res ICO, homepage-only truthful 1200×630 PNG66,229 bytes. 3 failing-first then 3 pass. | DRAFT, not deployed |

PRs https://github.com/beasleybethany/verifiable-forecast-horizon/pulls (each exact PR number above); CI run URLs are `https://github.com/beasleybethany/verifiable-forecast-horizon/actions/runs/<run_id>`; exact current merged SHA must be verified before claims of production.

## LIVE read-only integrity snapshot (08:05–08:07 UTC)

- 21,174 records; zero duplicate `(ticker,minute,kind)` groups; 3,213 missed rows, zero containing probabilities. RLS enabled 22/22 tables and zero public write grants; models=0, validation_runs=0. No production data written by audit.
- 4,155 distinct settled ticker/asset/rules/result cohorts match exact `oracle_audit` and `kalshi_windows`; 0 mismatch or missing evidence. Per-asset BTC827, ETH825, SOL827, XRP852, DOGE824.
- Pending total 551, expired >15m 522 rows/105 tickers; all 105 have recorded settlement_tie diagnostics. 358 rows have official YES/NO and captured provenance matched, all unequal within pre-existing 1e-4 relative near-strike band. Remaining 164 lack retained window but documented tie check. These are intentionally **ungraded** research records, not fabricated outcomes or confirmed official non-finalization. Keep historical records and quarantine. No manual settlement backfill.
- Six-hour fresh two-venue quorum BTC87/116, ETH50/116, SOL56/116, XRP35/115, DOGE4/112. DOGE median provider request latency Coinbase10ms/Kraken112ms/Bitstamp127ms, while trade age 19,364/18,467/19,643ms. Real stale event times rather than latency; preserve four-second gate.
- Rolling hour checkpoint31/35, favorite capture4/4, favorite settle10/11, history3/3, phone alert59/59, paper settlement9/11, spot50/59; Kalshi HTTP429 continued (08:06Z deferred), not a confirmed application regression. Actual phone sound/locked screen unverified. No model validated; only five independently recorded estimates; 21 catalog / 17 previously rule-verified active /4 unavailable. Do not force forecasts on unsupported series.

## Security and access

LIVE normal TLS, HSTS, X-Frame DENY, nosniff, no-referrer and permissions-policy headers, HTTP401 unauthenticated worker, invalid origin no ACAO. RLS as above. Private workspace noindex is not authorization. #357 owner callback open, old exact CI succeeded but latest base stale and exact full callback allowlist unverified; no email quota consumed, no fresh owner sign-in authorized flow. Prior canonical root configured and specific old session revoked, not proof of current owner access. Source CSP broad script-src unsafe-inline/unsafe-eval needs controlled testing, not an established exploit. Public repo tracked `.env` filename, contents not accessed here; no secret exposure claim or credential rotation. Demo/live order paths hard-disabled; #322 remains draft/unmerged. #352/#356/#360 remain research drafts; no promotion or order placement.

## Route register

All public/signed-out shells got HTTP200 and desktop rendered; all automated 14-shell CI checks at 390×844 and 375×667 passed. Functionality is scoped below; no claim of complete controls, real Safari, screen reader, field Web Vitals or signed-in tests.

| Route | Verified scope | Remaining |
|---|---|---|
| Home `/` | WAIT/stale odds suppressed; asset switching BTC→Gold→BTC | five-second first-use timed human test, real Safari |
| Markets `/desk/markets` | 21 catalog cards, existing four group selectors in built CI | independent model coverage and fresh source evidence for all 21 |
| Prediction `/desk/prediction-engine` | built mobile, current outcome card | model validation and feed coverage |
| Minute Intelligence `/desk/minute-intelligence` | shell, CI; pending wording candidate | full interaction, all recorded cards |
| Track Record `/desk/track-record` | shell, score/fees separation, pending wording candidate | full export/filters/long history cross-browser |
| Research `/desk/research-laboratory` | shell, research-only evidence displays | no model promotion; prospective unseen validation |
| Practice `/desk/paper-trading-ev` | shell, target 44px existing checks | real user practice controls only, no live order |
| Evidence `/desk/evidence-archive` | shell, independent SQL lineage audit | filter/export interactions; preserve receipts |
| System Health `/desk/system-health` | existing show/hide checks, worker/health read | fresh upstream reliability |
| Assistant `/desk/ai-research-assistant` | signed-out shell and auth requirement | owner signed-in functionality, drafting and accuracy |
| Alerts `/desk/alerts-notifications` | signed-out controls, layout | actual phone sound/lock-screen delivery |
| Methodology `/methodology` | shell and targeted links | full keyboard/manual contrast |
| Settings `/desk/settings` | signed-out controls and appearance dimensions | safe local interactions and persistence not tested in live |
| Owner `/desk/owner-administration` | signed-out field labels, 401 worker, noindex | exact callback, fresh login, owner-only controls |

## Coverage checkpoints

Passed: CI unit/integration/type/lint/build/regressions on #368; current production basic URL/status+SEO+TLS+SQL invariants; desktop shell and scoped interactions. Partial: all mobile controls, accessibility (automated only), frontend performance (warm health only, not LCP/INP/CLS or real-user data), full source/secret audit, current API/data freshness, Telegram, all 21 market eligibility and model evidence. Blocked: owner auth exact callback and fresh login, iPhone Safari/real device not attached, unvalidated model/feed promotion, legacy Vercel checks removal, exact DOGE lineage #356 reviewed cutover; no approval inferred. Not applicable: order execution in research-only production, artificial keepalive/paid service. All other requested tasks continue; no finished claim.

## Release verification addendum — 08:39 UTC / 02:39 CST

- Exact cumulative main `5ccbacf0ff53963f620d61ddc92158753c5efbe1`, push CI `53272183800` and Verify `53272183853` both success. Legacy Vercel Deployments failed independently; Render still checksPass, no settings change. Predeployment 08:33:00 checkpoint succeeded, :33:12 fallback hit provider HTTP429; latest safe window used. Triggered latest main once at 08:33:36Z, Render deploy `dep-dcsbco4s728c73f657rg` LIVE 08:34:30.277697Z. No cache clear, no new services or schedules.
- Website itself independently attested the exact SHA in `forecast-build-revision` on all 14 pages (HTTP200, no-store). Five intended noindex pages remain. /api/health HTTP200 {status:ok}, unauthenticated worker HTTP401; TLS verified. Fresh HTTP route times 1.960640–3.680126s, not browser LCP; no claim warm performance from fresh timings. Before deployment intermittent /health 503 recovered on separate read (1.305048s fresh, .241842s reused); no confirmed release-caused failure.
- Manual same-release workflow `https://github.com/beasleybethany/verifiable-forecast-horizon/actions/runs/53273057438`, job `164977999108`, checked out exact 5ccbacf. 10/10 LIVE Chrome emulated phone route cases HTTP200, transport HTTPS, TLS verification true, zero horizontal overflow/undersized measured controls/console/net/uncaught exceptions; 390×844 and 375×667. Four market group interactions and health diagnostics show/hide verified at both. Rendered mobile duration 1.698–2.462s. Actual phone and Safari remain unverified.
- Database 08:38:24Z records 21,215, duplicate groups=0, missed with non-null p=0, models=0, validation_runs=0. 08:35 paper_settle and 08:36 two checkpoint attempts blocked by vendor 429 (same as pre-deploy); spot_ingest 08:35–08:38 succeeded, 08:39:00–01.850 checkpoint recovered and succeeded. No evidence change to 4s gate, no backfill or rollback. Continuing health/worker monitoring; not claiming forecast accuracy or sustained every-window coverage.
- #364–#368 now LIVE; #369 actual seven-gate CI 53272262789/Verify53272262803/layout53272262834 passed 992/992 138 files, lint 0/16, actual checkout identity, 401, 10+14+28+axe10. Still draft at this timestamp; don't claim PWA installed on device.
- #370 research-only retrospective earliest-policy evidence: 452 distinct recorded windows per core asset in 2026-12-28 13Z→Jan2 08Z. First strict eligible BTC450 ETH383 SOL394 XRP338 DOGE61; by minute3 BTC325, ETH180, SOL201, XRP124, DOGE8. Matched early-vs-minute12 Brier error BTC n305 .198695/.077869, ETH n173 .151424/.061505, SOL n161 .158004/.061737, XRP n93 .183283/.069687, DOGE n1 exploratory. Later estimates generally had lower probability error within matched subset; not a prospective holdout or all-window result. Both bids/quote timestamp not retained in raw checkpoints; normalized asks proxy is not exact market midpoint or executable EV. See https://github.com/beasleybethany/verifiable-forecast-horizon/pull/370 for read-only SQL/JSON and hashes. Strictly research-only, never promote.
- #371 224-case browser matrix draft created; CI run 53272963010 failed all three engines **before browser execution** on loopback isolation check (exit2); not 224 failed website pages. Investigate actual namespace evidence and correct fail-closed verification; no production fallback or change to existing gates. No real Safari/Edge or full WCAG certification.
- #372 draft owner mode status: existing console had Demo selected and apparent order form even though both execution constants false. Local patch removes submit form and client call, verified owner sees research/paper active, Demo locked, Live locked, no mode switch. 34/34 focused, tsc exit0, CI-style lint zero errors and 2 existing warnings, all7 pending. No server order logic or auth changes, #322 remains draft isolated, old offline fixture CI 9/9 only. #357 still open, exact callback and fresh sign-in unverified.

## Closing status for this cycle

**Completed & verified:** #362/#363 and cumulative #364–#368 live; exact 989 tests, 14 route build SHA attestations, 10 live phone-size checks, no duplicate or invented missed predictions. #370 retrospective audit recorded.

**Unresolved & why:** upstream stale trades and Kalshi HTTP429; unvalidated independent models and unsupported noncore series; actual owner sign-in, real-device/Safari and exhaustive interaction/accessible manual audit; #369 branding and #372 inert statuses staged; #371 diagnostic isolation failure. No promise of accurate UP/DOWN on every interval absent evidence.

**Approval/action:** Exact owner callback allowlist and fresh owner-initiated sign-in, any demo/live activation or execution-capable merges, protected credentials/permissions, fee/risk/schema/model/feed promotion remain locked. No new approval is necessary for ordinary seven-gate repairs.

**Next:** verify next scheduled checkpoints, release #369 after evidence gate and unchanged base, sync #372 safely, diagnose #371 matrix, continue prospective research and remaining accessibility/performance/security lanes. This register is an interim audited record and not a claim of perfection.

**Live:** https://horizon-observatory.onrender.com/

## 08:57 UTC second live release addendum

- #369 and #372 merged after exact-head gates. #372 CI53273786146 / Verify53273786153 / layout53273786163: 997/997, 138 files, lint 0/16, DB/auth401, actual CI checkout revision, 10+14+28+axe10. Final main a99f2bac031dc0a2995516363e73f06eb9dfb872 push CI53274241280 Verify53274241248 passed, Vercel legacy failure remained. Triggered latest once after two 08:51 checkpoint jobs succeeded; Render dep-dcsbl8u8bjmc7386nr50 LIVE08:52:31.932719Z. No setting change. 14/14 all exact SHA, no-store, icon link; homepage only OG image, manifest HTTP200. PNG dimensions and bytes: 180x180 11039, 192x192 14528, 512x512 25205, OG 1200x630 66229; all HTTP200 image/png. Health200, unauth worker401. Manual workflow53274850023 job164983789530 10/10 LIVE all HTTP200 TLS true no console/network/uncaught exceptions. 08:54 two checkpoint jobs, 08:56 paper checkpoint, 08:57 precise checkpoint, spot and 08:55 settlement all successful. SQL08:55:16 records21245 duplicates0 missednonnull0 models/validation0. No owner authentication confirmed; inert mode status tested via mocked verified owner, no order activation.
- #371 isolation correction executed 224/224 cases (Chromium140, Firefox42, WebKit42); corrected loopback trusted HTTPS fixture applied styles in all 42 WebKit cases, certificate checks on TLS1.3. All 224 styled, no overflow/undersized standalone controls/automated axe violations; sampled safe interactions pass. Actionable unknown console errors (CSP signal during axe phase and WebKit navigation) still under investigation; WebKit Home1440 pageerrors co-occurred with canceled same-origin requests, cause unverified. Extended harness remains draft and no all-clear. Exact new diagnostic head cf1e9555, run 53274751461 failure; no weakened existing release gates.
- #374 local typography privacy patch exact 12 original WOFF2 assets and official OFL licenses, no external font CSS request, verified local 12 exact immutable hashed assets/10 focused checks; initial CI failure sole IBM license 93 CRLF bytes normalized by connector despite exact source, restored original 4456 bytes via base64 blob without weakening SHA test. Updated draft head3284b163d981a43ed537067f509aa58b88393317 awaiting full CI/browser.
- #375 fallback receipt diagnostics draft head3806badb7b6c733a8a6a17c437ee004f63105aaa. 191 late attempts audited:72 confirmed skips;87 retrospective complete and prior timely but no skip (2 429);10 earlier receipts incomplete,22 current incomplete; exact historical lookup response unknown. New bounded reason/returned/validated/time/errorCode preserves all current skip and timing conditions, no extra polls. Local 61/61 plus TSC/lint0; full gates pending. Query output and SQL in draft source.
