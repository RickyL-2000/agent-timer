import { execFileSync } from "node:child_process";
import {
  accessSync, constants, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installSidebar, removeShortcut, uninstallSidebar } from "./sidebar.mjs";

const source = fileURLToPath(new URL("../", import.meta.url));
const base = join(homedir(), ".local/share/agent-timer");
const link = join(homedir(), ".agents/skills/agent-timer");
const skill = "skills/agent-timer";
const entry = "src/mcp.ts";
const server = "agent-timer";
const marker = ".agent-timer-runtime";

function executable(name, fallbacks = []) {
  const paths = process.env.PATH.split(delimiter).map(dir => resolve(dir, name));
  for (const path of [...paths, ...fallbacks]) {
    try {
      accessSync(path, constants.X_OK);
      return path;
    } catch {}
  }
  throw Error("Cannot find " + name + " on PATH.");
}

// Only manage our own runtime. An earlier local build used a Git hash as its folder.
function inspect(mcp) {
  const stat = lstatSync(link, { throwIfNoEntry: false });
  if (stat && !stat.isSymbolicLink()) throw Error("Skill already exists at " + link);
  const target = stat && resolve(dirname(link), readlinkSync(link));
  if (!mcp && !target) return;
  const transport = mcp?.transport;
  const arg = transport?.args?.[0];
  const dir = dirname(dirname(arg || target || ""));
  const managed = dirname(dir) === base && basename(dir).startsWith("runtime-") && existsSync(join(dir, marker));
  const legacy = dirname(dir) === base && /^[a-f0-9]{7,40}$/.test(basename(dir)) && mcp && target &&
    JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name === "agent-timer";
  if ((!managed && !legacy) ||
      (target && target !== join(dir, skill)) ||
      (mcp && (transport.type !== "stdio" || transport.args?.length !== 1 || arg !== join(dir, entry)))) {
    throw Error("Found a different agent-timer MCP or agent-timer skill. Left both unchanged.");
  }
  return { dir, target, managed, mcp };
}

function dataDir(mcp) {
  return mcp?.transport.env?.AGENT_TIMER_HOME || join(homedir(), ".agent-timer");
}

function install(cli, bin, old) {
  cli("queue", "--help");
  const node = executable("node");
  const state = resolve(process.env.AGENT_TIMER_HOME || dataDir(old?.mcp));
  const register = (name, { command, args, env }) => {
    const vars = Object.entries(env || {}).flatMap(([key, value]) => ["--env", key + "=" + value]);
    cli("mcp", "add", name, ...vars, "--", command, ...args);
  };
  let linked = false, registered = false, sidebar = false;
  mkdirSync(base, { recursive: true, mode: 0o700 });
  const next = mkdtempSync(join(base, "runtime-"));
  const tempLink = join(next, ".skill-link");
  try {
    for (const file of ["package.json", "package-lock.json", "LICENSE", "src", skill]) {
      cpSync(join(source, file), join(next, file), { recursive: true });
    }
    execFileSync("npm", ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], {
      cwd: next, stdio: "inherit",
    });
    writeFileSync(join(next, marker), "");
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(join(next, skill), tempLink);
    renameSync(tempLink, link);
    linked = true;
    register(server, { command: node, args: [join(next, entry)], env: { CODEX_BIN: bin, AGENT_TIMER_HOME: state } });
    registered = true;
    if (old?.mcp && old.mcp.name !== server) cli("mcp", "remove", old.mcp.name);
    sidebar = installSidebar(cli, node, next, old, state, bin);
  } catch (error) {
    if (linked) {
      unlinkSync(link);
      if (old?.target) symlinkSync(old.target, link);
    }
    if (registered) {
      if (old?.mcp) register(old.mcp.name, old.mcp.transport);
      if (old?.mcp?.name !== server) cli("mcp", "remove", server);
    }
    rmSync(next, { recursive: true, force: true });
    throw error;
  }
  if (old?.managed) {
    if (dataDir(old.mcp) !== state) removeShortcut(old.dir, dataDir(old.mcp));
    rmSync(old.dir, { recursive: true, force: true });
  }
  console.log("Installed the agent-timer MCP server and skill.");
  if (sidebar) console.log("Open + → Agent Timer in a chat. If the panel is missing or stuck loading, restart Codex.");
}

async function uninstall(cli, old) {
  if (!old) return console.log("agent-timer is already uninstalled.");
  const state = dataDir(old.mcp);
  if (old.managed) uninstallSidebar(cli, old.dir, state);
  if (old.mcp) {
    const path = join(state, "timers.sqlite");
    if (existsSync(path)) {
      const { DatabaseSync } = await import("node:sqlite");
      const db = new DatabaseSync(path);
      try {
        db.exec("PRAGMA busy_timeout = 5000");
        const result = db.prepare("UPDATE timers SET state = 'cancelled', note = NULL WHERE state = 'armed'").run();
        console.log("Pending timers cancelled:", result.changes);
      } finally {
        db.close();
      }
    }
    cli("mcp", "remove", old.mcp.name);
  }
  if (old.target) unlinkSync(link);
  if (old.managed) rmSync(old.dir, { recursive: true, force: true });
  console.log("Uninstalled agent-timer. Local history retained. Restart Codex.");
}

try {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 18)) throw Error("Node.js 22.18+ is required.");
  const bin = process.env.CODEX_BIN ? executable(process.env.CODEX_BIN) : executable("codex", [
    "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex",
    "/Applications/Codex.app/Contents/Resources/codex",
  ]);
  const cli = (...args) => execFileSync(bin, args, { encoding: "utf8" });
  const servers = JSON.parse(cli("mcp", "list", "--json"));
  // The first public installer registered our managed runtime under an underscore name.
  const current = servers.find(s => s.name === server);
  const old = inspect(current ?? servers.find(s =>
    s.name === "agent_timer" && s.transport.args?.[0]?.startsWith(base + "/runtime-")));
  if (process.argv[2] === "install") install(cli, bin, old);
  else if (process.argv[2] === "uninstall") await uninstall(cli, old);
  else throw Error("Expected install or uninstall.");
} catch (error) {
  console.error("agent-timer:", error.message);
  process.exitCode = 1;
}
