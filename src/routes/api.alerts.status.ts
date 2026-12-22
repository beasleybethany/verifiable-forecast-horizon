import { createFileRoute } from "@tanstack/react-router";
export const Route=createFileRoute("/api/alerts/status")({
  server:{handlers:{GET:async()=>{
    const {alertStatusResponse}=await import("@/lib/alerts/telegram-api.server");
    return alertStatusResponse();
  }}},
});
