// Isolated prospective parser; based on verified Kalshi finalized 15-minute single-asset shapes.
// Not wired into Horizon production. Unknown or contradictory evidence fails closed.
const VERIFIED_SERIES: Readonly<Record<string, number>> = {
  KXBTC15M: 2, KXETH15M: 2, KXSOL15M: 4, KXXRP15M: 4, KXDOGE15M: 7,
  KXZEC15M: 4, KXHYPE15M: 4, KXBNB15M: 2, KXNEAR15M: 4,
  KXWTI15M: 2, KXGOLD15M: 2, KXSILVER15M: 3,
  KXCOPPER15M: 5, KXPLATINUM15M: 3, KXPALLADIUM15M: 3, KXNATGAS15M: 5, KXBRENT15M: 2,
};
type Source = "CUSTOM_VERIFIED" | "TOP_LEVEL_VERIFIED";
export type ResolvedTarget = { ok: true; exact: string; units: string; decimals: number; source: Source; comparator: "greater_or_equal" } |
  { ok: false; reason: string };

const bad = (reason: string): ResolvedTarget => ({ok:false,reason});
function object(v: unknown): v is Record<string,unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
// Decimal parse without floating-point arithmetic, exponent or permissive Number coercion.
function units(v: string, scale: number): bigint | null {
  if (v.length > 40 || !/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(v)) return null;
  const [whole, fraction = ""] = v.split(".");
  if (fraction.length > scale) return null;
  const n = BigInt(whole!) * 10n ** BigInt(scale) + BigInt(fraction.padEnd(scale,"0") || "0");
  return n > 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? n : null;
}
function subtitleUnits(v: unknown, scale: number): bigint|null {
  if (typeof v !== "string" || v.length>100) return null;
  // Thousands separators must be in exact 3-digit groups; never strip arbitrary punctuation.
  const m = /^Target Price: \$((?:0|[1-9][0-9]*|[1-9][0-9]{0,2}(?:,[0-9]{3})+)(?:\.[0-9]+)?)$/i.exec(v);
  if (!m || (m[1]!.split(".")[1] ?? "").length!==scale) return null;
  return units(m[1]!.replaceAll(",",""),scale);
}
function renderUnits(n:bigint,scale:number):string {
  const s=n.toString().padStart(scale+1,"0");
  return scale===0?s:s.slice(0,-scale)+"."+s.slice(-scale);
}
function topLevel(v:unknown,scale:number):bigint|null {
  if (typeof v !== "number" || !Number.isFinite(v) || v<=0) return null;
  return units(String(v),scale);
}
export function resolveOfficialTarget(raw:unknown,series:string):ResolvedTarget {
  if (!object(raw) || !Object.hasOwn(VERIFIED_SERIES,series)) return bad("UNSUPPORTED_SERIES");
  if (typeof raw["ticker"]!=="string"||!raw["ticker"].startsWith(series+"-")||raw["market_type"]!=="binary" ||
    raw["strike_type"]!=="greater_or_equal" || typeof raw["rules_primary"]!=="string" ||
    !/\bis at least\b/i.test(raw["rules_primary"]) || !/resolves to Yes/i.test(raw["rules_primary"])) return bad("UNVERIFIED_RULE");
  if(raw["cap_strike"]!=null || raw["functional_strike"]!=null) return bad("UNVERIFIED_STRIKE_SHAPE");
  const decimals=VERIFIED_SERIES[series]!;
  const metadata=raw["custom_strike"];
  if (!object(metadata) || metadata["round_digits"]!==String(decimals)) return bad("UNVERIFIED_PRECISION");
  if (Object.hasOwn(metadata,"strike_type") && metadata["strike_type"]!==raw["strike_type"]) return bad("COMPARATOR_CONFLICT");
  const yes=subtitleUnits(raw["yes_sub_title"],decimals);
  if (yes===null) return bad("INVALID_TARGET_SUBTITLE");
  const no=typeof raw["no_sub_title"]==="string" && raw["no_sub_title"]!=="Target price: TBD"
    ?subtitleUnits(raw["no_sub_title"],decimals):null;
  if (typeof raw["no_sub_title"]==="string" && /^Target Price: \$/i.test(raw["no_sub_title"]) && (no==null||no!==yes)) return bad("SUBTITLE_CONFLICT");
  let n:bigint|null, source:Source;
  if (series==="KXDOGE15M") {
    if(metadata["strike_type"]!==raw["strike_type"] || typeof metadata["floor_strike"]!=="string" ||
        (metadata["floor_strike"].split(".")[1]??"").length!==decimals) return bad("CUSTOM_TARGET_MISSING");
    n=units(metadata["floor_strike"],decimals);
    // Verified 424/424 official payloads: top level truncates exactly to six decimal places.
    const top=topLevel(raw["floor_strike"],6);
    if(n===null||top===null||n/10n!==top) return bad("TOP_CUSTOM_CONFLICT");
    source="CUSTOM_VERIFIED";
  } else {
    // Other verified single-asset series had no custom floor; reject surprise overrides.
    if(Object.hasOwn(metadata,"floor_strike")) return bad("UNEXPECTED_CUSTOM_TARGET");
    n=topLevel(raw["floor_strike"],decimals);
    if(n===null) return bad("INVALID_TOP_LEVEL_TARGET");
    source="TOP_LEVEL_VERIFIED";
  }
  if(n!==yes) return bad("SUBTITLE_CONFLICT");
  return {ok:true,exact:renderUnits(n,decimals),units:n.toString(),decimals,source,comparator:"greater_or_equal"};
}
// Format only verified exact string; no float rounding or zero-padding of legacy captures.
export function formatExactTarget(resolved:ResolvedTarget):string {
  return resolved.ok?"$"+resolved.exact:"Unavailable";
}
// Compare official outcome against exact target with integer units. Does not change observed result.
export function corroborateOfficialSettlement(target:ResolvedTarget,expiration:unknown,result:unknown,payout:unknown):boolean {
  if(!target.ok || typeof expiration!=="string" || (result!=="yes" && result!=="no"))return false;
  if((expiration.split(".")[1]??"").length!==target.decimals)return false;
  const n=units(expiration,target.decimals);
  if(n===null)return false;
  const strike=BigInt(target.units);
  if((n>=strike)!==(result==="yes"))return false;
  const expected=result==="yes"?"1.0000":"0.0000";
  return payout===expected;
}

