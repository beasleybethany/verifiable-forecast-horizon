import type { AssetId } from "./assets";
import type { CapturedTargetEvidence } from "./official-target";
import type { Direction, Guards } from "./forecast";
import type { KalshiAuthStatus } from "./auth-status";

export interface MarketView {
  asset: AssetId;
  series: string;
  ticker: string;
  title: string;
  status: string;
  windowStart: number;
  windowEnd: number;
  reference: number | null;
  targetReference?: CapturedTargetEvidence;
  yesAsk: number | null;
  noAsk: number | null;
  yesBid: number | null;
  noBid: number | null;
  yesAskSize: number | null;
  volume: number | null;
  rulesPrimary: string;
  rulesSha256: string;
  yesDirection: Direction | null;
  mappingVerified: boolean;
  verificationNote: string;
  settlementIndex: string;
  settlementAvgSec: number;
  sourceUrl: string;
  fetchedAt: number;
}

export interface DeskState {
  type: "state";
  serverNow: number;
  kalshiAuth: KalshiAuthStatus;
  signedRequests: boolean;
  markets: MarketView[];
  guards: Record<string, Guards>;
  errors: string[];
  marketCooldownMs?: number;
  latencyMs: number;
  checkpointsWritten: number;
  settlementsWritten: number;
}

export interface Candle {
  t: number; // ms, bucket start
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}
