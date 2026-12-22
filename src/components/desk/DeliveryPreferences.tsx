export function DeliveryPreferences({ alerts, permission, onToggle }: {
  alerts: boolean;
  permission: NotificationPermission | "unsupported";
  onToggle: () => void;
}) {
  const blocked = permission === "denied" || permission === "unsupported";
  return <section className="desk-card space-y-2 text-sm" aria-label="Delivery preferences">
    <h3 className="desk-label">Delivery preferences</h3>
    <p id="horizon-browser-alerts-status">{permission === "granted" ? "Notification permission granted." : permission === "denied" ? "Notifications are blocked in browser or device settings." : permission === "unsupported" ? "Notifications are not supported in this browser or app." : "Notification permission has not been granted."} Keep Horizon open to receive browser alerts. Background Web Push delivery is not configured by this preference.</p>
    <details className="rounded border border-border p-2 text-muted-foreground">
      <summary className="min-h-11 cursor-pointer py-2 font-medium text-foreground">Install Horizon on iPhone or iPad</summary>
      <p className="mt-1">In Safari, open Horizon, tap Share, then Add to Home Screen (look under Edit Actions if missing). Choose Open as Web App if offered, tap Add, then launch Horizon from its icon. iOS and iPadOS 16.4 or later support notification permission for installed web apps. Installation alone does not enable alerts or background delivery.</p>
      <a className="inline-flex min-h-11 items-center underline" href="https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27" target="_blank" rel="noopener noreferrer">Apple installation guide</a>
    </details>
    <button type="button" className="min-h-11 rounded border border-border px-3 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-ring" disabled={!alerts && blocked} aria-disabled={!alerts && blocked} aria-describedby="horizon-browser-alerts-status" onClick={onToggle}>{alerts ? (blocked ? "Turn off saved alert preference" : "Disable browser alerts") : blocked ? "Browser alerts unavailable" : "Enable browser alerts"}</button>
    <div className="space-y-2 border-t border-border pt-2">
      <p><strong>Telegram status:</strong> Delivery status unavailable.</p>
      <p className="text-muted-foreground">Telegram is separate. Opening the bot does not enable automatic delivery.</p>
      <a className="inline-flex min-h-11 items-center rounded border border-border px-3 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring" href="https://t.me/kalshisignalllbot" target="_blank" rel="noopener noreferrer">Open Telegram bot</a>
    </div>
  </section>;
}
