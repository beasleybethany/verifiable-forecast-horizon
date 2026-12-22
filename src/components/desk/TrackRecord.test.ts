import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { trackRecordCsv, publicRecordTimingReason } from "@/lib/desk/public-research";
import { summarize, TrackRecord, type RecordRow } from "./TrackRecord";

function row(overrides: Partial<RecordRow> = {}): RecordRow {
  return {
    id: crypto.randomUUID(),
    ticker: "KXBTC15M-TEST",
    asset: "BTC",
    kind: "prediction",
    minute: 3,
    missed: false,
    direction: "UP",
    official_direction: "UP",
    official_result: "YES",
    scheduled_at: "2026-11-26T12:03:00.000Z",
    captured_at: "2026-11-26T12:03:00.000Z",
    settled_at: "2026-11-26T12:17:00.000Z",
    window_start: "2026-11-26T12:00:00.000Z",
    window_end: "2026-11-26T12:15:00.000Z",
    signal: "NO SIGNAL",
    model_version: "baseline-gauss",
    probability: null,
    edge: null,
    entry_price: null,
    fees: null,
    yes_ask: null,
    no_ask: null,
    spot: null,
    reference: null,
    net_pnl: null,
    inputs: null,
    side: null,
    rules_sha256: null,
    ...overrides,
  };
}

describe("track-record timing export", () => {
  it("appends recorded timestamps and derives the delay from the scheduled mark", () => {
    const [header, recorded] = trackRecordCsv([row({ spot: 100, captured_at: "2026-11-26T12:03:01.250Z" })]).split("\n");
    expect(header).toMatch(/,captured_at,scheduled_at,capture_delay_ms,settled_at,kind,reason$/);
    expect(recorded).toMatch(/,"2026-11-26T12:03:01.250Z","2026-11-26T12:03:00.000Z","1250","2026-11-26T12:17:00.000Z","prediction","No specific reason recorded\."$/);
  });

  it("leaves the delay blank for missed, unavailable or inconsistent captures", () => {
    const [, missed, noSpot, beforeMark, invalidTime, onTime] = trackRecordCsv([
      row({ spot: 100, missed: true, settled_at: null }),
      row({ spot: null, settled_at: null }),
      row({ spot: 100, captured_at: "2026-11-26T12:02:59.999Z", settled_at: null }),
      row({ spot: 100, scheduled_at: "invalid", settled_at: null }),
      row({ spot: 100, settled_at: null }),
    ]).split("\n");
    for (const unavailable of [missed, noSpot, beforeMark, invalidTime]) expect(unavailable?.split(",").slice(-4,-2)).toEqual(['""','""']);
    expect(onTime?.split(",").slice(-4,-2)).toEqual(['"0"','""']);
  });
});

it("renders checkpoint timing details for captured and missed observations", () => {
  const html = renderToStaticMarkup(createElement(TrackRecord, {
    rows: [
      row({ spot: 100, captured_at: "2026-11-26T12:03:01.250Z" }),
      row({ missed: true, official_result: "PENDING", official_direction: null, settled_at: null }),
    ],
    asset: null,
    onClear: () => {},
    clearedAt: null,
  }));
  expect(html).toContain("<details>");
  expect(html).toContain("<dt>Capture delay</dt><dd>1250 ms</dd>");
  expect(html).toContain("<dt>Miss recorded</dt>");
  expect(html).toContain("<dt>Capture delay</dt><dd>—</dd>");
  expect(html).toContain("<dt>Settlement recorded</dt><dd>—</dd>");
});

