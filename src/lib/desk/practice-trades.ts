import { feeFor, hasFreshMarketQuote, DEFAULT_CONFIG } from "./forecast";
import type { PublicRecord } from "./public-research";
import type { MarketView } from "./types";

export type PracticeSide = "YES" | "NO";
export type PracticeTrade = {
  ticker: string; asset: string; rules: string; start: number; end: number;
  captured: number; side: PracticeSide; price: number; fee: number; allowance: number; imported?: true;
};

export function capturePracticeTrade(market: MarketView | undefined, side: PracticeSide, now: number, feeVerified: boolean): PracticeTrade | null {
  if (!market?.mappingVerified || !market.rulesSha256 || !market.ticker ||
      !["active", "open"].includes(market.status) || !(market.windowStart <= now && now < market.windowEnd) ||
      !hasFreshMarketQuote(market.fetchedAt, now)) return null;
  const ask = side === "YES" ? market.yesAsk : market.noAsk;
  const fee = feeFor(ask, feeVerified);
  if (ask == null || fee == null) return null;
  // One hypothetical contract; round costs up rather than suggesting a better fill.
  const price = Math.ceil(ask * 100 - 1e-9);
  const feeCents = Math.ceil(fee * 100 - 1e-9);
  const allowance = Math.ceil(DEFAULT_CONFIG.extraCost * 100 - 1e-9);
  if (price <= 0 || price + feeCents + allowance > 100) return null;
  return { ticker: market.ticker, asset: market.asset, rules: market.rulesSha256,
    start: market.windowStart, end: market.windowEnd, captured: now, side, price, fee: feeCents, allowance };
}

export function practiceOutcome(trade: PracticeTrade, records: readonly PublicRecord[]): PracticeSide | null {
  const exact = records.filter(r => r.ticker === trade.ticker && r.asset === trade.asset &&
    r.rules_sha256 === trade.rules && Date.parse(r.window_start) === trade.start && Date.parse(r.window_end) === trade.end &&
    r.settled_at != null && Date.parse(r.settled_at) >= trade.end &&
    (r.official_result === "YES" || r.official_result === "NO"));
  const result = exact[0]?.official_result;
  return (result === "YES" || result === "NO") && exact.every(r => r.official_result === result) ? result : null;
}

export function practiceCost(t: PracticeTrade): number { return t.price + t.fee + t.allowance; }

export const PRACTICE_LOG_LIMIT = 50;
export const PRACTICE_BACKUP_BYTES = 128 * 1024;

function validatedEntry(v: unknown): PracticeTrade | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const { ticker, asset, rules, start, end, captured, side, price, fee, allowance, imported } = v as PracticeTrade;
  if (![ticker, asset, rules].every(s => typeof s === "string" && s.trim().length > 0 && s.length < 200) ||
      (side !== "YES" && side !== "NO") ||
      ![start, end, captured].every(t => Number.isSafeInteger(t) && t >= 0 && t <= 8.64e15) ||
      ![price, fee, allowance].every(Number.isSafeInteger) ||
      !(start <= captured && captured < end) ||
      price <= 0 || fee < 0 || allowance < 0 || price + fee + allowance > 100) return null;
  return { ticker, asset, rules, start, end, captured, side, price, fee, allowance, ...(imported === true ? { imported: true } : {}) };
}

export function parsePracticeTrades(raw: string | null): PracticeTrade[] {
  if (!raw) return [];
  try {
    const entries: unknown = JSON.parse(raw);
    return Array.isArray(entries) ? entries.slice(0, PRACTICE_LOG_LIMIT).map(validatedEntry).filter(t => t !== null) : [];
  } catch { return []; }
}

export function serializePracticeBackup(entries: readonly PracticeTrade[]): string {
  return JSON.stringify({ format: "horizon-practice-backup", version: 1, entries }, null, 2);
}

export function mergePracticeBackup(raw: string, currentRaw: string | null):
  { entries: PracticeTrade[]; added: number; skipped: number } | { error: string } {
  const invalid = { error: "This file isn’t a supported Horizon practice backup. Nothing was changed." };
  if (raw.length > PRACTICE_BACKUP_BYTES) return invalid;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return invalid; }
  if (!parsed || typeof parsed !== "object") return invalid;
  const { format, version, entries } = parsed as Record<string, unknown>;
  if (format !== "horizon-practice-backup" || version !== 1 || !Array.isArray(entries) ||
      entries.length > PRACTICE_LOG_LIMIT) return invalid;
  const incoming = entries.map(validatedEntry);
  if (incoming.some(t => t === null)) return invalid;

  // Fail closed if the current store can't be safely round-tripped.
  const existing = parsePracticeTrades(currentRaw);
  if (currentRaw !== null) {
    try {
      const stored: unknown = JSON.parse(currentRaw);
      if (!Array.isArray(stored) || stored.length !== existing.length ||
          new Set(existing.map(t => t.ticker)).size !== existing.length) throw new Error();
    } catch { return { error: "The current log couldn’t be read safely. Nothing was changed." }; }
  }
  const merged = [...existing];
  const seen = new Set(existing.map(t => t.ticker));
  let skipped = 0;
  for (const row of incoming) {
    if (!row) continue;
    if (seen.has(row.ticker)) { skipped++; continue; }
    merged.push({ ...row, imported: true });
    seen.add(row.ticker);
  }
  if (merged.length > PRACTICE_LOG_LIMIT) return { error: "This backup would exceed the 50-entry limit. Nothing was changed." };
  return { entries: merged, added: merged.length - existing.length, skipped };
}
