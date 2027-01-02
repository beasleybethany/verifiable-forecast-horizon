import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ExpertPlaybook } from "./ExpertPlaybook";
afterEach(cleanup);
it("renders eight plain translations and mechanics with primary sources and no trade controls", () => {
  render(<ExpertPlaybook />);
  const region = within(screen.getByRole("region", { name: /Bitcoin 15-minute expert playbook/ }));
  expect(region.getAllByText("Plain-English translation:")).toHaveLength(8);
  expect(region.getAllByText("Pro desk mechanics")).toHaveLength(8);
  expect(region.getByText(/NOT AVAILABLE in this educational guide/)).toBeInTheDocument();
  expect(region.getByRole("link", { name: "CF Benchmarks BRTI" })).toHaveAttribute(
    "href",
    "https://www.cfbenchmarks.com/data/indices/brti",
  );
  expect(region.getByRole("link", { name: "Kalshi order-book documentation" })).toHaveAttribute(
    "href",
    "https://docs.kalshi.com/getting_started/orderbook_responses",
  );
  expect(region.queryAllByRole("button")).toHaveLength(0);
});
