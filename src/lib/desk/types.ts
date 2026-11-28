import type { AssetId } from "./assets";
import type { Direction, Guards } from "./forecast";
import type { KalshiAuthStatus } from "./auth-status";
import type { ContractFeeEvidence } from "./contract-fees";

export interface MarketView {
  asset: AssetId;
  series: string;
  ticker: string;
  feeEvidence?: ContractFeeEvidence | null;
  title: string;
  status: string;
  windowStart: number;
  windowEnd: number;
  reference: number | null;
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
