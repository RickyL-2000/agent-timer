import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { armProbe, armTimer, MAX_NOTE, MAX_SECONDS, requireThread } from "./timer.ts";
import { cancelTimer, changeTimer, pendingTimers, type Pending } from "./store.ts";
import { z } from "zod";

process.umask(0o077);
const server = new McpServer({ name: "codex-timer", version: "0.1.0-alpha.2" });
const seconds = z.number().int().min(1).max(MAX_SECONDS).describe("Delay in whole seconds from now.");
const note = z.string().trim().min(1).max(MAX_NOTE).regex(/^[^\0]+$/);
const id = z.string().uuid().toLowerCase().describe("Exact timer ID from set_timer or list_timers.");
const response = (data: object) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data) }],
});

function summary(timer: Pending) {
  return {
    id: timer.id, note: timer.note, dueAt: new Date(timer.dueAt).toISOString(),
    remainingSeconds: Math.max(0, Math.ceil((timer.dueAt - Date.now()) / 1000)),
  };
}

if (process.argv[2] === "--probe") {
  server.registerTool("timer_probe", {
    description: "Send a fixed P0-WAKE message to this authorized test thread after a delay.",
    inputSchema: z.strictObject({ seconds }),
  }, async ({ seconds }, extra) => response({ state: "armed", ...await armProbe(extra._meta?.threadId, seconds) }));
} else {
  server.registerTool("set_timer", {
    description: "Return to this Codex conversation once after a delay, without creating a Schedule. " +
      "The note appears as a visible user message and may start a billable turn. " +
      "After arming, briefly confirm and end the turn. Do not wait or reschedule on wake.",
    inputSchema: z.strictObject({
      seconds,
      note: note.describe(
        "A note for your future self. Include the remaining action, baseline if useful, and what to report. " +
        "Use the latest chat context at wake time. Do not include secrets."),
    }),
    annotations: { readOnlyHint: false, idempotentHint: false },
  }, async ({ seconds, note }, extra) => {
    const timer = await armTimer(extra._meta?.threadId, seconds, note);
    return response({ state: "armed", id: timer.id, dueAt: new Date(timer.dueAt).toISOString(), seconds });
  });

  server.registerTool("list_timers", {
    description: "List pending timers in this conversation, soonest first.",
    inputSchema: z.strictObject({}),
    annotations: { readOnlyHint: true },
  }, async (_, extra) => {
    const timers = pendingTimers(requireThread(extra._meta?.threadId));
    return response({ timers: timers.map(summary) });
  });

  server.registerTool("update_timer", {
    description: "Change a pending timer in place. Supply seconds from now, a new note, or both. " +
      "Omitted fields stay unchanged. Ask if the target is ambiguous.",
    inputSchema: z.strictObject({ id, seconds: seconds.optional(), note: note.optional() }),
  }, async ({ id, seconds, note }, extra) => {
    const threadId = requireThread(extra._meta?.threadId);
    if (seconds === undefined && note === undefined) throw Error("Provide seconds, note, or both.");
    const dueAt = seconds === undefined ? undefined : Date.now() + seconds * 1000;
    return response({ state: "armed", ...summary(changeTimer(threadId, id, dueAt, note)) });
  });

  server.registerTool("cancel_timer", {
    description: "Cancel a pending timer in this conversation. Ask if the target is ambiguous. " +
      "A message already sending or queued cannot be recalled.",
    inputSchema: z.strictObject({ id }),
  }, async ({ id }, extra) => {
    cancelTimer(requireThread(extra._meta?.threadId), id);
    return response({ state: "cancelled", id });
  });
}

await server.connect(new StdioServerTransport());