describe("track-record summary", () => {
  it("counts unique resolved prediction checkpoints and distinct evaluated windows", () => {
    const rows = [
      row(),
      row({ minute: 6, direction: "DOWN", official_direction: "UP", captured_at: "2026-11-26T12:06:00.000Z" }),
      row({ minute: 3, captured_at: "2026-11-26T12:03:01.000Z" }), // duplicate mark
      row({ ticker: "KXBTC15M-NEXT", minute: 3 }),
    ];
    const result = summarize(rows);
    expect(result.scored).toBe(3);
    expect(result.right).toBe(2);
    expect(result.checkpointAccuracy).toBeCloseTo(2 / 3);
    expect(result.windows).toBe(2);
  });


  it("counts reused tickers as separate windows when window_start differs", () => {
    const result = summarize([
      row({ ticker: "KXBTC15M-REUSED", minute: 3, window_start: "2026-11-26T12:00:00.000Z", signal: "ENTER YES", side: "YES", entry_price: 0.55, fees: 0.03, net_pnl: 0.42 }),
      row({ ticker: "KXBTC15M-REUSED", minute: 3, window_start: "2026-11-26T12:15:00.000Z", window_end: "2026-11-26T12:30:00.000Z", captured_at: "2026-11-26T12:18:00.000Z", signal: "ENTER YES", side: "YES", entry_price: 0.55, fees: 0.03, net_pnl: -0.58 }),
    ]);
    expect(result.scored).toBe(2);
    expect(result.windows).toBe(2);
    expect(result.trades).toBe(2);
    expect(result.tradeWins).toBe(1);
    expect(result.paper).toBeCloseTo(-0.16);
  });

  it("keeps checkpoint accuracy separate from the number of evaluated windows", () => {
    const rows: RecordRow[] = [];
    // 20 windows with three checkpoints and 45 windows with two checkpoints = 150.
    for (let window = 0; window < 65; window += 1) {
      const checkpoints = window < 20 ? [3, 6, 9] : [3, 6];
      for (const minute of checkpoints) {
        const index = rows.length;
        rows.push(row({
          ticker: `KXBTC15M-WINDOW-${window}`,
          minute,
          direction: index < 117 ? "UP" : "DOWN",
          official_direction: "UP",
          captured_at: `2026-11-26T12:${String(minute).padStart(2, "0")}:00.000Z`,
        }));
      }
    }
    const result = summarize(rows);
    expect(result.scored).toBe(150);
    expect(result.right).toBe(117);
    expect(result.checkpointAccuracy).toBeCloseTo(0.78);
    expect(result.windows).toBe(65);
    expect(result.tradeWinRate).toBeNull();
  });

  it("excludes legacy noncanonical checkpoint minutes from accuracy and window counts", () => {
    const result = summarize([
      row({ minute: 3 }),
      row({ minute: 11, signal: "ENTER YES", side: "YES", entry_price: 0.55, fees: 0.03, net_pnl: 0.4 }),
      row({ ticker: "KXBTC15M-LEGACY", minute: 13, direction: "DOWN", official_direction: "DOWN", signal: "ENTER NO", side: "NO", entry_price: 0.55, fees: 0.03, net_pnl: -0.2 }),
    ]);
    expect(result.scored).toBe(1);
    expect(result.right).toBe(1);
    expect(result.checkpointAccuracy).toBe(1);
    expect(result.windows).toBe(1);
    expect(result.trades).toBe(0);
    expect(result.paper).toBe(0);
  });

  it("excludes paper, missed, pending, and directionless rows from accuracy", () => {
    const rows = [
      row({ kind: "paper" }),
      row({ missed: true }),
      row({ official_result: "PENDING" }),
      row({ direction: null }),
      row({ official_direction: null }),
    ];
    const result = summarize(rows);
    expect(result.scored).toBe(0);
    expect(result.right).toBe(0);
    expect(result.checkpointAccuracy).toBeNull();
    expect(result.windows).toBe(0);
  });

  it("calculates paper-trade win rate only from officially settled ENTER positions with complete position data", () => {
    const result = summarize([
      row({ signal: "ENTER YES", side: "YES", entry_price: 0.55, fees: 0.03, net_pnl: 0.42 }),
      row({ ticker: "KXBTC15M-LOSS", direction: "DOWN", signal: "ENTER NO", side: "NO", entry_price: 0.55, fees: 0.03, net_pnl: -0.58 }),
      row({ ticker: "KXBTC15M-PENDING", signal: "ENTER YES", side: "YES", entry_price: 0.55, fees: 0.03, official_result: "PENDING", net_pnl: null }),
    ]);
    expect(result.trades).toBe(2);
    expect(result.tradeWins).toBe(1);
    expect(result.tradeWinRate).toBeCloseTo(0.5);
    expect(result.paper).toBeCloseTo(-0.16);
  });

  it("excludes settled rows without a complete matching ENTER position", () => {
    const result = summarize([
      row({ net_pnl: 0.5 }), // no side: not a position
      row({ kind: "paper", signal: "ENTER YES", side: "YES", entry_price: 0.5, fees: 0.03, net_pnl: 0.4 }),
      row({ signal: "NO SIGNAL", side: "NO", entry_price: 0.5, fees: 0.03, net_pnl: -0.6 }),
      row({ signal: "ENTER YES", side: "YES", entry_price: null, fees: 0.03, net_pnl: -0.6 }),
      row({ signal: "ENTER NO", side: "NO", entry_price: 0.5, fees: 0.03, net_pnl: -0.6 }),
      row({ signal: "ENTER NO", side: "YES", entry_price: 0.5, fees: 0.03, net_pnl: -0.6 }),
    ]);
    expect(result.trades).toBe(1);
    expect(result.tradeWins).toBe(0);
    expect(result.tradeWinRate).toBe(0);
    expect(result.paper).toBeCloseTo(-0.6);
  });

  it("excludes missed paper checkpoints and deduplicates the latest settled row per contract and minute", () => {
    const result = summarize([
      row({ ticker: "KXBTC15M-DUP", signal: "ENTER YES", side: "YES", entry_price: 0.55, fees: 0.03, net_pnl: 0.42, captured_at: "2026-11-26T12:03:00.000Z" }),
      row({ ticker: "KXBTC15M-DUP", signal: "ENTER YES", side: "YES", entry_price: 0.55, fees: 0.03, net_pnl: -0.58, captured_at: "2026-11-26T12:03:02.000Z" }),
      row({ ticker: "KXBTC15M-MISSED", missed: true, signal: "ENTER NO", side: "NO", entry_price: 0.55, fees: 0.03, net_pnl: 0.42 }),
      row({ ticker: "KXBTC15M-OTHER-MARK", minute: 5, signal: "ENTER YES", side: "YES", entry_price: 0.55, fees: 0.03, net_pnl: 0.42 }),
    ]);
    expect(result.trades).toBe(1);
    expect(result.tradeWins).toBe(0);
    expect(result.tradeWinRate).toBe(0);
    expect(result.paper).toBeCloseTo(-0.58);
  });


  it("reconciles recorded marks, scored accuracy, missed captures and absent closed-window slots", () => {
    const start = "2026-11-26T12:00:00.000Z";
    const end = "2026-11-26T12:15:00.000Z";
    const rows = [
      row({ ticker:"A", minute:3, direction:"UP" }),
      row({ ticker:"A", minute:6, direction:"DOWN", captured_at:"2026-11-26T12:06:00.000Z" }),
      row({ ticker:"A", minute:9, missed:true, direction:null }),
      row({ ticker:"A", minute:12, direction:null }),
      row({ ticker:"B", minute:3, direction:"UP" }),
      row({ ticker:"B", minute:6, official_result:"PENDING", official_direction:null }),
      row({ ticker:"B", minute:9, missed:true, direction:null }),
      row({ ticker:"C", minute:3, missed:true, direction:null }),
      row({ ticker:"C", minute:6, missed:true, direction:null }),
      row({ ticker:"OPEN", minute:3, window_start:"2026-11-26T12:15:00.000Z", window_end:"2026-11-26T12:30:00.000Z", official_result:"PENDING", official_direction:null }),
      row({ ticker:"A", minute:3, captured_at:"2026-11-26T12:03:01.000Z" }),
      row({ ticker:"LEGACY", minute:5 }),
      row({ ticker:"PAPER", kind:"paper" }),
    ];
    expect(rows.filter(r=>r.ticker==="A").every(r=>r.window_start===start&&r.window_end===end)).toBe(true);
    const result=summarize(rows,Date.parse("2026-11-26T12:20:00.000Z"));
    expect(result.scored).toBe(3);
    expect(result.right).toBe(2);
    expect(result.windows).toBe(2);
    expect(result.checkpointAccuracy).toBeCloseTo(2/3);
    expect(result.coverage).toEqual({
      recorded:10, recordedWindows:4, missed:4, otherUnscored:3,
      closedWindows:3, completeClosedWindows:1, absentClosedSlots:3,
      duplicateRows:1,
    });
    expect(result.coverage.recorded).toBe(result.scored+result.coverage.missed+result.coverage.otherUnscored);
  });

  it("does not count an absent row as missed or invent windows with no records", () => {
    const result=summarize([row({minute:3})], Date.parse("2026-11-26T12:16:00.000Z"));
    expect(result.coverage).toMatchObject({ recorded:1, recordedWindows:1, missed:0, closedWindows:1, completeClosedWindows:0, absentClosedSlots:3 });
    expect(summarize([],Date.parse("2026-11-26T12:16:00.000Z")).coverage).toMatchObject({recorded:0,recordedWindows:0,absentClosedSlots:0});
  });
  it("shows no paper-trade win rate when no trade has settled", () => {
    const result = summarize([row()]);
    expect(result.trades).toBe(0);
    expect(result.tradeWinRate).toBeNull();
    expect(result.paper).toBe(0);
  });
});

