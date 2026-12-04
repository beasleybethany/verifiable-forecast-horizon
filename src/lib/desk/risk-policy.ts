// Pure risk policy shared by the owner order gate and the protective-exit worker.
// Values are deliberately conservative and expressed in cents/basis points.
export const RISK_POLICY = {
  stopLossBps: 3_000,
  takeProfitBps: 5_000,
  trailingStopBps: 2_000,
  hardStopMultiplier: 2,
  minMoveCents: 5,
  minEntryPriceCents: 10,
  maxEntryPriceCents: 90,
  confirmPolls: 2,
  maxContractsPerOrder: 10,
  maxPositionCostCents: 2_500,
  maxLossPerTradeCents: 800,
  maxDailyLossCents: 5_000,
  maxOpenPositions: 5,
  maxSpreadCents: 10,
} as const;

export type ProtectionLevels = {
  stopLossCents: number;
  takeProfitCents: number;
};

export type ProtectionMeta = ProtectionLevels & {
  hardStopCents: number;
  highWaterCents: number;
  trailingStopBps: number;
};

function clampCents(value: number): number {
  return Math.min(99, Math.max(1, Math.round(value)));
}

/** Safe defaults used when a demo form leaves one or both levels blank. */
export function defaultProtectionLevels(entryPriceCents: number): ProtectionLevels {
  const stopDistance = Math.max(Math.round(entryPriceCents * RISK_POLICY.stopLossBps / 10_000), RISK_POLICY.minMoveCents);
  const takeDistance = Math.max(Math.round(entryPriceCents * RISK_POLICY.takeProfitBps / 10_000), RISK_POLICY.minMoveCents);
  return {
    stopLossCents: clampCents(entryPriceCents - stopDistance),
    takeProfitCents: clampCents(entryPriceCents + takeDistance),
  };
}

export function normalizeProtectionLevels(
  entryPriceCents: number,
  stopLossCents?: number,
  takeProfitCents?: number,
): ProtectionLevels {
  const defaults = defaultProtectionLevels(entryPriceCents);
  return {
    stopLossCents: stopLossCents ?? defaults.stopLossCents,
    takeProfitCents: takeProfitCents ?? defaults.takeProfitCents,
  };
}

export function protectionMeta(
  entryPriceCents: number,
  stopLossCents?: number,
  takeProfitCents?: number,
): ProtectionMeta {
  const levels = normalizeProtectionLevels(entryPriceCents, stopLossCents, takeProfitCents);
  const stopDistance = entryPriceCents - levels.stopLossCents;
  return {
    ...levels,
    hardStopCents: Math.max(1, entryPriceCents - RISK_POLICY.hardStopMultiplier * stopDistance),
    highWaterCents: entryPriceCents,
    trailingStopBps: RISK_POLICY.trailingStopBps,
  };
}

/** Trailing protection activates only after the position makes a new high. */
export function trailingStopCents(highWaterCents: number, entryPriceCents: number, trailingStopBps: number = RISK_POLICY.trailingStopBps): number | null {
  if (highWaterCents <= entryPriceCents) return null;
  const distance = Math.max(Math.round(highWaterCents * trailingStopBps / 10_000), RISK_POLICY.minMoveCents);
  return Math.max(1, highWaterCents - distance);
}

export type EntryRiskInput = {
  count: number;
  entryPriceCents: number;
  stopLossCents?: number | undefined;
  takeProfitCents?: number | undefined;
  spreadCents?: number | null;
  askCents?: number | null;
  openPositions: number;
  realizedDailyPnlCents: number;
};

/** Returns a user-safe refusal reason, or null when all hard caps pass. */
export function entryRiskError(input: EntryRiskInput): string | null {
  if (!Number.isSafeInteger(input.count) || input.count < 1 || input.count > RISK_POLICY.maxContractsPerOrder) {
    return `Contract count must be between 1 and ${RISK_POLICY.maxContractsPerOrder}`;
  }
  if (input.entryPriceCents < RISK_POLICY.minEntryPriceCents || input.entryPriceCents > RISK_POLICY.maxEntryPriceCents) {
    return `Entry price must be between ${RISK_POLICY.minEntryPriceCents}¢ and ${RISK_POLICY.maxEntryPriceCents}¢`;
  }
  if (input.count * input.entryPriceCents > RISK_POLICY.maxPositionCostCents) {
    return `Position cost exceeds the ${RISK_POLICY.maxPositionCostCents}¢ cap`;
  }
  const levels = normalizeProtectionLevels(input.entryPriceCents, input.stopLossCents, input.takeProfitCents);
  if (levels.stopLossCents >= input.entryPriceCents) return "Stop loss must be below the entry price";
  if (levels.takeProfitCents <= input.entryPriceCents) return "Take profit must be above the entry price";
  if (input.count * (input.entryPriceCents - levels.stopLossCents) > RISK_POLICY.maxLossPerTradeCents) {
    return `Normal-stop risk exceeds the ${RISK_POLICY.maxLossPerTradeCents}¢ cap`;
  }
  if (input.spreadCents != null && input.spreadCents > RISK_POLICY.maxSpreadCents) {
    return `Bid/ask spread exceeds ${RISK_POLICY.maxSpreadCents}¢`;
  }
  if (input.askCents != null && input.entryPriceCents < input.askCents) {
    return `Limit price is below the current ${input.askCents}¢ ask`;
  }
  if (input.openPositions >= RISK_POLICY.maxOpenPositions) {
    return `Maximum of ${RISK_POLICY.maxOpenPositions} open positions reached`;
  }
  if (input.realizedDailyPnlCents <= -RISK_POLICY.maxDailyLossCents) {
    return "Daily loss limit reached; new entries are disabled until the next UTC day";
  }
  return null;
}

export function realizedPnlCents(entryPriceCents: number, exitPriceCents: number, filledCount: number): number {
  return Math.round((exitPriceCents - entryPriceCents) * filledCount);
}
