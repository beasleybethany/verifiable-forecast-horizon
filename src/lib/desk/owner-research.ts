// Owner identity boundary for private research and trading controls. Trading capability is checked separately by trading.functions.ts.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isConfiguredOwner(verifiedUserId: unknown, configuredOwnerId: unknown): boolean {
  return typeof verifiedUserId==="string" && typeof configuredOwnerId==="string" &&
    UUID.test(verifiedUserId) && UUID.test(configuredOwnerId) &&
    verifiedUserId.toLowerCase()===configuredOwnerId.toLowerCase();
}
export function ownerResearchStatus(verifiedUserId: unknown, configuredOwnerId: unknown) {
  if(!isConfiguredOwner(verifiedUserId,configuredOwnerId)) throw new Error("Owner access required");
  return {mode:"Off" as const,demoAvailable:false,liveAvailable:false,executionEnabled:false,accountAvailable:false};
}
