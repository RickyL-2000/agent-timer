import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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
  const shortcut = join(state, "Timers.agenttimer");
  const env = { ...process.env, HOME: home, CODEX_HOME: codexHome, AGENT_TIMER_HOME: state };
  const run = (cmd: string, ...args: string[]) =>
    execFileSync(cmd, args, { env, encoding: "utf8", stdio: "pipe" });
  const cli = process.env.CODEX_BIN || "codex";
  const setup = () => run("./install.command");
  const remove = () => run("./uninstall.command");
  type Server = { name: string; transport: { command: string; args: string[]; env: Record<string, string> } };
  const servers = (): Server[] => JSON.parse(run(cli, "mcp", "list", "--json"));
  const checkSidebar = () => {
    const list = servers();
    assert.deepEqual(list.map(s => s.name).sort(), ["agent-timer", "agent-timer-view"]);
    const main = list.find(s => s.name === "agent-timer")!.transport;
    const view = list.find(s => s.name === "agent-timer-view")!.transport;
    const dir = dirname(dirname(main.args[0]));
    assert.equal(view.command, main.command);
    assert.deepEqual(view.args, [join(dir, "src/sidebar/server.ts")]);
    assert.equal(view.env.AGENT_TIMER_HOME, state);
    assert.equal(view.env.CODEX_BIN, main.env.CODEX_BIN);
    assert.equal(main.env.AGENT_TIMER_HOME, state);
    assert(existsSync(view.args[0]) && existsSync(join(dir, "src/sidebar/view.html")));
    assert.deepEqual(readFileSync(shortcut), readFileSync("src/sidebar/Timers.agenttimer"));
    return main.args[0];
  };
  mkdirSync(codexHome);
  const original = 'model_reasoning_effort = "low"';
  writeFileSync(config, original + "\n");

  setup();
  checkSidebar();
  const first = readlinkSync(link);
  // Reproduce the first public install, then upgrade without leaving a second server.
  writeFileSync(config, readFileSync(config, "utf8").replaceAll("mcp_servers.agent-timer", "mcp_servers.agent_timer"));
  assert(servers().some(s => s.name === "agent_timer"));
  setup();
  assert(!existsSync(first));
  checkSidebar();
  const upgraded = readlinkSync(link);
  setup();
  assert(!existsSync(upgraded));
  assert(existsSync(join(link, "SKILL.md")));
  const entry = checkSidebar();
  assert(entry.startsWith(home + "/") && existsSync(entry));
  // Fail the last registration step. The old plugin, MCP and skill must still work together.
  const failing = join(home, "fail-plugin");
  writeFileSync(failing, `#!/bin/sh
if [ "$1 $2" = "plugin add" ]; then exit 1; fi
exec "$REAL_CODEX" "$@"
`, { mode: 0o700 });
  const workingSkill = readlinkSync(link);
  assert.throws(() => execFileSync("./install.command", [], {
    env: { ...env, CODEX_BIN: failing, REAL_CODEX: cli }, stdio: "pipe",
  }), /plugin add/);
  assert.equal(checkSidebar(), entry);
  assert.equal(readlinkSync(link), workingSkill);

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
  assert(!existsSync(shortcut));
  assert.deepEqual(servers(), []);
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
