import { hasFreshMarketQuote } from "@/lib/desk/forecast";
import { fmtCentralTimestamp, fmtUsd } from "@/lib/desk/format";
import type { MarketView } from "@/lib/desk/types";

const exchangeHome = "https://kalshi.com/";
const validAsk = (value: number | null): value is number =>
  value !== null && Number.isFinite(value) && value > 0 && value < 1;

/** Display-only handoff. Never attach account, stake, side selection, or order parameters to the URL. */
export function KalshiMarketReview({contract, now}: {contract: MarketView | null; now: number}) {
  const usable = contract && /^(?:KXBTC|KXETH|KXSOL|KXXRP|KXDOGE)15M$/.test(contract.series) &&
    contract.ticker.startsWith(contract.series+"-") && /^[A-Z0-9-]{8,90}$/.test(contract.ticker) &&
    Number.isFinite(contract.reference) && contract.reference! > 0 &&
    hasFreshMarketQuote(contract.fetchedAt,now) && contract.fetchedAt >= contract.windowStart &&
    validAsk(contract.yesAsk) && validAsk(contract.noAsk) && contract.yesAsk + contract.noAsk >= 1-1e-9;
  return <details className="forecast-summary-evidence">
    <summary className="decision-result-link cursor-pointer">Review this market on Kalshi</summary>
    <div className="decision-expanded text-sm">
      {usable && contract ? <>
        <p className="break-all">Contract: <strong>{contract.ticker}</strong></p>
        <dl className="forecast-summary-health">
          <div><dt>Closes (Central)</dt><dd>{fmtCentralTimestamp(contract.windowEnd)}</dd></div>
          <div><dt>Quote observed</dt><dd>{fmtCentralTimestamp(contract.fetchedAt)}</dd></div>
          <div><dt>One contract before fees</dt><dd>YES {fmtUsd(contract.yesAsk,4)} · NO {fmtUsd(contract.noAsk,4)}</dd></div>
        </dl>
        <p>Copy the ticker and search for it on Kalshi. Recheck the exact contract, current price, and total with fees there. This snapshot isn’t a fill or a recommendation.</p>
        <a href={exchangeHome} target="_blank" rel="noopener noreferrer" className="decision-result-link">Open Kalshi (new tab)</a>
      </> : <p>Waiting for a fresh two-sided quote on a verified contract. No price is carried forward for this handoff.</p>}
      <p className="text-muted-foreground">Horizon never pre-fills or submits orders. Any decision and submission are yours on Kalshi.</p>
    </div>
  </details>;
}
