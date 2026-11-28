/** Display-only interpretation of a research probability. Never authorizes an
 * entry, infers model validation, or substitutes a market price for evidence. */
export function closingDirection(pUp: number | null | undefined, quality: string | undefined): { direction: "UP" | "DOWN" | "NO BIAS" | "UNAVAILABLE"; probability: number | null } {
  if (pUp == null || !Number.isFinite(pUp) || pUp < 0 || pUp > 1 || (quality !== "HIGH" && quality !== "MEDIUM")) {
    return { direction: "UNAVAILABLE", probability: null };
  }
  if (pUp === 0.5) return { direction: "NO BIAS", probability: 0.5 };
  return pUp > 0.5 ? { direction: "UP", probability: pUp } : { direction: "DOWN", probability: 1 - pUp };
}
