# Trading status and research-only isolation

Horizon Observatory currently supports read-only market research and paper practice. Both demo and live exchange order execution are disabled by this research-only build, regardless of configuration. The private owner console displays three non-interactive status cards: Research and paper (active), Demo (locked), and Live (locked). A configured connection is not evidence of execution readiness or a working account. The console has no order-entry form or mode switch.

Paper practice uses pretend money, remains separate from official forecast results, and sends no exchange orders. Demo is distinct from local paper simulation. Any offline mock-fund observations must remain explicitly labeled simulated and do not demonstrate a live or demo account's performance.

Do not add, rotate, or share credentials or change trading permissions as part of this research setup. Never put private keys in browser code, a public repository, a screenshot, a chat message, or a support log. Existing credential boundaries and server-side execution locks remain in force.

Protection concepts such as stop loss, take profit, or trailing stops may be studied in paper-only fixtures. No real or demo protective execution is enabled or verified here. Do not rely on simulated protection as an exchange-native stop or as a guarantee of loss limitation.

Draft #322 remains offline research only and must not be merged or deployed as an execution service. This setup authorizes neither orders nor changes to fees, risk limits, credentials, venue access, or mode permissions.
