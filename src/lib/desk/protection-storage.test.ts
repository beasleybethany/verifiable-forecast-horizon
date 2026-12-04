import { describe, expect, it, vi } from "vitest";
import { ensureProtectionStorage } from "./protection.server";
import type { Admin } from "./server/admin";

describe("protection storage availability", () => {
  it("refuses unavailable storage instead of accepting a protected entry", async () => {
    const limit = vi.fn().mockResolvedValue({ error: { message: "table does not exist" } });
    const select = vi.fn().mockReturnValue({ limit });
    const from = vi.fn().mockReturnValue({ select });
    const admin = { from } as unknown as Admin;
    await expect(ensureProtectionStorage(admin)).rejects.toThrow("Protective exits are not available: table does not exist");
    expect(from).toHaveBeenCalledWith("trading_protection_plans");
  });

  it("accepts storage only after a successful availability read", async () => {
    const limit = vi.fn().mockResolvedValue({ error: null });
    const select = vi.fn().mockReturnValue({ limit });
    const from = vi.fn().mockReturnValue({ select });
    await expect(ensureProtectionStorage({ from } as unknown as Admin)).resolves.toBeUndefined();
    expect(limit).toHaveBeenCalledWith(1);
  });
});