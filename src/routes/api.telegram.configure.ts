import { createFileRoute } from "@tanstack/react-router";
export const Route=createFileRoute("/api/telegram/configure")({
  server:{handlers:{POST:async({request})=>{
    const {configureTelegramWebhook}=await import("@/lib/alerts/telegram-commands-api.server");
    return configureTelegramWebhook(request);
  }}},
});