it("counts automatic paper wins, losses and pending entries separately from forecast accuracy", () => {
  const entry = { kind: "paper", minute: 11, signal: "ENTER YES", side: "YES", entry_price: .50, fees: .02 };
  const result = summarize([
    row(),
    row({ ...entry, ticker: "WIN", net_pnl: .47 }),
    row({ ...entry, ticker: "LOSS", net_pnl: -.53, official_result: "NO" }),
    row({ ...entry, ticker: "PENDING", official_result: "PENDING", official_direction: null, settled_at: null }),
    row({ ...entry, ticker: "ABSTAIN", signal: "NO SIGNAL", side: null, official_result: "PENDING" }),
  ]);
  expect(result).toMatchObject({ scored: 1, checkpointAccuracy: 1, trades: 2, tradeWins: 1, tradeLosses: 1, pendingPaper: 1 });
  expect(result.paper).toBeCloseTo(-.06);
});

it("labels a missed paper check separately even when Kalshi settled NO", () => {
  const html = renderToStaticMarkup(createElement(TrackRecord, {
    rows: [row({ kind: "paper", minute: 11, missed: true, official_result: "NO" })],
    asset: null, onClear: () => {}, clearedAt: null,
  }));
  expect(html).toContain("Missed check");
  expect(html).toContain("Actual Winner");
  expect(html).toContain("Latest recorded check:");
  expect(html).not.toContain("Simulated trade waiting for score");
});

