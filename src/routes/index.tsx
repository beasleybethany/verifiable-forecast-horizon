import { createFileRoute } from "@tanstack/react-router";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { ASSETS, getAsset, type AssetId } from "@/lib/desk/assets";
import { DEFAULT_CONFIG, NO_GUARDS, forecast, hasFreshMarketQuote, type ForecastResult, type LiveInput } from "@/lib/desk/forecast";
import type { Candle, MarketView } from "@/lib/desk/types";
import { getCandles } from "@/lib/desk.functions";
import { getPublicTrackRecords, getPublicDiagnostics } from "@/lib/desk-data.functions";
import { useBackendStream } from "@/hooks/useBackendStream";
import { useSpotFeeds, type SpotView } from "@/hooks/useSpotFeeds";
import { DeskHeader } from "@/components/desk/DeskHeader";
import { WorkerHeartbeat } from "@/components/desk/WorkerHeartbeat";
import { OwnerResearchConsole } from "@/components/desk/OwnerResearchConsole";
import { MinuteSignals } from "@/components/desk/MinuteSignals";
import { DecisionBanner, IndicatorsCard, MarketSizingCard, TelemetryGrid } from "@/components/desk/Panels";
import { CandleChart } from "@/components/desk/CandleChart";
import { ContractsTable } from "@/components/desk/ContractsTable";
import { AssistantPanel } from "@/components/desk/AssistantPanel";
import { TrackRecord, TrackRecordAvailability } from "@/components/desk/TrackRecord";
import { FooterPanels } from "@/components/desk/FooterPanels";
import { useSignalNotifier } from "@/hooks/useSignalNotifier";
import { HorizonObservatory } from "@/components/desk/HorizonObservatory";
import { ResearchPreferencesPanel } from "@/components/desk/ResearchPreferencesPanel";
import { DEFAULT_PREFERENCES, isResearchQuietTime, parseResearchPreferences, type ResearchPreferences } from "@/lib/desk/research-preferences";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Kalshi Edge Research Desk — live 15-minute signals" },
      { name: "description", content: "Read-only research desk for Kalshi 15-minute crypto and commodity markets: live signed Kalshi quotes, exchange composite prices, model probabilities and a verifiable prediction log." },
      { property: "og:title", content: "Kalshi Edge Research Desk" },
      { property: "og:description", content: "Live Kalshi 15-minute market evidence, model probabilities, net edge after fees and a track record graded on official settlement." },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "https://verifiable-forecast-horizon.lovable.app/og-card.svg" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://verifiable-forecast-horizon.lovable.app/og-card.svg" },
    ],
  }),
  component: Desk,
});

const CRYPTO = ASSETS.filter((a) => a.kind === "crypto");
const EMPTY_LIVE: LiveInput = { healthy: false, median: null, feedsLive: 0, spreadPct: null, bars: [] };

function toLive(spot: SpotView | undefined, closed: Candle[] | undefined): LiveInput {
  if (!spot) return EMPTY_LIVE;
  return { healthy: spot.healthy, median: spot.median, feedsLive: spot.feedsLive, spreadPct: spot.spreadPct,
    feedList: spot.sources.map((source) => ({ name: source.source, ageSec: Math.max(0, source.ageMs) / 1000, critical: source.source === "coinbase" || source.source === "kraken" })),
    bars: closed ?? [] };
}

