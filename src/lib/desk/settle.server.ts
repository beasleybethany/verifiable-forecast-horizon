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
import { settlementHistoryRange, settlementTickerBatch } from "./settlement-queue";
import { WorkerStageFailure } from "./worker-task.server";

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
    const strike = num(m.floor_strike);
    // Exact reported equality is resolved by the verified contract's rule:
    // greater_or_equal settles YES; a strict less-than rule settles NO.
    // Keep the existing near-strike quarantine for unequal reported values.
    const exactTie = expVal != null && strike != null && expVal === strike;
    if (isStrikeTie(expVal, strike) && !exactTie) {
      checks.push({ fingerprint: `settlement_tie:${asset.id}`, ok: false, category: "settlement_tie", severity: "low", asset: asset.id, blocks: false,
        message: `${m.ticker}: Kalshi reported ${result}; Horizon withheld research grading because index ${expVal} is unequal to but within the near-strike band of ${strike}`,
        evidence: { ticker: m.ticker, result, expiration_value: expVal, strike }, repair: "Preserve the near-strike integrity quarantine; review captured and official evidence separately" });
      continue;
    }
    const expectedValue = result === "YES" ? 1 : 0;
    // Require an explicit corroborating payout when accepting exact equality.
    const valueOk = exactTie ? sv === expectedValue : sv == null || sv === expectedValue;
    const indexOk = expVal == null || strike == null || (v.yesDirection === "UP" ? expVal >= strike : expVal < strike) === (result === "YES");
    checks.push({ fingerprint: `settlement_consistency:${asset.id}`, ok: valueOk && indexOk, category: "settlement_mismatch", severity: "high", asset: asset.id, blocks: true,
      message: `${m.ticker}: official result ${result} ${valueOk && indexOk ? "consistent" : "inconsistent"} with settlement value ${sv} / index ${expVal} vs strike ${strike}`,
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
    settledTickers.push({ m, asset: asset.id, result, dir, strike, rows: postRows });
  }
  if (!updates.length) return { settled: 0, posts: 0, checks };
  const { data: n, error: upErr } = await admin.rpc("apply_settlements", { p: asJson(updates) });
  if (upErr) throw new Error(`apply_settlements: ${upErr.message}`);
  // These are separate DB transactions: a failed receipt does not undo the
  // committed settlement rows. Report incomplete persistence, not success;
  // never automatically replay settled rows or duplicate append-only receipts.
  const settled = (n as number) ?? updates.length;
  const failPersistence = (failures: { stage: string; code: string }[]): never => {
    throw new WorkerStageFailure(
      `Settlement persistence incomplete after apply_settlements: ${failures.map(f => `${f.stage} (${f.code})`).join(", ")}`,
      { settled: n ?? null, intendedSettlements: updates.length, posts: null, checks, tickers: settledTickers.map(t => t.m.ticker), failures },
    );
  };
  const codeOf = (error: unknown): string => {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
    return typeof code === "string" && /^[a-z0-9_]{1,32}$/i.test(code) ? code : "NOT_AVAILABLE";
  };
  const receipts = await Promise.allSettled([
    admin.from("oracle_audit").insert(audits as never),
    admin.from("kalshi_windows").upsert(windows as never, { onConflict: "ticker" }),
  ]);
  const receiptStages = ["oracle_audit", "kalshi_windows"] as const;
  const failures = receipts.flatMap((receipt, i) => {
    const stage = receiptStages[i]!;
    if (receipt.status === "rejected") return [{ stage, code: codeOf(receipt.reason) }];
    return receipt.value.error ? [{ stage, code: codeOf(receipt.value.error) }] : [];
  });
  if (failures.length) failPersistence(failures);

  // Post-mortems with sample-size context from the last 7 days. A failed
  // query is not evidence of zero similar observations.
  const { data: hist, error: histError } = await admin.from("records").select("asset, outcome_class, regime_vol").not("outcome_class", "is", null).gte("settled_at", iso(now - 7 * 86400_000)).limit(5000);
  if (histError || !hist) failPersistence([{ stage: "settlement_history", code: codeOf(histError) }]);
  const posts = settledTickers.flatMap((t) => {
    const post = buildPost({
      asset: t.asset, ticker: t.m.ticker, windowEnd: Date.parse(t.m.close_time), strike: t.strike, result: t.result, officialDirection: t.dir, rows: t.rows, fmtTime: fmtEt,
      similarCount: (oc, rv) => (hist ?? []).filter((h) => h.asset === t.asset && h.outcome_class === oc && h.regime_vol === rv).length,
    });
    return post ? [{ ...post, asset: t.asset, ticker: t.m.ticker, window_end: t.m.close_time, details: asJson(post.details) }] : [];
  });
  if (posts.length) {
    const { error } = await admin.from("education_posts").upsert(posts as never, { onConflict: "ticker", ignoreDuplicates: true });
    if (error) failPersistence([{ stage: "education_posts", code: codeOf(error) }]);
  }
  return { settled, posts: posts.length, checks };
}
