// Server-only trading environment resolution.
// Research and paper are always available. Demo and live require separate secrets.
// Live is off by default and cannot be enabled without an explicit arm flag.
// This module never places orders and never returns secret material.

export type TradingMode = "research" | "paper" | "demo" | "live";

export type CredentialStatus =
  | "not_configured"
  | "configured"
  | "rejected_same_as_production"
  | "invalid";

export type TradingEnvSnapshot = {
  mode: TradingMode;
  researchOnly: boolean;
  paperAvailable: true;
  demo: {
    status: CredentialStatus;
    host: "https://external-api.demo.kalshi.co";
    orderPathEnabled: false;
  };
  live: {
    status: CredentialStatus;
    host: "https://external-api.kalshi.com" | "https://api.elections.kalshi.com";
    armed: boolean;
    orderPathEnabled: false;
  };
  notes: string[];
};

function present(v: string | undefined): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function normalizePem(pem: string | undefined): string {
  return (pem ?? "").replace(/\\n/g, "\n").trim();
}

/** Collect every non-empty production/live key id alias. */
export function productionKeyIds(env: NodeJS.ProcessEnv = process.env): string[] {
  const ids = [env["KALSHI_API_KEY_ID"], env["KALSHI_LIVE_API_KEY_ID"]]
    .map((v) => v?.trim())
    .filter((v): v is string => present(v));
  return [...new Set(ids)];
}

/** Collect every non-empty production/live private-key alias (normalized PEM). */
export function productionPrivateKeys(env: NodeJS.ProcessEnv = process.env): string[] {
  const pems = [env["KALSHI_PRIVATE_KEY"], env["KALSHI_LIVE_PRIVATE_KEY"]]
    .map((v) => normalizePem(v))
    .filter((v) => present(v));
  return [...new Set(pems)];
}

/** True when demo material collides with any production/live alias. */
export function demoCollidesWithProduction(
  demoId: string,
  demoPem: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (productionKeyIds(env).includes(demoId.trim())) return true;
  const normalized = normalizePem(demoPem);
  return productionPrivateKeys(env).includes(normalized);
}

/** Resolve demo credential status without ever falling back to production. */
export function resolveDemoCredentialStatus(env: NodeJS.ProcessEnv = process.env): CredentialStatus {
  const demoId = env["KALSHI_DEMO_API_KEY_ID"]?.trim();
  const demoPem = normalizePem(env["KALSHI_DEMO_PRIVATE_KEY"]);
  if (!present(demoId) || !present(demoPem)) return "not_configured";
  if (demoCollidesWithProduction(demoId, demoPem, env)) return "rejected_same_as_production";
  return "configured";
}

/** Resolve live credential status. Presence alone does not arm trading. */
export function resolveLiveCredentialStatus(env: NodeJS.ProcessEnv = process.env): CredentialStatus {
  const liveId = (env["KALSHI_LIVE_API_KEY_ID"] ?? env["KALSHI_API_KEY_ID"])?.trim();
  const livePem = normalizePem(env["KALSHI_LIVE_PRIVATE_KEY"] ?? env["KALSHI_PRIVATE_KEY"]);
  if (!present(liveId) || !present(livePem)) return "not_configured";
  return "configured";
}

/** Live trading is armed only when explicitly set. Default is false. */
export function isLiveTradingArmed(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = (env["LIVE_TRADING_ARMED"] ?? "").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

/**
 * Public, non-secret snapshot of trading environment capability.
 * Safe to surface in owner diagnostics. Never includes key material.
 */
export function getTradingEnvSnapshot(env: NodeJS.ProcessEnv = process.env): TradingEnvSnapshot {
  const demoStatus = resolveDemoCredentialStatus(env);
  const liveStatus = resolveLiveCredentialStatus(env);
  const armed = isLiveTradingArmed(env);
  const notes: string[] = [];

  if (demoStatus === "not_configured") {
    notes.push("Demo credentials not configured (KALSHI_DEMO_API_KEY_ID / KALSHI_DEMO_PRIVATE_KEY).");
  } else if (demoStatus === "rejected_same_as_production") {
    notes.push("Demo credentials rejected: must not match production/live keys.");
  }

  if (liveStatus === "not_configured") {
    notes.push("Live credentials not configured.");
  }
  if (!armed) {
    notes.push("Live trading is not armed (LIVE_TRADING_ARMED is false/absent).");
  }

  notes.push("Order placement paths are disabled in this build. Research and paper only.");

  return {
    mode: "research",
    researchOnly: true,
    paperAvailable: true,
    demo: {
      status: demoStatus,
      host: "https://external-api.demo.kalshi.co",
      orderPathEnabled: false,
    },
    live: {
      status: liveStatus,
      host: "https://api.elections.kalshi.com",
      armed,
      orderPathEnabled: false,
    },
    notes,
  };
}

/** True only when demo credentials are present, isolated from production, and order path is still intentionally off. */
export function canUseDemoReadPaths(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolveDemoCredentialStatus(env) === "configured";
}

/** Live order path remains hard-disabled in this scaffold regardless of secrets. */
export function canPlaceLiveOrders(_env: NodeJS.ProcessEnv = process.env): false {
  return false;
}
