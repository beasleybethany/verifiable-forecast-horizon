import { cleanup,render,screen,fireEvent,waitFor } from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {afterEach,expect,it,vi} from "vitest";
import { TelegramDelivery } from "./TelegramDelivery";
import {getOwnerResearchStatus} from "@/lib/owner-research.functions";
const auth=vi.hoisted(()=>({callback:null as null|((e:unknown,s:unknown)=>void),session:null as unknown}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{auth:{onAuthStateChange:(cb:typeof auth.callback)=>{auth.callback=cb;cb?.("INITIAL_SESSION",auth.session);return {data:{subscription:{unsubscribe:()=>{auth.callback=null;}}}};},getSession:async()=>({data:{session:auth.session}})}}}));
vi.mock("@/lib/owner-research.functions",()=>({getOwnerResearchStatus:vi.fn()}));
const status={configured:true,automatic:false,ledgerReady:true,lastSentAt:null,lastError:null,quietHours:true,criticalOverride:false};
const mount=()=>render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><TelegramDelivery/></QueryClientProvider>);
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.resetAllMocks();auth.session=null;});
it("shows actual configured-but-unverified status and prevents signed-out test",async()=>{
  const fetcher=vi.fn(async()=>Response.json(status));vi.stubGlobal("fetch",fetcher);
  mount();
  expect(await screen.findByText(/Configured; delivery not yet verified/)).toBeVisible();
  expect(screen.getByRole("button",{name:"Send test Telegram alert"})).toBeDisabled();
  expect(screen.getByText("Owner sign-in required to send a test.")).toBeVisible();
  expect(screen.getByRole("link",{name:"Open Telegram bot"})).toHaveAttribute("href","https://t.me/HorizonObservatoryAlertsBot");
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Use Telegram without opening Horizon"));
  expect(screen.getByText("/test")).toBeVisible();
  expect(screen.getByText("/signal BTC")).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("verified owner tap sends only the authenticated test and reports acceptance, not sound",async()=>{
  auth.session={user:{id:"owner"},access_token:"synthetic.jwt.token"};
  vi.mocked(getOwnerResearchStatus).mockResolvedValue({mode:"Off",demoAvailable:false,liveAvailable:false,executionEnabled:false,accountAvailable:false});
  const fetcher=vi.fn(async (url:string)=>url==="/api/alerts/test"?Response.json({status:"sent"}):Response.json(status));vi.stubGlobal("fetch",fetcher);
  mount();const button=await screen.findByRole("button",{name:"Send test Telegram alert"});
  await waitFor(()=>expect(button).toBeEnabled());fireEvent.click(button);
  expect(await screen.findByText(/Telegram accepted the test/)).toBeVisible();
  expect(fetcher.mock.calls.filter(c=>c[0]==="/api/alerts/test")).toHaveLength(1);
});
it("never enables test when ledger isn't ready",async()=>{
  const fetcher=vi.fn(async()=>Response.json({...status,ledgerReady:false}));vi.stubGlobal("fetch",fetcher);
  mount();expect(await screen.findByText(/delivery ledger unavailable/)).toBeVisible();
  expect(screen.getByRole("button",{name:"Send test Telegram alert"})).toBeDisabled();
});
it("does not imply historical acceptance means this deployment can deliver", async()=>{
  const fetcher=vi.fn(async()=>Response.json({...status,configured:false,lastSentAt:"2026-12-25T08:47:38Z"}));vi.stubGlobal("fetch",fetcher);
  mount();
  expect(await screen.findByText(/Telegram alerts are not configured on this deployment/)).toBeVisible();
  expect(screen.getByText(/historical delivery, not confirmation of current configuration/)).toBeVisible();
  expect(screen.getByText(/Test unavailable until Telegram is configured/)).toBeVisible();
  expect(screen.queryByText("Use Telegram without opening Horizon")).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Send test Telegram alert"})).toBeDisabled();
});
