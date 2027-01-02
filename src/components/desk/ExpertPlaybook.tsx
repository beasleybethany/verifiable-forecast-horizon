// Source-linked education only. No market, account, model, or execution dependencies.
const sourceLinks = [
  ["Kalshi crypto settlement guide", "https://help.kalshi.com/en/articles/13823838-crypto-markets"],
  ["CF Benchmarks BRTI", "https://www.cfbenchmarks.com/data/indices/brti"],
  [
    "CF Benchmarks index methodology",
    "https://docs.cfbenchmarks.com/CME%20CF%20Real%20Time%20Indices%20Methodology.pdf",
  ],
  ["Kalshi 15-minute chart guide", "https://kalshi.com/pro/help/fifteen-minute-markets"],
  [
    "Kalshi order-book documentation",
    "https://docs.kalshi.com/getting_started/orderbook_responses",
  ],
  ["Kalshi fee schedule", "https://kalshi.com/fee-schedule"],
  ["Kalshi fee rounding", "https://docs.kalshi.com/getting_started/fee_rounding"],
  [
    "Coinbase funding mechanism",
    "https://help.coinbase.com/en/international-exchange/funding/what-is-the-funding-rate",
  ],
] as const;

const lessons = [
  {
    title: "1. What determines the outcome?",
    plain:
      "The last Bitcoin price is not necessarily the settlement price. For a BTC 15-minute contract, the official index average just before closing is compared with the contract’s locked target.",
    pro: "Kalshi’s KXBTC15M terms control each window. The standard rule compares the final 60 one-second BRTI observations, averaged and rounded to two decimal places as specified by the contract, with the corresponding opening target. YES includes an exact tie when the ticker’s verified rules specify ≥. CF Benchmarks aggregates eligible USD order-book data; BRTI publication frequency is distinct from Kalshi’s one-second settlement sampling. In archived Horizon rule evidence for KXBTC15M-27JAN020430-30, the final minute before 4:30 AM ET was compared with the minute before 4:15 AM ET, including equality, using the stated two-decimal settlement precision. Horizon exchange observations are PROXY, not the licensed index or proof of settlement.",
  },
  {
    title: "2. Why the final minute matters",
    plain:
      "One brief jump on one exchange may barely affect a full-minute average. A proxy can also differ from the official multi-exchange index.",
    pro: "For a purely hypothetical 60 equal-weight readings, 59 readings at $50,000 and one at $50,060 average $50,001, not $50,060. A lookback average before the final window is not the eventual official average. Missing, stale or differently sampled observations cannot reconstruct the official result.",
  },
  {
    title: "3. Chart context: 15 minutes, 1 hour, 1 day",
    plain:
      "A short chart shows the present window; wider views provide context about whether moves are common or unusually large. None proves which side wins.",
    pro: "A multi-timeframe reading distinguishes the locked threshold from the current price and the day's range. Candle open, high, low and close summarize an interval, not its exact tick sequence. Momentum and historical volatility depend on window, source and interval. Historical range is not a confidence bound or a future outcome. If matching series or fresh observations are absent, the context is NOT AVAILABLE.",
  },
  {
    title: "4. Contract odds and remaining time",
    plain:
      "A 60¢ example contract has a price-implied 60%, not a guaranteed or independently verified 60% chance of winning.",
    pro: "For a $1 binary payout, price divided by $1 represents price-implied probability before costs. A quote midpoint and executable bid or ask are different. Remaining time changes the uncertainty of the eventual average; price movement alone is not a probability model. An all-in break-even threshold includes fees and rounding, and is not a forecast.",
  },
  {
    title: "5. Depth, spread and resting quotes",
    plain:
      "The bid and ask are the displayed prices on opposite sides. A wide gap or small resting size can make hypothetical entry and exit costs very different.",
    pro: "Depth is displayed resting quantity at price levels, not a guarantee of execution or queue position. For a standard complementary YES/NO order book, the implied YES ask is $1 minus the best NO bid; the analogous NO ask comes from the YES bid. A resting limit can be executed as price information changes (adverse selection), and displayed depth can disappear. A crossing limit consumes liquidity rather than adding it and can incur taker fees. Unavailable depth is not zero liquidity.",
  },
  {
    title: "6. Perpetual futures context",
    plain:
      "Perpetual futures are a separate market. Their activity can provide context about pressure and uncertainty, but cannot determine the BTC contract result.",
    pro: "Aggressive buy/sell flow over five minutes describes executed trades by taker side; funding transfers keep perpetual prices near their underlying index. Their signals vary by venue and observation period. One-hour momentum and typical 15-minute movement relative to target distance are context, not settlement inputs. Live perpetual flow and funding are NOT AVAILABLE in this educational guide; no new data source is assumed. No perpetual position or leverage is modeled.",
  },
  {
    title: "7. The cost of a result",
    plain:
      "A winning direction can still have weak economics when a contract is expensive. Losing can cost the entire purchase and entry fees.",
    pro: "A hypothetical binary long pays $1 per winning contract or $0 otherwise; standard examples assume no separate settlement fee. Before fees, one loss on a 90¢ contract costs nine 10¢ winning profits; at 95¢ it costs nineteen 5¢ profits. Fees, rounding and actual fills can change these ratios. A sample model threshold for a $1 payout is all-in entry cost divided by payout capacity.",
  },
  {
    title: "8. Holding versus hypothetical early exit",
    plain:
      "An early sale may have a second fee, a spread and an uncertain fill. Waiting leaves the full settlement risk unresolved.",
    pro: "A hypothetical held sample is graded only by its binary settlement. An early-sale illustration uses net proceeds after a second modeled fee minus entry cost. Price triggers, take-profit, stop-loss, and maximum slippage are execution concepts, not a promise of a fill or a protected loss. Gaps, cancelled liquidity, and adverse selection can defeat an exit illustration. Horizon does not configure or execute any of these controls.",
  },
] as const;

export function ExpertPlaybook() {
  return (
    <section
      id="expert-playbook"
      className="min-w-0 scroll-mt-4 space-y-3"
      aria-labelledby="expert-playbook-heading"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="expert-playbook-heading" className="text-xl font-semibold">
          6. Bitcoin 15-minute expert playbook
        </h2>
        <a
          href="#methodology-top"
          className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-muted-foreground underline underline-offset-2"
          aria-label="Back to methodology top from expert playbook"
        >
          ↑ Top
        </a>
      </div>
      <p className="text-sm text-muted-foreground">
        Educational reading guide, not a checklist for taking a position. No live signal, trade,
        risk recommendation or prediction is supplied.
      </p>
      <div className="grid min-w-0 gap-2">
        {lessons.map((lesson) => (
          <article key={lesson.title} className="min-w-0 rounded-lg border border-border p-3">
            <h3 className="font-semibold">{lesson.title}</h3>
            <p className="mt-2 text-sm">
              <strong>Plain-English translation:</strong> {lesson.plain}
            </p>
            <details className="mt-1 min-w-0">
              <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">
                Pro desk mechanics
              </summary>
              <p className="text-sm leading-6 text-muted-foreground">{lesson.pro}</p>
            </details>
          </article>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Primary references reviewed January 2, 2027. Official ticker rules, fee schedules and actual
        observation provenance control over educational examples.
      </p>
      <nav aria-label="Primary playbook references" className="grid gap-2 sm:grid-cols-2">
        {sourceLinks.map(([label, href]) => (
          <a
            key={href}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 min-w-11 items-center rounded border border-border px-3 py-2 text-sm underline underline-offset-2"
          >
            {label}
          </a>
        ))}
      </nav>
    </section>
  );
}
