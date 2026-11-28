/** Only report a real, clean checkout SHA; never guess from a host's project status. */
declare const __FORECAST_BUILD_REVISION__: string | undefined;
export function normalizeRevision(value: unknown): string {
  return typeof value === "string" && /^[a-f0-9]{40}$/.test(value.trim()) ? value.trim() : "unavailable";
}
export function readBuildRevision(runGit: (args: string[]) => string): string {
  try {
    const revision = normalizeRevision(runGit(["rev-parse", "--verify", "HEAD^{commit}"]));
    const dirty = runGit(["status", "--porcelain", "--untracked-files=no"]).trim();
    return dirty ? "unavailable" : revision;
  } catch {
    return "unavailable";
  }
}
export function publicBuildRevision(): string {
  return normalizeRevision(typeof __FORECAST_BUILD_REVISION__ === "undefined" ? null : __FORECAST_BUILD_REVISION__);
}
