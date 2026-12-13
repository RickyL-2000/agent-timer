import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { armProbe, armTimer, MAX_NOTE, MAX_SECONDS } from "./timer.ts";
import { z } from "zod";

const server = new McpServer({ name: "codex-timer", version: "0.1.0-alpha.1" });
const seconds = z.number().int().min(1).max(MAX_SECONDS);
const response = (data: object) => ({
  content: [{ type: "text" as const, text: JSON.stringify({ state: "armed", ...data }) }],
});

if (process.argv[2] === "--probe") {
  server.registerTool("timer_probe", {
    description: "Send a fixed P0-WAKE message to this authorized test thread after a delay.",
    inputSchema: z.strictObject({ seconds }),
  }, async ({ seconds }, extra) => response(await armProbe(extra._meta?.threadId, seconds)));
} else {
  server.registerTool("set_timer", {
    description: "Return to this Codex conversation once after a delay, without creating a Schedule. " +
      "The note appears as a visible user message and may start a billable turn. " +
      "After arming, briefly confirm and end the turn. Do not wait or reschedule on wake.",
    inputSchema: z.strictObject({
      seconds: seconds.describe("Delay in whole seconds from now."),
      note: z.string().trim().min(1).max(MAX_NOTE).describe(
        "A note for your future self. Include the remaining action, baseline if useful, and what to report. " +
        "Use the latest chat context at wake time. Do not include secrets."),
    }),
    annotations: { readOnlyHint: false, idempotentHint: false },
  }, async ({ seconds, note }, extra) => {
    const timer = await armTimer(extra._meta?.threadId, seconds, note);
    return response({ id: timer.id, dueAt: new Date(timer.dueAt).toISOString(), seconds });
  });
}

await server.connect(new StdioServerTransport());
