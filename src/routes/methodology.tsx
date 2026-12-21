import { createFileRoute, Link } from "@tanstack/react-router";
import { DeskNavigation } from "@/components/desk/DeskNavigation";

export const Route = createFileRoute("/methodology")({
  head: () => ({
    meta: [
      { title: "Methodology & Risk Controls — Kalshi Edge Research Desk" },
      { name: "description", content: "How the read-only Kalshi research desk handles market data, forecast gates, fees, validation, and uncertainty." },
      { property: "og:title", content: "Methodology & Risk Controls — Kalshi Edge Research Desk" },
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
    <main className="horizon-desk workspace-content mx-auto w-full max-w-4xl space-y-4">
      <header className="space-y-3 border-b border-border pb-6">
        <Link to="/" className="text-sm text-muted-foreground hover:text-foreground">← Back to research desk</Link>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Research notes · Versioned methodology</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Methodology & risk controls</h1>
        <p className="max-w-3xl text-base leading-7 text-muted-foreground">
          This desk is a read-only research tool for short-horizon Kalshi markets. It compares market-implied prices with a model estimate and displays a signal only when the current data and configured controls permit it.
        </p>
        <p className="text-xs text-muted-foreground">PAPER / RESEARCH ONLY · No orders are submitted and no funds are accessed.</p>
      </header>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">1. Data inputs</h2>
        <p className="leading-7 text-muted-foreground">
          The dashboard combines Kalshi market and contract information with spot-market observations for supported crypto assets. Exchange observations are normalized into a composite view; the interface reports feed health and freshness so a displayed price is not mistaken for a guaranteed executable quote.
        </p>
        <p className="leading-7 text-muted-foreground">
          Commodity markets may have live Kalshi quotes without a connected underlying spot feed. In that case, the desk identifies the missing underlying feed rather than presenting an unsupported commodity forecast.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">2. Forecast and signal gates</h2>
        <p className="leading-7 text-muted-foreground">
          Forecasts are evaluated against the selected contract, the remaining time in its window, available market inputs, feed health, contract mapping, fee information, and model-validation state. A failed or unavailable prerequisite should result in a blocked, collecting-history, or no-signal state—not an actionable-looking edge.
        </p>
        <p className="leading-7 text-muted-foreground">
          A displayed model probability is an estimate, not a statement of certainty. Preview or manual-input modes are exploratory and should not be confused with a validated production forecast.
        </p>
        <p><strong>Example:</strong> If the last Bitcoin price is recent but the Kalshi quote for the exact contract is stale, Horizon can still show the exchange price. It does not turn the old quote into a forecast or log a simulated trade from it.</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">3. Costs and net edge</h2>
        <p className="leading-7 text-muted-foreground">
          Gross model-versus-market difference is not the same as an expected return. Where contract fee inputs and side-specific pricing are available, the desk uses them to assess an estimated net edge. Missing or unverified fee inputs must not be treated as zero-cost execution.
        </p>
        <p className="leading-7 text-muted-foreground">
          Actual fills, slippage, queue position, liquidity, spread changes, and settlement rules can differ from displayed snapshots. This application does not place orders and does not estimate a guaranteed fill.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">4. Validation and track record</h2>
        <p className="leading-7 text-muted-foreground">
          Historical records should be interpreted only with their sample size, grading status, time period, and applicable model version. Paper results are not live trading results. A small sample, missing settlement, changed rules, or incomplete fee data can materially limit what a performance statistic means.
        </p>
        <p className="leading-7 text-muted-foreground">
          No win-rate, profitability, calibration-improvement, or minimum-sample claim is made on this page. Use the dashboard's visible records and audit details to inspect what has actually been collected; do not infer a performance guarantee from a configured threshold.
        </p>
      </section>

      <section className="space-y-3">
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
