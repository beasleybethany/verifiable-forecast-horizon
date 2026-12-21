// Only the verified build target is shown, never deployment credentials or env values.
declare const __HORIZON_VERCEL_PREVIEW__: boolean | undefined;

export function PreviewNotice() {
  if (typeof __HORIZON_VERCEL_PREVIEW__ === "undefined" || !__HORIZON_VERCEL_PREVIEW__) return null;
  return <section className="desk-card text-sm" aria-label="Preview deployment">
    <p><strong>Preview copy.</strong> Production credentials and saved results may not be available here. Missing information on this copy doesn’t mean the live site is down.</p>
    <a className="inline-flex min-h-11 items-center underline" href="https://verifiable-forecast-horizon-five.vercel.app/">Open live Horizon</a>
  </section>;
}
