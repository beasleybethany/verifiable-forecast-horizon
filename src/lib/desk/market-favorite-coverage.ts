// Bounded reads continue to respect provider backoff. Vary which series get
// the first available slots without changing any quote or entry decisions.
import { FAVORITE_WINDOW_MS } from "./market-favorite";

export function rotateFavoriteSeries<T>(series: readonly T[], windowStart: number): T[] {
  if (series.length < 2 || !Number.isSafeInteger(windowStart) ||
      windowStart < 0 || windowStart % FAVORITE_WINDOW_MS !== 0) return [...series];
  const index = (windowStart / FAVORITE_WINDOW_MS) % series.length;
  return [...series.slice(index), ...series.slice(0,index)];
}
