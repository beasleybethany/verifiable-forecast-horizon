import type { AssetConfig } from "@/lib/desk/assets";
import { signalLabel, type ForecastResult } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";
import type { SpotView } from "@/hooks/useSpotFeeds";
import { fmtCents, fmtClock, fmtPct, fmtUsd, fmtTarget, windowPhase } from "@/lib/desk/format";
import { cn } from "@/lib/utils";
import { liveFeedSummary } from "@/lib/desk/live-display-diagnostics";

export function TelemetryGrid({ asset, spot, market, now }: { asset: AssetConfig; spot: SpotView | undefined; market: MarketView | undefined; now: number }) {
  const d = asset.decimals;
  const price = spot?.median ?? null;
  const phase = market ? windowPhase(market.windowStart, market.windowEnd, now) : null;
  const delta = price != null && market?.reference != null ? price - market.reference : null;
  const deltaPct = delta != null && market?.reference ? (delta / market.reference) * 100 : null;
  const feedDisagreement = spot?.spreadPct != null && spot.spreadPct >= 0.15;
  return (
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Telemetry">
      <div className="desk-card">
        <div className="desk-label">Composite price</div>
        <div className="desk-num mt-1 text-2xl font-semibold">{asset.kind === "commodity" ? "—" : fmtUsd(price, d)}</div>
        <div className="mt-1 text-xs text-muted-foreground">
          {asset.kind === "commodity"
            ? `No spot feed connected · settles on ${asset.settlementIndex}`
            : `Feed health: ${liveFeedSummary(spot)}`}
        </div>
        {feedDisagreement && <p role="alert" className="mt-2 text-xs text-wa">Feed disagreement exceeds 0.15%; forecasts and paper signals are blocked until sources converge.</p>}
      </div>
      <div className="desk-card">
        <div className="desk-label">Window countdown</div>
        <div className="desk-num mt-1 text-2xl font-semibold">{market ? fmtClock(market.windowEnd - now) : "--:--"}</div>
        <div className="mt-1">
          {phase ? (
            <span
              className={cn(
                "inline-block rounded border px-1.5 py-0.5 text-[11px]",
                phase.startsWith("Target") ? "border-wa/50 bg-wa-soft text-wa" : phase.startsWith("Settlement") ? "border-dn/50 bg-dn-soft text-dn" : "border-border text-muted-foreground",
              )}
            >
              {phase}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">Waiting for official window</span>
          )}
        </div>
      </div>
      <div className="desk-card">
        <div className="desk-label">Reference &amp; delta</div>
        <div className="desk-num mt-1 text-2xl font-semibold">{fmtTarget(market?.reference ?? null, d, market?.targetReference)}</div>
        <div className={cn("desk-num mt-1 text-xs", delta == null ? "text-muted-foreground" : delta >= 0 ? "text-up" : "text-dn")}>
          {delta == null ? "Distance unavailable" : `${delta >= 0 ? "+" : "−"}${fmtUsd(Math.abs(delta), d)} · ${fmtPct(deltaPct, 3, true)}`}
        </div>
      </div>
    </section>
  );
}

