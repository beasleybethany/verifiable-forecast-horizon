// Server-only trading environment resolution.
// Research, paper and demo are available only through their explicit server-side paths.
// This build is research-only: live execution is hard-disabled regardless of secrets or arm flags.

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
    orderPathEnabled: boolean;
  };
  live: {
    status: CredentialStatus;
    host: "https://external-api.kalshi.com";
    armed: boolean;
    orderPathEnabled: boolean;
  };
  notes: string[];
};

// This build is research-only. Keeping this hard constant at false prevents a
// cloud secret or accidental environment change from enabling live execution.
export const LIVE_EXECUTION_ENABLED = false as const;
export const DEMO_EXECUTION_ENABLED = false as const;

function present(v: string | undefined): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function normalizePem(pem: string | undefined): string {
  return (pem ?? "").replace(/\\n/g, "\n").trim();
}

/** Collect every non-empty production/live key id alias. */
export function productionKeyIds(env: NodeJS.ProcessEnv = process.env): string[] {
  const ids = [env["KALSHI_LIVE_API_KEY_ID"], env["KALSHI_API_KEY_ID"]]
    .map((v) => v?.trim())
    .filter((v): v is string => present(v));
  return [...new Set(ids)];
}

/** Collect every non-empty production/live private-key alias (normalized PEM). */
export function productionPrivateKeys(env: NodeJS.ProcessEnv = process.env): string[] {
  const pems = [env["KALSHI_LIVE_PRIVATE_KEY"], env["KALSHI_PRIVATE_KEY"]]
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

/** Resolve complete pairs only; never mix aliases or demo credentials. */
export function resolveProductionCredentials(env: NodeJS.ProcessEnv = process.env): { keyId: string; pem: string } | null {
  const pairs = [
    [env["KALSHI_LIVE_API_KEY_ID"], env["KALSHI_LIVE_PRIVATE_KEY"]],
    [env["KALSHI_API_KEY_ID"], env["KALSHI_PRIVATE_KEY"]],
  ];
  for (const [id, raw] of pairs) {
    const keyId = id?.trim();
    const pem = normalizePem(raw);
    if (present(keyId) && present(pem)) return { keyId, pem };
  }
  return null;
}

/** Resolve live credential status without exposing key material. */
export function resolveLiveCredentialStatus(env: NodeJS.ProcessEnv = process.env): CredentialStatus {
  return resolveProductionCredentials(env) ? "configured" : "not_configured";
}

/** Live orders require an explicit server-side arm flag. */
export function isLiveTradingArmed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!LIVE_EXECUTION_ENABLED) return false;
  const raw = (env["LIVE_TRADING_ARMED"] ?? "").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

/** Public, non-secret snapshot of trading environment capability. */
export function getTradingEnvSnapshot(env: NodeJS.ProcessEnv = process.env): TradingEnvSnapshot {
  const demoStatus = resolveDemoCredentialStatus(env);
  const liveStatus = resolveLiveCredentialStatus(env);
  const armed = isLiveTradingArmed(env);
  const demoEnabled = canPlaceDemoOrders(env);
  const liveEnabled = liveStatus === "configured" && armed;
  const notes: string[] = [];

  if (demoStatus === "not_configured") {
    notes.push("Demo credentials not configured (KALSHI_DEMO_API_KEY_ID / KALSHI_DEMO_PRIVATE_KEY).");
  } else if (demoStatus === "rejected_same_as_production") {
    notes.push("Demo credentials rejected: they must not match production/live keys.");
  }
  if (liveStatus === "not_configured") notes.push("Live credentials not configured.");
  if (!LIVE_EXECUTION_ENABLED) {
    notes.push("Live execution is disabled by the research-only build; LIVE_TRADING_ARMED cannot enable orders.");
  } else if (!armed) {
    notes.push("Live trading is not armed (LIVE_TRADING_ARMED is false or absent).");
  }
  notes.push("Demo order execution is disabled by the research-only build.");

  return {
    mode: "research",
    researchOnly: !demoEnabled && !liveEnabled,
    paperAvailable: true,
    demo: {
      status: demoStatus,
      host: "https://external-api.demo.kalshi.co",
      orderPathEnabled: demoEnabled,
    },
    live: {
      status: liveStatus,
      host: "https://external-api.kalshi.com",
      armed,
      orderPathEnabled: liveEnabled,
    },
    notes,
  };
}

export function canUseDemoReadPaths(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolveDemoCredentialStatus(env) === "configured";
}

export function canPlaceDemoOrders(env: NodeJS.ProcessEnv = process.env): boolean {
  return DEMO_EXECUTION_ENABLED && resolveDemoCredentialStatus(env) === "configured";
}

export function canPlaceLiveOrders(env: NodeJS.ProcessEnv = process.env): boolean {
  return LIVE_EXECUTION_ENABLED && resolveLiveCredentialStatus(env) === "configured" && isLiveTradingArmed(env);
}
