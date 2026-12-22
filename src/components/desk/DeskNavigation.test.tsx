import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { afterEach, describe, expect, it } from "vitest";
import { DeskNavigation } from "./DeskNavigation";

afterEach(cleanup);

describe("mobile research navigation", () => {
  it("closes the More menu after navigating so it cannot cover the destination", async () => {
    const root = createRootRoute();
    const home = createRoute({
      getParentRoute: () => root,
      path: "/",
      component: () => <><DeskNavigation active="home" /><main id="workspace-main">Forecast content</main></>,
    });
    const desk = createRoute({
      getParentRoute: () => root,
      path: "/desk/$section",
      component: () => (
        <>
          <DeskNavigation active="minute-intelligence" />
          <p>Minute destination</p>
        </>
      ),
    });
    const router = createRouter({
      routeTree: root.addChildren([home, desk]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    await router.load();
    const { container } = render(<RouterProvider router={router} />);
    fireEvent.click(screen.getByRole("link", {name: "Skip to main content"}));
    expect(screen.getByRole("main")).toHaveFocus();
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
    const details = container.querySelector("details.workspace-more--mobile") as HTMLDetailsElement;
    act(() => {
      details.open = true;
    });
    expect(details.open).toBe(true);

    const mobileNav = screen.getByRole("navigation", { name: "Mobile research navigation" });
    const forecast = within(mobileNav).getByRole("link", { name: "Home" });
    expect(forecast.getAttribute("href")).toBe("/");
    expect(forecast.getAttribute("aria-current")).toBe("page");
    expect(within(mobileNav).getByRole("link", { name: "Practice Mode" }).getAttribute("href")).toBe("/desk/paper-trading-ev");
    expect(within(mobileNav).getByRole("link", { name: "Past Results" }).getAttribute("href")).toBe("/desk/track-record");
    expect(within(mobileNav).getByRole("link", { name: "How This Guess Works" }).getAttribute("href")).toBe("/desk/prediction-engine");
    const summary = details.querySelector("summary")!;
    fireEvent.keyDown(summary, { key: "Escape" });
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    act(() => { details.open = true; });
    fireEvent.click(within(mobileNav).getByRole("link", { name: /^Minute-by-Minute Check-Ins$/ }));

    await screen.findByText("Minute destination");
    expect(details.open).toBe(false);
  });
});
