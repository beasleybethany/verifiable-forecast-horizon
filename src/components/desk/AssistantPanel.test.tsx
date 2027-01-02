import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AssistantPanel } from "./AssistantPanel";

const mocks = vi.hoisted(() => ({
  callback: null as null | ((event: string, session: {user:{id:string;is_anonymous:boolean}} | null)=>void),
  unsubscribe: vi.fn(),
  getSession: vi.fn(),
  subscribe: vi.fn(),
  ask: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({supabase:{auth:{getSession:mocks.getSession,onAuthStateChange:mocks.subscribe}}}));
vi.mock("@tanstack/react-start", () => ({useServerFn:()=>mocks.ask}));
vi.mock("@/lib/assistant.functions", () => ({askDeskAssistant: vi.fn()}));
const account={user:{id:"fixture-user",is_anonymous:false}};
const anonymous={user:{id:"fixture-anonymous",is_anonymous:true}};
const notify=(session:typeof account|null)=>act(()=>mocks.callback?.("INITIAL_SESSION",session));

beforeEach(()=>{
  mocks.callback=null;
  mocks.subscribe.mockImplementation((cb:NonNullable<typeof mocks.callback>)=>{
    mocks.callback=cb;
    return {data:{subscription:{unsubscribe:mocks.unsubscribe}}};
  });
});
afterEach(()=>{cleanup();vi.resetAllMocks();});

it("fails closed while checking, signed out and anonymous; does not invoke the assistant",()=>{
  render(<AssistantPanel asset="ETH"/>);
  expect(screen.getByText("Checking sign-in…")).toBeInTheDocument();
  expect(screen.getByRole("group",{name:"Starter questions"})).toBeInTheDocument();
  expect(screen.getByRole("textbox",{name:"Your question"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"Send"})).toBeDisabled();
  notify(null);
  expect(screen.getByRole("link",{name:"Sign in to ask the desk"})).toHaveAttribute("href","/desk/owner-administration#owner-sign-in");
  expect(screen.getByRole("button",{name:"Why is there no ETH signal right now?"})).toBeDisabled();
  notify(anonymous);
  expect(screen.getByRole("textbox")).toBeDisabled();
  fireEvent.submit(screen.getByRole("textbox").closest("form")!);
  expect(mocks.ask).not.toHaveBeenCalled();
  expect(mocks.getSession).not.toHaveBeenCalled();
});

it("asset-aware starter fills the draft without sending; commodity copy does not imply a model",()=>{
  const {rerender}=render(<AssistantPanel asset="SOL"/>);
  notify(account);
  fireEvent.click(screen.getByRole("button",{name:"Why is there no SOL signal right now?"}));
  expect(screen.getByRole("textbox")).toHaveValue("Why is there no SOL signal right now?");
  expect(mocks.ask).not.toHaveBeenCalled();
  rerender(<AssistantPanel asset="GOLD"/>);
  expect(screen.getByRole("button",{name:"Why is GOLD market data only?"})).toBeEnabled();
});

it("rechecks authorization at send and retains draft if session is no longer valid",async()=>{
  render(<AssistantPanel asset="BTC"/>);
  notify(account);
  fireEvent.change(screen.getByRole("textbox"),{target:{value:"fixture question"}});
  mocks.getSession.mockResolvedValue({data:{session:anonymous},error:null});
  fireEvent.click(screen.getByRole("button",{name:"Send"}));
  await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("Your draft is still here"));
  expect(screen.getByRole("textbox")).toHaveValue("fixture question");
  expect(mocks.ask).not.toHaveBeenCalled();
});

it("only sends an explicit submitted question and drops conversation on sign-out",async()=>{
  render(<AssistantPanel asset="XRP"/>);
  notify(account);
  mocks.getSession.mockResolvedValue({data:{session:account},error:null});
  mocks.ask.mockResolvedValue({reply:"Fixture reply",provider:null});
  fireEvent.click(screen.getByRole("button",{name:"What is blocking validation for XRP?"}));
  fireEvent.click(screen.getByRole("button",{name:"Send"}));
  await waitFor(()=>expect(screen.getByText("Fixture reply")).toBeInTheDocument());
  expect(mocks.ask).toHaveBeenCalledTimes(1);
  notify(null);
  expect(screen.queryByText("Fixture reply")).not.toBeInTheDocument();
  expect(screen.getByRole("textbox")).toBeDisabled();
});
