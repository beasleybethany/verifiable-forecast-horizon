import { MarketFavoriteResults } from "./MarketFavoriteResults";
import type { summarizePaper } from "@/lib/desk/paper-summary";
import { ResultReadout } from "./ResultReadout";

export function PaperResultsPreview({summary,status}:{summary:ReturnType<typeof summarizePaper> | undefined;status:"pending"|"error"|"success"}) {

  return <section className="desk-card decision-results" aria-label="Paper results overview">
    <div className="decision-results-title">
      <div><h2>Paper results</h2><p>All assets · Simulated money. Scored against official Kalshi outcomes.</p></div>
      <a href="/desk/track-record" className="decision-result-link">Full Results</a>
    </div>
    <div className="decision-results-grid">
      <section aria-label="Horizon model results">
        <h3>Horizon model</h3>
        <p className="decision-muted">Entries that passed Horizon’s checks.</p>
        {status === "success" && summary ? <>
          <ResultReadout settled={summary.trades} waiting={summary.pendingPaper} skipped={summary.paperSkipped} net={summary.trades ? summary.paper : null} />
          {summary.paperMissed > 0 && <p className="decision-muted">{summary.paperMissed} missed automatic checks not counted as skips.</p>}
        </> : <p role={status === "error" ? "alert" : "status"}>{status === "error" ? "Model results unavailable." : "Loading model results…"}</p>}
      </section>
      <MarketFavoriteResults compact />
    </div>
  </section>;
}
