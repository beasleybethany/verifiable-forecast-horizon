export type KalshiAuthStatus = "checking" | "authenticated" | "rejected" | "not_configured" | "invalid_key" | "unavailable" | "rate_limited";

export const AUTH_LABEL: Record<KalshiAuthStatus, string> = {
  checking: "Checking Kalshi key…",
  authenticated: "Kalshi key verified",
  rejected: "Kalshi key rejected",
  not_configured: "No Kalshi key",
  invalid_key: "Kalshi key unreadable",
  unavailable: "Kalshi key check unavailable",
  rate_limited: "Kalshi key check rate limited",
};
