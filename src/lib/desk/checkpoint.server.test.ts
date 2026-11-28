import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordCheckpoints } from "./checkpoint.server";
import { serverEvidence } from "../spot.server";
import type { Admin } from "./server/admin";
import type { MarketView } from "./types";

vi.mock("../spot.server", () => ({ serverEvidence: vi.fn() }));

const start = Date.UTC(2026, 10, 27, 12);
const market: MarketView = {
  asset: "BTC", series: "KXBTC15M", ticker: "TEST-CHECKPOINT-LOOKUP",
  title: "Synthetic test", status: "open", windowStart: start,
  windowEnd: start + 900000, reference: 100, yesAsk: 0.5, noAsk: 0.5,
  yesBid: null, noBid: null, yesAskSize: null, volume: null,
  rulesPrimary: "", rulesSha256: "test", yesDirection: "UP",
  mappingVerified: true, verificationNote: "test", settlementIndex: "test",
  settlementAvgSec: 60, sourceUrl: "", fetchedAt: start + 180000,
};

function mockAdmin(result: { data: { ticker: string; minute: number }[] | null; error: { message: string } | null }) {
  const eq = vi.fn().mockResolvedValue(result);
  const inFilter = vi.fn().mockReturnValue({ eq });
  const select = vi.fn().mockReturnValue({ in: inFilter });
  const upsert = vi.fn();
  const from = vi.fn().mockReturnValue({ select, upsert });
  return { admin: { from } as unknown as Admin, from, upsert };
}

describe("checkpoint lookup integrity", () => {
  beforeEach(() => vi.clearAllMocks());

  it("aborts on a database error before provider calls or writes", async () => {
    const { admin, from, upsert } = mockAdmin({ data: null, error: { message: "lookup unavailable" } });
    await expect(recordCheckpoints(admin, [market], start + 180000, {})).rejects.toThrow("checkpoint lookup: lookup unavailable");
    expect(from).toHaveBeenCalledTimes(1);
    expect(serverEvidence).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("does not mistake a missing response for a successful empty lookup", async () => {
    const { admin, upsert } = mockAdmin({ data: null, error: null });
    await expect(recordCheckpoints(admin, [market], start + 180000, {})).rejects.toThrow("checkpoint lookup: missing result");
    expect(serverEvidence).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("skips a checkpoint already stored by another invocation", async () => {
    const { admin, upsert } = mockAdmin({ data: [{ ticker: market.ticker, minute: 3 }], error: null });
    const result = await recordCheckpoints(admin, [market], start + 180000, {});
    expect(result.written).toBe(0);
    expect(serverEvidence).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });
  it("includes an explicit false validation flag on missed checkpoints in the bulk write", async () => {
    const { admin, upsert } = mockAdmin({ data: [], error: null });
    upsert.mockResolvedValue({ error: null });
    const now = start + 186000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      await recordCheckpoints(admin, [{...market,ticker:"TEST-MISSED-VALIDATION"}], now, {});
      expect(upsert).toHaveBeenCalledTimes(1);
      expect(upsert.mock.calls[0]?.[0]).toEqual(expect.arrayContaining([
        expect.objectContaining({ missed: true, signal: "NO SIGNAL", model_validated: false }),
      ]));
      expect(serverEvidence).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });
});
