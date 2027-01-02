import { RecordGapCoverage } from "@/components/desk/RecordGapCoverage";
import { KalshiMarketReview } from "./KalshiMarketReview";
import { EXPANDED_SERIES } from "@/lib/desk/expanded-coverage";
import { CurrentDecision, currentContract } from "@/components/desk/CurrentDecision";
import { PaperResultsPreview } from "@/components/desk/PaperResultsPreview";
import { PreviewNotice } from "@/components/desk/PreviewNotice";
import { backendSnapshotLabel } from "@/lib/desk/connection-copy";
import { DeskNavigation } from "@/components/desk/DeskNavigation";
import { WORKSPACES, type Workspace } from "@/lib/desk/workspaces";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ASSETS, getAsset, type AssetId } from "@/lib/desk/assets";
import { DEFAULT_CONFIG, NO_GUARDS, forecast, hasFreshMarketQuote, type ForecastResult, type LiveInput } from "@/lib/desk/forecast";
import type { Candle, MarketView } from "@/lib/desk/types";
import { getCandles } from "@/lib/desk.functions";
import { hasFreshLookback } from "@/lib/desk/candle-integrity";
import { getPublicTrackRecords, getPublicHomePaperSummary, getPublicHomeCalibration, getPublicDiagnostics, getPublicSettlementEvidence } from "@/lib/desk-data.functions";
import { needsLiveMarketData, focusSelectedAsset } from "@/lib/desk/workspace-market-demand";
import { useBackendStream } from "@/hooks/useBackendStream";
import { useSpotFeeds, type SpotView } from "@/hooks/useSpotFeeds";
import { DeskHeader } from "@/components/desk/DeskHeader";
import { PaperHealth } from "@/components/desk/PaperHealth";
import { MarketFavoriteResults } from "@/components/desk/MarketFavoriteResults";
import { OfflineValidationReadout } from "@/components/desk/OfflineValidationReadout";
import { ValidationEvidencePanel } from "@/components/desk/ValidationEvidencePanel";
import { HistoricalCoveragePanel } from "@/components/desk/HistoricalCoveragePanel";
import { CoreAssetForecasts, ExpandedCryptoCoverage } from "@/components/desk/ExpandedCryptoCoverage";
import { CalibrationReadout } from "@/components/desk/LiveCalibrationPanel";
import { PracticeTrades } from "@/components/desk/PracticeTrades";
import { EducationCalculator } from "@/components/desk/EducationCalculator";
import { SimulatedCalibrationLog } from "@/components/desk/SimulatedCalibrationLog";
import { BtcSettlementProxy } from "@/components/desk/BtcSettlementProxy";
import { btcProxyLocalNow } from "@/lib/desk/btc-settlement-proxy";
import { OwnerResearchConsole } from "@/components/desk/OwnerResearchConsole";
import { CheckpointTimeline } from "@/components/desk/CheckpointTimeline";
import { SettlementEvidence } from "@/components/desk/SettlementEvidence";
import { DecisionBanner, IndicatorsCard, MarketSizingCard, TelemetryGrid } from "@/components/desk/Panels";
import { CandleChart } from "@/components/desk/CandleChart";
import { ContractsTable } from "@/components/desk/ContractsTable";
import { AssistantPanel } from "@/components/desk/AssistantPanel";
import { TrackRecord, TrackRecordAvailability } from "@/components/desk/TrackRecord";
import { FooterPanels } from "@/components/desk/FooterPanels";
import { useSignalNotifier } from "@/hooks/useSignalNotifier";
import { evaluateForecastPair } from "@/lib/desk/forecast-pair";
import { observedDeskFaults } from "@/lib/desk/desk-faults";
import { explainRecordedLiveReason, displayedQuoteAge, cooldownDetail } from "@/lib/desk/live-display-diagnostics";
import { projectPaperDecision } from "@/components/desk/PaperDecisionSummary";
import { estimateBlocker } from "@/lib/desk/observatory-display";
import { DataTimes, quoteLabel, type QuoteStatus } from "@/components/desk/DataStatus";
import { fmtCentralTimestamp } from "@/lib/desk/format";
import { DeliveryPreferences } from "@/components/desk/DeliveryPreferences";
import { ExperiencePanel } from "@/components/desk/ExperiencePanel";
import { DEFAULT_PREFERENCES, parsePreferences, researchSummary, type ExperiencePreferences } from "@/lib/desk/experience-preferences";

