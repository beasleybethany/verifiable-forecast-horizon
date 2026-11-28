import { beforeEach, describe, expect, it, vi } from "vitest";
import { settlePending } from "./settle.server";
import { kalshiGet } from "../kalshi.server";
import { rulesHash } from "./markets.server";
import { persistFencedSettlements } from "./settlement-persistence.server";
import type { Admin } from "./server/admin";

vi.mock("../kalshi.server", () => ({ kalshiGet: vi.fn() }));
vi.mock("./markets.server", () => ({
  num: (v: unknown) => v == null ? null : Number(v),
  rulesHash: vi.fn(),
}));
vi.mock("./settlement-persistence.server", () => ({ persistFencedSettlements: vi.fn() }));
vi.mock("./explain", () => ({ buildPost: vi.fn(() => null) }));

const start = "2026-11-27T12:00:00Z", end = "2026-11-27T12:15:00Z", now = Date.parse(end) + 60_000;
const hash = "a".repeat(64), ticker = "KXBTC15M-SYNTHETIC";
const market = { ticker, market_type: "binary", status: "finalized", result: "yes", strike_type: "greater_or_equal",
  rules_primary: "If the price is at least the strike, the market resolves to Yes.", floor_strike: 100,
  open_time: start, close_time: end, expiration_value: "101", settlement_value_dollars: "1" };
const row = { id: "good", ticker, asset: "BTC", minute: 3, missed: false, signal: "NO SIGNAL",
  direction: "UP", side: null, would_side: null, would_edge: null, entry_price: null, fees: null,
  window_start: start, window_end: end, reference: 100, rules_sha256: hash };
function mockAdmin(rows: unknown[] | null) {
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), lt: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValueOnce({ data: rows, error: null }).mockResolvedValue({ data: [], error: null }) };
  return { from: vi.fn().mockReturnValue(query) } as unknown as Admin;
}
describe("settlement provenance with fenced persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(rulesHash).mockResolvedValue(hash);
    vi.mocked(kalshiGet).mockResolvedValue({ body: { markets: [market] }, url: "https://example.invalid/markets", signed: false } as never);
    vi.mocked(persistFencedSettlements).mockResolvedValue(1);
  });
  it("holds mismatched rows while allowing verified siblings", async () => {
    const admin = mockAdmin([row, { ...row, id: "bad", rules_sha256: "b".repeat(64) }]);
    const result = await settlePending(admin, now, "owner");
    expect(result.settled).toBe(1);
    expect(result.checks).toEqual(expect.arrayContaining([expect.objectContaining({ fingerprint: "settlement_provenance:bad", ok: false, blocks: true })]));
    expect(persistFencedSettlements).toHaveBeenCalledWith(admin, "owner", [expect.objectContaining({ id: "good" })], [expect.objectContaining({ ticker })], [expect.objectContaining({ ticker })]);
  });
  it("does not persist a batch without matching capture evidence", async () => {
    const result = await settlePending(mockAdmin([{ ...row, reference: null }]), now, "owner");
    expect(result.settled).toBe(0);
    expect(persistFencedSettlements).not.toHaveBeenCalled();
  });
  it("rejects missing database results", async () => {
    await expect(settlePending(mockAdmin(null), now, "owner")).rejects.toThrow("Pending settlement lookup unavailable");
    expect(kalshiGet).not.toHaveBeenCalled();
  });
  it("rejects duplicate market payloads without writing", async () => {
    vi.mocked(kalshiGet).mockResolvedValue({ body: { markets: [market, market] }, url: "https://example.invalid/markets", signed: false } as never);
    await expect(settlePending(mockAdmin([row]), now, "owner")).rejects.toThrow("Duplicate market in settlement response");
    expect(persistFencedSettlements).not.toHaveBeenCalled();
  });
});
