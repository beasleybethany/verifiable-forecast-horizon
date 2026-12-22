# Owner-only interactive Telegram commands (draft, not registered)

Optional extension after core #278 phone transport isolated staging. Horizon uses TanStack Start, not Next.js. Never deploy illustrative Next.js code or a fail-open optional secret. The endpoint is disabled if TELEGRAM_COMMANDS_ENABLED isn't explicitly on or the configured webhook secret is missing or malformed. It compares the Telegram secret header with constant-time comparison, bounds request size, requires exact configured private chat AND sender IDs, and handles only fixed commands. Results are read-only saved records; incoming text is not quoted or executed. No order, payment, risk, key, or account actions exposed. /quiet is read-only; dynamic mute writes would require a separately approved persisted preference design.

- /status: actual delivery setup, last accepted delivery and mode.
- /signal [BTC|ETH|SOL|XRP|DOGE]: latest recorded checkpoint, timestamp and engine gate; not a fresh executable quote.
- /misses: last four closed windows, separate recorded misses and absent expected slots.
- /results: latest up to 500 model paper checks with recorded net and fees where present; no fabricated confidence interval.
- /quiet: actual server setting and current Central time, no mutation.
- /test: explicit audible request, actual device sound requires owner verification.
- /start and /help: command list.

Every reply reserves a durable event keyed by Telegram update ID; ordinary replies are silent. No repeated reply after an ambiguous transport outcome. Explicit /test requests sound. Existing browser test retains minute-scoped key. No incoming commands activated yet.

## Staging and release
The #278 schema is proposed and not applied. Include command kind in the verified initial additive schema while still unstaged. If #278 has already been applied without that kind, do not modify the existing table: hold this PR and plan a separate additive command receipt table. Verify backup/isolated staging/rollback and tests for dedup, RLS, absent/wrong secret, non-owner/group, duplicate update, malformed/bounded payload, invalid asset, query unavailable. Do not copy live bot token into previews. After actual production deployment and separately approved webhook setup, generate a strong random secret securely and save production-only sensitive TELEGRAM_WEBHOOK_SECRET; explicitly opt in with TELEGRAM_COMMANDS_ENABLED=on. Register using official setWebhook API with exact production HTTPS route and secret_token, no raw token printing; use only the dedicated Horizon bot. Verify getWebhookInfo without exposing credential and test /status and /test with owner. Do not activate during the precision trial or claim sound from test build. Rollback turn off commands, unregister only dedicated webhook if required and authorized, revert app, retain ledger and historical records.
