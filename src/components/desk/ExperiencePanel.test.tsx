import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ExperiencePanel } from "./ExperiencePanel";
import { DEFAULT_PREFERENCES } from "@/lib/desk/experience-preferences";
afterEach(()=>{cleanup();vi.useRealTimers();});
it("shows quiet active now in Central Time and updates across the hour boundary",()=>{
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-12-22T03:59:55Z"));
  render(<ExperiencePanel preferences={DEFAULT_PREFERENCES} onChange={()=>{}} summary="Research only."/>);
  expect(screen.queryByText("Active now")).not.toBeInTheDocument();
  act(()=>vi.advanceTimersByTime(15000));
  expect(screen.getByText("Active now")).toBeVisible();
  expect(screen.getByRole("checkbox",{name:"Quiet hours"})).toBeChecked();
});