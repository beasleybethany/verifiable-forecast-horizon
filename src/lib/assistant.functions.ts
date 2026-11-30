import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const Msg = z.object({ role: z.literal("user"), content: z.string().min(1).max(2000) });

export const askDeskAssistant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ messages: z.array(Msg).min(1).max(50) }).refine((x) => x.messages[x.messages.length - 1]?.role === "user", "last message must be from the user").parse(d))
  .handler(async ({ data, context }) => {
    // Anonymous Supabase sign-ins are not eligible for paid AI usage.
    if (context.claims.is_anonymous === true || context.claims.role !== "authenticated") {
      return { reply: null, error: "Sign in with an authorized account to use the assistant.", provider: null };
    }
    const { reserveAssistantQuota } = await import("./assistant/quota.server");
    const quota = await reserveAssistantQuota(context.userId);
    if (quota !== "allowed") {
      return { reply: null, error: quota === "limited" ? "Assistant usage limit reached. Try again later." : "Assistant temporarily unavailable.", provider: null };
    }
    const { askAssistant, MAX_MESSAGES } = await import("./assistant/llm.server");
    return askAssistant(data.messages.slice(-MAX_MESSAGES));
  });
