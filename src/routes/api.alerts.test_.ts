import { createFileRoute } from "@tanstack/react-router";
export const Route=createFileRoute("/api/alerts/test_")({
  server:{handlers:{POST:async({request})=>{
    const {testAlertResponse}=await import("@/lib/alerts/telegram-api.server");
    return testAlertResponse(request);
  }}},
});
