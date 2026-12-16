import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getMinuteSignals } from "@/lib/minute-signals.functions";
import { MinuteSignals } from "./MinuteSignals";

vi.mock("@/lib/minute-signals.functions", () => ({ getMinuteSignals: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchInterval: false } } });
  return render(<QueryClientProvider client={client}><MinuteSignals markets={[]} now={0} /></QueryClientProvider>);
}

describe("minute snapshot availability", () => {
  it("fails closed with NO SIGNAL and retries an unavailable snapshot independently", async () => {
    vi.mocked(getMinuteSignals).mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce([]);
    renderPanel();

    await screen.findByText("Closing-prediction snapshot unavailable. Rows show NO SIGNAL until a verified snapshot loads.");
    expect(screen.getAllByText("NO SIGNAL").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Retry snapshot" }));

    expect(await screen.findAllByText("Current contract or snapshot unavailable")).not.toHaveLength(0);
    expect(screen.queryByText("Closing-prediction snapshot unavailable. Rows show NO SIGNAL until a verified snapshot loads.")).not.toBeInTheDocument();
    expect(getMinuteSignals).toHaveBeenCalledTimes(2);
  });

  it("renders an empty successful response as unavailable evidence rather than loading forever", async () => {
    vi.mocked(getMinuteSignals).mockResolvedValueOnce([]);
    renderPanel();
    expect(await screen.findAllByText("Current contract or snapshot unavailable")).not.toHaveLength(0);
    expect(screen.queryByText("Loading")).not.toBeInTheDocument();
  });
});
