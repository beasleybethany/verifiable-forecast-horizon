import { pageErrorEvidence, safeEventLocation } from "./browser_evidence.mjs";

// Passive, independent DOM observation. Does not prevent default reporting,
// interfere with promises, abort requests, or modify app code.
export async function installDomObserver(page, report) {
  await page.exposeBinding("__horizonAuditDomEvidence", ({ frame }, event) =>
    report(frame.url(), event),
  );
  await page.addInitScript(() => {
    const emit = (payload) => {
      if (typeof window.__horizonAuditDomEvidence === "function")
        void window.__horizonAuditDomEvidence(payload).catch(() => {});
    };
    const errorFields = (value) => ({
      name: typeof value?.name === "string" ? value.name : "",
      message:
        typeof value?.message === "string" ? value.message : typeof value === "string" ? value : "",
      stack: typeof value?.stack === "string" ? value.stack : "",
    });
    // Do not capture non-bubbling stylesheet/image resource load events as JS exceptions.
    window.addEventListener("error", (event) => {
      if (!(event instanceof ErrorEvent)) return;
      emit({
        type: "DOM_ERROR",
        error: errorFields(event.error ?? { message: event.message }),
        documentUrl: location.href,
      });
    });
    window.addEventListener("unhandledrejection", (event) => {
      emit({
        type: "DOM_UNHANDLED_REJECTION",
        error: errorFields(event.reason),
        documentUrl: location.href,
      });
    });
    for (const type of ["pagehide", "pageshow"])
      window.addEventListener(type, (event) => {
        emit({
          type: type.toUpperCase(),
          persisted: event.persisted === true,
          documentUrl: location.href,
        });
      });
  });
}
export function formatDomObservation(event, { origin, phase, elapsedMs, frameUrl }) {
  const type = ["DOM_ERROR", "DOM_UNHANDLED_REJECTION", "PAGEHIDE", "PAGESHOW"].includes(
    event?.type,
  )
    ? event.type
    : "UNKNOWN";
  const shared = {
    type,
    phase,
    elapsedMs,
    frame: safeEventLocation(frameUrl, origin),
    document: safeEventLocation(event?.documentUrl, origin),
  };
  if (type === "DOM_ERROR" || type === "DOM_UNHANDLED_REJECTION")
    return {
      ...shared,
      error: pageErrorEvidence(event?.error, { origin, phase, elapsedMs }),
      actionable: true,
    };
  return { ...shared, persisted: event?.persisted === true };
}
