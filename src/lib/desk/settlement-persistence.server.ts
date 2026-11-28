import { asJson, type Admin } from "./server/admin";

export async function persistFencedSettlements(admin: Admin, ownerToken: string, updates: Record<string, unknown>[], audits: Record<string, unknown>[], windows: Record<string, unknown>[]): Promise<number> {
  const { data, error } = await admin.rpc("persist_worker_settlements", {
    p_owner_token: ownerToken, p_updates: asJson(updates), p_audits: asJson(audits), p_windows: asJson(windows),
  });
  if (error || typeof data !== "number" || !Number.isInteger(data) || data < 0 || data > updates.length) {
    throw new Error("Fenced settlement persistence failed");
  }
  return data;
}
