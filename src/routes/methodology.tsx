import { createFileRoute, Link } from "@tanstack/react-router";
import { DeskNavigation } from "@/components/desk/DeskNavigation";

export const Route = createFileRoute("/methodology")({
  head: () => ({
    meta: [
      { title: "Methodology & Risk Controls — Horizon Observatory" },
      { name: "description", content: "How the read-only Kalshi research desk handles market data, forecast gates, fees, validation, and uncertainty." },
      { property: "og:title", content: "Methodology & Risk Controls — Horizon Observatory" },
      { property: "og:description", content: "A plain-language explanation of data inputs, forecast controls, costs, validation, and limitations." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MethodologyPage,
});

function MethodologyPage() {
  return (
    <div className="horizon-workspace"><DeskNavigation active="methodology" />
    <main id="workspace-main" className="horizon-desk workspace-content mx-auto w-full max-w-4xl space-y-4">
      <header className="space-y-3 border-b border-border pb-6">
        <Link to="/" className="text-sm text-muted-foreground hover:text-foreground">← Back to research desk</Link>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Research notes · Versioned methodology</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Methodology & risk controls</h1>
        <p className="max-w-3xl text-base leading-7 text-muted-foreground">
          This desk is a read-only research tool for short-horizon Kalshi markets. It compares market-implied prices with a model estimate and displays a signal only when the current data and configured controls permit it.
        </p>
        <p className="text-xs text-muted-foreground">PAPER / RESEARCH ONLY · Horizon submits no orders and moves no money.</p>
      </header>

      <nav aria-label="Methodology topics" className="grid grid-cols-1 gap-2 rounded-lg border border-border p-3 text-sm sm:grid-cols-2">
        <a className="min-h-11 py-3 underline" href="#data-inputs">Data inputs</a>
        <a className="min-h-11 py-3 underline" href="#forecast-gates">Forecast and signal checks</a>
        <a className="min-h-11 py-3 underline" href="#costs">Costs and net edge</a>
        <a className="min-h-11 py-3 underline" href="#validation">Validation and track record</a>
        <a className="min-h-11 py-3 underline" href="#limitations">Evidence and limitations</a>
      </nav>
      <section id="data-inputs" className="scroll-mt-4 space-y-3">
        <h2 className="text-xl font-semibold">1. Data inputs</h2>
        <p className="leading-7 text-muted-foreground">
          The dashboard combines Kalshi market and contract information with spot-market observations for supported crypto assets. Exchange observations are normalized into a composite view; the interface reports feed health and freshness so a displayed price is not mistaken for a guaranteed executable quote.
        </p>
        <p className="leading-7 text-muted-foreground">
          Commodity markets may have live Kalshi quotes without a connected underlying spot feed. In that case, the desk identifies the missing underlying feed rather than presenting an unsupported commodity forecast.
        </p>
      </section>

      <section id="forecast-gates" className="scroll-mt-4 space-y-3">
        <h2 className="text-xl font-semibold">2. Forecast and signal gates</h2>
        <p className="leading-7 text-muted-foreground">
          Forecasts are evaluated against the selected contract, the remaining time in its window, available market inputs, feed health, contract mapping, fee information, and model-validation state. A failed or unavailable prerequisite should result in a blocked, collecting-history, or no-signal state—not an actionable-looking edge.
        </p>
        <p className="leading-7 text-muted-foreground">
          A displayed model probability is an estimate, not a statement of certainty. Preview or manual-input modes are exploratory and should not be confused with a validated production forecast.
        </p>
        <p><strong>Example:</strong> If the last Bitcoin price is recent but the Kalshi quote for the exact contract is stale, Horizon can still show the exchange price. It does not turn the old quote into a forecast or log a simulated trade from it.</p>
      </section>

      <section id="costs" className="scroll-mt-4 space-y-3">
        <h2 className="text-xl font-semibold">3. Costs and net edge</h2>
        <p className="leading-7 text-muted-foreground">
          Gross model-versus-market difference is not the same as an expected return. Where contract fee inputs and side-specific pricing are available, the desk uses them to assess an estimated net edge. Missing or unverified fee inputs must not be treated as zero-cost execution.
        </p>
        <p className="leading-7 text-muted-foreground">
          Actual fills, slippage, queue position, liquidity, spread changes, and settlement rules can differ from displayed snapshots. This application does not place orders and does not estimate a guaranteed fill.
        </p>
      </section>

      <section id="validation" className="scroll-mt-4 space-y-3">
        <h2 className="text-xl font-semibold">4. Validation and track record</h2>
        <p className="leading-7 text-muted-foreground">
          Historical records should be interpreted only with their sample size, grading status, time period, and applicable model version. Paper results are not live trading results. A small sample, missing settlement, changed rules, or incomplete fee data can materially limit what a performance statistic means.
        </p>
        <p className="leading-7 text-muted-foreground">
          Results separates Horizon’s scored forecast checks, automatic model paper positions, and market-favorite simulations. Manual Practice stays in your browser and is not counted in those results. A correct direction does not prove a profitable entry.
        </p>
        <p className="leading-7 text-muted-foreground">
          A scheduled check is not a forecast. A recorded check can produce no estimate, or it can produce an estimate but no paper entry. A paper entry is scored only after a matching official outcome. If Horizon misses a check or has no record for it, it does not fill in a prediction after the fact.
        </p>
      </section>

      <p className="text-sm"><Link to="/desk/$section" params={{section:"track-record"}} className="underline">View Results and the market-favorite benchmark</Link> · <Link to="/desk/$section" params={{section:"research-laboratory"}} className="underline">Review model validation evidence</Link></p>

      <section id="limitations" className="scroll-mt-4 space-y-3">
        <h2 className="text-xl font-semibold">5. Auditability and limitations</h2>
        <p className="leading-7 text-muted-foreground">
          The desk exposes available feed status, contract details, forecast explanations, and audit records to support review. An audit hash can identify a particular rules artifact; it does not by itself prove that every input was complete, that a forecast was correct, or that a result is independently certified.
        </p>
        <p className="leading-7 text-muted-foreground">
          Data providers can be delayed or unavailable. Exchange prices are not Kalshi order-book prices. Contract terms and settlement sources govern outcomes. Always verify the live contract rules directly before relying on a market interpretation.
        </p>
      </section>

      <section className="space-y-3 rounded-lg border border-border p-5">
        <h2 className="text-lg font-semibold">Important notice</h2>
        <p className="text-sm leading-6 text-muted-foreground">
          This software is experimental research and educational tooling, not investment advice or a recommendation to buy or sell a contract. Forecasts can be wrong. You are responsible for independently checking contract rules, data freshness, costs, and applicable laws.
        </p>
        <Link to="/" className="inline-flex text-sm font-medium text-foreground underline underline-offset-4">Return to the live research desk</Link>
      </section>
    </main></div>
  );
}
