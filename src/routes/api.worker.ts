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
          const mode = new URL(request.url).searchParams.get("mode");
          if (mode !== null && mode !== "spot" && mode !== "paper") {
            return Response.json({ status: "invalid_mode" }, {
              status: 400, headers: { "Cache-Control": "no-store" },
            });
          }
          const result = mode === "spot"
            ? await runDeskWorker("scheduled-http-spot", "spot")
            : mode === "paper" ? await runDeskWorker("scheduled-http-paper", "paper") : await runDeskWorker("scheduled-http");
          return Response.json(result, {
            status: result.status === "partial" ? 207 : 200,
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
