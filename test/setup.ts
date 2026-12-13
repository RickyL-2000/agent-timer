import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

// Optional integration test. Uses the real CLI and npm, without starting a chat.
test("one-click setup, upgrade, removal and name conflicts", t => {
  const home = mkdtempSync(join(tmpdir(), "timer home "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const codexHome = join(home, ".codex");
  const config = join(codexHome, "config.toml");
  const link = join(home, ".agents/skills/agent-timer");
  const state = join(home, "timer data");
  const env = { ...process.env, HOME: home, CODEX_HOME: codexHome, AGENT_TIMER_HOME: state };
  const run = (cmd: string, ...args: string[]) =>
    execFileSync(cmd, args, { env, encoding: "utf8", stdio: "pipe" });
  const cli = process.env.CODEX_BIN || "codex";
  const setup = () => run("./install.command");
  const remove = () => run("./uninstall.command");
  mkdirSync(codexHome);
  const original = 'model_reasoning_effort = "low"';
  writeFileSync(config, original + "\n");

  setup();
  const first = readlinkSync(link);
  // Reproduce the first public install, then upgrade without leaving a second server.
  writeFileSync(config, readFileSync(config, "utf8").replaceAll("mcp_servers.agent-timer", "mcp_servers.agent_timer"));
  assert.equal(JSON.parse(run(cli, "mcp", "list", "--json"))[0].name, "agent_timer");
  setup();
  assert(!existsSync(first));
  const upgraded = readlinkSync(link);
  setup();
  assert(!existsSync(upgraded));
  assert(existsSync(join(link, "SKILL.md")));
  const servers = JSON.parse(run(cli, "mcp", "list", "--json"));
  assert.deepEqual(servers.map((s: { name: string }) => s.name), ["agent-timer"]);
  const [server] = servers;
  const [entry] = server.transport.args;
  assert(entry.startsWith(home + "/") && existsSync(entry));
  assert.equal(server.transport.env.AGENT_TIMER_HOME, state);

  mkdirSync(state);
  const db = new DatabaseSync(join(state, "timers.sqlite"));
  try {
    db.exec("CREATE TABLE timers (state TEXT, note TEXT)");
    db.exec("INSERT INTO timers VALUES ('armed','pending'), ('queued',NULL)");
    remove();
    remove();
    const rows = db.prepare("SELECT * FROM timers").all();
    assert.deepEqual(rows.map(r => [r.state, r.note]), [["cancelled", null], ["queued", null]]);
  } finally {
    db.close();
  }
  assert(!existsSync(entry));
  assert(!existsSync(link));
  assert.equal(readFileSync(config, "utf8").trim(), original);

  mkdirSync(link);
  assert.throws(setup, /Skill already exists/);
  assert(existsSync(link));
  rmSync(link, { recursive: true });
  run(cli, "mcp", "add", "agent-timer", "--", "other-server");
  const before = readFileSync(config, "utf8");
  assert.throws(setup, /different agent-timer/);
  assert.throws(remove, /different agent-timer/);
  assert.equal(readFileSync(config, "utf8"), before);
});
