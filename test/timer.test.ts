import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { armProbe, MAX_SECONDS, type Ticket } from "../src/timer.ts";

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
  return { log, env: { CODEX_BIN: binary, CODEX_HOME: dir, TMPDIR: dir } };
}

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
    command: process.execPath, args: ["src/mcp.ts"], env: { ...env, CODEX_THREAD_ID: threadId },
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
