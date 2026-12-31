// Fixed-size, monotonic telemetry for the existing worker receipt. No payloads,
// request paths or exception strings are retained. Concurrent operations overlap;
// workMs is cumulative elapsed operation time, not an additive wall-clock breakdown.
// Provider time includes response decoding; DB time includes client encoding and
// round trip; rowPreparation is synchronous filtering/mapping of in-memory rows.
type Stage = "provider" | "database" | "rowPreparation";
type StageStats = { calls: number; workMs: number; maxMs: number };
const empty = (): StageStats => ({ calls: 0, workMs: 0, maxMs: 0 });
const elapsed = (start: number, finish: number) => {
  const ms = finish - start;
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), 180_000) : 0;
};

export function createIngestTiming(clock: () => number = () => performance.now()) {
  const started = clock();
  const stages: Record<Stage, StageStats> = { provider: empty(), database: empty(), rowPreparation: empty() };
  const active = new Map<object, { stage: Stage; start: number }>();
  function begin(stage: Stage) {
    const token = {};
    const start = clock();
    active.set(token, { stage, start });
    return token;
  }
  function finish(token: object) {
    const operation = active.get(token)!;
    active.delete(token);
    record(operation.stage, operation.start);
  }
  function record(stage: Stage, start: number) {
    const ms = elapsed(start, clock());
    const stats = stages[stage];
    stats.calls++;
    stats.workMs += ms;
    stats.maxMs = Math.max(stats.maxMs, ms);
  }
  function display(stage: Stage, at: number) {
    const stats = stages[stage];
    const pending = [...active.values()].filter(operation => operation.stage === stage);
    const pendingMs = pending.map(operation => elapsed(operation.start, at));
    return {
      calls: stats.calls + pending.length,
      inFlight: pending.length,
      workMs: Math.round(stats.workMs + pendingMs.reduce((sum, ms) => sum + ms, 0)),
      maxMs: Math.round(Math.max(stats.maxMs, ...pendingMs)),
    };
  }
  return {
    async measure<T>(stage: Stage, operation: () => PromiseLike<T> | T): Promise<T> {
      const token = begin(stage);
      try { return await operation(); }
      finally { finish(token); }
    },
    measureSync<T>(stage: Stage, operation: () => T): T {
      const token = begin(stage);
      try { return operation(); }
      finally { finish(token); }
    },
    snapshot() {
      const at = clock();
      return {
        wallMs: Math.round(elapsed(started, at)),
        provider: display("provider", at),
        database: display("database", at),
        rowPreparation: display("rowPreparation", at),
      };
    },
  };
}