function Desk() {
  const [asset, setAsset] = useState<AssetId>("BTC");
  const [sound, setSound] = useState(false);
  const [preferences, setPreferences] = useState<ResearchPreferences>(DEFAULT_PREFERENCES);
  const [alerts, setAlerts] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">("default");
  const [preview, setPreview] = useState(false);
  const [manual, setManual] = useState("");
  const [bankroll, setBankroll] = useState("100");
  const [onlyAsset, setOnlyAsset] = useState(false);
  const [clearedAt, setClearedAt] = useState<number | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem("desk.asset");
    if (saved && ASSETS.some((a) => a.id === saved)) setAsset(saved as AssetId);
    const c = Number(localStorage.getItem("desk.clearedAt"));
    if (c > 0) setClearedAt(c);
    setSound(localStorage.getItem("desk.sound") === "1");
    setPreferences(parseResearchPreferences(localStorage.getItem("desk.researchPreferences")));
    setAlerts(localStorage.getItem("desk.alerts") === "1");
    setNotificationPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  }, []);
  const chooseAsset = (a: AssetId) => { setAsset(a); setManual(""); localStorage.setItem("desk.asset", a); };

  const toggleNotifications = async () => {
    if (alerts) {
      setAlerts(false);
      localStorage.setItem("desk.alerts", "0");
      return;
    }
    if (typeof Notification === "undefined") {
      setNotificationPermission("unsupported");
      return;
    }
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    setNotificationPermission(permission);
    const enabled = permission === "granted";
    setAlerts(enabled);
    localStorage.setItem("desk.alerts", enabled ? "1" : "0");
  };

  const stream = useBackendStream();
  const markets: MarketView[] = stream.state?.markets ?? [];

  const candleQs = useQueries({
    queries: CRYPTO.map((a) => ({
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
  const { views: spots, feeds } = useSpotFeeds(candlesByAsset);
  const guards = stream.state?.guards ?? {};
  const now = stream.now;
  const manualYes = (() => { const n = Number(manual); return manual !== "" && n >= 1 && n <= 99 ? n / 100 : null; })();

  const forecasts = useMemo(() => {
    const out: Partial<Record<AssetId, ForecastResult>> = {};
    for (const m of markets) {
      const computed = forecast({
        market: m,
        config: { ...DEFAULT_CONFIG, previewMode: preview, manualYesPrice: m.asset === asset ? manualYes : null },
        live: toLive(spots[m.asset], closedByAsset[m.asset]),
        guards: guards[m.asset] ?? NO_GUARDS,
        now,
      });
      out[m.asset] = hasFreshMarketQuote(m.fetchedAt, now) ? computed : {
        ...computed,
        edgeYes: null,
        edgeNo: null,
        netEdge: null,
        side: null,
        signal: "NO SIGNAL",
        gate: "feed",
        quality: "LOW",
        reason: "Kalshi market quote older than four seconds",
      };
    }
    return out;
  }, [markets, spots, closedByAsset, guards, now, preview, manualYes, asset]);

  const cfg = getAsset(asset);
  const market = markets.find((m) => m.asset === asset);
  const f = forecasts[asset] ?? forecast({ market: null, config: DEFAULT_CONFIG, live: EMPTY_LIVE, guards: NO_GUARDS, now });

  const quiet = preferences.quietHours && isResearchQuietTime(now);
  useSignalNotifier(markets, forecasts, alerts && !quiet, sound && !quiet);
  const updatePreferences = (next: ResearchPreferences) => {
    setPreferences(next);
    try { localStorage.setItem("desk.researchPreferences", JSON.stringify(next)); } catch { /* Session-only preference. */ }
  };
  const summary = `${cfg.label}. Read-only research. ${stream.status !== "healthy" ? "Backend evidence unavailable or stale." : !f.modelValidated ? "No validated production model for this estimate." : "Model status: validated."} ${f.quality === "LOW" ? "Data quality is low." : "Review the current evidence on screen."} No real order placed.`;

  const records = useQuery({
    queryKey: ["records"],
    queryFn: () => getPublicTrackRecords(),
    refetchInterval: 60000,
    staleTime: 30000,
  });
  const diagnostics = useQuery({
    queryKey: ["diagnostics"],
    queryFn: () => getPublicDiagnostics(),
    refetchInterval: 30000,
  });

  const chartCandles = asset in candlesByAsset ? candlesByAsset[asset] ?? [] : [];
  const chartNote = cfg.kind === "commodity" ? `No spot price feed connected for ${cfg.label}. Kalshi quotes stay live; settlement uses ${cfg.settlementIndex}.` : null;

  return (
    <main data-research-motion={preferences.reducedMotion ? "reduced" : "normal"} className="horizon-desk mx-auto w-full max-w-[1440px] space-y-5 px-3 py-5 sm:px-6">
      <style>{`[data-research-motion="reduced"] *, [data-research-motion="reduced"] *::before, [data-research-motion="reduced"] *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; } @media (prefers-reduced-motion: reduce) { [data-research-motion] * { animation: none !important; transition: none !important; scroll-behavior: auto !important; } }`}</style>
      <DeskHeader asset={asset} onAsset={chooseAsset} status={stream.status} auth={stream.state?.kalshiAuth ?? null} sound={sound}
        onSound={() => setSound((v) => { localStorage.setItem("desk.sound", v ? "0" : "1"); return !v; })}
        notifications={alerts} notificationPermission={notificationPermission} onNotifications={() => void toggleNotifications()} />
      <nav className="horizon-navigation" aria-label="Research sections">
        <a href="#overview">Overview</a><a href="#market-context">Market context</a><a href="#research-evidence">Evidence archive</a><a href="#research-assistant">AI assistant</a><a href="#experience">Audio &amp; display</a>
      </nav>
      <div id="overview" className="scroll-mt-4">
        <HorizonObservatory asset={cfg.label} ticker={market?.ticker} forecast={f} preview={preview || manualYes !== null}
          current={stream.status === "healthy" && !!market?.mappingVerified && market != null && hasFreshMarketQuote(market.fetchedAt, now) && f.quality !== "LOW" && !preview && manualYes === null} />
      </div>
      <div id="experience" className="scroll-mt-4">
      <ResearchPreferencesPanel preferences={preferences} onChange={updatePreferences} onPreset={() => { setSound(true); try { localStorage.setItem("desk.sound", "1"); } catch { /* Session-only preference. */ } }} summary={summary} />
      </div>
      {quiet && <p className="text-xs text-muted-foreground">Quiet hours active — automatic browser alerts muted.</p>}
      <WorkerHeartbeat />
      <section id="market-context" className="horizon-section scroll-mt-4" aria-labelledby="market-context-title">
      <div className="horizon-section-heading"><span>01 / MARKET CONTEXT</span><h2 id="market-context-title">Market lens</h2></div>
      <TelemetryGrid asset={cfg} spot={spots[asset]} market={market} now={now} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
        <DecisionBanner f={f} preview={preview} onPreview={setPreview} />
        <MarketSizingCard market={market} f={f} manual={manual} onManual={setManual} bankroll={bankroll} onBankroll={setBankroll} />
        {preferences.density !== "minimal" && <IndicatorsCard asset={cfg} spot={spots[asset]} market={market} f={f} />}
      </div>
      {preferences.density !== "minimal" && <CandleChart candles={chartCandles} reference={market?.reference ?? null} live={spots[asset]?.median ?? null} decimals={cfg.decimals} note={chartNote} />}
      <MinuteSignals markets={markets} now={now} />
      <ContractsTable markets={markets} forecasts={forecasts} now={now} onSelect={chooseAsset} selected={asset} />
      </section>
      <section id="research-evidence" className="horizon-section scroll-mt-4" aria-labelledby="research-evidence-title">
      <div className="horizon-section-heading"><span>02 / RESEARCH EVIDENCE</span><h2 id="research-evidence-title">Accountability archive</h2></div>
      <TrackRecordAvailability status={records.status} retrying={records.isFetching} onRetry={() => void records.refetch()}>
        <TrackRecord rows={records.data ?? []} asset={asset} onlyAsset={onlyAsset} onOnlyAsset={setOnlyAsset} clearedAt={clearedAt}
          onClear={() => { const t = Date.now(); setClearedAt(t); localStorage.setItem("desk.clearedAt", String(t)); }} />
      </TrackRecordAvailability>
      {preferences.density === "expert" ? <FooterPanels state={stream.state} spot={spots[asset]} feeds={feeds} clockOffset={stream.clockOffset} retry={stream.retry} lastError={stream.lastError}
        incidents={diagnostics.data?.incidents ?? []} audits={diagnostics.data?.audits ?? []} diagnosticsUnavailable={diagnostics.isError} /> : <details className="rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm">Research rules and diagnostics</summary><FooterPanels state={stream.state} spot={spots[asset]} feeds={feeds} clockOffset={stream.clockOffset} retry={stream.retry} lastError={stream.lastError} incidents={diagnostics.data?.incidents ?? []} audits={diagnostics.data?.audits ?? []} diagnosticsUnavailable={diagnostics.isError} /></details>}
      </section>
      <section id="research-assistant" className="horizon-section scroll-mt-4" aria-labelledby="research-assistant-title">
        <div className="horizon-section-heading"><span>03 / ASK THE DESK</span><h2 id="research-assistant-title">Research copilot</h2></div>
        <AssistantPanel />
      </section>
      <OwnerResearchConsole />
    </main>
  );
}
