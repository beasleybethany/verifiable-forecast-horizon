import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks=vi.hoisted(()=>({health:vi.fn(),ssr:vi.fn()}));
vi.mock("@/lib/desk/server/health.server",()=>({databaseHealthResponse:mocks.health}));
vi.mock("@tanstack/react-start/server-entry",()=>({default:{fetch:mocks.ssr}}));
import server from "@/server";
beforeEach(()=>{vi.clearAllMocks();mocks.health.mockImplementation(async()=>Response.json({status:"ok"},{headers:{"Cache-Control":"no-store"}}));mocks.ssr.mockImplementation(async()=>new Response("router",{status:200}));});
describe("DB-only readiness fast path",()=>{
  it("answers exact GET before invoking the SSR router and retains security headers",async()=>{
    const response=await server.fetch(new Request("https://example.invalid/api/health"),undefined,undefined);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({status:"ok"});
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(mocks.health).toHaveBeenCalledOnce();
    expect(mocks.ssr).not.toHaveBeenCalled();
  });
  it("preserves unavailable readiness status and never falls through to SSR",async()=>{
    mocks.health.mockResolvedValueOnce(Response.json({status:"unavailable"},{status:503,headers:{"Cache-Control":"no-store"}}));
    const response=await server.fetch(new Request("https://example.invalid/api/health"),undefined,undefined);
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.ssr).not.toHaveBeenCalled();
  });
  it.each([["GET","/api/healthz"],["POST","/api/health"],["GET","/"]])("leaves %s %s to the existing router",async(method,path)=>{
    await server.fetch(new Request("https://example.invalid"+path,{method}),undefined,undefined);
    expect(mocks.health).not.toHaveBeenCalled();
    expect(mocks.ssr).toHaveBeenCalledOnce();
  });
});
