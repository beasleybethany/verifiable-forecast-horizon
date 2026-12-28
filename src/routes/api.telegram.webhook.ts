import { createFileRoute } from "@tanstack/react-router";
export const Route=createFileRoute("/api/telegram/webhook")({
  server:{handlers:{POST:async({request})=>{
    const {telegramWebhookResponse}=await import("@/lib/alerts/telegram-commands-api.server");
    return telegramWebhookResponse(request);
  }}},
});
