import {afterEach,expect,it} from "vitest";
import {act,renderHook} from "@testing-library/react";
import {useExperiencePreferences,DESK_PREFERENCES_KEY} from "./useExperiencePreferences";
import {DEFAULT_PREFERENCES} from "@/lib/desk/experience-preferences";
afterEach(()=>localStorage.clear());
it("starts with Night Desk, restores a saved theme and density, and persists explicit choices",()=>{
 const before=renderHook(()=>useExperiencePreferences());
 expect(before.result.current.preferences.theme).toBe("night");
 act(()=>before.result.current.changePreferences({...DEFAULT_PREFERENCES,theme:"paper",density:"expert",reducedMotion:true}));
 before.unmount();
 const next=renderHook(()=>useExperiencePreferences());
 expect(next.result.current.preferences).toMatchObject({theme:"paper",density:"expert",reducedMotion:true});
});
it("updates cross-tab settings from the same storage key and preserves legacy sound fallback",()=>{
 localStorage.setItem("desk.sound","1");
 const {result}=renderHook(()=>useExperiencePreferences());
 expect(result.current.preferences.sound).toBe(true);
 act(()=>{localStorage.setItem(DESK_PREFERENCES_KEY,JSON.stringify({...DEFAULT_PREFERENCES,theme:"system"}));window.dispatchEvent(new StorageEvent("storage",{key:DESK_PREFERENCES_KEY}));});
 expect(result.current.preferences.theme).toBe("system");
});
