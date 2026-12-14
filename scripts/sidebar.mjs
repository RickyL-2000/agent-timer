import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const name = "agent-timer-view";
const market = "timer-local";
const plugin = name + "@" + market;
const file = "Timers.agenttimer";
// Codex resolves symlinks in marketplace paths (including /var on macOS).
const marketRoot = dir => join(realpathSync(dir), "market");

function registeredRoot(cli) {
  const { marketplaces } = JSON.parse(cli("plugin", "marketplace", "list", "--json"));
  return marketplaces.find(m => m.name === market)?.root;
}

function write(path, obj) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify(obj, null, 2) + "\n", { mode: 0o600 });
}

export function installSidebar(cli, node, next, old, state, bin) {
  let previous;
  try {
    previous = registeredRoot(cli);
  } catch (error) {
    // Keep supporting older CLIs that have queue but no local plugin support.
    if (old?.managed && existsSync(join(old.dir, "market"))) throw error;
    console.warn("Sidebar skipped. This Codex CLI could not list plugin marketplaces.");
    return false;
  }
  if (previous && (!old?.managed || previous !== marketRoot(old.dir))) {
    console.warn("Sidebar skipped. The timer-local marketplace belongs to another installation.");
    return false;
  }

  const root = marketRoot(next);
  const dir = join(root, "plugins", name);
  write(join(root, ".agents/plugins/marketplace.json"), {
    name: market, interface: { displayName: "Agent Timer Local" },
    plugins: [{
      name, source: { source: "local", path: "./plugins/" + name },
      policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" }, category: "Productivity",
    }],
  });
  write(join(dir, ".codex-plugin/plugin.json"), {
    name, version: "0.2.0", description: "View, postpone and cancel local agent-timer tasks.",
    mcpServers: "./.mcp.json",
    interface: {
      displayName: "Agent Timer", shortDescription: "Check active timers and time remaining.",
      category: "Productivity", capabilities: ["Interactive", "Read", "Write"],
    },
  });
  write(join(dir, ".mcp.json"), {
    mcpServers: { [name]: {
      type: "stdio", command: node, args: [join(next, "src/sidebar/server.ts")],
      env: { AGENT_TIMER_HOME: state, CODEX_BIN: bin },
    } },
  });

  mkdirSync(state, { recursive: true, mode: 0o700 });
  const shortcut = join(state, file);
  const createShortcut = !existsSync(shortcut);
  // Move the source without uninstalling the plugin or changing its file association.
  if (previous) cli("plugin", "marketplace", "remove", market);
  try {
    if (createShortcut) copyFileSync(join(next, "src/sidebar", file), shortcut, constants.COPYFILE_EXCL);
    cli("plugin", "marketplace", "add", root);
    cli("plugin", "add", plugin);
  } catch (error) {
    if (createShortcut) removeShortcut(next, state);
    if (registeredRoot(cli) === root) cli("plugin", "marketplace", "remove", market);
    if (previous) cli("plugin", "marketplace", "add", previous);
    throw error;
  }
  return true;
}

export function removeShortcut(dir, state) {
  const shortcut = join(state, file);
  const template = join(dir, "src/sidebar", file);
  if (existsSync(template) && existsSync(shortcut) && readFileSync(shortcut).equals(readFileSync(template))) {
    unlinkSync(shortcut);
  }
}

export function uninstallSidebar(cli, dir, state) {
  const root = marketRoot(dir);
  if (existsSync(root) && registeredRoot(cli) === root) {
    cli("plugin", "remove", plugin);
    cli("plugin", "marketplace", "remove", market);
  }
  removeShortcut(dir, state);
}
