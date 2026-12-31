# Forecast Horizon — Current reliability checkpoint

Evidence recorded 2026-12-17, approximately 07:06 UTC.

## Preserved implementation

- Existing repair commit: `dab8116` (Debugged preview regressions). Its chart tooltip, exchange CSP, mobile menu, widget fallback and fee/slippage accounting repairs were reused, not reimplemented.
- `git merge-base --is-ancestor 3a22b408 HEAD` returned 0: the protected main merge remains in history.
- No application behavior, thresholds, credentials, migrations, access controls or execution settings changed during this continuation.

## Verification corrections

- `src/components/desk/DeskNavigation.test.tsx`: scope the click to mobile navigation rather than matching both desktop and mobile links; format the test to its lint rules.
- `src/test/server-security.test.ts`: compare complete websocket source tokens. The previous substring assertion incorrectly rejected the existing backend-scoped wildcard as if it were a global wildcard. The new exact list also rejects extra websocket destinations.
- Required dependency maintenance changes are confined to the package manifest and package-manager-generated lockfile; `bunfig.toml` is unchanged.

## TESTED

- `bun run test --maxWorkers=2`: 71 files, 449 tests passed, including the final dependency version. Final run began at 07:05:36 UTC.
- `bun run build`: exit 0; production output generated. Third-party module-directive warnings remain nonfatal.
- Platform typecheck: build-errors log reported `build OK` after the corrected test and dependency changes.
- `bunx eslint src/components/desk/DeskNavigation.test.tsx src/test/server-security.test.ts --ignore-pattern .oj-cache`: exit 0 after formatting. Repository-wide lint was not run.
- Python Playwright, Chromium: desktop 1280×1800 and mobile 390×844 with iPhone Safari user agent. Boot, populated chart, navigation, Minute Intelligence, NO SIGNAL, reload and menu closure passed with no uncaught page exceptions.
- Separate browser run intercepted `/_serverFn/` calls with controlled 503 responses. Both viewports kept navigation usable, showed candle failure/retry and NO SIGNAL, and produced no uncaught page exceptions. Expected failed-request console messages occurred; malformed test responses also produced query-data warnings. This is failure-path verification, not proof of provider recovery.
- Browser evidence resides under `/tmp/browser/forecast-continuation/` and `/tmp/browser/forecast-failed-api/`; these temporary checks do not constitute CI or real Safari testing.
- Disk check before heavy work: approximately 15 GiB free.

## BLOCKED / UNVERIFIED

- Lovable Cloud status tool reports paused. Database ingestion, stored candle freshness for all five assets, checkpoint writes, consecutive scheduled worker runs and actual settlement PnL cannot be verified until Cloud resumes. No resume, billing change or replacement was attempted.
- Preview chart data is not evidence that the paused database is healthy. Public provider reads can operate independently of stored research data.
- Live statistical validity, calibration and out-of-sample results were not verified. Existing gates and NO SIGNAL defaults remain unchanged; no model promoted.
- Signed Kalshi read success was not independently established by this continuation; a preview badge is not sufficient evidence.
- Real Safari, GitHub CI/PR review and Vercel checks were not run. No new PR or approved merge claimed.
- Publishing settings tool reports a private, custom named-person audience and published commit `25e3b873b56a0d741547cc9b8685b7f3bc226f91`, published at `2026-12-16T04:30:31.531439Z`. The repair commit is newer. No publish or audience change performed; published application behavior was not exercised.

## Next authorized verification

1. Once Cloud is active, read stored candle provenance/freshness and inspect several consecutive worker runs without invoking any order endpoint.
2. Verify finalized paper outcomes, recorded fees/slippage, settlement identity and research validation evidence; preserve missing-evidence NO SIGNAL.
3. Perform actual Safari and authenticated published-site checks, review CI and obtain separate release authorization before publishing. Preserve the private audience.

This checkpoint is tested preview recovery, not a declaration of healthy production. Live and demo broker execution remain disabled; no trades were submitted.

---

## Later verified checkpoint (2026-12-31)

The 2026-12-17 entry above is retained as historical evidence, not current status. See [Horizon project intelligence and release history](HORIZON_PROJECT_INTELLIGENCE.md) for the dated 2026-12-31 GitHub, Render, verification, and unresolved items. Reconfirm current live state before decisions.
