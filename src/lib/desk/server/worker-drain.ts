// The Node HTTP adapter can keep explicit work alive even if the scheduler's
// connection drops during shutdown. Track only work the authenticated route
// already started; do not start/retry work or release another worker's lease.
export function trackWorkerDrain<T>(request: Request, work: Promise<T>): Promise<T> {
  const candidate = request as Request & {waitUntil?: (promise: Promise<unknown>) => void};
  if (typeof candidate.waitUntil === "function") {
    // The route still owns error reporting. Do not duplicate rejection logs
    // or change the response if the optional host hook is unavailable.
    try { candidate.waitUntil(work.then(() => undefined, () => undefined)); }
    catch { /* Still await the original result. */ }
  }
  return work;
}
