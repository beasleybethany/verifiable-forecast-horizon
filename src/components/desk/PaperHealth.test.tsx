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
  expect(screen.getByText("Kalshi rate limit or cooldown blocked this run.")).toBeVisible();
  expect(screen.getByText(/Recent failure:/)).toHaveTextContent(/12:42:00 PM CST/);
});
