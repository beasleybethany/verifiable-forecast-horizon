import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "@/routes/index";

const mocks = vi.hoisted(() => ({
  authListener: null as null | ((event: string, session: { user: { id: string } } | null) => void),
  status: "success" as "success" | "pending" | "error",
  ownerStatus: vi.fn(),
  signOut: vi.fn(),
  signIn: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: {
    onAuthStateChange: (callback: NonNullable<typeof mocks.authListener>) => {
      mocks.authListener = callback;
      callback("INITIAL_SESSION", null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    },
    signInWithOtp: mocks.signIn,
    signOut: mocks.signOut,
  } },
}));
vi.mock("@/lib/owner-research.functions", () => ({ getOwnerResearchStatus: mocks.ownerStatus }));
vi.mock("@/lib/desk.functions", () => ({ getCandles: vi.fn() }));
// Public research reads are server RPCs, not part of this browser-only test.
vi.mock("@/lib/desk-data.functions", () => ({
  getPublicTrackRecords: vi.fn().mockResolvedValue([]),
  getPublicDiagnostics: vi.fn().mockResolvedValue({ incidents: [], audits: [] }),
}));
vi.mock("@/lib/worker-heartbeat.functions", () => ({ getWorkerHeartbeat: vi.fn() }));
vi.mock("@/lib/minute-signals.functions", () => ({ getMinuteSignals: vi.fn() }));
vi.mock("@/lib/assistant.functions", () => ({ askDeskAssistant: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-query", () => ({
  useQueries: () => [],
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === "records" && mocks.status === "success" ? [] : undefined,
    status: queryKey[0] === "records" ? mocks.status : "pending",
    isPending: queryKey[0] !== "records" || mocks.status === "pending",
    isError: queryKey[0] === "records" && mocks.status === "error",
    isFetching: false, refetch: vi.fn(),
  }),
}));
vi.mock("@/hooks/useBackendStream", () => ({
  useBackendStream: () => ({state:null,status:"connecting",now:0,clockOffset:0,retry:0,lastError:null}),
}));
vi.mock("@/hooks/useSpotFeeds", () => ({ useSpotFeeds: () => ({ views: {}, feeds: [] }) }));
vi.mock("@/hooks/useSignalNotifier", () => ({ useSignalNotifier: vi.fn() }));

function checkAllButtons() {
  const buttons = screen.getAllByRole("button");
  expect(buttons.length).toBeGreaterThan(0);
  for (const button of buttons) {
    expect(button).toHaveAccessibleName();
    // Text-bearing buttons on this desk have native text labels. Preserve their
    // full visible label in the computed name (including dynamically changed text).
    const label = button.textContent?.replace(/\s+/g, " ").trim();
    if (label) expect(button).toHaveAccessibleName(label);
  }
}
function dashboard() {
  const Desk = Route.options.component!;
  return render(<Desk />);
}
beforeEach(() => {
  mocks.authListener = null;
  mocks.status = "success";
  mocks.ownerStatus.mockReset().mockResolvedValue({mode:"Off",demoAvailable:false,liveAvailable:false,executionEnabled:false,accountAvailable:false});
  mocks.signOut.mockReset().mockResolvedValue({error:null});
  mocks.signIn.mockReset().mockResolvedValue({error:null});
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  HTMLElement.prototype.scrollTo = vi.fn();
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("dashboard button accessible names", () => {
  it.each(["success", "pending", "error"] as const)("names every visible dashboard button with history %s", status => {
    mocks.status = status;
    const { container } = dashboard();
    checkAllButtons();
    const signIn = container.querySelector('section[aria-label="Owner access"] details')!;
    const submit = signIn.querySelector('button[type="submit"]')!;
    expect(submit).toHaveTextContent("Send sign-in link");
    act(() => { (signIn as HTMLDetailsElement).open = true; });
    expect(screen.getByRole("button", {name:"Send sign-in link"})).toHaveAccessibleName("Send sign-in link");
    checkAllButtons();
    fireEvent.click(screen.getByRole("button", {name:"Show diagnostics"}));
    checkAllButtons();
  });
  it("matches the sign-in button name to its visible text before, during and after a request", async () => {
    let finish!: (value: {error:null}) => void;
    mocks.signIn.mockImplementationOnce(() => new Promise<{error:null}>(resolve => { finish = resolve; }));
    const { container } = dashboard();
    const details = container.querySelector('section[aria-label="Owner access"] details') as HTMLDetailsElement;
    act(() => { details.open = true; });
    const button = screen.getByRole("button", {name:"Send sign-in link"});
    expect(button).toHaveAccessibleName("Send sign-in link");
    fireEvent.change(screen.getByRole("textbox", {name:"Email"}), {target:{value:"owner@example.invalid"}});
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveTextContent("Sending…");
    expect(button).toHaveAccessibleName("Sending…");
    checkAllButtons();
    await act(async () => { finish({error:null}); });
    expect(button).toHaveAccessibleName("Send sign-in link");
    expect(button).toBeEnabled();
    checkAllButtons();
  });
  it("names every visible button in the verified owner console and after sign-out", async () => {
    dashboard();
    act(() => mocks.authListener?.("SIGNED_IN", {user:{id:"fixture-owner"}}));
    const tab = await screen.findByRole("button", {name:"Trading · research only"});
    checkAllButtons();
    fireEvent.click(tab);
    expect(screen.getByRole("heading",{name:"Private trading research console"})).toBeInTheDocument();
    checkAllButtons();
    fireEvent.click(screen.getByRole("button",{name:"Sign out"}));
    await waitFor(() => expect(screen.queryByRole("button",{name:"Trading · research only"})).not.toBeInTheDocument());
    checkAllButtons();
  });
  it("does not expose the owner control to a rejected authenticated subject", async () => {
    mocks.ownerStatus.mockRejectedValueOnce(new Error("Owner access required"));
    dashboard();
    act(() => mocks.authListener?.("SIGNED_IN", {user:{id:"fixture-not-owner"}}));
    await screen.findByText("Owner access not verified.");
    expect(screen.queryByRole("button",{name:"Trading · research only"})).not.toBeInTheDocument();
    checkAllButtons();
  });
});
