import { asJson, type Admin } from "./server/admin";

export async function persistFencedIngestion(admin: Admin, ownerToken: string, candles: Record<string, unknown>[], windows: Record<string, unknown>[]) {
  const { data, error } = await admin.rpc("persist_worker_ingestion", {
    p_owner_token: ownerToken, p_candles: asJson(candles), p_windows: asJson(windows),
  });
  if (error || !data || typeof data !== "object" || Array.isArray(data)) throw new Error("Fenced ingestion persistence failed");
  const c = data["candles"], w = data["windows"];
  if (typeof c !== "number" || !Number.isInteger(c) || c < 0 || c > candles.length ||
      typeof w !== "number" || !Number.isInteger(w) || w < 0 || w > windows.length) {
    throw new Error("Fenced ingestion persistence returned invalid counts");
  }
  return { candles: c, windows: w };
}
