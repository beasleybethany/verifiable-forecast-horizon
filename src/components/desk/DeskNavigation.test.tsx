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
      component: () => <DeskNavigation active="home" />,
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
    const details = container.querySelector("details.workspace-more") as HTMLDetailsElement;
    act(() => {
      details.open = true;
    });
    expect(details.open).toBe(true);

    const mobileNav = screen.getByRole("navigation", { name: "Mobile research navigation" });
    fireEvent.click(within(mobileNav).getByRole("link", { name: /^Minute Intelligence$/ }));

    await screen.findByText("Minute destination");
    expect(details.open).toBe(false);
  });
});