export function DecisionBanner({ f, market, preview, onPreview, sharedReason }: { f: ForecastResult; market: Pick<MarketView, "mappingVerified" | "yesDirection"> | undefined; preview: boolean; onPreview: (v: boolean) => void; sharedReason?: string }) {
  const pYes = f.pYes;
  const tone = f.signal === "ENTER YES" ? "text-up" : f.signal === "ENTER NO" ? "text-dn" : f.signal === "NO EDGE" ? "text-wa" : "text-foreground";
  const isUnvalidated = !f.modelValidated || f.gate === "validation";

  return (
    <div
      className={cn(
        "desk-card lg:col-span-2",
        f.secondsLeft > 330 && "border-l-4 border-l-wa",
        f.secondsLeft < 180 && f.secondsLeft > 0 && "opacity-60",
        isUnvalidated && "border-dashed border-wa/40"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="desk-label">Decision</div>
        <label className="flex min-h-11 min-w-11 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" className="accent-wa" checked={preview} onChange={(e) => onPreview(e.target.checked)} />
          Research Preview Mode
        </label>
      </div>
      <div className={cn("desk-num mt-2 text-3xl font-bold tracking-tight sm:text-4xl", tone)}>
        {preview ? "Preview only" : signalLabel(f.signal, market?.mappingVerified ? market.yesDirection : null)}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {sharedReason ?? f.reason}
      </p>
      {preview && sharedReason && sharedReason !== f.reason && <p className="mt-1 text-xs text-muted-foreground">Preview calculation (not a signal): {f.reason}</p>}
      <div className="desk-num mt-4 flex justify-between text-sm">
        <span className="text-up">P(YES) {pYes == null ? "—" : `${(pYes * 100).toFixed(1)}%`}</span>
        <span className="text-dn">P(NO) {pYes == null ? "—" : `${((1 - pYes) * 100).toFixed(1)}%`}</span>
      </div>
      <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-secondary" aria-hidden>
        {pYes != null && (
          <>
            <div className="h-full bg-up transition-all" style={{ width: `${pYes * 100}%` }} />
            <div className="h-full flex-1 bg-dn" />
          </>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
        <span className={cn("rounded border px-1.5 py-0.5", f.quality === "HIGH" ? "border-up/50 text-up" : f.quality === "MEDIUM" ? "border-wa/50 text-wa" : "border-border text-muted-foreground")}>
          Data quality {f.quality}
        </span>
        <span className="rounded border border-border px-1.5 py-0.5 text-muted-foreground">
          Model {f.modelVersion} · {f.modelValidated ? "validated" : "not validated"}
        </span>
        <span className="desk-num rounded border border-border px-1.5 py-0.5 text-muted-foreground">
          Baseline Φ(z) {f.pUpBaseline == null ? "—" : `${(f.pUpBaseline * 100).toFixed(1)}%`}
        </span>
        {preview && <span className="rounded border border-wa/50 px-1.5 py-0.5 text-wa">Preview: target-window gate off</span>}
      </div>
    </div>
  );
}

export function MarketSizingCard(props: {
  market: MarketView | undefined;
  f: ForecastResult;
  manual: string;
  onManual: (v: string) => void;
  bankroll: string;
  onBankroll: (v: string) => void;
}) {
  const { market, f, manual, onManual, bankroll, onBankroll } = props;
  const bank = Number(bankroll);
  const isManual = manual.trim() !== "";
  const price = Number(manual) / 100;
  const hypothetical = isManual && Number.isFinite(price) && price >= 0.01 && price <= 0.99 && f.yesCost === price && Number.isFinite(f.edgeYes) ? f.edgeYes : null;
  const cost = f.side === "YES" ? f.yesCost : f.side === "NO" ? f.noCost : null;
  // Quarter-Kelly, capped at 5% of bankroll — paper sizing only.
  const kelly = !isManual && f.signal.startsWith("ENTER") && f.netEdge != null && cost != null && cost < 1 ? Math.min(0.05, (0.25 * f.netEdge) / (1 - cost)) : 0;
  const contracts = cost && bank > 0 ? Math.floor((bank * kelly) / cost) : 0;
  return (
    <div className="desk-card">
      <div className="desk-label">Market &amp; sizing</div>
      <div className="desk-num mt-2 grid grid-cols-2 gap-2 text-sm">
        <div><div className="text-[11px] text-muted-foreground">YES ask</div><div className="text-up">{fmtCents(market?.yesAsk)}</div></div>
        <div><div className="text-[11px] text-muted-foreground">NO ask</div><div className="text-dn">{fmtCents(market?.noAsk)}</div></div>
      </div>
      <label className="mt-3 block text-[11px] text-muted-foreground">
        Manual YES price (cents)
        <input
          type="number" min={1} max={99} inputMode="numeric" placeholder="auto" value={manual}
          onChange={(e) => onManual(e.target.value)}
          className="desk-num mt-1 min-h-11 w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        />
      </label>
      <label className="mt-2 block text-[11px] text-muted-foreground">
        Bankroll ($)
        <input
          type="number" min={1} inputMode="decimal" value={bankroll}
          onChange={(e) => onBankroll(e.target.value)}
          className="desk-num mt-1 min-h-11 w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        />
      </label>
      {isManual ? <div className="mt-3 border-t border-border pt-2">
        <p className="text-[11px] text-muted-foreground">Hypothetical YES edge after costs · not a signal</p>
        <p className="desk-num text-lg font-semibold">{hypothetical === null ? "—" : fmtPct(hypothetical * 100, 1, true)}</p>
        <p className="text-xs text-muted-foreground">{hypothetical === null ? "Requires a valid manual price and current probability evidence. " : "Illustrative only using the displayed probability estimate; no practice entry is available while manual pricing is on. "}{!f.modelValidated && "Model not validated. " }Live entry checks remain separate.</p>
        {hypothetical !== null && <p className="text-xs text-muted-foreground">Estimated fee {fmtCents(f.yesFee)} · buffer {fmtCents(f.extraCost)}</p>}
        <button type="button" className="min-h-11 text-sm underline" onClick={() => onManual("")}>Return to current quote</button>
      </div> : <>
      <div className="mt-3 border-t border-border pt-2 text-[11px] text-muted-foreground">Estimated net edge after costs · current quote</div>
      <div className={cn("desk-num text-lg font-semibold", f.netEdge == null ? "" : f.netEdge >= 0.065 ? "text-up" : f.netEdge < 0 ? "text-dn" : "text-wa")}>
        {f.netEdge == null || !f.modelValidated || f.gate === "validation" ? "—" : `${fmtPct(f.netEdge * 100, 1, true)} ${f.side ?? ""}`}
      </div>
      {(f.netEdge == null || !f.modelValidated || f.gate === "validation") && (
        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
          Edge unavailable: {f.reason}
        </p>
      )}
      <div className="desk-num text-[11px] text-muted-foreground">
        fee {fmtCents(f.side === "NO" ? f.noFee : f.yesFee)} · buffer {fmtCents(f.extraCost)}
        {contracts > 0 && ` · paper size ${contracts} @ ${fmtCents(cost)}`}
      </div>
      </>}
    </div>
  );
}

export function IndicatorsCard({ asset, spot, market, pUp }: { asset: AssetConfig; spot: SpotView | undefined; market: MarketView | undefined; pUp: number | null }) {
  const d = asset.decimals;
  const trend = spot?.ema9 != null && spot?.ema21 != null ? (spot.ema9 >= spot.ema21 ? "up" : "down") : null;
  const buy = spot?.flow.buyQty;
  const sell = spot?.flow.sellQty;
  const total = (buy ?? 0) + (sell ?? 0);
  const tradeShare = buy != null && sell != null && Number.isFinite(total) && buy >= 0 && sell >= 0 && total > 0
    ? Math.round(buy / total * 100) : null;
  const mid = market?.yesBid != null && market?.yesAsk != null ? (market.yesBid + market.yesAsk) / 2 : null;
  return (
    <div className="desk-card">
      <div className="desk-label">Indicators &amp; microstructure</div>
      <ul className="desk-num mt-2 space-y-2 text-xs">
        <li className="flex justify-between gap-2"><span className="text-muted-foreground">EMA 9</span><span>{fmtUsd(spot?.ema9 ?? null, d)}</span></li>
        <li className="flex justify-between gap-2"><span className="text-muted-foreground">EMA 21</span><span>{fmtUsd(spot?.ema21 ?? null, d)}</span></li>
        <li className="flex justify-between gap-2">
          <span className="text-muted-foreground">Trend</span>
          <span className={trend === "up" ? "text-up" : trend === "down" ? "text-dn" : ""}>{trend === "up" ? "EMA9 ≥ EMA21" : trend === "down" ? "EMA9 < EMA21" : "—"}</span>
        </li>
        <li className="flex justify-between gap-2">
          <span className="text-muted-foreground">Known-side trade volume · 60s</span>
          <span className={tradeShare == null || tradeShare === 50 ? "" : tradeShare > 50 ? "text-up" : "text-dn"}>{tradeShare == null ? "—" : `Buy ${tradeShare}% · Sell ${100-tradeShare}%`}</span>
        </li>
        <li className="flex justify-between gap-2"><span className="text-muted-foreground">60s observation avg (not settlement)</span><span>{fmtUsd(spot?.settleAvg60 ?? null, d)}</span></li>
        <li className="flex justify-between gap-2"><span className="text-muted-foreground">Kalshi YES midpoint (not a model estimate)</span><span>{mid == null ? "—" : `${(mid * 100).toFixed(1)}%`}</span></li>
        <li className="flex justify-between gap-2"><span className="text-muted-foreground">Model P(UP)</span><span>{pUp == null || !Number.isFinite(pUp) || pUp < 0 || pUp > 1 ? "—" : `${(pUp * 100).toFixed(1)}%`}</span></li>
      </ul>
    </div>
  );
}