const CRYPTO = ASSETS.filter((a) => a.kind === "crypto");
const EMPTY_LIVE: LiveInput = { healthy: false, median: null, feedsLive: 0, spreadPct: null, bars: [] };

function toLive(spot: SpotView | undefined, closed: Candle[] | undefined, now: number): LiveInput {
  if (!spot) return EMPTY_LIVE;
  return { healthy: spot.healthy, median: spot.median, feedsLive: spot.feedsLive, spreadPct: spot.spreadPct,
    feedList: spot.sources.map((source) => ({ name: source.source, ageSec: source.live && source.latencyMs !== null ? (source.ageMs + source.latencyMs) / 1000 : Infinity, critical: source.source === "coinbase" || source.source === "kraken" })),
    bars: closed && hasFreshLookback(closed, now) ? closed : [] };
}

export function ResearchDesk({ section, resultAsset = null, onResultAsset, evidenceTicker = "", onEvidenceTicker }: {
  section: Exclude<Workspace, "methodology">;
  resultAsset?: string | null;
  onResultAsset?: (asset: string | null) => void;
  evidenceTicker?: string;
  onEvidenceTicker?: (ticker: string) => void;
}) {
  const printTime = useRef<HTMLTimeElement>(null);
  useEffect(() => {
    const stamp = () => {
      if (!printTime.current) return;
      const now = new Date();
      printTime.current.dateTime = now.toISOString();
      printTime.current.textContent = `${fmtCentralTimestamp(now.getTime())} · ${now.toISOString().slice(0, 19)} UTC`;
    };
    window.addEventListener("beforeprint", stamp);
    return () => window.removeEventListener("beforeprint", stamp);
  }, []);
  const [asset, setAsset] = useState<AssetId>("BTC");
  const [preferences, setPreferences] = useState<ExperiencePreferences>(DEFAULT_PREFERENCES);
  const sound = preferences.sound;
  const changePreferences = (next: ExperiencePreferences) => {
    setPreferences(next);
    try { localStorage.setItem("desk.experience.v1", JSON.stringify(next)); } catch { /* Session-only preferences when storage is unavailable. */ }
  };
  const [alerts, setAlerts] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">("default");
  const [preview, setPreview] = useState(false);
  const [expandedOpen,setExpandedOpen]=useState(false);
  const [manual, setManual] = useState("");
  const [bankroll, setBankroll] = useState("100");
  const [clearedAt, setClearedAt] = useState<number | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("desk.asset");
      if (saved && ASSETS.some((a) => a.id === saved)) setAsset(saved as AssetId);
      const c = Number(localStorage.getItem("desk.clearedAt"));
      if (c > 0) setClearedAt(c);
      const stored = localStorage.getItem("desk.experience.v1");
      setPreferences(stored ? parsePreferences(stored) : { ...DEFAULT_PREFERENCES, sound: localStorage.getItem("desk.sound") === "1" });
      setAlerts(localStorage.getItem("desk.alerts") === "1");
    } catch { /* Storage may be blocked; keep session-only defaults. */ }
    setNotificationPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  }, []);
  const chooseAsset = (a: AssetId) => { setAsset(a); setManual(""); try { localStorage.setItem("desk.asset", a); } catch { /* Session-only selection. */ } };

  const toggleNotifications = async () => {
    if (alerts) {
      setAlerts(false);
      try { localStorage.setItem("desk.alerts", "0"); } catch { /* Session only. */ }
      return;
    }
    if (typeof Notification === "undefined") {
      setNotificationPermission("unsupported");
      return;
    }
    let permission: NotificationPermission;
    try {
      permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    } catch {
      setNotificationPermission("unsupported");
      return;
    }
    setNotificationPermission(permission);
    const enabled = permission === "granted";
    setAlerts(enabled);
    try { localStorage.setItem("desk.alerts", enabled ? "1" : "0"); } catch { /* Session only. */ }
  };

  const liveEnabled = needsLiveMarketData(section, alerts, sound);
  const selectedOnly = focusSelectedAsset(section, alerts, sound);
  const stream = useBackendStream(liveEnabled, selectedOnly ? asset : undefined);
  const markets: MarketView[] = stream.state?.markets ?? [];

  const candleQs = useQueries({
    queries: CRYPTO.map((a) => ({
      enabled: liveEnabled && (!selectedOnly || a.id === asset),
      queryKey: ["candles", a.id],
      queryFn: () => getCandles({ data: { asset: a.id } }),
      refetchInterval: 30000,
      staleTime: 20000,
    })),
  });
  const candleData = candleQs.map((q) => q.data);
  const candlesByAsset = useMemo(() => {
    const out: Partial<Record<AssetId, Candle[]>> = {};
    CRYPTO.forEach((a, i) => { const d = candleData[i]; if (d?.candles.length) out[a.id] = d.candles; });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, candleData);

  const closedByAsset = useMemo(() => {
    const out: Partial<Record<AssetId, Candle[]>> = {};
    CRYPTO.forEach((a, i) => { const d = candleData[i]; if (d?.closed.length) out[a.id] = d.closed; });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, candleData);
  const { views: spots, feeds } = useSpotFeeds(candlesByAsset, liveEnabled);
  const guards = stream.state?.guards ?? {};
  const now = stream.now;
  const manualYes = (() => { const n = Number(manual); return manual !== "" && n >= 1 && n <= 99 ? n / 100 : null; })();

  const { forecasts, canonicalForecasts, liveInputs } = useMemo(() => {
    const forecasts: Partial<Record<AssetId, ForecastResult>> = {};
    const canonicalForecasts: Partial<Record<AssetId, ForecastResult>> = {};
    const liveInputs: Partial<Record<AssetId, LiveInput>> = {};
    for (const m of markets) {
      const live = toLive(spots[m.asset], closedByAsset[m.asset], now);
      liveInputs[m.asset] = live;
      const pair = evaluateForecastPair({
        market: m, live,
        guards: guards[m.asset] ?? NO_GUARDS, now,
      }, preview, m.asset === asset ? manualYes : null);
      forecasts[m.asset] = pair.display;
      canonicalForecasts[m.asset] = pair.canonical;
    }
    return { forecasts, canonicalForecasts, liveInputs };
  }, [markets, spots, closedByAsset, guards, now, preview, manualYes, asset]);

  const cfg = getAsset(asset);
  const market = markets.find((m) => m.asset === asset);
  const f = forecasts[asset] ?? forecast({ market: null, config: DEFAULT_CONFIG, live: EMPTY_LIVE, guards: NO_GUARDS, now });

  useSignalNotifier(markets, canonicalForecasts, alerts, sound, preferences.quiet, liveEnabled);

  const needsHistory = section === "track-record" || section === "paper-trading-ev";
  const records = useQuery({
    enabled: needsHistory,
    queryKey: ["records"],
    queryFn: () => getPublicTrackRecords(),
    refetchInterval: 60000,
    staleTime: 30000,
  });
  const homePaper = useQuery({
    enabled: section === "home",
    queryKey: ["home-paper-summary"],
    queryFn: () => getPublicHomePaperSummary(),
    refetchInterval: 60_000, staleTime: 30_000,
  });
  const homeCalibration = useQuery({
    enabled: section === "home" && expandedOpen,
    queryKey: ["home-calibration",asset],
    queryFn: () => getPublicHomeCalibration({data:{asset}}),
    refetchInterval: expandedOpen ? 60_000 : false, staleTime: 30_000,
  });
  const diagnostics = useQuery({
    enabled: section === "system-health",
    queryKey: ["diagnostics"],
    queryFn: () => getPublicDiagnostics(),
    refetchInterval: 30000,
  });

  const evidence = useQuery({
    enabled: section === "evidence-archive", queryKey: ["settlement-evidence"],
    queryFn: () => getPublicSettlementEvidence(), refetchInterval: 60_000, staleTime: 30_000,
  });

  const chartCandles = asset in candlesByAsset ? candlesByAsset[asset] ?? [] : [];
  const chartQuery = candleQs[CRYPTO.findIndex((item) => item.id === asset)];

  const title = WORKSPACES.find(item => item.id === section)!;
  const quoteFresh = market != null && hasFreshMarketQuote(market.fetchedAt, now);
  const canonical = canonicalForecasts[asset] ?? f;
  const quoteCooldown = (stream.state?.marketCooldownMs ?? 0) > 0;
  const cooldownNote = quoteCooldown ? cooldownDetail(stream.state?.serverNow, stream.state?.marketCooldownMs, now) : "";
  // Derive all presentation decisions from this same snapshot and clock.
  const quoteStatus: QuoteStatus = quoteCooldown ? "Cooling down" : stream.status === "connecting" ? "Connecting"
    : stream.status === "stale" ? "Stale" : !market ? "Unavailable" : !quoteFresh ? "Stale"
    : !market.mappingVerified || !["UP", "DOWN"].includes(market.yesDirection ?? "") ||
      !Number.isFinite(market.windowStart) || !Number.isFinite(market.windowEnd) ||
      market.windowEnd - market.windowStart !== 900_000 ? "Rules unverified"
    : market.windowEnd <= now || !["active", "open"].includes(market.status) ? "Contract closed"
    : market.windowStart > now ? "Unavailable" : "Fresh";
  const verifiedMarket = currentContract(market, now, quoteStatus) ? market : undefined;
  const current = Boolean(verifiedMarket && f.quality !== "LOW" && !preview && manualYes === null);
  const blocker = quoteCooldown ? ("Kalshi is limiting quote requests. " + cooldownNote + ". This is a quote retry, not a scheduled signal. New quotes are checked automatically.")
    : quoteStatus === "Contract closed" ? "This contract has closed. Waiting for the next verified window."
    : quoteStatus === "Rules unverified" ? "The contract’s YES and NO rules haven’t been verified."
    : quoteStatus === "Unavailable" ? "No current Kalshi contract quote is available for this asset."
    : estimateBlocker({ preview: false, stream: stream.status,
      hasMarket: market != null, mappingVerified: market?.mappingVerified === true, quoteFresh, current: Boolean(verifiedMarket && canonical.quality !== "LOW"), reason: explainRecordedLiveReason(canonical, spots[asset], liveInputs[asset]) });
  const canonicalCurrent = currentContract(market, now, quoteStatus) && canonical.quality !== "LOW";
  const projected = projectPaperDecision({forecast:canonical,market,now,live:canonicalCurrent,blocker});
  const sharedReason = cfg.kind === "commodity" ? "Market data only" : projected.why;
  const activeFaults = observedDeskFaults({now,cooldownNote,healthySnapshot:stream.status==="healthy",market,spot:spots[asset],forecast:canonical,guards:guards[asset],guardEvidenceAvailable:!!stream.state&&stream.status==="healthy"&&!stream.state.errors.includes("Safety guard data unavailable")&&!!guards[asset],marketOnly:cfg.kind==="commodity",...(liveInputs[asset] ? {live:liveInputs[asset]} : {})});
  const practicePauseReason = preview || manualYes !== null ? "Preview is on. Turn it off to save a practice entry."
    : cfg.kind !== "crypto" ? "Practice is only available on supported crypto contracts."
    : quoteCooldown ? blocker : stream.status === "connecting" ? "Waiting to connect to Kalshi market data."
    : stream.status === "stale" ? "The market feed is out of date. Wait for a fresh Kalshi quote." : undefined;
  const hasQuote = market?.yesAsk != null || market?.noAsk != null;
  const dataStatus = <DataTimes asset={asset} now={now} quote={quoteLabel(quoteStatus, hasQuote) + (quoteStatus === "Stale" ? displayedQuoteAge(now,market?.fetchedAt) : quoteCooldown && cooldownNote ? " · "+cooldownNote : "")} quoteAt={market?.fetchedAt}
    spot={spots[asset]} spotAt={spots[asset]?.lastTickAt} marketOnly={cfg.kind === "commodity"} />;
  const forecastSummary = <CurrentDecision asset={cfg.label} decimals={cfg.decimals} market={market} lastObservedMarket={stream.lastObservedMarkets?.[asset]} now={now}
    quoteStatus={quoteStatus} cooldownNote={cooldownNote} hasQuote={hasQuote} marketOnly={cfg.kind === "commodity"} evidence={dataStatus} forecast={f}
    preview={preview || manualYes !== null} live={current && !quoteCooldown} blocker={blocker} sharedReason={sharedReason} onReturnLive={()=>{setPreview(false);setManual("");}} showReview={section !== "home"} />;
  const currentEstimate = Boolean(verifiedMarket && current && !quoteCooldown);
  const verifiedTarget = verifiedMarket && verifiedMarket.reference != null &&
    Number.isFinite(verifiedMarket.reference) && verifiedMarket.reference > 0 ? verifiedMarket.reference : null;
  const exchangeChart = <CandleChart candles={chartCandles} reference={verifiedTarget} decimals={cfg.decimals}
    compact={section === "home"} note={cfg.kind === "commodity" ? "No exchange price chart is connected for this asset." : null}
    now={now} status={cfg.kind === "commodity" ? "success" : chartQuery?.status ?? "pending"}
    error={chartQuery?.data?.error ?? (chartQuery?.isError ? "1-minute candle request failed." : null)}
    retrying={chartQuery?.isFetching ?? false} onRetry={() => { if (chartQuery) void chartQuery.refetch(); }} />;
  const experience = <ExperiencePanel preferences={preferences} onChange={changePreferences} summary={researchSummary(asset, current ? f.pYes : null, f.modelValidated)} />;
  const telemetry = <TelemetryGrid asset={cfg} spot={spots[asset]} market={verifiedMarket} now={now} />;
  const decision = <DecisionBanner f={f} market={market} preview={preview} onPreview={setPreview} sharedReason={sharedReason} />;
  const sizing = <MarketSizingCard market={market} f={f} manual={manual} onManual={setManual} bankroll={bankroll} onBankroll={setBankroll} />;
  const resultModelSupported = resultAsset === null || CRYPTO.some(a=>a.id===resultAsset);
  const history = !resultModelSupported ? <section className="desk-card space-y-1" aria-label="Horizon model coverage">
    <h3 className="font-semibold">No Horizon model for {resultAsset}</h3>
    <p className="text-sm text-muted-foreground">This asset is benchmark-only. Its simulated results are shown separately below.</p>
  </section> : <TrackRecordAvailability status={records.status} retrying={records.isFetching} onRetry={() => void records.refetch()}>
    <TrackRecord rows={records.data ?? []} asset={resultAsset} clearedAt={clearedAt}
      onRestore={() => { setClearedAt(null); try { localStorage.removeItem("desk.clearedAt"); } catch { /* Session only. */ } }}
      onClear={() => { const t = Date.now(); setClearedAt(t); try { localStorage.setItem("desk.clearedAt", String(t)); } catch { /* session only */ } }} />
  </TrackRecordAvailability>;
  const model = guards[asset]?.model;
  return (
    <div className="horizon-workspace" data-theme={preferences.theme} data-density={preferences.density} data-reduced-motion={preferences.reducedMotion ? "true" : "false"}>
      <DeskNavigation active={section} />
      <main id="workspace-main" className={`horizon-desk workspace-content${section === "home" ? " decision-workspace" : ""}`}>
        {section !== "track-record" && <DeskHeader compact={section === "home"} asset={asset} onAsset={chooseAsset} status={stream.status} lastSnapshotAt={stream.state?.serverNow} auth={stream.state?.kalshiAuth ?? null} sound={sound}
          onSound={() => changePreferences({ ...preferences, sound: !sound })}
          notifications={alerts} notificationPermission={notificationPermission} onNotifications={() => void toggleNotifications()} />}
        <div className="instrument-print-header" aria-hidden="true">
          <strong>Horizon Observatory · {section === "track-record" ? "Results" : section === "home" ? "Forecast" : title.label}</strong>
          <p>Exported at <time ref={printTime} /></p>
        </div>
        {section !== "home" && <p className="observatory-strip"><span>Read-only research</span><span>Official Kalshi settlement</span><span>No live or demo orders</span></p>}
        <PreviewNotice />
        {section !== "home" && <header className="workspace-page-heading">{section === "track-record" ? <h1>Results</h1> : <h2>{section === "paper-trading-ev" ? "Manual Practice" : title.label}</h2>}<p>{section === "paper-trading-ev" ? "Hypothetical cost calculator and optional pretend trades saved on this device" : title.description}</p></header>}
        {section === "home" && <>
          <div className="decision-hero">{forecastSummary}{exchangeChart}</div>
          {cfg.kind !== "commodity" && !preview && manualYes === null && <div className="home-market-review"><KalshiMarketReview contract={verifiedMarket ?? null} now={now} /></div>}
          <p className="observatory-strip"><span>Read-only research</span><span>Official Kalshi settlement</span><span>No live or demo orders</span></p>
          <a href="/desk/markets" className="decision-result-link min-h-11">All 21 individual 15-minute markets</a>
          <PaperResultsPreview summary={homePaper.data} status={homePaper.status} />
          <details className="desk-card decision-research" onToggle={event=>setExpandedOpen(event.currentTarget.open)}>
            <summary>Forecast evidence and comparison</summary>
            <div className="mt-3 grid gap-3">
              <p className="text-sm text-muted-foreground">Check how captures are timed, compare forecast probabilities with Kalshi, or inspect the data sources.</p>
              <div className="flex flex-wrap gap-3">
                <a className="decision-result-link" href="/desk/prediction-engine">Forecast details</a>
                <a className="decision-result-link" href="/desk/minute-intelligence">Minute Intelligence</a>
                <a className="decision-result-link" href="/desk/system-health">System Health</a>
              </div>
              {homeCalibration.status === "success" && homeCalibration.data ? <CalibrationReadout statsByMark={homeCalibration.data} asset={asset} />
                : <p role="status">{homeCalibration.status === "error" ? "Comparison history unavailable." : "Loading comparison history…"}</p>}
              <ExpandedCryptoCoverage now={now} open={expandedOpen} primaryPaused={quoteCooldown || stream.status !== "healthy"} />
            </div>
          </details>
          <p className="decision-footer"><a href="/methodology" className="inline-flex min-h-11 min-w-11 items-center underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2">How Horizon works</a></p>
        </>}
        {section === "markets" && <>
          <section className="px-2 text-xs text-muted-foreground" role="status" aria-label="Market feed status">
            {stream.lastError
              ? "Market feed unavailable. Reconnecting automatically."
              : stream.status === "connecting"
                ? "Connecting to the market feed…"
                : stream.status === "stale"
                  ? "Market feed delayed. Displayed quotes may be stale."
                  : quoteCooldown
                    ? "Kalshi is limiting quote requests. The table shows earlier snapshots, not current prices."
                    : markets.length === 0
                    ? "No verified active contracts returned. Checking for new windows automatically."
                    : `${markets.length}/${ASSETS.length} configured assets returned a contract.`}
            {stream.status !== "healthy" && markets.length > 0 && <p className="text-muted-foreground">Last received snapshot only; not live quotes.</p>}
            {stream.state?.errors.length ? <p className="text-muted-foreground">Some data sources reported errors. See System Health for details.</p> : null}
          </section>
          <p className="text-sm px-2 font-semibold">21 listed single-asset series · 12 crypto · 9 commodities</p>
          <CoreAssetForecasts markets={markets} forecasts={canonicalForecasts} quotesUsable={stream.status === "healthy" && !quoteCooldown} now={now} onSelect={chooseAsset} />
          <ExpandedCryptoCoverage now={now} open={true} primaryPaused={quoteCooldown || stream.status !== "healthy"} />
          {telemetry}
          <ContractsTable markets={markets} forecasts={canonicalForecasts} quotesUsable={stream.status === "healthy" && !quoteCooldown} now={now} onSelect={chooseAsset} selected={asset} spots={spots} liveInputs={liveInputs} emptyMessage={stream.status === "connecting" ? "Connecting to Kalshi — waiting for verified contracts." : quoteCooldown ? "Kalshi quote requests are paused. Waiting for a verified quote." : stream.status === "stale" ? "Market feed delayed — waiting for verified contracts." : stream.state?.errors.length ? "No verified contracts available; one or more market reads failed." : "No verified active contracts returned."} />
          {exchangeChart}
          <details className="desk-card decision-research">
            <summary>{cfg.label} data sources and indicators</summary>
            {dataStatus}
            <div className="mt-3 grid gap-3">
              <IndicatorsCard asset={cfg} spot={spots[asset]} market={verifiedMarket} pUp={currentEstimate ? f.pUp : null} />
            </div>
          </details>
          <p className="text-xs text-muted-foreground">Commodities and additional crypto have no Horizon model forecast. Where quotes qualify, their market-favorite simulations are tracked separately in Results. These snapshots aren’t a continuous order book.</p>
        </>}
        {section === "prediction-engine" && <>
          {forecastSummary}
          {asset === "BTC" && <BtcSettlementProxy proxy={spots.BTC?.btcSettlementProxy} market={verifiedMarket} now={now} localNow={btcProxyLocalNow(spots.BTC?.btcSettlementProxy,now-stream.clockOffset)} />}
          <details className="desk-card">
            <summary className="min-h-11 cursor-pointer py-2 font-medium">Research preview (not a signal)</summary>
            <p className="text-sm text-muted-foreground">Preview tests the calculation outside the normal time window. It does not record entries.</p>
            {preview ? decision : <button type="button" className="min-h-11 underline" onClick={() => setPreview(true)}>Turn on research preview</button>}
          </details>
          <IndicatorsCard asset={cfg} spot={spots[asset]} market={verifiedMarket} pUp={currentEstimate ? f.pUp : null} />
          <section className="desk-card text-sm"><h3 className="desk-label">Decision evidence</h3><dl className="mt-3 grid gap-2 sm:grid-cols-2">
            <div><dt>Blocking gate</dt><dd>{sharedReason}</dd></div>
            <div className="flex justify-between gap-2"><dt>Model version</dt><dd className="text-right">{f.modelVersion}</dd></div>
            <div><dt>Contract quote received</dt><dd>{market?.fetchedAt != null && Number.isFinite(market.fetchedAt) ? fmtCentralTimestamp(market.fetchedAt) : "—"}</dd></div>
            <div className="flex justify-between gap-2"><dt>Measured uncertainty interval</dt><dd>Unavailable</dd></div>
          </dl></section>
        </>}
        {section === "minute-intelligence" && <>
          <PaperHealth compact />
          <CheckpointTimeline asset={asset} market={market} now={now} marketOnly={cfg.kind === "commodity"} />
        </>}
        {section === "track-record" && <>
          <section className="desk-card flex flex-wrap items-center justify-between gap-3" aria-label="Filter paper results">
            <div><h3 className="font-semibold">Results by asset</h3><p className="text-sm text-muted-foreground">One filter for the forecast record and market-favorite benchmark. Nothing is deleted.</p></div>
            <label className="decision-asset-select">
              <span className="sr-only">Filter paper results by asset</span>
              <select value={resultAsset??""} onChange={e=>onResultAsset?.(e.target.value||null)}>
                <option value="">All assets</option>
                <optgroup label="Horizon model and benchmark">{CRYPTO.map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</optgroup>
                <optgroup label="Benchmark only">{[...ASSETS.filter(a=>a.kind==="commodity").map(a=>a.id),...EXPANDED_SERIES.map(a=>a.asset)].map(id=><option key={id} value={id}>{id}</option>)}</optgroup>
              </select>
            </label>
          </section>
          {history}<MarketFavoriteResults asset={resultAsset} />
        </>}
        {section === "research-laboratory" && <><ValidationEvidencePanel asset={asset} /><OfflineValidationReadout asset={asset} /><section className="desk-card space-y-3 text-sm">
          <h3 className="desk-label">Current model evidence · {cfg.label}</h3>
          {cfg.kind === "commodity" ? <p>Market data only — no forecast model validation configured.</p> : <>
          <dl className="divide-y divide-border">
            <div className="grid grid-cols-2 items-start gap-2 py-2"><dt>Production model reported</dt><dd className="min-w-0 break-words text-right">{model?.version ?? "Unavailable"}</dd></div>
            <div className="grid grid-cols-2 items-start gap-2 py-2"><dt>Validation status</dt><dd className="text-right">{f.modelValidated && current ? "Marked validated by current guards" : "Not established by current evidence"}</dd></div>
            <div className="grid grid-cols-2 items-start gap-2 py-2"><dt>Stored model Brier score</dt><dd className="text-right">{current && model?.brier != null && Number.isFinite(model.brier) ? model.brier.toFixed(4) : <><span>—</span><p className="text-xs text-muted-foreground">{current ? "No finite stored score returned" : "Current model evidence unavailable; see recorded validation above"}</p></>}</dd></div>
            <div className="grid grid-cols-2 items-start gap-2 py-2"><dt>Baseline</dt><dd className="text-right">Gaussian reference estimate</dd></div>
          </dl><p className="text-muted-foreground">{guards[asset]?.modelNote ?? "Model status unavailable."}</p>
          <p className="text-muted-foreground">Measured forecast intervals and comparisons across multiple challengers are not available.</p>
          </>}
          <nav aria-label="Related research evidence" className="flex flex-wrap gap-2">
            <a href="/desk/track-record" className="inline-flex min-h-11 items-center rounded-md border border-border px-3 hover:bg-secondary">Results</a>
            <a href="/desk/evidence-archive" className="inline-flex min-h-11 items-center rounded-md border border-border px-3 hover:bg-secondary">Evidence Archive</a>
            <a href="/methodology" className="inline-flex min-h-11 items-center rounded-md border border-border px-3 hover:bg-secondary">Methodology</a>
          </nav>
        </section></>}
        {section === "paper-trading-ev" && <>
          <EducationCalculator />
          <SimulatedCalibrationLog />
          <PracticeTrades market={cfg.kind === "crypto" ? market : undefined} now={now} enabled={stream.status === "healthy" && !preview && manualYes === null} feeVerified={guards[asset]?.feeVerified === true} records={records.data ?? []} recordsStatus={records.status} {...(practicePauseReason ? { blockedReason: practicePauseReason } : {})} />
          <details className="desk-card"><summary className="min-h-11 min-w-11 cursor-pointer py-2 font-medium">Forecast and cost details</summary><div className="mt-2 grid gap-3">{decision}{sizing}</div></details>
          <p className="text-sm text-muted-foreground">The <a className="underline" href="/desk/track-record">Results page</a> shows Horizon’s model record, not your practice entries.</p>
        </>}
        {section === "evidence-archive" && <SettlementEvidence tickerFilter={evidenceTicker} onTickerFilter={ticker=>onEvidenceTicker?.(ticker.trim())} rows={evidence.data ?? []} status={evidence.status} retrying={evidence.isFetching} onRetry={()=>void evidence.refetch()}/>}
        {section === "system-health" && <>
          <PaperHealth />
          {records.isSuccess && !records.isError ? <RecordGapCoverage rows={records.data ?? []} asOf={now} /> :
            <section className="desk-card space-y-2 text-sm" aria-label="Saved prediction window gaps">
              <h3 className="desk-label">Saved prediction window gaps</h3>
              <p>{records.isFetching ? "Checking saved history…" : "Coverage not checked in this session or unavailable."}</p>
              <button type="button" className="min-h-11 underline" disabled={records.isFetching} onClick={()=>void records.refetch()}>Check saved window gaps</button>
            </section>}
          {records.isSuccess && <button type="button" className="min-h-11 underline" disabled={records.isFetching} onClick={()=>void records.refetch()}>Refresh saved window gaps</button>}
          <section className="desk-card space-y-2 text-sm" aria-label="Pipeline health">
            <h3 className="desk-label">Dashboard connection</h3>
            <p role="status" className="font-medium">{backendSnapshotLabel(stream.status,stream.state!=null,stream.state?.errors.length??0)}</p>
            <p className="text-xs text-muted-foreground">This is the website’s data connection, not the automatic paper worker. A completed worker run doesn’t clear stale quotes, mapping errors, or feed problems.</p>
            {stream.state && <p className="text-xs">Last snapshot: {fmtCentralTimestamp(stream.state.serverNow)}</p>}
            {stream.status === "healthy" && quoteCooldown ? <p className="text-xs text-wa">{cooldownNote}. This is separate from the price collector.</p> : null}
            {stream.status === "healthy" && stream.state?.errors.length ? <p className="text-xs text-wa">{stream.state.errors.length} input issue(s) reported in this snapshot. See source status below.</p> : null}
          </section>
          <section className="desk-card"><h3 className="desk-label">{cfg.label} · data sources</h3>{dataStatus}</section>
          <section className="desk-card space-y-2 text-sm" aria-label="Observed input faults"><h3 className="desk-label">{cfg.label} · Concurrent observed issues</h3><p>Current decision: {sharedReason}</p>{activeFaults.length ? <ul className="space-y-1">{activeFaults.map((fault,index)=><li key={fault.code+":"+index}><strong className="text-xs">{fault.code}</strong> · {fault.message}</li>)}</ul> : <p>No listed issue in this snapshot. This is not proof a signal qualifies.</p>}<p className="text-xs text-muted-foreground">These diagnostic labels are ordered for review; the recorded decision uses the existing engine gate order. Training-candle warning appears separately below.</p></section>
          <HistoricalCoveragePanel />
          <FooterPanels state={stream.state} spot={spots[asset]} feeds={feeds} clockOffset={stream.clockOffset} retry={stream.retry} lastError={stream.lastError}
            incidents={diagnostics.data?.incidents ?? []} audits={diagnostics.data?.audits ?? []} diagnosticsUnavailable={diagnostics.isError} />
        </>}
        {section === "ai-research-assistant" && <AssistantPanel asset={asset} />}
        {section === "alerts-notifications" && <>
          <DeliveryPreferences alerts={alerts} permission={notificationPermission} onToggle={() => void toggleNotifications()} />{experience}
        </>}
        {section === "settings" && <>{experience}<a href="/desk/alerts-notifications" className="inline-flex min-h-11 items-center text-sm underline">Manage delivery &amp; Telegram in Alerts &amp; Notifications →</a><section className="desk-card text-sm"><h3 className="desk-label">Owner tools</h3><p className="mt-1 text-muted-foreground">Protected owner access and research controls. Sign-in required.</p><span className="mt-2 inline-block rounded border border-border px-2 py-0.5 text-xs">Owner sign-in</span><a className="inline-flex min-h-11 items-center underline" href="/desk/owner-administration#owner-sign-in">Owner Administration</a></section></>}
        {section === "owner-administration" && <OwnerResearchConsole />}
      </main>
    </div>
  );
}