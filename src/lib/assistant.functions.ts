import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const Msg = z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(2000) });

export const askDeskAssistant = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ messages: z.array(Msg).min(1).max(50) }).refine((x) => x.messages[x.messages.length - 1]?.role === "user", "last message must be from the user").parse(d))
  .handler(async ({ data }) => {
    const { getRequestIP } = await import("@tanstack/react-start/server");
    const { allowRequest } = await import("./assistant/ratelimit.server");
    if (!allowRequest(getRequestIP({ xForwardedFor: true }) ?? "unknown")) {
      return { reply: null, error: "Too many questions — wait a minute and try again.", provider: null };
    }
    const { askAssistant, MAX_MESSAGES } = await import("./assistant/llm.server");
    return askAssistant(data.messages.slice(-MAX_MESSAGES));
  });
