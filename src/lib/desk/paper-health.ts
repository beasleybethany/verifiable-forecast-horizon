import { classifyWorkerHeartbeat, type HeartbeatRow, type WorkerHeartbeatSnapshot } from "./worker-heartbeat";

export const PAPER_HEALTH_STAGES = {
  spot_ingest: { label: "Crypto price collection", staleMs: 180_000 },
  paper_checkpoint: { label: "Automatic paper checks", staleMs: 480_000 },
  paper_settle: { label: "Model settlement checks", staleMs: 420_000 },
  paper_favorite_capture: { label: "Market-favorite paper checks", staleMs: 18 * 60_000 },
  paper_favorite_settle: { label: "Market-favorite settlement checks", staleMs: 420_000 },
} as const;

export type PaperHealthStage = keyof typeof PAPER_HEALTH_STAGES;
export type PaperHealthSnapshot = WorkerHeartbeatSnapshot & { stage: PaperHealthStage };

export function paperHealth(stage: PaperHealthStage, row: HeartbeatRow | null, now: number): PaperHealthSnapshot {
  const snapshot = classifyWorkerHeartbeat(row, now, PAPER_HEALTH_STAGES[stage].staleMs);
  return { stage, ...snapshot };
}
