import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { parseResultsAsset } from "@/lib/desk/results-scope";
import { ResearchDesk } from "@/components/desk/ResearchDesk";
import type { TradingEnvSnapshot } from "@/lib/desk/trading-env";
import { isDeskSection, workspacePath, type Workspace } from "@/lib/desk/workspaces";

const mocks = vi.hoisted(() => ({
  authListener: null as null | ((event: string, session: { user: { id: string } } | null) => void),
  status: "success" as "success" | "pending" | "error",
  ownerStatus: vi.fn(),
  signOut: vi.fn(),
  signIn: vi.fn(),
  oauth: vi.fn().mockResolvedValue({ redirected: true }),
  tradingStatus: vi.fn(),
  placeTradingOrder: vi.fn(),
}));
vi.mock("@/integrations/lovable/index", () => ({ lovable: { auth: { signInWithOAuth: mocks.oauth } } }));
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
vi.mock("@/lib/trading.functions", () => ({ getTradingStatus: mocks.tradingStatus, placeTradingOrder: mocks.placeTradingOrder }));
vi.mock("@/lib/desk.functions", () => ({ getCandles: vi.fn() }));
// Public research reads are server RPCs, not part of this browser-only test.
vi.mock("@/lib/desk-data.functions", () => ({
  getPublicTrackRecords: vi.fn().mockResolvedValue([]),
  getPublicHomePaperSummary: vi.fn(),
  getPublicHomeCalibration: vi.fn(),
  getPublicDiagnostics: vi.fn().mockResolvedValue({ incidents: [], audits: [] }),
  getPublicMarketFavorite: vi.fn(),
}));
vi.mock("@/lib/worker-heartbeat.functions", () => ({ getWorkerHeartbeat: vi.fn() }));
vi.mock("@/lib/minute-signals.functions", () => ({ getMinuteSignals: vi.fn() }));
vi.mock("@/lib/assistant.functions", () => ({ askDeskAssistant: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
  createMiddleware: () => ({ server: (fn: unknown) => fn }),
  createServerFn: () => ({
    middleware() { return this; },
    inputValidator() { return this; },
    handler() { return vi.fn().mockResolvedValue({
      mode: "research", researchOnly: true, paperAvailable: true,
      demo: { status: "not_configured", host: "", orderPathEnabled: false },
      live: { status: "not_configured", host: "", armed: false, orderPathEnabled: false },
      notes: [],
    }); },
  }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueries: () => [],
  useQuery: ({ queryKey, enabled }: { queryKey: string[]; enabled?: boolean }) => ({
    data: queryKey[0] === "home-paper-summary" ? {trades:0,pendingPaper:0,paperSkipped:0,paperMissed:0,paper:0} : queryKey[0] === "home-calibration" && enabled ? Object.fromEntries([3,6,9,12].map(m=>[m,{n:0,version:null,ece:null,brier:null,accuracy:null,paired:{n:0,missing:0,forecastBrier:null,marketBrier:null},bins:[]}])) : queryKey[0] === "records" && mocks.status === "success" ? [] : queryKey[0] === "market-favorite-paper" ? {
      active:true,
      rows:[
        {asset:"BTC",series:"BTC",ticker:"BTC_TEST",window_end:"2026-12-21T17:30:00Z",quote_at:null,side:"YES",ask_units:5000,fee_units:200,official_result:"YES",pnl_units:4800,skip_reason:null},
        {asset:"GOLD",series:"GOLD",ticker:"GOLD_TEST",window_end:"2026-12-21T17:30:00Z",quote_at:null,side:null,ask_units:null,fee_units:null,official_result:null,pnl_units:null,skip_reason:"Kalshi quote unavailable or cooling down"},
      ],
    } : undefined,
    status: queryKey[0] === "home-paper-summary" || (queryKey[0] === "home-calibration" && enabled) ? "success" : queryKey[0] === "records" ? mocks.status : "pending",
    isPending: queryKey[0] !== "market-favorite-paper" && (queryKey[0] !== "records" || mocks.status === "pending"),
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
async function dashboard(workspace: Exclude<Workspace, "methodology"> = "home", query = "") {
  const root = createRootRoute();
  const home = createRoute({ getParentRoute: () => root, path: "/", component: () => <ResearchDesk section="home" /> });
  const desk = createRoute({
    getParentRoute: () => root,
    path: "/desk/$section",
    validateSearch: (search: Record<string,unknown>): { asset?: string } => {
      const asset = parseResultsAsset(search["asset"]);
      return asset ? {asset} : {};
    },
    component: () => {
      const { section } = desk.useParams();
      if (!isDeskSection(section)) throw new Error(`Unexpected test workspace: ${section}`);
      const search = desk.useSearch();
      const navigate = desk.useNavigate();
      return <ResearchDesk section={section} resultAsset={section === "track-record" ? search.asset ?? null : null}
        onResultAsset={asset => void navigate({ search:asset ? {asset} : {} })} />;
    },
  });
  const router = createRouter({
    routeTree: root.addChildren([home, desk]),
    history: createMemoryHistory({ initialEntries: [workspacePath(workspace)+query] }),
  });
  await router.load();
  return { ...render(<RouterProvider router={router} />), router };
}
const tradingFixture = (demo: TradingEnvSnapshot["demo"]["status"] = "not_configured", live: TradingEnvSnapshot["live"]["status"] = "not_configured"): TradingEnvSnapshot => ({
  mode: "research", researchOnly: true, paperAvailable: true,
  demo: { status: demo, host: "https://external-api.demo.kalshi.co", orderPathEnabled: false },
  live: { status: live, host: "https://external-api.kalshi.com", armed: false, orderPathEnabled: false },
  notes: [],
});
beforeEach(() => {
  mocks.authListener = null;
  mocks.status = "success";
  mocks.ownerStatus.mockReset().mockResolvedValue({mode:"Off",demoAvailable:false,liveAvailable:false,executionEnabled:false,accountAvailable:false});
  mocks.signOut.mockReset().mockResolvedValue({error:null});
  mocks.signIn.mockReset().mockResolvedValue({error:null});
  mocks.tradingStatus.mockReset().mockResolvedValue(tradingFixture());
  mocks.placeTradingOrder.mockReset();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  HTMLElement.prototype.scrollTo = vi.fn();
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("dashboard button accessible names", () => {
  it("opens Live Markets directly and reports a connecting feed", async () => {
    await dashboard("markets");
    expect(screen.getByRole("heading", { name: "Live Markets" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Market feed status" })).toHaveTextContent("Connecting to the market feed");
  });
  it("keeps Live Markets available when browser storage is blocked", async () => {
    const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("Storage blocked", "SecurityError"); });
    try {
      await dashboard("markets");
      expect(screen.getByRole("heading", { name: "Live Markets" })).toBeInTheDocument();
      expect(screen.getByRole("status", { name: "Market feed status" })).toBeInTheDocument();
    } finally { read.mockRestore(); }
  });
  it.each(["success", "pending", "error"] as const)("names every visible track record button with history %s", async status => {
    mocks.status = status;
    await dashboard("track-record");
    expect(screen.getByRole("heading", { name: "Results", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("combobox",{name:"Filter paper results by asset"})).toHaveAccessibleName();
    if (status === "pending") expect(screen.queryByRole("button",{name:"Export CSV"})).not.toBeInTheDocument();
    else checkAllButtons();
  });
  it("names dashboard and expanded system diagnostics buttons", async () => {
    await dashboard();
    expect(screen.getByRole("combobox",{name:"Choose market asset"})).toHaveAccessibleName();
    expect(screen.queryByRole("combobox",{name:"Time checked"})).not.toBeInTheDocument();
    const details=screen.getByText("Forecast evidence and comparison").closest("details")!;
    details.open=true;
    fireEvent(details,new Event("toggle",{bubbles:true}));
    expect(await screen.findByRole("combobox",{name:"Time checked"})).toHaveAccessibleName();
    expect(screen.getByRole("region",{name:"Current forecast"})).toBeInTheDocument();
    expect(screen.getByRole("region",{name:"Paper results overview"})).toBeInTheDocument();
    expect(screen.getAllByRole("heading",{name:"No signal"})).toHaveLength(1);
    cleanup();
    await dashboard("system-health");
    checkAllButtons();
    fireEvent.click(screen.getByRole("button", {name:"Show diagnostics"}));
    checkAllButtons();
  });
  it("navigates from Command Center to the dedicated Track Record workspace", async () => {
    await dashboard();
    const navigation = screen.getByRole("navigation", { name: "Research workspaces" });
    const trackRecord = within(navigation).getByRole("link", { name: "Results" });
    expect(trackRecord).toHaveAttribute("href", "/desk/track-record");
    fireEvent.click(trackRecord);
    await screen.findByRole("heading", { name: "Results", level: 1 });
    expect(within(navigation).getByRole("link", { name: "Results" })).toHaveAttribute("aria-current", "page");
  });
  it("uses one Results filter across the model and the benchmark, including benchmark-only assets", async () => {
    const {router}=await dashboard("track-record");
    const filter = screen.getByRole("combobox", { name:"Filter paper results by asset" });
    expect(screen.getByText("BTC_TEST")).toBeInTheDocument();
    expect(screen.getByText("GOLD_TEST")).toBeInTheDocument();
    fireEvent.change(filter,{target:{value:"GOLD"}});
    expect(await screen.findByRole("heading",{name:"No Horizon model for GOLD"})).toBeVisible();
    expect(router.state.location.searchStr).toBe("?asset=GOLD");
    expect(screen.queryByText("BTC_TEST")).not.toBeInTheDocument();
    expect(screen.getByText("GOLD_TEST")).toBeInTheDocument();
    expect(screen.getByText("Why checks were skipped")).toBeVisible();
    fireEvent.change(filter,{target:{value:"BTC"}});
    expect(await screen.findByRole("heading",{name:"Horizon’s forecast record"})).toBeVisible();
    expect(router.state.location.searchStr).toBe("?asset=BTC");
    expect(screen.queryByText("GOLD_TEST")).not.toBeInTheDocument();
    expect(screen.getByText("BTC_TEST")).toBeInTheDocument();
  });
  it("opens a bookmarked asset filter, including benchmark-only assets", async () => {
    await dashboard("track-record","?asset=GOLD");
    expect(screen.getByRole("combobox",{name:"Filter paper results by asset"})).toHaveValue("GOLD");
    expect(screen.getByRole("heading",{name:"No Horizon model for GOLD"})).toBeVisible();
    expect(screen.queryByText("BTC_TEST")).not.toBeInTheDocument();
  });
  it("matches the sign-in button name to its visible text before, during and after a request", async () => {
    let finish!: (value: {error:null}) => void;
    mocks.signIn.mockImplementationOnce(() => new Promise<{error:null}>(resolve => { finish = resolve; }));
    const { container } = await dashboard("owner-administration");
    const details = container.querySelector('section[aria-label="Owner access"] details') as HTMLDetailsElement;
    act(() => { details.open = true; });
    const button = screen.getByRole("button", {name:"Send sign-in link"});
    expect(button).toHaveAccessibleName("Send sign-in link");
    fireEvent.change(screen.getByRole("textbox", {name:"Email"}), {target:{value:"owner@example.invalid"}});
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    expect(mocks.signIn).toHaveBeenCalledWith({
      email: "owner@example.invalid",
      options: { shouldCreateUser: false, emailRedirectTo: "https://horizon-observatory.onrender.com/desk/owner-administration" },
    });
    expect(button).toHaveTextContent("Sending…");
    expect(button).toHaveAccessibleName("Sending…");
    checkAllButtons();
    await act(async () => { finish({error:null}); });
    expect(button).toHaveAccessibleName("Send sign-in link");
    expect(button).toBeEnabled();
    checkAllButtons();
  });
  it("returns provider sign-in to the production owner page", async () => {
    await dashboard("owner-administration");
    fireEvent.click(screen.getByRole("button", { name: /Sign in with Lovable/ }));
    await waitFor(() => expect(mocks.oauth).toHaveBeenCalledWith("lovable", {
      redirect_uri: "https://horizon-observatory.onrender.com/desk/owner-administration",
    }));
  });
  it("names every visible button in the verified owner console and after sign-out", async () => {
    await dashboard("owner-administration");
    act(() => mocks.authListener?.("SIGNED_IN", {user:{id:"fixture-owner"}}));
    const tab = await screen.findByRole("button", {name:"Trading · research only"});
    checkAllButtons();
    fireEvent.click(tab);
    expect(screen.getByRole("heading",{name:"Private trading research console"})).toBeInTheDocument();
    const owner = screen.getByRole("region", {name:"Owner access"});
    expect(within(owner).getByRole("group", {name:"Research and paper"})).toHaveTextContent("Active");
    expect(within(owner).getByRole("group", {name:"Demo"})).toHaveTextContent("Locked");
    expect(within(owner).getByRole("group", {name:"Live"})).toHaveTextContent("Locked");
    expect(within(owner).queryByRole("alert")).not.toBeInTheDocument();
    expect(owner.querySelector("form, input, select")).toBeNull();
    expect(mocks.placeTradingOrder).not.toHaveBeenCalled();
    checkAllButtons();
    fireEvent.click(screen.getByRole("button",{name:"Sign out"}));
    await waitFor(() => expect(screen.queryByRole("button",{name:"Trading · research only"})).not.toBeInTheDocument());
    checkAllButtons();
  });
  it.each([
    ["not_configured", "Not configured"],
    ["configured", "Configured (status only)"],
    ["rejected_same_as_production", "Rejected — environment mismatch"],
    ["invalid", "Invalid configuration"],
  ] as const)("keeps owner mode cards nonselectable even with connection state %s", async (status, label) => {
    // Contradictory capability flags must not turn this status-only panel into an order form.
    const fixture = tradingFixture(status, status);
    mocks.tradingStatus.mockResolvedValue({
      ...fixture,
      mode: "live", researchOnly: false,
      demo: {...fixture.demo, orderPathEnabled: true},
      live: {...fixture.live, armed: true, orderPathEnabled: true},
    });
    await dashboard("owner-administration");
    act(() => mocks.authListener?.("SIGNED_IN", {user:{id:"fixture-owner"}}));
    fireEvent.click(await screen.findByRole("button", {name:"Trading · research only"}));
    const owner = screen.getByRole("region", {name:"Owner access"});
    const research = within(owner).getByRole("group", {name:"Research and paper"});
    expect(research).toHaveTextContent("Active");
    const demo = within(owner).getByRole("group", {name:"Demo"});
    const live = within(owner).getByRole("group", {name:"Live"});
    expect(demo).toHaveTextContent("Locked");
    expect(live).toHaveTextContent("Locked");
    expect(await within(demo).findByText(label)).toBeInTheDocument();
    expect(await within(live).findByText(label)).toBeInTheDocument();
    expect(within(owner).getByRole("alert")).toHaveTextContent("status-only panel stays locked");
    expect(owner.querySelector("form, input, select, [role=radio], [role=switch]")).toBeNull();
    expect(within(owner).getAllByRole("button")).toHaveLength(2);
    expect(mocks.placeTradingOrder).not.toHaveBeenCalled();
  });
  it("keeps cards locked when read-only capability status cannot be loaded", async () => {
    mocks.tradingStatus.mockRejectedValueOnce(new Error("fixture unavailable"));
    await dashboard("owner-administration");
    act(() => mocks.authListener?.("SIGNED_IN", {user:{id:"fixture-owner"}}));
    fireEvent.click(await screen.findByRole("button", {name:"Trading · research only"}));
    const owner = screen.getByRole("region", {name:"Owner access"});
    expect(await within(owner).findByText("Trading capability status unavailable.")).toBeInTheDocument();
    expect(within(owner).getByRole("group", {name:"Demo"})).toHaveTextContent("Not verified");
    expect(within(owner).getByRole("group", {name:"Live"})).toHaveTextContent("Not verified");
    expect(owner.querySelector("form, input, select")).toBeNull();
    expect(mocks.placeTradingOrder).not.toHaveBeenCalled();
  });
  it("does not expose the owner control to a rejected authenticated subject", async () => {
    mocks.ownerStatus.mockRejectedValueOnce(new Error("Owner access required"));
    await dashboard("owner-administration");
    act(() => mocks.authListener?.("SIGNED_IN", {user:{id:"fixture-not-owner"}}));
    await screen.findByText("Owner access not verified.");
    expect(screen.queryByRole("button",{name:"Trading · research only"})).not.toBeInTheDocument();
    checkAllButtons();
  });
});
