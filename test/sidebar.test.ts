import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

async function fixture(t: TestContext, entry: string) {
  const dir = mkdtempSync(join(tmpdir(), "timer view (test)-"));
  const bin = join(dir, "mock-codex");
  const client = new Client({ name: "timer-view-test", version: "1" });
  t.after(async () => {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [join(import.meta.dirname, entry)],
    env: { AGENT_TIMER_HOME: dir, CODEX_BIN: bin },
  }));
  return { dir, bin, client };
}

test("the panel reads all pending timers, keeps data out of chat and rejects stale edits", async t => {
  const { dir, client } = await fixture(t, "../src/sidebar/server.ts");
  const original = process.env.AGENT_TIMER_HOME;
  process.env.AGENT_TIMER_HOME = dir;
  t.after(() => {
    if (original === undefined) delete process.env.AGENT_TIMER_HOME;
    else process.env.AGENT_TIMER_HOME = original;
  });
  const { databasePath, save, changeTimer, pendingTimers } = await import("../src/store.ts");
  const { tools } = await client.listTools();
  const uri = "ui://agent-timer/overview-v2.html";
  const meta = (name: string) => tools.find(tool => tool.name === name)?._meta;
  for (const tool of tools) {
    const entry = tool.name === "show_timers" || tool.name === "open_timer_file";
    assert.deepEqual(tool._meta?.ui, entry ? { visibility: ["app"], resourceUri: uri } : { visibility: ["app"] });
    assert.equal(tool.annotations?.readOnlyHint, tool.name !== "edit_visible_timer");
  }
  assert.deepEqual(meta("show_timers")?.["openai/ui"], { entrypoints: [{ type: "global" }, { type: "thread" }] });
  assert.deepEqual(meta("open_timer_file")?.["openai/ui"], { entrypoints: [{ type: "file", extensions: [".agenttimer"] }] });
  const { contents } = await client.readResource({ uri });
  assert.equal(contents[0].mimeType, "text/html;profile=mcp-app");
  assert.ok("text" in contents[0]);
  assert.doesNotMatch(contents[0].text, /ui\/(message|update-model-context)/);

  const threadId = randomUUID();
  async function panel(name: string, args = {}) {
    const result = await client.callTool({ name, arguments: args, _meta: { threadId } });
    if (result.isError) throw Error(JSON.stringify(result.content));
    assert.deepEqual(result.content, []);
    assert.equal(result.structuredContent, undefined);
    assert.ok(result._meta);
    assert.equal(result._meta.currentThread, threadId);
    return result._meta.timers;
  }
  assert.deepEqual(await panel("show_timers"), []);
  assert.equal(existsSync(databasePath), false);

  const now = Date.now();
  const a = { id: randomUUID(), threadId, armedAt: now, dueAt: now + 60000, note: "this chat" };
  const b = { ...a, id: randomUUID(), threadId: randomUUID(), dueAt: now + 30000, note: "another chat" };
  save(a);
  save(b);
  const before = readFileSync(databasePath);
  const file = { name: "Timers.agenttimer", resourceUri: "opaque://sample" };
  assert.deepEqual(await panel("open_timer_file", { file }), [b, a]);
  assert.deepEqual(await panel("timer_snapshot"), [b, a]);
  assert.deepEqual(readFileSync(databasePath), before);
  const edit = (action: string, { id, threadId, dueAt }: typeof a) =>
    panel("edit_visible_timer", { action, id, threadId, dueAt });
  await assert.rejects(edit("cancel", { ...b, threadId }));
  const postponed = { ...b, dueAt: b.dueAt + 300000 };
  assert.deepEqual(await edit("postpone", b), [a, postponed]);
  await assert.rejects(edit("postpone", b));
  await assert.rejects(edit("cancel", b));
  changeTimer(threadId, a.id, now + 120000);
  await assert.rejects(edit("cancel", a));
  await edit("cancel", postponed);
  assert.deepEqual(pendingTimers(b.threadId), []);
  assert.equal(pendingTimers(threadId)[0].dueAt, now + 120000);
});

test("timer receipts link to the installed viewer and keep the current chat's scope", async t => {
  const { dir, bin, client } = await fixture(t, "../src/mcp.ts");
  const threadId = randomUUID();
  const send = async (name: string, args = {}, target = threadId) => {
    const result = await client.callTool({ name, arguments: args, _meta: { threadId: target } });
    assert.ok(!result.isError);
    assert.ok(Array.isArray(result.content));
    return JSON.parse(result.content[0].text);
  };
  const plugin = (enabled: boolean) => writeFileSync(bin, `#!/bin/sh
[ "$*" = "plugin list --marketplace timer-local --json" ] || exit 1
echo '{"installed":[{"pluginId":"agent-timer-view@timer-local","enabled":${enabled}}]}'
`, { mode: 0o700 });
  plugin(true);
  assert.deepEqual(await send("list_timers"), { timers: [] });
  const path = join(dir, "Timers.agenttimer");
  writeFileSync(path, "Agent Timer");
  const armed = await send("set_timer", { seconds: 60, note: "Check this build." });
  assert.equal(armed.state, "armed");
  assert.match(armed.panelLink, /^\[查看计时器\]\(\/[^ ()]+\.agenttimer\)$/);
  assert.equal(decodeURIComponent(armed.panelLink.split("(")[1].slice(0,-1)), path);
  const { id, panelLink } = armed;
  assert.deepEqual(await send("list_timers", {}, randomUUID()), { timers: [], panelLink });
  assert.equal((await send("update_timer", { id, seconds: 90 })).panelLink, panelLink);
  assert.deepEqual(await send("cancel_timer", { id }), { state: "cancelled", id, panelLink });
  plugin(false);
  assert.deepEqual(await send("list_timers"), { timers: [] });
  rmSync(bin);
  assert.deepEqual(await send("list_timers"), { timers: [] });
});
