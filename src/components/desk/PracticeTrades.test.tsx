import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { PublicRecord } from "@/lib/desk/public-research";
import type { MarketView } from "@/lib/desk/types";
import { PracticeTrades } from "./PracticeTrades";

afterEach(() => localStorage.clear());
it("saves a fresh simulated trade in this browser and prevents a second entry", () => {
  const now = Date.now();
  const market = { ticker: "TEST-BTC", asset: "BTC", rulesSha256: "mock", mappingVerified: true,
    status: "active", windowStart: now - 60_000, windowEnd: now + 60_000,
    fetchedAt: now, yesAsk: 0.50, noAsk: 0.51 } as MarketView;
  const { unmount } = render(<PracticeTrades market={market} now={now} enabled feeVerified records={[]} />);
  expect(screen.getByRole("group",{name:"Automatic simulated exit study"})).toBeInTheDocument();
  const yes = screen.getByRole("button", { name: /Practice YES/ });
  expect(yes).toBeEnabled();
  fireEvent.click(yes);
  expect(screen.getByText("Practice trade saved. No order was sent.")).toBeVisible();
  expect(screen.getByText("Waiting for a matching official result")).toBeVisible();
  expect(screen.getByRole("button", { name: /Practice NO/ })).toBeDisabled();
  unmount();
  render(<PracticeTrades market={market} now={now} enabled feeVerified records={[]} />);
  expect(screen.getByText("Waiting for a matching official result")).toBeVisible();
});
it("does not let the user practice against a disconnected feed", () => {
  render(<PracticeTrades market={undefined} now={Date.now()} enabled={false} feeVerified={false} records={[]} />);
  expect(screen.getByRole("button", { name: /Practice YES/ })).toBeDisabled();
});

it("reports the reader’s exact blocker instead of implying the key is missing", () => {
  render(<PracticeTrades market={undefined} now={Date.now()} enabled={false} feeVerified={false} records={[]}
    blockedReason="Kalshi is limiting quote requests. Horizon will retry after the cooldown." />);
  expect(screen.getByText("New practice entries paused")).toBeVisible();
  expect(screen.getByText(/retry after the cooldown/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Practice YES" })).toBeDisabled();
});

it("separates an unavailable history response from a scored practice result", () => {
  const now = Date.now();
  const market = { ticker: "TEST-ETH", asset: "ETH", rulesSha256: "mock", mappingVerified: true,
    status: "active", windowStart: now - 60_000, windowEnd: now + 60_000,
    fetchedAt: now, yesAsk: 0.50, noAsk: 0.51 } as MarketView;
  const official = { ticker: market.ticker, asset: market.asset, rules_sha256: market.rulesSha256,
    window_start: new Date(market.windowStart).toISOString(), window_end: new Date(market.windowEnd).toISOString(),
    settled_at: new Date(market.windowEnd + 60_000).toISOString(), official_result: "NO" } as PublicRecord;
  const { rerender } = render(<PracticeTrades market={market} now={now} enabled feeVerified records={[]} />);
  fireEvent.click(screen.getByRole("button", { name: /Practice YES/ }));
  rerender(<PracticeTrades market={market} now={now} enabled feeVerified records={[]} recordsStatus="error" />);
  expect(screen.getByText("Official result unavailable")).toBeVisible();
  expect(screen.queryByText(/0 scored/)).not.toBeInTheDocument();
  rerender(<PracticeTrades market={market} now={now} enabled feeVerified records={[official]} />);
  expect(screen.getByText(/1 scored/)).toBeVisible();
  expect(screen.getByText(/Loss · official NO · -53¢ simulated/)).toBeVisible();
});

it("marks an old unmatched practice entry unresolved and hides it reversibly without modifying storage", () => {
  const now = Date.now();
  const market = { ticker: "TEST-OLD", asset: "BTC", rulesSha256: "mock", mappingVerified: true,
    status: "active", windowStart: now - 60000, windowEnd: now + 60000,
    fetchedAt: now, yesAsk: 0.5, noAsk: 0.51 } as MarketView;
  const { rerender } = render(<PracticeTrades market={market} now={now} enabled feeVerified records={[]} />);
  fireEvent.click(screen.getByRole("button", { name: /Practice YES/ }));
  const storage = localStorage.getItem("horizon.practice-trades.v1");
  rerender(<PracticeTrades market={undefined} now={market.windowEnd + 7200000} enabled={false} feeVerified records={[]} />);
  expect(screen.getByText(/Unresolved — no exact matching/)).toBeVisible();
  expect(screen.getByText(/0 scored · 0 waiting.*1 unresolved/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Hide for this session" }));
  expect(screen.queryByText(/Unresolved — no exact matching/)).not.toBeInTheDocument();
  expect(localStorage.getItem("horizon.practice-trades.v1")).toBe(storage);
  fireEvent.click(screen.getByRole("button", { name: "Show 1 hidden entry" }));
  expect(screen.getByText(/Unresolved — no exact matching/)).toBeVisible();
});
it("automatically records a separate simulated exit without overwriting official settlement results",()=>{
  const now=Date.now();
  const market={ticker:"TEST-EXIT",asset:"BTC",rulesSha256:"mock",mappingVerified:true,status:"active",windowStart:now-60_000,windowEnd:now+60_000,fetchedAt:now,yesAsk:.50,noAsk:.51,yesBid:.49} as MarketView;
  const {rerender}=render(<PracticeTrades market={market} now={now} enabled feeVerified records={[]} />);
  fireEvent.click(screen.getByRole("button",{name:/Practice YES/}));
  expect(screen.getByText(/Separate exit study/)).toBeVisible();
  expect(screen.getByRole("group",{name:"Simulated exit comparison"})).toBeInTheDocument();
  const original=localStorage.getItem("horizon.practice-trades.v1");
  rerender(<PracticeTrades market={{...market,yesBid:.76,fetchedAt:now+2000}} now={now+2000} enabled feeVerified records={[]}/>);
  expect(screen.getByText(/Separate exit study · Take profit/)).toBeVisible();
  expect(screen.getByText("+20¢ simulated")).toBeVisible();
  expect(screen.getByText("Waiting for a matching official result")).toBeVisible();
  expect(localStorage.getItem("horizon.practice-trades.v1")).toBe(original);
});
