export type KalshiAuthStatus = "authenticated" | "rejected" | "not_configured" | "invalid_key";

export const AUTH_LABEL: Record<KalshiAuthStatus, string> = {
  authenticated: "Kalshi key verified",
  rejected: "Kalshi key rejected",
  not_configured: "No Kalshi key",
  invalid_key: "Kalshi key unreadable",
};