it("puts coverage next to scored counts without a perfect-accuracy headline", () => {
  const html = renderToStaticMarkup(createElement(TrackRecord, {
    rows: [row(), row({ minute: 6, missed: true }), row({ minute: 9, direction: null })],
    asset: null, onClear: () => {}, clearedAt: null,
  }));
  expect(html).toContain("right out of");
  expect(html).toContain("marked missed");
  expect(html).toContain("not scored for other reasons");
  expect(html).not.toContain("100.0%");
  expect(html).toContain("doesn’t establish reliability");
});

it("attributes only deduplicated, officially scored forecasts to their recorded version",()=>{
  const rows = [
    row({ticker:"KXBTC15M-OLDER-AND-NEWER",model_version:"unexpected-old"}),
    row({ticker:"KXBTC15M-OLDER-AND-NEWER",captured_at:"2026-11-26T12:03:01.000Z"}),
    row({ticker:"KXBTC15M-PENDING",model_version:"not-scored",official_result:"PENDING",official_direction:null}),
    row({ticker:"KXBTC15M-MISSED",model_version:"none",missed:true}),
    row({ticker:"KXBTC15M-PAPER",kind:"paper",minute:11,model_version:"paper-not-forecast"}),
  ];
  expect(summarize(rows)).toMatchObject({baselineOnly:true,scoredByVersion:[{version:"baseline-gauss",correct:1,scored:1}]});
  expect(summarize([...rows,row({ticker:"KXBTC15M-CANDIDATE",model_version:"candidate",official_result:"NO",official_direction:"DOWN"})]))
    .toMatchObject({baselineOnly:false,scoredByVersion:[{version:"baseline-gauss",correct:1,scored:1},{version:"candidate",correct:0,scored:1}]});
});

