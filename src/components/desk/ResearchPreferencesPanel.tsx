import { useEffect, useState } from "react";
import { playResearchChime } from "@/lib/desk/research-audio";
import { ACCESSIBLE_PRESET, type ResearchPreferences } from "@/lib/desk/research-preferences";

export function ResearchPreferencesPanel({ preferences, onChange, onPreset, summary }: {
  preferences: ResearchPreferences;
  onChange: (next: ResearchPreferences) => void;
  onPreset: () => void;
  summary: string;
}) {
  const [speechSupported, setSpeechSupported] = useState(false);
  const [speechStatus, setSpeechStatus] = useState("");
  const [audioStatus, setAudioStatus] = useState("");
  useEffect(() => {
    setSpeechSupported("speechSynthesis" in window && "SpeechSynthesisUtterance" in window);
    return () => { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); };
  }, []);
  function stop() {
    if (speechSupported) window.speechSynthesis.cancel();
    setSpeechStatus("Speech stopped.");
  }
  function read() {
    if (!speechSupported || !preferences.spoken) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(summary);
      utterance.lang = "en-US";
      utterance.onend = () => setSpeechStatus("Summary complete.");
      utterance.onerror = () => setSpeechStatus("Speech unavailable or interrupted.");
      setSpeechStatus("Reading the research summary.");
      window.speechSynthesis.speak(utterance);
    } catch {
      setSpeechStatus("Speech unavailable on this device.");
    }
  }
  return (
    <details className="rounded-lg border border-border bg-card p-3">
      <summary className="cursor-pointer text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring">Research experience settings</summary>
      <p className="mt-2 text-xs text-muted-foreground">Preferences stay on this browser. Audio is optional; no settings change research decisions.</p>
      <button type="button" className="my-2 min-h-11 rounded border border-border px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring" onClick={() => { onChange(ACCESSIBLE_PRESET); onPreset(); }}>Apply requested accessibility preset</button>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={preferences.spoken} onChange={(e) => { if (!e.target.checked) stop(); onChange({ ...preferences, spoken: e.target.checked }); }} />
          Enable spoken summaries
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={preferences.quietHours} onChange={(e) => onChange({ ...preferences, quietHours: e.target.checked })} />
          Quiet hours (10 PM–7 AM Central)
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={preferences.reducedMotion} onChange={(e) => onChange({ ...preferences, reducedMotion: e.target.checked })} />
          Reduce motion
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          Information density
          <select className="rounded border border-border bg-background p-2" value={preferences.density} onChange={(e) => {
            const density = e.target.value;
            if (density === "minimal" || density === "balanced" || density === "expert") onChange({ ...preferences, density });
          }}>
            <option value="minimal">Minimal</option><option value="balanced">Balanced</option><option value="expert">Expert</option>
          </select>
        </label>
      </div>
      <p className="my-2 text-xs text-muted-foreground">Quiet hours mute automatic browser sounds and notifications, not manually requested speech or server-side Telegram alerts.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!speechSupported || !preferences.spoken} className="min-h-11 rounded border border-border px-3 text-sm disabled:opacity-50" onClick={read}>Read current research summary</button>
        <button type="button" disabled={!speechSupported} className="min-h-11 rounded border border-border px-3 text-sm disabled:opacity-50" onClick={stop}>Stop speech</button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <button type="button" className="min-h-11 rounded border border-border px-3 text-sm" onClick={() => { void playResearchChime().then(ok => setAudioStatus(ok ? "Neutral research cue played." : "Audio unavailable or blocked by browser.")); }}>Preview research audio</button>
        <span className="text-xs text-muted-foreground" role="status">{audioStatus}</span>
      </div>
      <p role="status" className="mt-1 text-xs text-muted-foreground">{!speechSupported ? "Speech is unavailable on this browser." : speechStatus}</p>
    </details>
  );
}
