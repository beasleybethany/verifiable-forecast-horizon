/** Require complete, ordered, unique historical evidence before fitting.
 * A failed page or count mismatch is an unavailable dataset, not a smaller
 * valid sample. Missing provider minutes remain subject to existing feature gates. */
export function completeTrainingRows<T>(
  results: readonly PromiseSettledResult<T[]>[],
  expected: number,
  pageSize: number,
  timestamp: (row: T) => number,
): T[] {
  if (!Number.isSafeInteger(expected) || expected < 0 || !Number.isSafeInteger(pageSize) || pageSize <= 0 ||
      results.length !== Math.ceil(expected / pageSize)) {
    throw new Error("Historical training pagination invalid");
  }
  const rows: T[] = [];
  let last = -Infinity;
  for (const [i, result] of results.entries()) {
    if (result.status !== "fulfilled") throw new Error("Historical training page failed");
    if (result.value.length !== Math.min(pageSize, expected - i * pageSize)) {
      throw new Error("Historical training page count mismatch");
    }
    for (const row of result.value) {
      const t = timestamp(row);
      if (!Number.isSafeInteger(t) || t <= last) throw new Error("Historical training timestamps invalid or duplicated");
      last = t;
      rows.push(row);
    }
  }
  return rows;
}
