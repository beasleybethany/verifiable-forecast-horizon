import { asJson, type Admin } from "./server/admin";

/** The RPC owns the transaction, validates the token, and returns actual inserts. */
export async function persistFencedCheckpoints(admin: Admin, ownerToken: string, rows: Record<string, unknown>[], quality: Record<string, unknown>[]) {
  const { data, error } = await admin.rpc("persist_worker_checkpoints", {
    p_owner_token: ownerToken, p_rows: asJson(rows), p_quality: asJson(quality),
  });
  if (error || !data || typeof data !== "object" || Array.isArray(data)) throw new Error("Fenced checkpoint persistence failed");
  const written = data["written"], count = data["quality"];
  if (typeof written !== "number" || !Number.isInteger(written) || written < 0 || written > rows.length ||
      typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > quality.length ||
      (written === 0 && count !== 0)) throw new Error("Fenced checkpoint persistence returned invalid counts");
  return { written, quality: count };
}
