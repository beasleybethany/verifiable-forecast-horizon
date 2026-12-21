import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TrackRecord, TrackRecordAvailability } from "./TrackRecord";

afterEach(cleanup);

function history(status: "pending" | "error" | "success", onRetry = vi.fn(), retrying = false) {
  return (
    <TrackRecordAvailability status={status} retrying={retrying} onRetry={onRetry}>
      <TrackRecord rows={[]} asset="BTC" onlyAsset={false} onOnlyAsset={() => {}} onClear={() => {}} clearedAt={null} />
    </TrackRecordAvailability>
  );
}

describe("prediction history availability", () => {
  it("does not show zero counts or export during initial loading", () => {
    render(history("pending"));
    expect(screen.getByRole("status")).toHaveTextContent("Loading prediction history");
    expect(screen.queryByText("Windows evaluated")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export CSV" })).not.toBeInTheDocument();
  });

  it("shows an explicit error and allows a retry instead of empty statistics", () => {
    const retry = vi.fn();
    render(history("error", retry));
    expect(screen.getByRole("alert")).toHaveTextContent("Prediction history unavailable");
    expect(screen.queryByText("Windows evaluated")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export CSV" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry history" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("disables repeat retries and hides previously rendered statistics after a refresh failure", () => {
    const { rerender } = render(history("success"));
    expect(screen.getByText("Windows evaluated")).toBeInTheDocument();
    rerender(history("error", vi.fn(), true));
    expect(screen.getByRole("button", { name: "Retrying…" })).toBeDisabled();
    expect(screen.queryByText("Windows evaluated")).not.toBeInTheDocument();
  });

  it("renders actual empty-history statistics and export after a successful response", () => {
    render(history("success"));
    expect(screen.getByText("Windows evaluated")).toBeInTheDocument();
    expect(screen.getByText("No checkpoints captured yet.", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("No scored predictions in this view yet.")).toBeVisible();
    expect(screen.getByText(/No qualifying paper trades have been scored/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Open your practice log" })).toHaveAttribute("href", "/desk/paper-trading-ev");
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeEnabled();
  });
});
