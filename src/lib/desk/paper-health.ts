import { classifyWorkerHeartbeat, type HeartbeatRow, type WorkerHeartbeatSnapshot } from "./worker-heartbeat";

export const PAPER_HEALTH_STAGES = {
  spot_ingest: { label: "Crypto price collection", staleMs: 180_000 },
  paper_checkpoint: { label: "Automatic paper checks", staleMs: 480_000 },
  paper_settle: { label: "Model settlement checks", staleMs: 420_000 },
  paper_favorite_capture: { label: "Market-favorite paper checks", staleMs: 18 * 60_000 },
  paper_favorite_settle: { label: "Market-favorite settlement checks", staleMs: 420_000 },
} as const;

export type PaperHealthStage = keyof typeof PAPER_HEALTH_STAGES;
export type PaperHealthSnapshot = WorkerHeartbeatSnapshot & { stage: PaperHealthStage; recentFailure?: PaperHealthFailure };

export function paperHealth(stage: PaperHealthStage, row: HeartbeatRow | null, now: number): PaperHealthSnapshot {
  const snapshot = classifyWorkerHeartbeat(row, now, PAPER_HEALTH_STAGES[stage].staleMs);
  return { stage, ...snapshot };
}

export type PaperHealthFailure = {
  code: "kalshi-rate-limit" | "capture-window-expired" | "no-active-market" | "capture-incomplete" | "spot-ingestion-integrity" | "settlement-integrity" | "checkpoint-storage" | "unknown";
  finishedAt: string;
};

type PaperRunRow = HeartbeatRow & { error: string | null };
export const PAPER_HEALTH_RECENT_RUNS = 6;
const RECENT_FAILURE_MS = 30 * 60_000;

function paperFailureCode(stage: PaperHealthStage, value: string | null): PaperHealthFailure["code"] {
  const text = value ?? "";
  if (stage !== "spot_ingest" &&
      /(?:^|; )(?:Kalshi batch: |KX(?:BTC|ETH|SOL|XRP|DOGE)15M: )?Kalshi HTTP 429(?:$|[ ;(])/.test(text)) return "kalshi-rate-limit";
  if (stage === "spot_ingest" && text === "Spot candle ingestion did not pass freshness and integrity checks") return "spot-ingestion-integrity";
  if (stage === "paper_settle" && text === "Official settlement did not pass integrity checks") return "settlement-integrity";
  if (stage === "paper_checkpoint") {
    if (text.startsWith("records insert:") || text.startsWith("checkpoint lookup:") || text === "Checkpoint stored; data-quality diagnostics write failed") return "checkpoint-storage";
    if (text === "Precise run started after the checkpoint grace period") return "capture-window-expired";
    if (text === "No active Kalshi crypto contracts") return "no-active-market";
    if (text === "Paper capture incomplete; unusable contracts were not entered") return "capture-incomplete";
  }
  return "unknown";
}

/** Project only fixed reason codes from recent rows; raw errors never leave this view model. */
export function paperHealthReadout(stage: PaperHealthStage, rows: readonly PaperRunRow[], now: number): PaperHealthSnapshot {
  const snapshot = paperHealth(stage,rows[0] ?? null,now);
  if (snapshot.status === "unavailable") return snapshot;
  for (const row of rows) {
    if (row.ok !== false || row.finished_at === null) continue;
    const end = Date.parse(row.finished_at);
    if (now - end > RECENT_FAILURE_MS || !["failed","stale"].includes(paperHealth(stage,row,now).status)) continue;
    const failure: PaperHealthFailure = {finishedAt:row.finished_at,code:paperFailureCode(stage,row.error)};
    return {...snapshot,recentFailure:failure};
  }
  return snapshot;
}
