import { createFileRoute } from "@tanstack/react-router";
import { trackWorkerDrain } from "@/lib/desk/server/worker-drain";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/worker")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const routeReceivedAt = Date.now();
        const receivedMono = performance.now();
        const unauthorized = await authenticateCronRequest(request);
        if (unauthorized) return unauthorized;
        const authenticatedMono = performance.now();

        try {
          const { runDeskWorker } = await import("@/lib/desk/worker.server");
          const importedMono = performance.now();
          const params = new URL(request.url).searchParams;
          const mode = params.get("mode");
          const target = params.get("target");
          if (mode !== null && mode !== "spot" && mode !== "paper" && mode !== "precise") {
            return Response.json({ status: "invalid_mode" }, {
              status: 400, headers: { "Cache-Control": "no-store" },
            });
          }
          if ((mode === "precise" && (!target || !/^\d{13}$/.test(target))) ||
              (mode !== "precise" && target !== null)) {
            return Response.json({ status: "invalid_target" }, { status: 400, headers: { "Cache-Control": "no-store" } });
          }
          const work = mode === "precise"
            ? runDeskWorker("scheduled-http-paper", "precise", Number(target))
            : mode === "spot"
            ? runDeskWorker("scheduled-http-spot", "spot")
            : runDeskWorker("scheduled-http-paper", "paper");
          const result = await trackWorkerDrain(request, work);
          if (result.status === "missed" && "preciseTiming" in result && result.preciseTiming) {
            // Authenticated scheduled requests only. The edge relay deliberately
            // strips response bodies, so keep one sanitized event in Render logs.
            const { reason, targetAt, observedAt, ageMs, graceMs } = result.preciseTiming;
            console.warn(JSON.stringify({
              event: "horizon_precise_checkpoint_rejected", phase: "worker_entry",
              reason, targetAt, observedAt, ageMs, graceMs, routeReceivedAt,
              routeAgeMs: targetAt === null ? null : routeReceivedAt - targetAt,
              authenticationMs: Math.max(0, Math.round(authenticatedMono - receivedMono)),
              workerImportMs: Math.max(0, Math.round(importedMono - authenticatedMono)),
            }));
          }
          return Response.json(result, {
            status: result.status === "partial" ? 207 : result.status === "missed" ? 409 : 200,
            headers: { "Cache-Control": "no-store" },
          });
        } catch (error) {
          // Keep database/provider internals out of the public HTTP response.
          console.error("Scheduled research worker failed", error);
          return Response.json({ status: "error", error: "Research worker failed" }, {
            status: 500,
            headers: { "Cache-Control": "no-store" },
          });
        }
      },
    },
  },
});
