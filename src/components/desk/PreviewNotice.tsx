import { useEffect, useState } from "react";

// A build flag alone is not reliable on every Vercel build. Recognize only
// Horizon's known deployment host pattern in the browser after hydration.
declare const __HORIZON_VERCEL_PREVIEW__: boolean | undefined;
const production = "https://verifiable-forecast-horizon-five.vercel.app/";
const generatedHost = /^verifiable-forecast-horizon-[a-z0-9-]+-bethanybeasley2021-6082\.vercel\.app$/i;

export function PreviewNotice() {
  const previewBuild = typeof __HORIZON_VERCEL_PREVIEW__ !== "undefined" && __HORIZON_VERCEL_PREVIEW__;
  const [deploymentLink, setDeploymentLink] = useState(false);
  useEffect(() => { setDeploymentLink(generatedHost.test(window.location.hostname)); }, []);
  if (!previewBuild && !deploymentLink) return null;
  return <section className="desk-card text-sm" aria-label="Deployment notice">
    <p><strong>{previewBuild ? "Preview copy." : "You opened a deployment link."}</strong> This link may not use production credentials or saved results. Use the live site to check your data.</p>
    <a className="inline-flex min-h-11 items-center underline" href={production}>Open live Horizon</a>
  </section>;
}
