import { describe, expect, it, vi } from "vitest";
import { walkForward, type WalkForwardResult } from "./model";
import { runTrain } from "./train.server";
import type { Admin } from "./server/admin";

vi.mock("./model", async (original) => ({
  ...(await original<typeof import("./model")>()),
  walkForward: vi.fn(),
}));
vi.mock("./training-read-integrity", async (original) => ({
  ...(await original<typeof import("./training-read-integrity")>()),
  verifiedTrainingSamples: vi.fn(() => ({ samples: [], excluded: 0, bars: 1 })),
}));

const now = Date.UTC(2027, 0, 1, 12);
const passing = {
  ok: true, passed: true, final: {},
  modelBrier: 0.1, baselineBrier: 0.2, brierImprovement: 0.1,
  modelLogloss: 0.3, baselineLogloss: 0.4,
  calibration: { eceModel: 0.01, eceBaseline: 0.02, model: [], baseline: [] },
  falseSignal: { model: { n: 100, rate: 0.1 }, baseline: { n: 100, rate: 0.2 } },
  gateReasons: [], folds: [], nSamples: 600, nWindows: 150,
} as unknown as WalkForwardResult;

function mockAdmin(models: unknown[] = []) {
  const inserts = vi.fn();
  const updates = vi.fn();
  const from = vi.fn((table: string) => {
    const query = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(), lt: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: table === "models" ? models : [], error: null }),
      range: vi.fn().mockResolvedValue({ data: [{ t: new Date(now - 60_000).toISOString(), o: 1, h: 1, l: 1, c: 1, v: 1 }], error: null }),
      single: vi.fn().mockResolvedValue({ data: { id: "candidate" }, error: null }),
      insert: (value: unknown) => { inserts(table, value); return query; },
      update: (value: unknown) => { updates(table, value); return query; },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], count: 1, error: null }).then(resolve),
    };
    return query;
  });
  return { admin: { from } as unknown as Admin, inserts, updates };
}

describe("model training is research-only", () => {
  it.each([false, true])("keeps a passing candidate experimental with existing production=%s", async (existing) => {
    vi.mocked(walkForward).mockReturnValue(passing);
    const previous = existing ? [
      { id: "prod", asset: "BTC", status: "current_production", trained_at: new Date(now - 48 * 3600_000).toISOString(), metrics: { brierImprovement: 0.01 } },
      { id: "prev", asset: "BTC", status: "previous_production", trained_at: new Date(now - 72 * 3600_000).toISOString() },
      ...["ETH", "SOL", "XRP", "DOGE"].map(asset => ({ asset, status: "experimental", trained_at: new Date(now).toISOString() })),
    ] : [];
    const { admin, inserts, updates } = mockAdmin(previous);
    const result = await runTrain(admin, now);
    expect(result).toMatchObject({ passed: true, promoted: false });
    expect(inserts).toHaveBeenCalledWith("models", expect.objectContaining({ status: "experimental", validated: true, notes: expect.stringContaining("review") }));
    expect(inserts).toHaveBeenCalledWith("validation_runs", expect.objectContaining({ passed: true }));
    expect(updates).not.toHaveBeenCalled();
    const events = inserts.mock.calls.find(([table]) => table === "model_events")?.[1];
    expect(events).toEqual([expect.objectContaining({ event: "validated" })]);
  });

  it("retains rejected candidates and never updates existing model statuses", async () => {
    vi.mocked(walkForward).mockReturnValue({ ...passing, passed: false, gateReasons: ["fixture rejection"] });
    const { admin, inserts, updates } = mockAdmin();
    expect(await runTrain(admin, now)).toMatchObject({ passed: false, promoted: false });
    expect(inserts).toHaveBeenCalledWith("models", expect.objectContaining({ status: "rejected", validated: false }));
    expect(updates).not.toHaveBeenCalled();
  });
});
