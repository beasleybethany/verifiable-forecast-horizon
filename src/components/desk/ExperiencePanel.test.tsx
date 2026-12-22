import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ExperiencePanel } from "./ExperiencePanel";
import { DEFAULT_PREFERENCES } from "@/lib/desk/experience-preferences";
import { playResearchChime } from "@/lib/desk/research-audio";
vi.mock("@/lib/desk/research-audio",()=>({playResearchChime:vi.fn().mockResolvedValue(true)}));
afterEach(()=>{cleanup();vi.clearAllMocks();vi.useRealTimers();});
it("shows quiet active now in Central Time and updates across the hour boundary",()=>{
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-12-22T03:59:55Z"));
  render(<ExperiencePanel preferences={DEFAULT_PREFERENCES} onChange={()=>{}} summary="Research only."/>);
  expect(screen.queryByText("Active now")).not.toBeInTheDocument();
  act(()=>vi.advanceTimersByTime(15000));
  expect(screen.getByText("Active now")).toBeVisible();
  expect(screen.getByRole("button",{name:"Test chime"})).toBeDisabled();
  expect(playResearchChime).not.toHaveBeenCalled();
  expect(screen.getByRole("checkbox",{name:"Quiet hours"})).toBeChecked();
});
it("only plays a local test chime after an explicit tap without changing preferences",async()=>{
  const change=vi.fn();
  render(<ExperiencePanel preferences={{...DEFAULT_PREFERENCES,quiet:false}} onChange={change} summary="Research only."/>);
  expect(playResearchChime).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Test chime"}));
  expect(playResearchChime).toHaveBeenCalledOnce();
  expect(change).not.toHaveBeenCalled();
  await waitFor(()=>expect(screen.getByText("Test chime played on this device.")).toBeVisible());
});
