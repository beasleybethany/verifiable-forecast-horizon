import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        const { databaseHealthResponse } = await import("@/lib/desk/server/health.server");
        return databaseHealthResponse();
      },
    },
  },
});
