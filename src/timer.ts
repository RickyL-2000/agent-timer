import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const MAX_SECONDS = Math.floor(2_147_483_647 / 1000);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function requireThread(value: unknown): string {
  if (typeof value !== "string" || !uuid.test(value)) {
    throw new Error("An explicit Codex thread UUID is required.");
  }
  return value.toLowerCase();
}

export type Ticket = {
  threadId: string;
  tag: string;
  armedAt: number;
  dueAt: number;
  receipt: string;
};

// Only timer probes are accepted. There is no caller-supplied prompt or command.
export async function armProbe(thread: unknown, seconds: number): Promise<Ticket> {
  const threadId = requireThread(thread);
  if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > MAX_SECONDS) {
    throw new Error("Delay must be an integer between 1 and " + MAX_SECONDS + " seconds.");
  }
  const dir = await mkdtemp(join(tmpdir(), "codex-timer-"));
  const armedAt = Date.now();
  const ticket: Ticket = {
    threadId,
    tag: "p0-" + randomBytes(8).toString("hex"),
    armedAt,
    dueAt: armedAt + seconds * 1000,
    receipt: join(dir, "receipt.json"),
  };
  const worker = fork(new URL("./worker.ts", import.meta.url), [], {
    detached: true,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    execArgv: [],
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR,
      USER: process.env.USER, LANG: process.env.LANG,
      CODEX_HOME: process.env.CODEX_HOME, CODEX_BIN: process.env.CODEX_BIN,
    },
  });
  try {
    const ready = Promise.race([
      once(worker, "message").then(([m]) => m),
      once(worker, "exit").then(() => { throw Error("Worker exited before arming"); }),
    ]);
    worker.send(ticket);
    if (await ready !== "armed") throw Error("Worker refused the probe");
    return ticket;
  } catch (error) {
    worker.kill();
    await rm(dir, { recursive: true, force: true });
    throw error;
  } finally {
    if (worker.connected) worker.disconnect();
    worker.unref();
  }
}
