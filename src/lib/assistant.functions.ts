import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const Msg = z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(4000) });

export const askDeskAssistant = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ messages: z.array(Msg).min(1).max(50) }).parse(d))
  .handler(async ({ data }) => {
    const { askAssistant, MAX_MESSAGES } = await import("./assistant/groq.server");
    return askAssistant(data.messages.slice(-MAX_MESSAGES));
  });
