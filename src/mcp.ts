import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import { armProbe, armTimer, MAX_NOTE, MAX_SECONDS, requireThread } from "./timer.ts";
import { cancelTimer, changeTimer, databasePath, pendingTimers, type Pending } from "./store.ts";
import { z } from "zod";

process.umask(0o077);
const server = new McpServer({ name: "agent-timer", version: "0.2.0-alpha.1" });
const seconds = z.number().int().min(1).max(MAX_SECONDS).describe("Delay in whole seconds from now.");
const note = z.string().trim().min(1).max(MAX_NOTE).regex(/^[^\0]+$/);
const id = z.string().uuid().toLowerCase().describe("Exact timer ID from set_timer or list_timers.");
const response = (data: object) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data) }],
});

// The optional viewer provides one local shortcut, shared by all conversations.
const shortcut = resolve(dirname(databasePath), "Timers.agenttimer");
const linkHint = " If panelLink is returned, include it once. Match the label to the reply language (View timers in English) and keep the path unchanged.";

async function timerResponse(data: object) {
  if (existsSync(shortcut)) {
    try {
      const { stdout } = await promisify(execFile)(process.env.CODEX_BIN || "codex",
        ["plugin", "list", "--marketplace", "timer-local", "--json"], { timeout: 1500 });
      const enabled = JSON.parse(stdout).installed.some((p: { pluginId: string, enabled: boolean }) =>
        p.pluginId === "agent-timer-view@timer-local" && p.enabled);
      if (enabled) {
        const path = shortcut.split("/").map(encodeURIComponent).join("/").replaceAll("(", "%28").replaceAll(")", "%29");
        return response({ ...data, panelLink: "[查看计时器](" + path + ")" });
      }
    } catch {
      // Viewer discovery must never make a completed timer operation appear to fail.
    }
  }
  return response(data);
}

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
    description: "For reminders or 'when this job finishes, do X', return to this chat once without a Schedule. " +
      "Confirm and end the turn so the user can keep chatting. The visible note may start a billable turn. " +
      "Keep fixed checks one-off. For a requested goal, estimate from progress and verify on wake. " +
      "Set one next check only if still progressing. Stop on failure, stalls or unverifiable status." + linkHint,
    inputSchema: z.strictObject({
      seconds,
      note: note.describe(
        "Start with a short action and target. For a goal, include the success condition, next action and latest progress. " +
        "Use the latest chat context at wake time. Do not include secrets."),
    }),
    annotations: { readOnlyHint: false, idempotentHint: false },
  }, async ({ seconds, note }, extra) => {
    const timer = await armTimer(extra._meta?.threadId, seconds, note);
    return timerResponse({ state: "armed", id: timer.id, dueAt: new Date(timer.dueAt).toISOString(), seconds });
  });

  server.registerTool("list_timers", {
    description: "List pending timers in this conversation, soonest first." + linkHint,
    inputSchema: z.strictObject({}),
    annotations: { readOnlyHint: true },
  }, async (_, extra) => {
    const timers = pendingTimers(requireThread(extra._meta?.threadId));
    return timerResponse({ timers: timers.map(summary) });
  });

  server.registerTool("update_timer", {
    description: "Change a pending timer in place. Supply seconds from now, a new note, or both. " +
      "When new evidence materially changes your estimate, move the pending check in place. " +
      "Keep user-set times unless asked. Omitted fields stay unchanged. Ask if the target is ambiguous." + linkHint,
    inputSchema: z.strictObject({ id, seconds: seconds.optional(), note: note.optional() }),
  }, async ({ id, seconds, note }, extra) => {
    const threadId = requireThread(extra._meta?.threadId);
    if (seconds === undefined && note === undefined) throw Error("Provide seconds, note, or both.");
    const dueAt = seconds === undefined ? undefined : Date.now() + seconds * 1000;
    return timerResponse({ state: "armed", ...summary(changeTimer(threadId, id, dueAt, note)) });
  });

  server.registerTool("cancel_timer", {
    description: "Cancel a pending timer in this conversation. Ask if the target is ambiguous. " +
      "A message already sending or queued cannot be recalled." + linkHint,
    inputSchema: z.strictObject({ id }),
  }, async ({ id }, extra) => {
    cancelTimer(requireThread(extra._meta?.threadId), id);
    return timerResponse({ state: "cancelled", id });
  });
}

await server.connect(new StdioServerTransport());
