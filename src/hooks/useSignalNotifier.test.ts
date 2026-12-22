import { describe, expect, it } from "vitest";
import { isNewEnterSignal } from "./useSignalNotifier";

describe("browser signal notification transitions", () => {
  it("does not notify for the initial snapshot or non-entry states", () => {
    expect(isNewEnterSignal(undefined, "NO SIGNAL")).toBe(false);
    expect(isNewEnterSignal("NO SIGNAL", "NO EDGE")).toBe(false);
  });

  it("notifies once when a ticker enters a new YES or NO signal", () => {
    expect(isNewEnterSignal("NO SIGNAL", "ENTER YES")).toBe(true);
    expect(isNewEnterSignal("NO SIGNAL", "ENTER NO")).toBe(true);
  });

  it("suppresses repeated polling of the same signal but allows a side change", () => {
    expect(isNewEnterSignal("ENTER YES", "ENTER YES")).toBe(false);
    expect(isNewEnterSignal("ENTER YES", "ENTER NO")).toBe(true);
  });
});

import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import type { MarketView } from "@/lib/desk/types";
import type { ForecastResult } from "@/lib/desk/forecast";
import { playResearchChime } from "@/lib/desk/research-audio";
import { useSignalNotifier } from "./useSignalNotifier";
vi.mock("@/lib/desk/research-audio",()=>({playResearchChime:vi.fn().mockResolvedValue(undefined)}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
it("treats the first quote after passive-page pause as a fresh notification baseline",()=>{
  const market={ticker:"test-window",asset:"BTC"} as MarketView;
  type Signal=ForecastResult["signal"];
  const {rerender}=renderHook(({active,signal}:{active:boolean;signal:Signal})=>
    useSignalNotifier(active?[market]:[],{BTC:{signal} as ForecastResult},false,active,false,active),
    {initialProps:{active:true,signal:"NO SIGNAL"}});
  rerender({active:false,signal:"NO SIGNAL"});
  rerender({active:true,signal:"ENTER YES"});
  expect(playResearchChime).not.toHaveBeenCalled();
  rerender({active:true,signal:"ENTER NO"});
  expect(playResearchChime).toHaveBeenCalledOnce();
});
