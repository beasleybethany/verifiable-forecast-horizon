import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { getPaperHealth } from "@/lib/paper-health.functions";
import { PaperHealth } from "./PaperHealth";

vi.mock("@/lib/paper-health.functions",()=>({getPaperHealth:vi.fn()}));
afterEach(()=>{cleanup();vi.resetAllMocks()});

it("shows a successful latest receipt separately from an earlier known blockage",async()=>{
  vi.mocked(getPaperHealth).mockResolvedValue([{
    stage:"paper_checkpoint",status:"healthy",startedAt:"2026-12-21T18:42:32Z",finishedAt:"2026-12-21T18:42:33Z",
    recentFailure:{code:"kalshi-rate-limit",finishedAt:"2026-12-21T18:42:00Z"},
  }]);
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><PaperHealth/></QueryClientProvider>);
  expect(await screen.findByText("Recent run completed")).toBeVisible();
  expect(screen.getByText("Kalshi is limiting requests or a cooldown blocked this check.")).toBeVisible();
  expect(screen.getByText(/Recent failure:/)).toHaveTextContent(/12:42:00 PM CST/);
});

it("shows an honest candle integrity failure without exposing raw diagnostics",async()=>{
  vi.mocked(getPaperHealth).mockResolvedValue([{stage:"spot_ingest",status:"failed",startedAt:"2026-12-21T18:42:32Z",finishedAt:"2026-12-21T18:42:33Z",recentFailure:{code:"spot-ingestion-integrity",finishedAt:"2026-12-21T18:42:33Z"}}]);
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><PaperHealth/></QueryClientProvider>);
  expect(await screen.findByText("Last run failed")).toBeVisible();
  expect(screen.getByText("Saved price history failed freshness or integrity checks.")).toBeVisible();
});

it("does not present a completed candle collection as proof of live trades",async()=>{
  vi.mocked(getPaperHealth).mockResolvedValue([{stage:"spot_ingest",status:"healthy",startedAt:"2026-12-22T08:35:33Z",finishedAt:"2026-12-22T08:35:37Z"}]);
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><PaperHealth/></QueryClientProvider>);
  expect(await screen.findByText("Recent run completed")).toBeVisible();
  expect(screen.getByText(/the live trade feed is a separate check/i)).toBeVisible();
});
