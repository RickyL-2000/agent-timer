import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { cancelTimer, changeTimer, databasePath } from "../store.ts";
import { MAX_SECONDS, type Timer } from "../timer.ts";
import { labelsFor } from "./chats.ts";

const app = new McpServer({ name: "agent-timer-view", title: "Agent Timer", version: "0.2.0" });
const uri = "ui://agent-timer/overview-v3.html";
const mimeType = "text/html;profile=mcp-app";

function snapshot() {
  if (!existsSync(databasePath)) return [];
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 1500");
    return db.prepare(`SELECT id, thread_id AS threadId, note, armed_at AS armedAt, due_at AS dueAt
      FROM timers WHERE state = 'armed' ORDER BY due_at, id`).all() as Timer[];
  } finally {
    db.close();
  }
}

app.registerResource("Agent Timer", uri, { mimeType }, () => ({
  contents: [{
    uri, mimeType, text: readFileSync(new URL("./view.html", import.meta.url), "utf8"),
    _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } },
  }],
}));

const readOnly = {
  inputSchema: z.strictObject({}),
  annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
};
// Cross-chat data belongs to the view only. Never put notes or titles in model-facing content.
async function result(extra: { _meta?: Record<string, unknown> }, refreshNames = false) {
  const timers = snapshot();
  const labels = await labelsFor(timers.map(t => t.threadId), refreshNames);
  return { content: [], _meta: {
    timers: timers.map(t => ({ ...t, ...labels.get(t.threadId) })),
    currentThread: extra._meta?.threadId,
  } };
}
app.registerTool("show_timers", {
  ...readOnly, title: "Agent Timer", description: "Open the local timer overview.",
  _meta: {
    ui: { resourceUri: uri, visibility: ["app"] },
    "openai/ui": { entrypoints: [{ type: "global" }, { type: "thread" }] },
  },
}, (_, extra) => result(extra, true));
app.registerTool("open_timer_file", {
  ...readOnly, title: "Agent Timer", description: "Show the live local timer list.",
  inputSchema: z.object({ file: z.object({ name: z.string(), resourceUri: z.string() }) }),
  _meta: {
    ui: { resourceUri: uri, visibility: ["app"] },
    "openai/ui": { entrypoints: [{ type: "file", extensions: [".agenttimer"] }] },
  },
}, (_, extra) => result(extra, true));
app.registerTool("timer_snapshot", {
  ...readOnly, title: "Refresh timers", description: "Refresh the timer overview.",
  inputSchema: z.strictObject({ refreshNames: z.boolean().optional() }),
  _meta: { ui: { visibility: ["app"] } },
}, ({ refreshNames }, extra) => result(extra, refreshNames));

// The panel submits the deadline the user saw, so a stale edit fails atomically.
app.registerTool("edit_visible_timer", {
  title: "Adjust timer", description: "Postpone a displayed timer by five minutes or cancel it.",
  inputSchema: z.strictObject({
    action: z.enum(["postpone", "cancel"]), id: z.uuid(), threadId: z.uuid(),
    dueAt: z.number().int().positive(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  _meta: { ui: { visibility: ["app"] } },
}, ({ action, id, threadId, dueAt }, extra) => {
  if (action === "cancel") {
    cancelTimer(threadId, id, dueAt);
  } else {
    const next = dueAt + 300_000;
    const now = Date.now();
    if (dueAt <= now || next > now + MAX_SECONDS * 1000) throw Error("Cannot postpone this timer.");
    changeTimer(threadId, id, next, undefined, dueAt);
  }
  return result(extra);
});

await app.connect(new StdioServerTransport());
