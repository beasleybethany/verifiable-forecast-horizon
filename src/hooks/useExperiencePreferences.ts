import {useEffect,useState} from "react";
import {DEFAULT_PREFERENCES,parsePreferences,type ExperiencePreferences} from "@/lib/desk/experience-preferences";

export const DESK_PREFERENCES_KEY="desk.experience.v1";
/** One browser-local preference source shared across research and methodology.
 * Keep the same SSR default on every route and hydrate after mount. */
export function useExperiencePreferences(){
  const [preferences,setPreferences]=useState<ExperiencePreferences>(DEFAULT_PREFERENCES);
  useEffect(()=>{
    function refresh(){
      try{
        const raw=localStorage.getItem(DESK_PREFERENCES_KEY);
        setPreferences(raw?parsePreferences(raw):{...DEFAULT_PREFERENCES,sound:localStorage.getItem("desk.sound")==="1"});
      }catch{/* Storage unavailable: keep current defaults. */}
    }
    function onStorage(event:StorageEvent){
      if(event.key===DESK_PREFERENCES_KEY||event.key==="desk.sound"||event.key===null) refresh();
    }
    refresh();
    window.addEventListener("storage",onStorage);
    return ()=>window.removeEventListener("storage",onStorage);
  },[]);
  const changePreferences=(next:ExperiencePreferences)=>{
    setPreferences(next);
    try{localStorage.setItem(DESK_PREFERENCES_KEY,JSON.stringify(next));}catch{/* Session-only preferences. */}
  };
  return {preferences,changePreferences};
}
