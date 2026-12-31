// Grades pending checkpoints from Kalshi's official finalized results, classifies outcomes and writes post-mortems.
import { ASSETS } from "./assets";
import { verifyRules, type Direction } from "./forecast";
import { classifyOutcome, realizedPaperPnl, recordedSlippageAllowance } from "./outcomes";
import { buildPost, type PostRow } from "./explain";
import { kalshiGet } from "../kalshi.server";
import { num, rulesHash, type RawMarket } from "./markets.server";
import { fmtEt } from "./format";
import { isStrikeTie } from "./settlement-tie";
import { asJson, iso, type Admin, type Check } from "./server/admin";
import { settlementProvenanceIssue } from "./settlement-provenance";
import { captureTarget, corroborateOfficialSettlement, hasCapturedTarget, recordedTarget, resolveOfficialTarget, sameTarget } from "./official-target";
import { settlementHistoryRange, settlementTickerBatch } from "./settlement-queue";

const COLS = "id, ticker, asset, minute, missed, signal, gate, reason, direction, side, entry_price, fees, would_side, would_edge, p_up_calibrated, p_up_baseline, yes_ask, no_ask, spot, features, regime_vol, regime_liq, model_version, window_start, window_end, rules_sha256, reference, inputs";

export async function settlePending(admin: Admin, now: number): Promise<{ settled: number; posts: number; checks: Check[] }> {
  const checks: Check[] = [];
  const cutoff = now - 3_600_000;
  const [recent, oldest] = await Promise.all([
    admin.from("records").select(COLS).eq("official_result", "PENDING").gte("window_end", iso(cutoff)).lt("window_end", iso(now - 20_000)).order("window_end", { ascending: false }).order("ticker", { ascending: true }).order("minute", { ascending: true }).order("id", { ascending: true }).limit(200).abortSignal(AbortSignal.timeout(4000)),
    admin.from("records").select("window_end").eq("official_result", "PENDING").lt("window_end", iso(cutoff)).order("window_end", { ascending: true }).limit(1).abortSignal(AbortSignal.timeout(4000)),
  ]);
  if (recent.error || oldest.error) throw new Error("Pending settlement queue lookup failed");
  const range = settlementHistoryRange(now, oldest.data?.[0] ? Date.parse(oldest.data[0].window_end) : null);
  const older = range ? await admin.from("records").select(COLS).eq("official_result", "PENDING").gte("window_end", iso(range.start)).lt("window_end", iso(range.end)).order("window_end", { ascending: true }).order("ticker", { ascending: true }).order("minute", { ascending: true }).order("id", { ascending: true }).limit(200).abortSignal(AbortSignal.timeout(4000)) : null;
  if (older?.error) throw new Error("Historical settlement queue lookup failed");
  const pending = [...(recent.data ?? []), ...(older?.data ?? [])];
  if (!pending.length) return { settled: 0, posts: 0, checks };
  const tickers = settlementTickerBatch(recent.data ?? [], older?.data ?? []);
  const r = await kalshiGet<{ markets: RawMarket[] }>(`/markets?tickers=${tickers.join(",")}`);
  const updates: Record<string, unknown>[] = [];
  const audits: Record<string, unknown>[] = [];
  const windows: Record<string, unknown>[] = [];
  const settledTickers: { m: RawMarket; asset: string; result: "YES" | "NO"; dir: Direction; strike: number | null; rows: PostRow[] }[] = [];

  for (const m of r.body.markets) {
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
    const legacyStrike = num(m.floor_strike);
    const exact = resolveOfficialTarget(m, asset.series);
    const finalTarget = captureTarget(exact);
    const matching = pending.filter((p) => p.ticker === m.ticker);
    const legacy = matching.filter((p) => !hasCapturedTarget(p.inputs));
    const versioned = matching.filter((p) => hasCapturedTarget(p.inputs));
    const dir: Direction = result === "YES" ? v.yesDirection : v.yesDirection === "UP" ? "DOWN" : "UP";
    const sha = await rulesHash(m);

    // The cohorts have distinct, immutable captured targets. Never substitute
    // the custom strike into an old record, or downgrade a versioned capture to
    // the truncated top-level field when exact evidence is absent.
    const rows = [] as typeof matching;
    for (const cohort of [{ rows: legacy, exact: false }, { rows: versioned, exact: true }]) {
      if (!cohort.rows.length) continue;
      const strike = cohort.exact && finalTarget ? Number(finalTarget.exact) : legacyStrike;
      const officialExactOk = corroborateOfficialSettlement(exact, m.expiration_value, m.result, m.settlement_value_dollars);
      if ((cohort.exact && !officialExactOk) ||
          (!cohort.exact && asset.id === "DOGE" && m.custom_strike !== undefined && !officialExactOk)) {
        checks.push({ fingerprint: `settlement_target_precision:${asset.id}`, ok: false, category: "settlement_mismatch", severity: "high", asset: asset.id, blocks: true,
          message: `${m.ticker}: exact official target or settlement does not corroborate captured target evidence`,
          evidence: { ticker: m.ticker, result, expiration_value: expVal, strike } });
        continue;
      }
      const exactTie = expVal != null && strike != null && expVal === strike;
      // Preserve the existing near-strike quarantine for unequal values.
      if (isStrikeTie(expVal, strike) && !exactTie) {
        checks.push({ fingerprint: `settlement_tie:${asset.id}`, ok: false, category: "settlement_tie", severity: "low", asset: asset.id, blocks: false,
          message: `${m.ticker}: index ${expVal} ties strike ${strike} within the tie band; window left ungraded`,
          evidence: { ticker: m.ticker, result, expiration_value: expVal, strike }, repair: "None: the window is indeterminate by construction" });
        continue;
      }
      const expectedValue = result === "YES" ? 1 : 0;
      const valueOk = exactTie ? sv === expectedValue : sv == null || sv === expectedValue;
      const indexOk = cohort.exact ? officialExactOk : expVal == null || strike == null || (v.yesDirection === "UP" ? expVal >= strike : expVal < strike) === (result === "YES");
      checks.push({ fingerprint: `settlement_consistency:${asset.id}`, ok: valueOk && indexOk, category: "settlement_mismatch", severity: "high", asset: asset.id, blocks: true,
        message: `${m.ticker}: official result ${result} inconsistent with settlement value ${sv} / index ${expVal} vs strike ${strike}`,
        evidence: { ticker: m.ticker, result, settlement_value: sv, expiration_value: expVal, strike } });
      if (!valueOk || !indexOk) continue;
      for (const p of cohort.rows) {
        const captured = recordedTarget(p.inputs, asset.series, p.reference);
        const precisionIssue = cohort.exact && (!captured || !finalTarget || !sameTarget(captured, finalTarget))
          ? "Captured exact target missing or changed" : null;
        const issue = precisionIssue ?? settlementProvenanceIssue(p, { ticker: m.ticker, asset: asset.id, rulesHash: sha, strike, openTime: m.open_time, closeTime: m.close_time });
        checks.push({ fingerprint: `settlement_provenance:${p.id}`, ok: issue === null, category: "settlement_provenance", severity: "high", asset: asset.id, blocks: true,
          message: issue ?? "Captured contract identity, rules, reference and window match finalized market", evidence: { ticker: p.ticker, record_id: p.id },
          repair: issue ? "Review captured and official evidence; never rewrite capture history to force a match" : null });
        if (issue === null) rows.push(p);
      }
    }
    if (!rows.length) continue;
    audits.push({ ticker: m.ticker, source_url: `${r.url.split("?")[0]}/${m.ticker}`, result, rules_sha256: sha, response: asJson(m) });
    windows.push({ ticker: m.ticker, asset: asset.id, series: asset.series, open_time: m.open_time, close_time: m.close_time, strike: legacyStrike, result: m.result, expiration_value: expVal, yes_direction: v.yesDirection, rules_sha256: sha });
    const postRows: PostRow[] = [];
    for (const p of rows) {
      const outcome = classifyOutcome(p, result, dir, rows);
      let net: number | null = null;
      if (p.side && p.entry_price != null && p.fees != null) {
        net = realizedPaperPnl({
          side: p.side,
          result,
          entryPrice: p.entry_price,
          fees: p.fees,
          slippageAllowance: recordedSlippageAllowance(p.inputs),
        });
      }
      updates.push({ id: p.id, official_result: result, official_direction: dir, settled_at: iso(now), net_pnl: net, outcome_class: outcome });
      postRows.push({ ...p, outcome_class: outcome, net_pnl: net });
    }
    // A mixed version ticker cannot be summarized using one target.
    const sameReference = rows.every(p => p.reference === rows[0]?.reference);
    if (sameReference) settledTickers.push({ m, asset: asset.id, result, dir, strike: rows[0]?.reference ?? legacyStrike, rows: postRows });
  }
  if (!updates.length) return { settled: 0, posts: 0, checks };
  const { data: n, error: upErr } = await admin.rpc("apply_settlements", { p: asJson(updates) });
  if (upErr) throw new Error(`apply_settlements: ${upErr.message}`);
  await Promise.all([
    admin.from("oracle_audit").insert(audits as never),
    admin.from("kalshi_windows").upsert(windows as never, { onConflict: "ticker", ignoreDuplicates: true }),
  ]);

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
  return { settled: (n as number) ?? updates.length, posts: posts.length, checks };
}
