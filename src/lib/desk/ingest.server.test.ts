import { beforeEach, describe, expect, it, vi } from "vitest";
import { runIngest } from "./ingest.server";
import { coinbaseRange } from "../spot.server";
import { kalshiGet } from "../kalshi.server";
import { persistFencedIngestion } from "./ingestion-persistence.server";
import type { Admin } from "./server/admin";

vi.mock("../spot.server", () => ({ coinbaseRange: vi.fn() }));
vi.mock("../kalshi.server", () => ({ kalshiGet: vi.fn() }));
vi.mock("./ingestion-persistence.server", () => ({ persistFencedIngestion: vi.fn() }));

const minute = 60_000, start = Date.UTC(2026, 10, 27, 12), now = start + 30_000;
const candle = { t: start - minute, o: 100, h: 102, l: 99, c: 101, v: 10 };
describe("ingestion closed-minute boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(kalshiGet).mockResolvedValue({ body: { markets: [] } } as never);
    vi.mocked(coinbaseRange).mockResolvedValue([candle, { ...candle, t: start }, { ...candle, t: start + minute }, { ...candle, t: start - 2 * minute, c: 500 }]);
    vi.mocked(persistFencedIngestion).mockImplementation(async (_admin, _token, candles, windows) => ({ candles: candles.length, windows: windows.length }));
  });
  it("queries only closed minutes and persists neither current nor malformed candles", async () => {
    const admin = { rpc: vi.fn().mockResolvedValue({ data: { candles: {}, windows: {} }, error: null }) } as unknown as Admin;
    await runIngest(admin, now, "owner");
    expect(coinbaseRange).toHaveBeenCalled();
    for (const [, from, to] of vi.mocked(coinbaseRange).mock.calls) {
      expect(from % minute).toBe(0);
      expect(to % minute).toBe(0);
      expect(to).toBeLessThanOrEqual(start);
    }
    const rows = vi.mocked(persistFencedIngestion).mock.calls[0]![2];
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r["t"] === new Date(start - minute).toISOString() && r["c"] === 101)).toBe(true);
  });
});
