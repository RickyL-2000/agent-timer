import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { armProbe, MAX_NOTE, MAX_SECONDS, type Ticket } from "../src/timer.ts";

const threadId = "00000000-0000-4000-8000-000000000001";

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "timer-fixture-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const binary = join(dir, "mock codex");
  const log = join(dir, "calls");
  await writeFile(binary, `#!/usr/bin/env node
const args = process.argv.slice(2);
require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + "\\n");
console.log("Queued message 00000000-0000-4000-8000-000000000002 for thread " + args[2] + ".");
`, { mode: 0o700 });
  return { log, env: { CODEX_BIN: binary, CODEX_HOME: dir, TMPDIR: dir, AGENT_TIMER_HOME: join(dir, "state") } };
}

async function connect(env: Record<string, string>) {
  const client = new Client({ name: "timer-test", version: "1" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ["src/mcp.ts"], env: { ...env, CODEX_THREAD_ID: threadId },
  }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}, thread = threadId) {
  const result = await client.callTool({ name, arguments: args, _meta: { threadId: thread } });
  const [content] = result.content as { text: string }[];
  if (result.isError) throw new Error(content.text);
  return JSON.parse(content.text);
}

function rows(dir: string) {
  const db = new DatabaseSync(join(dir, "timers.sqlite"), { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 2000");
    return db.prepare("SELECT * FROM timers ORDER BY id").all();
  } finally {
    db.close();
  }
}

async function finishedRows(dir: string) {
  for (let i = 0; i < 120; i++) {
    const current = rows(dir);
    if (current.length && current.every(r => r.state !== "armed" && r.state !== "sending")) return current;
    await delay(50);
  }
  assert.fail("Timer workers did not finish");
}

test("timer tools use only host thread metadata, never arguments or environment", async t => {
  const { env } = await fixture(t);
  const client = await connect(env);
  try {
    const name = "set_timer";
    const tools = (await client.listTools()).tools.map(tool => tool.name).sort();
    assert.deepEqual(tools, ["cancel_timer", "list_timers", "set_timer", "update_timer"]);
    assert.deepEqual(await call(client, "list_timers"), { timers: [] });
    const valid = { seconds: 1, note: "check" };
    const id = "00000000-0000-4000-8000-000000000002";
    for (const [tool, args] of Object.entries({
      set_timer: valid, list_timers: {}, cancel_timer: { id }, update_timer: { id, seconds: 1 },
    })) {
      assert.ok((await client.callTool({ name: tool, arguments: args })).isError);
      await assert.rejects(call(client, tool, { ...args, threadId }));
    }
    for (const change of [
      { threadId }, { note: "  " }, { note: "a\0b" }, { note: "a".repeat(MAX_NOTE + 1) },
      { seconds: 1.5 }, { seconds: 0 }, { seconds: MAX_SECONDS + 1 },
    ]) {
      const result = await client.callTool({ name, arguments: { ...valid, ...change }, _meta: { threadId } });
      assert.equal(result.isError, true);
    }
    await assert.rejects(stat(env.AGENT_TIMER_HOME), { code: "ENOENT" });
  } finally {
    await client.close();
  }
});

test("listing and edits are scoped to the current chat and survive reconnects", async t => {
  const { env, log } = await fixture(t);
  const other = "00000000-0000-4000-8000-000000000003";
  const first = await connect(env);
  const a = await call(first, "set_timer", { note: "A", seconds: 60 }).finally(() => first.close());
  const client = await connect(env);
  try {
    assert.deepEqual(await call(client, "list_timers", {}, other), { timers: [] });
    await assert.rejects(call(client, "cancel_timer", { id: a.id }, other), /No pending timer/);
    await assert.rejects(call(client, "update_timer", { id: a.id, note: "bad" }, other), /No pending timer/);
    for (const changes of [{}, { note: " " }, { seconds: 0 }, { seconds: 1.5 }, { note: "bad\0text" }]) {
      await assert.rejects(call(client, "update_timer", { id: a.id, ...changes }));
    }
    const b = await call(client, "set_timer", { note: "B", seconds: 2 });
    const { timers } = await call(client, "list_timers");
    assert.deepEqual(timers.map((r: { id: string }) => r.id), [b.id, a.id]);
    assert.equal(timers[1].note, "A");
    assert.equal(timers[1].dueAt, a.dueAt);
    assert.ok(timers[0].remainingSeconds > 0 && timers[0].remainingSeconds <= 2);
    const renamed = await call(client, "update_timer", { id: a.id, note: "A2" });
    assert.equal(renamed.dueAt, a.dueAt);
    assert.equal(renamed.note, "A2");
    const earlier = await call(client, "update_timer", { id: a.id, seconds: 1 });
    assert.equal(earlier.id, a.id);
    assert.equal(earlier.note, "A2");
    assert.ok(Date.parse(earlier.dueAt) < Date.parse(b.dueAt));
    assert.deepEqual(await call(client, "cancel_timer", { id: b.id }), { state: "cancelled", id: b.id });
    await assert.rejects(call(client, "cancel_timer", { id: b.id }), /No pending timer/);
    await assert.rejects(call(client, "update_timer", { id: b.id, seconds: 5 }), /No pending timer/);
    const pending = await call(client, "list_timers");
    assert.equal(pending.timers.length, 1);
    assert.equal(pending.timers[0].id, a.id);
    const final = await finishedRows(env.AGENT_TIMER_HOME);
    const delivered = final.find(row => row.id === a.id)!;
    assert.equal(delivered.state, "queued");
    assert.ok(Number(delivered.fired_at) >= Date.parse(earlier.dueAt));
    assert.ok(Number(delivered.fired_at) < Date.parse(a.dueAt));
    const cancelled = final.find(row => row.id === b.id)!;
    assert.equal(cancelled.state, "cancelled");
    assert.equal(cancelled.note, null);
    assert.deepEqual(await call(client, "list_timers"), { timers: [] });
    await assert.rejects(call(client, "cancel_timer", { id: a.id }), /cannot be changed or recalled/);
    await assert.rejects(call(client, "update_timer", { id: a.id, note: "late" }), /No pending timer/);
    await delay(Math.max(0, Date.parse(b.dueAt) - Date.now() + 250));
    const calls = (await readFile(log, "utf8")).trim().split("\n");
    assert.equal(calls.length, 1);
    assert.ok(JSON.parse(calls[0])[4].endsWith("\nA2"));
  } finally {
    await client.close();
  }
});

test("a later deadline and replacement note suppress the original delivery after disconnect", async t => {
  const { env, log } = await fixture(t);
  const client = await connect(env);
  const a = await call(client, "set_timer", { note: "old", seconds: 1 });
  const changed = await call(client, "update_timer", { id: a.id, seconds: 3, note: "new" })
    .finally(() => client.close());
  assert.equal(changed.id, a.id);
  assert.ok(Date.parse(changed.dueAt) > Date.parse(a.dueAt));
  await delay(Math.max(0, Date.parse(a.dueAt) - Date.now() + 300));
  await assert.rejects(stat(log), { code: "ENOENT" });
  const [row] = await finishedRows(env.AGENT_TIMER_HOME);
  assert.equal(row.state, "queued");
  assert.ok(Number(row.fired_at) >= Date.parse(changed.dueAt));
  const calls = (await readFile(log, "utf8")).trim().split("\n");
  assert.equal(calls.length, 1);
  assert.ok(JSON.parse(calls[0])[4].endsWith("\nnew"));
});

test("parallel notes survive MCP closure, each reaching only its own thread once as literal text", async t => {
  const { env, log } = await fixture(t);
  // A desktop app can launch Node by absolute path without Node on its PATH.
  const client = await connect({ ...env, PATH: "" });
  const requests = [
    [threadId, "检查从 8200 步开始的增量。\n只汇报进展。"],
    [threadId, "保留引号 ' \"、$(echo TEST)、--thread 和 emoji 🌿"],
    ["00000000-0000-4000-8000-000000000003", "another conversation"],
  ];
  const armed = await Promise.all(requests.map(async ([target, note]) => {
    const result = await client.callTool({
      name: "set_timer", arguments: { note, seconds: 2 }, _meta: { threadId: target },
    });
    assert.ok(!result.isError);
    const [content] = result.content as { text: string }[];
    const ticket = JSON.parse(content.text);
    assert.equal(ticket.state, "armed");
    return { ...ticket, target, note };
  })).finally(() => client.close());
  assert.equal(new Set(armed.map(a => a.id)).size, requests.length);
  const initial = rows(env.AGENT_TIMER_HOME);
  assert.equal(initial.length, requests.length);
  for (const { id, dueAt, target, note } of armed) {
    const row = initial.find(r => r.id === id)!;
    assert.equal(row.thread_id, target);
    assert.equal(row.note, note);
    assert.equal(row.state, "armed");
    assert.equal(row.due_at, Date.parse(dueAt));
  }
  const final = await finishedRows(env.AGENT_TIMER_HOME);
  assert.equal(final.length, armed.length);
  for (const row of final) {
    assert.equal(row.state, "queued");
    assert.ok(Number(row.fired_at) >= Number(row.due_at));
    assert.equal(row.note, null);
  }
  const calls: string[][] = (await readFile(log, "utf8")).trim().split("\n").map(line => JSON.parse(line));
  assert.equal(calls.length, armed.length);
  for (const { id, target, note } of armed) {
    assert.deepEqual(calls.find(call => call[4].includes(id)),
      ["queue", "--thread", target, "--message", "[agent-timer · 一次性便签到期 · " + id + "]\n" + note]);
  }
});

test("the timer reports missing CLI separately from arming and clears the stored note", async t => {
  const { env } = await fixture(t);
  const client = await connect({ ...env, CODEX_BIN: env.CODEX_BIN + ".missing" });
  const response = await client.callTool({
    name: "set_timer", arguments: { note: "check once", seconds: 1 }, _meta: { threadId },
  }).finally(() => client.close());
  assert.ok(!response.isError);
  const [row] = await finishedRows(env.AGENT_TIMER_HOME);
  assert.equal(row.state, "failed");
  assert.equal(row.reason, "ENOENT");
  assert.equal(row.note, null);
});

async function receipt(ticket: Ticket) {
  for (let i = 0; i < 100; i++) {
    const state = JSON.parse(await readFile(ticket.receipt, "utf8"));
    if (state.state !== "armed") return state;
    await delay(50);
  }
  assert.fail("Worker did not finish");
}

test("refuse missing or non-UUID targets and invalid delays", async () => {
  for (const value of [undefined, "", "latest", threadId + " --resume"]) {
    await assert.rejects(armProbe(value, 1), /UUID/);
  }
  for (const value of [-1, 0, NaN, 1.1, MAX_SECONDS + 1]) {
    await assert.rejects(armProbe(threadId, value), /Delay/);
  }
});

test("MCP reads only host metadata and the worker survives stdio closure", async t => {
  const { env, log } = await fixture(t);
  const client = new Client({ name: "offline-test", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath, args: ["src/mcp.ts", "--probe"], env: { ...env, CODEX_THREAD_ID: threadId },
  });
  await client.connect(transport);
  let ticket: Ticket;
  try {
    const name = "timer_probe";
    assert.deepEqual((await client.listTools({})).tools.map(tool => tool.name), [name]);
    const missing = await client.callTool({ name, arguments: { seconds: 1 } });
    assert.equal(missing.isError, true);
    const invalid = await client.callTool({
      name, _meta: { threadId }, arguments: { seconds: 1, threadId: "different", prompt: "bad" },
    });
    assert.equal(invalid.isError, true);
    const result = await client.callTool({ name, _meta: { threadId }, arguments: { seconds: 1 } });
    assert.ok(!result.isError);
    const [content] = result.content as { type: string; text: string }[];
    ticket = JSON.parse(content.text);
    assert.equal(ticket.threadId, threadId);
    assert.match(ticket.tag, /^p0-[a-f0-9]{16}$/);
  } finally {
    await client.close();
  }
  assert.ok(Date.now() < ticket.dueAt, "timer should outlive the MCP session");
  const status = await receipt(ticket);
  assert.equal(status.state, "queued");
  assert.ok(status.firedAt >= ticket.dueAt);
  await delay(150);
  assert.deepEqual((await readFile(log, "utf8")).trim().split("\n").map(line => JSON.parse(line)),
    [["queue", "--thread", threadId, "--message", "P0-WAKE " + ticket.tag]]);
});

test("CLI launcher exits before delivery and reports missing executable", async t => {
  const { env } = await fixture(t);
  const { stdout } = await promisify(execFile)(process.execPath, ["src/probe.ts", threadId, "1"],
    { env: { ...process.env, ...env, CODEX_BIN: env.CODEX_BIN + ".missing" }, timeout: 5000 });
  const ticket = JSON.parse(stdout);
  assert.ok(Date.now() < ticket.dueAt);
  const status = await receipt(ticket);
  assert.equal(status.state, "failed");
  assert.equal(status.reason, "ENOENT");
});

test("exit code zero with an unrelated CLI receipt stays unconfirmed and is never retried", async t => {
  const { env, log } = await fixture(t);
  await writeFile(env.CODEX_BIN, `#!/usr/bin/env node
require("node:fs").appendFileSync(${JSON.stringify(log)}, "called\\n");
console.log("Queued message 00000000-0000-4000-8000-000000000002 for thread 11111111-0000-4000-8000-000000000001.");
`);
  const { stdout } = await promisify(execFile)(process.execPath, ["src/probe.ts", threadId, "1"],
    { env: { ...process.env, ...env }, timeout: 5000 });
  const status = await receipt(JSON.parse(stdout));
  assert.equal(status.state, "unknown");
  assert.equal(await readFile(log, "utf8"), "called\n");
});
