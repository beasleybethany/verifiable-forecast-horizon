import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { startResilientSocket } from "@/lib/desk/resilient-socket";
import { useSpotFeeds } from "./useSpotFeeds";
vi.mock("@/lib/desk/resilient-socket",()=>({startResilientSocket:vi.fn()}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
describe("passive page exchange subscriptions",()=>{
  it("does not open any sockets while inactive and disconnects every exchange on pause",()=>{
    const stop=vi.fn();vi.mocked(startResilientSocket).mockReturnValue(stop);
    const {result,rerender}=renderHook(({enabled})=>useSpotFeeds({},enabled),{initialProps:{enabled:false}});
    expect(startResilientSocket).not.toHaveBeenCalled();
    expect(result.current.feeds).toEqual([]);
    rerender({enabled:true});
    expect(startResilientSocket).toHaveBeenCalledTimes(3);
    rerender({enabled:false});
    expect(stop).toHaveBeenCalledTimes(3);
    expect(result.current.views).toEqual({});
    expect(result.current.feeds).toEqual([]);
    rerender({enabled:true});
    expect(startResilientSocket).toHaveBeenCalledTimes(6);
  });
});
