import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { getDeskState, getSelectedDeskState } from "./desk.functions";
import { loadMarkets } from "./desk/markets.server";
import { loadGuards } from "./desk/guards.server";
import { recordCheckpoints } from "./desk/checkpoint.server";
import { settlePending } from "./desk/settle.server";
import { readKalshiAuthStatus } from "./kalshi.server";
import { NO_GUARDS } from "./desk/forecast";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      inputValidator: () => builder,
      handler: (fn: () => unknown) => fn,
    };
    return builder;
  },
}));
vi.mock("./kalshi.server", () => ({ readKalshiAuthStatus: vi.fn().mockReturnValue("not_configured"), kalshiPublicCooldownMs: vi.fn().mockReturnValue(0) }));
vi.mock("./desk/markets.server", () => ({ loadMarkets: vi.fn().mockResolvedValue({ views: [{ asset: "BTC" }], signed: false }) }));
vi.mock("./desk/guards.server", () => ({ loadGuards: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
vi.mock("./desk/checkpoint.server", () => ({ recordCheckpoints: vi.fn() }));
vi.mock("./desk/settle.server", () => ({ settlePending: vi.fn() }));

describe("public dashboard state", () => {
  it("reads state repeatedly without triggering persistence outside the scheduler", async () => {
    vi.mocked(loadGuards).mockResolvedValue({ BTC: NO_GUARDS });
    for (let i = 0; i < 3; i++) {
      const result = await getDeskState();
      expect(result).toMatchObject({ checkpointsWritten: 0, settlementsWritten: 0, guards: { BTC: NO_GUARDS } });
    }
    expect(recordCheckpoints).not.toHaveBeenCalled();
    expect(settlePending).not.toHaveBeenCalled();
  });
  it("reports unavailable guards without exposing storage details or invoking writers", async () => {
    vi.mocked(loadGuards).mockRejectedValue(new Error("internal database detail"));
    const result = await getDeskState();
    expect(result.errors).toContain("Safety guard data unavailable");
    expect(JSON.stringify(result)).not.toContain("internal database detail");
    expect(result.guards["BTC"]).toEqual(NO_GUARDS);
    expect(recordCheckpoints).not.toHaveBeenCalled();
    expect(settlePending).not.toHaveBeenCalled();
  });
});

it("public snapshot preserves gate presence and permitted parameters, not internal messages or extra fields", async () => {
  const privateLabel = "private-operational-context";
  const params = {
    featureVersion: "fx-v1", featureNames: ["z"], mean: [0], std: [1], w: [2], b: 0,
    iso: { x: [0, 1], y: [0, 1], privateLabel }, regime: {sigma:[0,1] as [number,number],vol30:[0,1] as [number,number]},
    privateLabel,
  };
  const guard = { ...NO_GUARDS, blockingError: privateLabel, driftAlert: privateLabel, accuracyBreaker: privateLabel,
    modelNote: privateLabel, model: { id:"id", version:"version", status:"current_production", validated:true, params, brier:.2, privateLabel }, privateLabel,
  };
  vi.mocked(loadGuards).mockResolvedValueOnce({BTC:guard, private_asset:guard});
  vi.mocked(loadMarkets).mockImplementationOnce(async (_now, errors) => { errors.push(privateLabel); return {views:[],signed:false}; });
  const state = await getDeskState();
  expect(state.guards["BTC"]).toMatchObject({
    model: { validated:true, params:{ w:[2], iso:{ x:[0,1], y:[0,1] } } },
    blockingError:expect.any(String),driftAlert:expect.any(String),accuracyBreaker:expect.any(String),
  });
  expect(state.guards["private_asset"]).toBeUndefined();
  expect(state.errors).toEqual(["One or more market reads were unavailable."]);
  expect(JSON.stringify(state)).not.toContain(privateLabel);
});

it("does not expose a rejected market read exception", async () => {
  vi.mocked(loadMarkets).mockRejectedValueOnce(new Error("private market exception"));
  const state = await getDeskState();
  expect(state.markets).toEqual([]);
  expect(state.errors).toContain("One or more market reads were unavailable.");
  expect(JSON.stringify(state)).not.toContain("private market exception");
});

it("selected public view uses only the selected market and guard; no writes", async () => {
  vi.mocked(loadGuards).mockResolvedValue({BTC:NO_GUARDS,ETH:NO_GUARDS});
  vi.mocked(loadMarkets).mockResolvedValueOnce({views:[],signed:false});
  const result=await getSelectedDeskState({data:{asset:"ETH"}});
  expect(loadMarkets).toHaveBeenLastCalledWith(expect.any(Number),expect.any(Array),"ETH");
  expect(loadGuards).toHaveBeenLastCalledWith(expect.anything(),15_000,expect.any(Promise),["ETH"]);
  expect(Object.keys(result.guards)).toEqual(["ETH"]);
  expect(result.checkpointsWritten).toBe(0);
  expect(result.settlementsWritten).toBe(0);
  expect(recordCheckpoints).not.toHaveBeenCalled();
  expect(settlePending).not.toHaveBeenCalled();
});

it("starts required guard reads while the selected quote is still pending", async()=>{
  let finishMarket!:(value: Awaited<ReturnType<typeof loadMarkets>>)=>void;
  const pending=new Promise<Awaited<ReturnType<typeof loadMarkets>>>(resolve=>{finishMarket=resolve;});
  let guardStarted!:()=>void;
  const started=new Promise<void>(resolve=>{guardStarted=resolve;});
  vi.mocked(loadMarkets).mockReturnValueOnce(pending);
  vi.mocked(loadGuards).mockImplementationOnce(async (_admin,_maxAge,afterMarketRead)=>{
    expect(afterMarketRead).toBeInstanceOf(Promise);
    guardStarted();
    return {BTC:NO_GUARDS};
  });
  let finished=false;
  const read=getSelectedDeskState({data:{asset:"BTC"}}).then(result=>{finished=true;return result;});
  await started;
  expect(finished).toBe(false);
  finishMarket({views:[],signed:false});
  const result=await read;
  expect(result.guards["BTC"]).toEqual(NO_GUARDS);
  expect(result.errors).toEqual([]);
});

it("returns public quotes and guards before the real credential probe resolves", async () => {
  const actual = await vi.importActual<typeof import("./kalshi.server")>("./kalshi.server");
  const key = generateKeyPairSync("ed25519").privateKey.export({type:"pkcs8",format:"pem"}).toString();
  vi.stubEnv("KALSHI_LIVE_API_KEY_ID", "test-only");
  vi.stubEnv("KALSHI_LIVE_PRIVATE_KEY", key);
  let complete!: (response: Response) => void;
  let started!: () => void;
  const requestStarted = new Promise<void>(resolve => { started=resolve; });
  const pending = new Promise<Response>(resolve => { complete=resolve; });
  const fetchMock = vi.fn().mockImplementationOnce(() => { started(); return pending; });
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(readKalshiAuthStatus).mockImplementation(actual.readKalshiAuthStatus);
  try {
    vi.mocked(loadGuards).mockResolvedValueOnce({BTC:NO_GUARDS});
    vi.mocked(loadMarkets).mockResolvedValueOnce({views:[],signed:false});
    const read = getSelectedDeskState({data:{asset:"BTC"}});
    await requestStarted;
    // The balance response is deliberately still held when market data returns.
    const result = await read;
    expect(result.kalshiAuth).toBe("checking");
    expect(result.guards["BTC"]).toEqual(NO_GUARDS);
    expect(result.errors).toEqual([]);
    expect(recordCheckpoints).not.toHaveBeenCalled();
    expect(settlePending).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const verification = actual.checkKalshiAuth();
    complete(new Response(JSON.stringify({balance:123}), {status:200}));
    expect(await verification).toBe("authenticated");
    expect(actual.readKalshiAuthStatus()).toBe("authenticated");
  } finally {
    complete(new Response(null, {status:503}));
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.mocked(readKalshiAuthStatus).mockReturnValue("not_configured");
  }
});
