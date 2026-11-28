// Grades pending checkpoints from Kalshi's official finalized results, classifies outcomes and writes post-mortems.
import { ASSETS } from "./assets";
import { verifyRules, type Direction } from "./forecast";
import { classifyOutcome } from "./outcomes";
import { buildPost, type PostRow } from "./explain";
import { kalshiGet } from "../kalshi.server";
import { num, rulesHash, type RawMarket } from "./markets.server";
import { fmtEt } from "./format";
import { asJson, iso, type Admin, type Check } from "./server/admin";
import { persistFencedSettlements } from "./settlement-persistence.server";
import { settlementProvenanceIssue } from "./settlement-provenance";

const COLS = "id, ticker, asset, minute, missed, signal, gate, reason, direction, side, entry_price, fees, would_side, would_edge, p_up_calibrated, p_up_baseline, yes_ask, no_ask, spot, features, regime_vol, regime_liq, model_version, window_start, window_end, rules_sha256, reference";

export async function settlePending(admin: Admin, now: number, ownerToken?: string): Promise<{ settled: number; posts: number; checks: Check[] }> {
  const checks: Check[] = [];
  const { data: pending, error } = await admin.from("records").select(COLS).eq("official_result", "PENDING").lt("window_end", iso(now - 20_000)).order("window_end", { ascending: true }).limit(400);
  if (error) throw new Error(`pending: ${error.message}`);
  if (!pending) throw new Error("Pending settlement lookup unavailable");
  if (!pending.length) return { settled: 0, posts: 0, checks };
  const tickers = [...new Set(pending.map((p) => p.ticker))].slice(0, 40);
  const r = await kalshiGet<{ markets: RawMarket[] }>(`/markets?tickers=${tickers.join(",")}`);
  const updates: Record<string, unknown>[] = [];
  const audits: Record<string, unknown>[] = [];
  const windows: Record<string, unknown>[] = [];
  const settledTickers: { m: RawMarket; asset: string; result: "YES" | "NO"; dir: Direction; strike: number | null; rows: PostRow[] }[] = [];

  const seen = new Set<string>();
  for (const m of r.body.markets) {
    if (!tickers.includes(m.ticker)) continue;
    if (seen.has(m.ticker)) throw new Error("Duplicate market in settlement response");
    seen.add(m.ticker);
    const finalized = m.market_type === "binary" && m.status === "finalized" && (m.result === "yes" || m.result === "no");
    if (!finalized) continue;
    if (m.settlement_bounds_type && m.settlement_bounds_type !== "default") continue;
    const asset = ASSETS.find((a) => m.ticker.startsWith(`${a.series}-`));
    if (!asset) continue;
    const v = verifyRules(m, asset.series);
    if (!v.yesDirection) continue;
    const result = m.result === "yes" ? "YES" : "NO";
    const sv = num(m.settlement_value_dollars);
    const expVal = num(m.expiration_value);
    const strike = num(m.floor_strike);
    const valueOk = sv == null || sv === (result === "YES" ? 1 : 0);
    const indexOk = expVal == null || strike == null || (v.yesDirection === "UP" ? expVal >= strike : expVal < strike) === (result === "YES");
    checks.push({ fingerprint: `settlement_consistency:${asset.id}`, ok: valueOk && indexOk, category: "settlement_mismatch", severity: "high", asset: asset.id, blocks: true,
      message: `${m.ticker}: official result ${result} inconsistent with settlement value ${sv} / index ${expVal} vs strike ${strike}`,
      evidence: { ticker: m.ticker, result, settlement_value: sv, expiration_value: expVal, strike } });
    if (!valueOk || !indexOk) continue; // never grade on contradictory evidence
    const dir: Direction = result === "YES" ? v.yesDirection : v.yesDirection === "UP" ? "DOWN" : "UP";
    const sha = await rulesHash(m);
    const rows = pending.filter((p) => p.ticker === m.ticker).filter((p) => {
      const issue = settlementProvenanceIssue(p, { ticker: m.ticker, asset: asset.id, rulesHash: sha, strike, openTime: m.open_time, closeTime: m.close_time });
      checks.push({ fingerprint: `settlement_provenance:${p.id}`, ok: issue === null, category: "settlement_provenance", severity: "high", asset: asset.id, blocks: true,
        message: issue ?? "Captured contract identity, rules, reference and window match finalized market", evidence: { ticker: p.ticker, record_id: p.id },
        repair: issue ? "Review captured and official evidence; never rewrite capture history to force a match" : null });
      return issue === null;
    });
    if (!rows.length) continue;
    audits.push({ ticker: m.ticker, source_url: `${r.url.split("?")[0]}/${m.ticker}`, result, rules_sha256: sha, response: asJson(m) });
    windows.push({ ticker: m.ticker, asset: asset.id, series: asset.series, open_time: m.open_time, close_time: m.close_time, strike, result: m.result, expiration_value: expVal, yes_direction: v.yesDirection, rules_sha256: sha });
    const postRows: PostRow[] = [];
    for (const p of rows) {
      const outcome = classifyOutcome(p, result, dir, rows);
      let net: number | null = null;
      if (p.side && p.entry_price != null && p.fees != null) net = p.side === result ? 1 - p.entry_price - p.fees : -(p.entry_price + p.fees);
      updates.push({ id: p.id, official_result: result, official_direction: dir, settled_at: iso(now), net_pnl: net, outcome_class: outcome });
      postRows.push({ ...p, outcome_class: outcome, net_pnl: net });
    }
    settledTickers.push({ m, asset: asset.id, result, dir, strike, rows: postRows });
  }
  if (!updates.length) return { settled: 0, posts: 0, checks };
  let n: number;
  if (ownerToken) {
    n = await persistFencedSettlements(admin, ownerToken, updates, audits, windows);
    // Education posts are a separate derived artifact, not settlement evidence.
    // On partial/replayed batches do not claim post-mortems for rows not graded here.
    if (n !== updates.length) return { settled: n, posts: 0, checks };
  } else {
    // Temporary browser compatibility until independent scheduling is verified.
    const { data, error: upErr } = await admin.rpc("apply_settlements", { p: asJson(updates) });
    if (upErr || typeof data !== "number") throw new Error("Settlement update failed");
    n = data;
    const [auditWrite, windowWrite] = await Promise.all([
      admin.from("oracle_audit").insert(audits as never),
      admin.from("kalshi_windows").upsert(windows as never, { onConflict: "ticker" }),
    ]);
    if (auditWrite.error || windowWrite.error) throw new Error("Settlement evidence persistence failed");
  }

  // Post-mortems with sample-size context from the last 7 days.
  const { data: hist } = await admin.from("records").select("asset, outcome_class, regime_vol").not("outcome_class", "is", null).gte("settled_at", iso(now - 7 * 86400_000)).limit(5000);
  const posts = settledTickers.flatMap((t) => {
    const post = buildPost({
      asset: t.asset, ticker: t.m.ticker, windowEnd: Date.parse(t.m.close_time), strike: t.strike, result: t.result, officialDirection: t.dir, rows: t.rows, fmtTime: fmtEt,
      similarCount: (oc, rv) => (hist ?? []).filter((h) => h.asset === t.asset && h.outcome_class === oc && h.regime_vol === rv).length,
    });
    return post ? [{ ...post, asset: t.asset, ticker: t.m.ticker, window_end: t.m.close_time, details: asJson(post.details) }] : [];
  });
  if (posts.length) await admin.from("education_posts").upsert(posts as never, { onConflict: "ticker", ignoreDuplicates: true });
  return { settled: n, posts: posts.length, checks };
}
