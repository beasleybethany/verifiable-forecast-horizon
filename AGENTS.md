<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Architecture rules
- Pending protection storage uses a local schema extension around the generated server client, with runtime availability checks preserved, so missing database schema fails safely without editing generated types.
- Probability/EV logic lives only in `src/lib/desk/forecast.ts` (pure, no I/O); browser view and server checkpoint recorder both call it so recorded predictions match what the desk shows.
- Kalshi calls go through `src/lib/kalshi.server.ts`, which signs with the account key (Ed25519 or RSA-PSS auto-detected) and falls back to public reads if the key is rejected; never return account data to the browser.
- Checkpoint records and settlements are written only server-side (service role) inside `getDeskState`; `records` stays public-read with no client writes so the log stays verifiable, while internal tables (`worker_runs`, `error_logs`, `validation_runs`, `research_reviews`) are service-role only.
- Live crypto spot comes from public exchange websockets in the browser (`useSpotFeeds`); commodities have no spot feed until a provider is connected.
- Research assistant calls Lovable AI Gateway only from `src/lib/assistant/llm.server.ts`; its snapshot uses public research tables only (never worker_runs/audit/error data), ≤8 messages, ≤400 tokens, per-IP rate limit, no order endpoints — the endpoint is public, so it must not leak internal state.
- Background worker runs every minute via the managed schedule "desk-minute-worker" → POST /api/public/worker (cron-auth); it must not depend on any browser being open.
- Schema changes are applied directly with the backend SQL tool and recorded as a note + SQL file in `ops/database/`; the managed migration tool replays the whole journal from the start and aborts on the already-applied `0004` change, so it cannot add new migrations.
