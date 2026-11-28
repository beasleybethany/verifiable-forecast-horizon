// A failed renewal is sticky for the invocation: no automatic retry can
// restore ownership after a gap. This is not a transactional write fence.
export function createLeaseMonitor(renew: () => Promise<boolean>, intervalMs = 60_000) {
  let lost = false;
  let stopped = false;
  let inFlight: Promise<void> | null = null;
  const tick = () => {
    if (stopped || lost || inFlight) return;
    inFlight = Promise.resolve().then(renew).then((ok) => {
      if (ok !== true) lost = true;
    }).catch(() => { lost = true; }).finally(() => { inFlight = null; });
  };
  const timer = setInterval(tick, intervalMs);
  return {
    async assertOwned() {
      // Wait for any in-flight renewal before starting another stage.
      await inFlight;
      if (lost || stopped) throw new Error("Worker lease renewal failed; stopping invocation");
    },
    async stop() {
      stopped = true;
      clearInterval(timer);
      await inFlight;
    },
  };
}
