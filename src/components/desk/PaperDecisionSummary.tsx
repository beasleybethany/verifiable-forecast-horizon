import { DEFAULT_CONFIG, hasFreshMarketQuote, MIN_NET_EDGE, type ForecastResult } from "@/lib/desk/forecast";
import { fmtCentralTimestamp } from "@/lib/desk/format";
import type { MarketView } from "@/lib/desk/types";

type Props = {
  forecast: ForecastResult;
  market?: MarketView | undefined;
  now: number;
  live: boolean;
  blocker?: string | undefined;
};
const currency = new Intl.NumberFormat("en-US", { style:"currency", currency:"USD", maximumFractionDigits:4 });
const isAmount = (value:number|null):value is number => value !== null && Number.isFinite(value) && value >= 0;

export function projectPaperDecision({forecast,market,now,live,blocker}:Props) {
  const wait = (why:string) => ({why, entry:null});
  if (!live) return wait(blocker || "Current market evidence is unavailable or preview is on.");
  if (!market || (market.status !== "open" && market.status !== "active") ||
      !market.mappingVerified || (market.yesDirection !== "UP" && market.yesDirection !== "DOWN") ||
      !Number.isFinite(market.windowStart) || !Number.isFinite(market.windowEnd) ||
      market.windowEnd - market.windowStart !== 900_000 || now < market.windowStart || now >= market.windowEnd ||
      !isAmount(market.reference) || market.reference <= 0 || !hasFreshMarketQuote(market.fetchedAt, now)) {
    return wait("A fresh quote for a verified, open 15-minute contract is required.");
  }
  if (!forecast.modelValidated || forecast.gate !== null || !isAmount(forecast.netEdge) ||
      forecast.netEdge + Number.EPSILON < MIN_NET_EDGE || (forecast.side !== "YES" && forecast.side !== "NO") ||
      forecast.signal !== `ENTER ${forecast.side}`) return wait(blocker || forecast.reason || "The model did not qualify.");
  const remaining = (market.windowEnd - now) / 1_000;
  if (!forecast.inTargetWindow || remaining < DEFAULT_CONFIG.targetMinSec || remaining > DEFAULT_CONFIG.targetMaxSec) {
    return wait("Horizon only considers entries with 3:00–5:30 left.");
  }
  const ask = forecast.side === "YES" ? market.yesAsk : market.noAsk;
  const price = forecast.side === "YES" ? forecast.yesCost : forecast.noCost;
  const fee = forecast.side === "YES" ? forecast.yesFee : forecast.noFee;
  const slippage = forecast.extraCost;
  if (!isAmount(ask) || ask <= 0 || ask >= 1 || !isAmount(price) || Math.abs(ask-price) > 1e-9 ||
      !isAmount(fee) || !isAmount(slippage)) return wait("The modeled price or estimated costs do not match a usable live quote.");
  const allIn = ask + fee + slippage;
  if (allIn > 1 + Number.EPSILON) return wait("One simulated contract would exceed the $1 cap after estimated costs.");
  const side = forecast.side;
  const direction = side === "YES" ? market.yesDirection : market.yesDirection === "UP" ? "DOWN" : "UP";
  return {
    why: `Validated model; estimated edge after costs is ${(forecast.netEdge * 100).toFixed(1)} percentage points.`,
    entry: {side,direction,ask,fee,slippage,allIn,end:market.windowEnd},
  };
}

export function PaperDecisionSummary(props:Props) {
  const d = projectPaperDecision(props);
  return <section className="desk-card min-w-0 space-y-3" aria-label="Paper decision">
    <h3 className="desk-label">Horizon model · paper only</h3>
    <p className="text-xl font-semibold">{d.entry ? `${d.entry.direction === "UP" ? "Up" : "Down"} · simulate ${d.entry.side}` : "No simulated entry"}</p>
    <dl className="grid gap-2 text-sm sm:grid-cols-3">
      <div><dt className="font-medium">Why</dt><dd>{d.why}</dd></div>
      <div><dt className="font-medium">When</dt><dd>{d.entry ? `Decision window is open. Contract closes ${fmtCentralTimestamp(d.entry.end)}.` : "Only with 3:00–5:30 left and a qualifying signal."}</dd></div>
      <div><dt className="font-medium">How much</dt><dd>{d.entry ? `1 simulated contract · ${currency.format(d.entry.allIn)} all-in estimate.` : "No simulated stake."}</dd></div>
    </dl>
    {d.entry && <p className="text-xs text-muted-foreground">Observed ask {currency.format(d.entry.ask)} + estimated fee {currency.format(d.entry.fee)} + price movement allowance {currency.format(d.entry.slippage)}.</p>}
    <p className="text-xs text-muted-foreground">This card does not place or record a trade. See <a href="/desk/track-record" className="underline">Results</a> for recorded entries and official outcomes.</p>
  </section>;
}
