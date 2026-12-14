import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { basename, delimiter, dirname, resolve } from "node:path";
import { createInterface } from "node:readline";

type Project = { id: string; name: string; roots: { path: string }[] };
type Thread = { id: string; name?: string | null; projectId?: string | null; cwd?: string };
type Label = { chat?: string; project?: string; projectKey?: string };

function projectFor(thread: Thread, projects: Project[]) {
  if (thread.projectId) return projects.find(p => p.id === thread.projectId);
  // Older chats may only have a working directory. Prefer the closest unambiguous root.
  if (!thread.cwd) return;
  for (let dir = resolve(thread.cwd); dir !== dirname(dir); dir = dirname(dir)) {
    const matches = projects.filter(p => p.roots.some(root => resolve(root.path) === dir));
    if (matches.length) return matches.length === 1 ? matches[0] : undefined;
  }
}

export function chatLabels(threads: Thread[], projects: Project[]) {
  const labels = new Map<string, Label>();
  // Distinguish equally named folders without passing their paths to the view.
  const groups = new Map<string, string>();
  for (const thread of threads) {
    const project = projectFor(thread, projects);
    const folder = thread.cwd && thread.cwd !== homedir() && basename(thread.cwd) ? thread.cwd : undefined;
    const key = thread.projectId || project?.id || folder;
    if (key && !groups.has(key)) groups.set(key, thread.id);
    labels.set(thread.id, {
      chat: thread.name?.trim() || undefined,
      project: project?.name.trim() || (folder && basename(folder)) || undefined,
      projectKey: key && groups.get(key),
    });
  }
  return labels;
}

// One short-lived Codex connection per batch. Never load turns or resume a chat.
async function readChats(ids: string[]) {
  const cli = spawn(process.env.CODEX_BIN || "codex", ["app-server", "--stdio"], {
    cwd: homedir(), stdio: ["pipe", "pipe", "ignore"],
    env: { ...process.env, PATH: [dirname(process.execPath), process.env.PATH].join(delimiter) },
  });
  const lines = createInterface({ input: cli.stdout });
  const stop = () => { lines.close(); cli.kill(); };
  cli.on("error", () => lines.close());
  cli.stdin.on("error", stop);
  const timeout = setTimeout(stop, 2500);
  const send = (message: object) => cli.stdin.write(JSON.stringify(message) + "\n");
  const projects: Project[] = [];
  const threads = new Map<string, Thread>();
  const pending = new Set([...ids, "projects"]);
  try {
    send({ id: "init", method: "initialize", params: {
      clientInfo: { name: "agent-timer-view", version: "0.2.0" }, capabilities: { experimentalApi: true },
    } });
    for await (const line of lines) {
      const { id, result } = JSON.parse(line);
      if (id === "init") {
        if (!result) break;
        send({ method: "initialized" });
        send({ id: "projects", method: "project/list", params: {} });
        for (const threadId of ids) {
          send({ id: threadId, method: "thread/read", params: { threadId, includeTurns: false } });
        }
        continue;
      }
      if (!pending.has(id)) continue;
      if (id === "projects") {
        projects.push(...(result?.data ?? []));
        if (result?.nextCursor) {
          send({ id, method: "project/list", params: { cursor: result.nextCursor } });
          continue;
        }
      } else if (result?.thread?.id === id) {
        threads.set(id, result.thread);
      }
      pending.delete(id);
      if (!pending.size) break;
    }
  } finally {
    clearTimeout(timeout);
    cli.stdin.end();
  }
  return chatLabels(ids.flatMap(id => threads.get(id) ?? []), projects);
}

// Reuse labels across countdown refreshes. Reopen or manually refresh to pick up renames.
let cache: { key: string; labels: Promise<Map<string, Label>> } | undefined;
export function labelsFor(threadIds: string[], refresh: boolean) {
  const ids = [...new Set(threadIds)].sort();
  const key = ids.join(",");
  if (refresh || cache?.key !== key) {
    const empty = new Map<string, Label>();
    cache = { key, labels: ids.length ? readChats(ids).catch(() => empty) : Promise.resolve(empty) };
  }
  return cache.labels;
}
