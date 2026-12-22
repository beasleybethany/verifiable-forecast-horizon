export function DeliveryPreferences({ alerts, permission, onToggle }: {
  alerts: boolean;
  permission: NotificationPermission | "unsupported";
  onToggle: () => void;
}) {
  const blocked = permission === "denied" || permission === "unsupported";
  return <section className="desk-card space-y-2 text-sm" aria-label="Delivery preferences">
    <h3 className="desk-label">Delivery preferences</h3>
    <p id="horizon-browser-alerts-status">{permission === "granted" ? "This browser allows Horizon alerts." : permission === "denied" ? "Notifications are blocked in browser settings." : permission === "unsupported" ? "Notifications are not supported in this browser. On iPhone, a Home Screen installation may support them." : "This browser hasn’t granted notification permission."} Keep Horizon open to receive browser alerts.</p>
    <button type="button" className="min-h-11 rounded border border-border px-3 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-ring" disabled={!alerts && blocked} aria-disabled={!alerts && blocked} aria-describedby="horizon-browser-alerts-status" onClick={onToggle}>{alerts ? (blocked ? "Turn off saved alert preference" : "Disable browser alerts") : "Enable browser alerts"}</button>
    <div className="space-y-2 border-t border-border pt-2">
      <p><strong>Telegram status:</strong> Delivery status unavailable.</p>
      <p className="text-muted-foreground">Telegram is separate. Opening the bot does not enable automatic delivery.</p>
      <a className="inline-flex min-h-11 items-center rounded border border-border px-3 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring" href="https://t.me/kalshisignalllbot" target="_blank" rel="noopener noreferrer">Open Telegram bot</a>
    </div>
  </section>;
}