// A versioned, JSON-safe evidence envelope, written only on new captures.
export type CapturedTargetEvidence = { version: 1; exact: string; units: string; decimals: number; source: Source; comparator: "greater_or_equal" };
export function captureTarget(target: ResolvedTarget): CapturedTargetEvidence | undefined {
  if (!target.ok) return undefined;
  const {exact,units,decimals,source,comparator}=target;
  return {version:1,exact,units,decimals,source,comparator};
}
export function hasCapturedTarget(inputs: unknown): boolean {
  return object(inputs) && Object.hasOwn(inputs,"targetReference");
}
export function recordedTarget(inputs: unknown, series: string, numeric: number | null): CapturedTargetEvidence | null {
  if (!object(inputs) || !object(inputs["targetReference"])) return null;
  const x=inputs["targetReference"];
  const decimals=VERIFIED_SERIES[series];
  const source:Source=series==="KXDOGE15M"?"CUSTOM_VERIFIED":"TOP_LEVEL_VERIFIED";
  if (x["version"]!==1 || decimals===undefined || x["decimals"]!==decimals ||
    x["source"]!==source ||
    x["comparator"]!=="greater_or_equal" || typeof x["exact"]!=="string" || typeof x["units"]!=="string" ||
    (x["exact"].split(".")[1]??"").length!==decimals || numeric==null || Number(x["exact"])!==numeric) return null;
  const n=units(x["exact"],decimals);
  if(n===null||n.toString()!==x["units"])return null;
  return {version:1,exact:x["exact"],units:x["units"],decimals,source,comparator:"greater_or_equal"};
}
export function sameTarget(a: CapturedTargetEvidence, b: CapturedTargetEvidence): boolean {
  return a.version===b.version && a.exact===b.exact && a.units===b.units && a.decimals===b.decimals && a.source===b.source && a.comparator===b.comparator;
}
// Never infer exact provenance by padding an old numeric target.
export function exactTargetLabel(evidence: CapturedTargetEvidence | undefined):string|null {
  if (!evidence) return null;
  const [whole, fraction] = evidence.exact.split(".");
  return "$"+whole!.replace(/\B(?=(?:\d{3})+(?!\d))/g,",")+(fraction!==undefined?"."+fraction:"");
}
