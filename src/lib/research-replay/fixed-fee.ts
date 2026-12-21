// Offline, single hypothetical BUY only. Nothing in production imports this.
function ceilDiv(n: bigint, d: bigint): bigint {
  return (n + d - 1n) / d;
}

export function singleBuyEstimate(input: {
  price4: bigint; quantity2: bigint;
  // Explicit rational rate (e.g. 7/100), already incorporating the verified multiplier.
  rateNumerator: bigint; rateDenominator: bigint;
  grid: "direct" | "non-direct";
}) {
  const {price4,quantity2,rateNumerator,rateDenominator,grid}=input;
  if (price4<=0n || price4>=10_000n || quantity2<=0n || rateNumerator<0n ||
      rateDenominator<=0n || rateNumerator>rateDenominator || (grid!=="direct" && grid!=="non-direct")) return null;
  const considerationMicros=price4*quantity2;
  const tradeFeeMicros=ceilDiv(rateNumerator*quantity2*price4*(10_000n-price4),rateDenominator*10_000n);
  const gridMicros=grid==="direct" ? 100n : 10_000n;
  const costMicros=ceilDiv(considerationMicros+tradeFeeMicros,gridMicros)*gridMicros;
  return {considerationMicros,tradeFeeMicros,costMicros,effectiveFeeMicros:costMicros-considerationMicros};
}
