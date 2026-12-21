import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/worker")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticateCronRequest(request);
        if (unauthorized) return unauthorized;

        try {
          const { runDeskWorker } = await import("@/lib/desk/worker.server");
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
          const result = mode === "precise"
            ? await runDeskWorker("scheduled-http-paper", "precise", Number(target))
            : mode === "spot"
            ? await runDeskWorker("scheduled-http-spot", "spot")
            : mode === "paper" ? await runDeskWorker("scheduled-http-paper", "paper") : await runDeskWorker("scheduled-http");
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
