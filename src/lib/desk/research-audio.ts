/** A neutral, short, low-volume cue. The same sound is used for either side.
 * No audio is started until the caller explicitly requests it or enables alerts.
 */
export async function playResearchChime(): Promise<boolean> {
  if (typeof AudioContext === "undefined") return false;
  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    if (context.state !== "running") {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          context.resume(),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Audio blocked")), 700); }),
        ]);
      } finally { if (timer !== undefined) clearTimeout(timer); }
    }
    if (context.state !== "running") { await context.close(); return false; }
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime;
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(523.25, start);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.035, start + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
    oscillator.connect(gain).connect(context.destination);
    oscillator.onended = () => { void context?.close().catch(() => undefined); };
    oscillator.start(start);
    oscillator.stop(start + 0.44);
    return true;
  } catch {
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
    return false;
  }
}
