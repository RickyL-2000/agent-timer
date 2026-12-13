import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { armProbe, MAX_SECONDS } from "./timer.ts";

const server = new McpServer({ name: "codex-timer-probe", version: "0.0.1" });
server.registerTool("timer_probe", {
  description: "Only for an authorized test chat. Queue one visible P0-WAKE message in this Codex thread after a delay. May start a billable turn.",
  inputSchema: z.strictObject({ seconds: z.number().int().min(1).max(MAX_SECONDS) }),
  annotations: { readOnlyHint: false, idempotentHint: false },
}, async ({ seconds }, extra) => {
  // The target comes from the host's invocation metadata, never from tool arguments.
  const ticket = await armProbe(extra._meta?.threadId, seconds);
  return { content: [{ type: "text", text: JSON.stringify({ state: "armed", ...ticket }) }] };
});

await server.connect(new StdioServerTransport());
