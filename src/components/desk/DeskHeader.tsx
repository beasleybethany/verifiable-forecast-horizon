import { Volume2, VolumeX, KeyRound, Bell, BellOff, Send, SlidersHorizontal } from "lucide-react";
import { ASSETS, type AssetId } from "@/lib/desk/assets";
import { AUTH_LABEL, type KalshiAuthStatus } from "@/lib/desk/auth-status";
import type { StreamStatus } from "@/hooks/useBackendStream";
import { fmtCentralTimestamp } from "@/lib/desk/format";
import { cn } from "@/lib/utils";

const ASSET_NAMES: Record<AssetId,string> = { BTC:"Bitcoin",ETH:"Ethereum",SOL:"Solana",XRP:"XRP",DOGE:"Dogecoin",GOLD:"Gold",SILVER:"Silver",OIL:"Oil" };

const STATUS_TEXT: Record<StreamStatus, string> = { connecting: "Backend connecting…", healthy: "Backend live", stale: "Backend stale", paused: "Live checks paused on this page" };

export function DeskHeader(props: {
  compact?: boolean;
  asset: AssetId;
  onAsset: (a: AssetId) => void;
  status: StreamStatus;
  lastSnapshotAt?: number | undefined;
  auth: KalshiAuthStatus | null;
  sound: boolean;
  onSound: () => void;
  notifications: boolean;
  notificationPermission: NotificationPermission | "unsupported";
  onNotifications: () => void;
}) {
  const { asset, onAsset, status, auth, sound, onSound, notifications, notificationPermission, onNotifications } = props;
  if (props.compact) return <header className="decision-masthead">
    <div><h1>Horizon Observatory</h1><p>Forecast desk</p></div>
    <label className="decision-asset-select">
      <span className="sr-only">Choose market asset</span>
      <select value={asset} onChange={e => {
        const selected = ASSETS.find(item => item.id === e.target.value);
        if (selected) onAsset(selected.id);
      }}>
        <optgroup label="Crypto forecasts">{ASSETS.filter(a => a.kind === "crypto").map(a => <option key={a.id} value={a.id}>{ASSET_NAMES[a.id]}</option>)}</optgroup>
        <optgroup label="Market data only">{ASSETS.filter(a => a.kind === "commodity").map(a => <option key={a.id} value={a.id}>{ASSET_NAMES[a.id]}</option>)}</optgroup>
      </select>
    </label>
  </header>;
  return (
    <header className="desk-masthead">
      <div className="desk-masthead-brand">
        <h1 className="text-lg font-semibold tracking-tight sm:text-xl">Horizon Observatory</h1>
        <p className="text-xs text-muted-foreground">Kalshi Edge Research Desk · Paper only</p>
      </div>
      <details className="desk-masthead-tools" onKeyDown={e => {
        if (e.key !== "Escape" || !e.currentTarget.open) return;
        e.currentTarget.open = false;
        e.currentTarget.querySelector("summary")?.focus();
      }}>
        <summary><SlidersHorizontal size={15} aria-hidden="true" /><span>Connections &amp; alerts</span></summary>
        <div className="desk-masthead-panel">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs",
              auth === "authenticated" ? "border-up/40 text-up" : auth == null ? "border-border text-muted-foreground" : "border-dn/40 text-dn",
            )}
            title="Credential check only. A verified key does not guarantee a fresh contract quote."
          >
            <KeyRound className="size-3.5" aria-hidden />
            {auth ? AUTH_LABEL[auth] : status === "paused" ? "Key not checked on this page" : "Checking key…"}
          </span>
          <a href="/desk/system-health"
            title="Open System Health for backend snapshot and feed diagnostics."
            aria-label={`Backend status: ${STATUS_TEXT[status]}. Open System Health`}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs",
              status === "healthy" ? "border-up/40 text-up" : status === "stale" ? "border-dn/40 text-dn" : "border-wa/40 text-wa",
            )}
          >
            <span className={cn("size-1.5 rounded-full bg-current", (status === "healthy" || status === "connecting") && "animate-desk-pulse")} />
            {STATUS_TEXT[status]}
            {status === "stale" && props.lastSnapshotAt != null && Number.isFinite(props.lastSnapshotAt) && <span>· last snapshot {fmtCentralTimestamp(props.lastSnapshotAt)}</span>}
          </a>
          <a href="https://t.me/HorizonObservatoryAlertsBot" target="_blank" rel="noopener noreferrer" aria-label="Open Horizon Observatory Alerts Telegram bot" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
            <Send className="size-3.5" aria-hidden />
            Telegram Bot
          </a>
          <a href="/methodology" className="inline-flex items-center rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
            Methodology
          </a>
          <button
            type="button"
            onClick={onSound}
            aria-pressed={sound}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            {sound ? <Volume2 className="size-3.5" aria-hidden /> : <VolumeX className="size-3.5" aria-hidden />}
            Sound {sound ? "On" : "Off"}
          </button>
          <button
            type="button"
            onClick={onNotifications}
            aria-pressed={notifications}
            disabled={!notifications && (notificationPermission === "unsupported" || notificationPermission === "denied")}
            title="On iPhone, add this app to your Home Screen first. Browser alerts require the dashboard to keep running; they are not push alerts after the app is closed."
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
          >
            {notifications ? <Bell className="size-3.5" aria-hidden /> : <BellOff className="size-3.5" aria-hidden />}
            {notificationPermission === "unsupported" ? "Alerts Unavailable" : notificationPermission === "denied" ? "Alerts Blocked" : notifications ? "Alerts On" : "Enable alerts while Horizon is open"}
          </button>
          <p className="w-full text-xs text-muted-foreground">A verified key is separate from quote availability. Browser alerts need the site open.</p>
        </div>
      </details>
      <nav aria-label="Asset" className="desk-masthead-assets flex flex-wrap gap-1 pb-1">
        {ASSETS.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => onAsset(a.id)}
            aria-current={a.id === asset ? "true" : undefined}
            aria-pressed={a.id === asset}
            className={cn(
              "desk-num shrink-0 rounded-xl border px-4 py-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
              a.id === asset ? "border-muted-foreground bg-secondary text-foreground" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            {a.label}
          </button>
        ))}
      </nav>
    </header>
  );
}
