import { useEffect, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { playResearchChime } from "@/lib/desk/research-audio";
import { EXPERT_PREFERENCES, isQuietTime, type Density, type DeskTheme, type ExperiencePreferences } from "@/lib/desk/experience-preferences";

export function ExperiencePanel({ preferences, onChange, summary }: {
  preferences: ExperiencePreferences;
  onChange: (next: ExperiencePreferences) => void;
  summary: string;
}) {
  const [supported, setSupported] = useState(false);
  const [quietNow, setQuietNow] = useState(false);
  const [status, setStatus] = useState("");
  const [audioStatus, setAudioStatus] = useState("");
  useEffect(() => {
    setSupported("speechSynthesis" in window && "SpeechSynthesisUtterance" in window);
    return () => { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); };
  }, []);
  useEffect(() => {
    const update = () => setQuietNow(isQuietTime(Date.now()));
    update();
    const timer = setInterval(update, 15_000);
    window.addEventListener("focus", update);
    return () => { clearInterval(timer); window.removeEventListener("focus", update); };
  }, []);
  useEffect(() => {
    if (!preferences.spoken && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, [preferences.spoken]);
  const speak = () => {
    if (!preferences.spoken || !supported) return;
    if (preferences.quiet && isQuietTime(Date.now())) { setStatus("Quiet hours active; read the text summary below."); return; }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(summary);
      utterance.rate = 0.95;
      utterance.onend = () => setStatus("Summary finished.");
      utterance.onerror = () => setStatus("Speech unavailable; read the text summary.");
      window.speechSynthesis.speak(utterance);
      setStatus("Speaking summary.");
    } catch { setStatus("Speech unavailable; read the text summary."); }
  };
  return (
    <section className="desk-card space-y-2" aria-label="Research experience preferences">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Research experience</h2>
        <button type="button" className="min-h-11 rounded-md border border-border px-3 text-sm" onClick={() => onChange({ ...EXPERT_PREFERENCES, theme: preferences.theme })}>Apply expert preset (turns on audio)</button>
      </div>
      <p className="text-sm text-muted-foreground">These preferences are saved in this browser, not your account. They don’t grant notification permission or change Telegram. Quiet hours silence new browser alerts and speech from 10 PM to 7 AM Central Time.</p>
      <div className="grid gap-1 sm:grid-cols-2">
        {([["spoken", "Spoken summaries"], ["sound", "Notification sounds"], ["quiet", "Quiet hours"], ["reducedMotion", "Reduced motion"]] as const).map(([key, label]) => (
          <label key={key} className="flex min-h-11 items-center gap-3 text-sm">
            <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center">
              <input type="checkbox" aria-label={label} className="peer h-5 w-5 appearance-none rounded border border-muted-foreground bg-transparent checked:border-sky-500 checked:bg-sky-600 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2" checked={preferences[key]} onChange={e => onChange({ ...preferences, [key]: e.target.checked })} />
              <Check size={14} aria-hidden="true" className="pointer-events-none absolute text-white opacity-0 peer-checked:opacity-100" />
            </span>
            <span>{label}</span>
            {key === "quiet" && preferences.quiet && quietNow && <span className="rounded-full border border-wa/40 px-2 py-0.5 text-xs text-wa">Active now</span>}
          </label>
        ))}
        <label className="flex min-h-11 flex-wrap items-center gap-3 text-sm">Appearance
          <select className="min-h-11 min-w-11 rounded border border-border bg-background p-2" value={preferences.theme} onChange={e => onChange({ ...preferences, theme: e.target.value as DeskTheme })}>
            <option value="system">Match device</option><option value="paper">Observatory Paper</option><option value="night">Night Desk</option>
          </select>
        </label>
        <label className="flex min-h-11 flex-wrap items-center gap-3 text-sm">Amount of detail
          <span className="relative inline-flex items-center"><select className="min-h-11 appearance-none rounded border border-border bg-background py-1.5 pl-2 pr-8 text-foreground focus-visible:outline-2 focus-visible:outline-ring" value={preferences.density} onChange={e => onChange({ ...preferences, density: e.target.value as Density })}>
            <option value="minimal">Minimal</option><option value="balanced">Balanced</option><option value="expert">Expert</option>
          </select><ChevronDown size={16} className="pointer-events-none absolute right-2 text-foreground" aria-hidden="true" /></span>
        </label>
      </div>
      <p className="text-sm">{summary}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded border border-border px-3 text-sm disabled:opacity-50" disabled={!preferences.spoken || !supported} onClick={speak}>Read summary aloud</button>
        <button type="button" className="min-h-11 rounded border border-border px-3 text-sm disabled:opacity-50" disabled={!supported} onClick={() => { window.speechSynthesis.cancel(); setStatus("Speech stopped."); }}>Stop speech</button>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <button type="button" onClick={() => { setAudioStatus("Testing local audio…"); void playResearchChime().then(ok => setAudioStatus(ok ? "Test chime played on this device." : "Audio unavailable or blocked by browser.")); }} aria-describedby="horizon-audio-test-note" className="min-h-11 rounded border border-border px-3 text-sm disabled:opacity-50">Test in-app sound</button>
        <span className="text-xs text-muted-foreground" role="status">{audioStatus}</span>
        <p id="horizon-audio-test-note" className="w-full text-xs text-muted-foreground">Tap to test one neutral chime, even during quiet hours. Automatic alerts still respect quiet hours. The test does not enable background alerts or change your sound preference.</p>
      </div>
      <p role="status" className="text-sm text-muted-foreground">{supported ? status : "Speech is unavailable in this browser."}</p>
    </section>
  );
}