it("does not count a settled position as waiting because of a duplicate pending row", () => {
  const entry = row({ kind: "paper", minute: 11, signal: "ENTER YES", side: "YES", entry_price: .50, fees: .02 });
  expect(summarize([
    { ...entry, official_result: "PENDING" },
    { ...entry, net_pnl: .48 },
    row({ kind: "paper", minute: 11, ticker: "SKIPPED" }),
    row({ kind: "paper", minute: 11, ticker: "MISSED", missed: true }),
  ])).toMatchObject({ trades: 1, pendingPaper: 0, paperChecks: 3, paperSkipped: 1, paperMissed: 1 });
});

it("keeps the export from scoring an abstention, missed checkpoint, or unresolved position", () => {
  const [, forecast, paper, missed, noOutcome, malformed, settled] = trackRecordCsv([
    row(), row({ kind: "paper", minute: 11 }),
    row({ missed: true }), row({ official_result: "PENDING" }),
    row({ kind: "paper", minute: 11, net_pnl: .99 }),
    row({ kind: "paper", minute: 11, signal: "ENTER YES", side: "YES", entry_price: .50, fees: .02, net_pnl: .48 }),
  ]).split("\n").map(line => line.split(","));
  expect(forecast?.[15]).toBe('"yes"');
  for (const record of [paper, missed, noOutcome, malformed, settled]) expect(record?.[15]).toBe('""');
  expect(malformed?.[16]).toBe('""');
  expect(settled?.[16]).toBe('"48.0"');
});

it("opens older records instead of silently cutting the log off at 200", () => {
  render(createElement(TrackRecord, {
    rows: Array.from({ length: 205 }, (_, i) => row({ ticker: "BTC-" + i })),
    asset: null, onClear: () => {}, clearedAt: null,
  }));
  expect(screen.getByText("Showing 200 of 205 records in this view.", { exact: false })).toBeTruthy();
  expect(screen.queryByTitle("BTC-204")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show 5 older records" }));
  expect(screen.getByTitle("BTC-204")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /older records/ })).toBeNull();
});

it("groups public skip reasons for unique automatic checks without counting missed records", () => {
  const base = {kind:"paper",minute:11,direction:null} as const;
  const missing = "Fresh market or exchange data was missing.";
  const validation = "Model validation or its checks were unavailable.";
  const rows = [
    row({...base,ticker:"A",skip_reason:missing}),
    row({...base,ticker:"A",skip_reason:validation,captured_at:"2026-11-26T12:11:01.000Z"}),
    row({...base,ticker:"B",skip_reason:validation}),
    row({...base,ticker:"C",skip_reason:missing}),
    row({...base,ticker:"D",skip_reason:"provider diagnostic that must not be displayed"}),
    row({...base,ticker:"E",skip_reason:missing,missed:true}),
    row({kind:"prediction",skip_reason:missing}),
  ];
  expect(summarize(rows)).toMatchObject({paperChecks:5,paperSkipped:4,paperMissed:1,paperSkipReasons:[
    {reason:validation,count:2},{reason:missing,count:1},{reason:"No specific reason recorded.",count:1},
  ]});
  const html = renderToStaticMarkup(createElement(TrackRecord,{rows,asset:null,onClear:()=>{},clearedAt:null}));
  expect(html).toContain("Why the app skipped practice trades");
  expect(html).not.toContain("provider diagnostic that must not be displayed");
});

 it("exports public reason without inventing root causes or leaking private errors", () => {
  const miss = row({missed:true,skip_reason:"private API error"});
  const paper = row({missed:true,kind:"paper",minute:11});
  expect(publicRecordTimingReason(miss)).toBe("Forecast checkpoint marked missed; upstream cause unverified.");
  expect(publicRecordTimingReason(paper)).toBe("Paper check marked missed; upstream cause unverified.");
  expect(publicRecordTimingReason(row({skip_reason:"private API error"}))).toBe("No specific reason recorded.");
  expect(trackRecordCsv([miss,paper])).not.toContain("private API error");
  expect(trackRecordCsv([miss,paper])).toContain('"paper","Paper check marked missed; upstream cause unverified."');
});
