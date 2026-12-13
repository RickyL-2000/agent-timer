import { fork } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

export const MAX_SECONDS = Math.floor(2_147_483_647 / 1000);
export const MAX_NOTE = 4096;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function requireThread(value: unknown): string {
  if (typeof value !== "string" || !uuid.test(value)) {
    throw new Error("An explicit Codex thread UUID is required.");
  }
  return value.toLowerCase();
}

type Target = {
  threadId: string;
  armedAt: number;
  dueAt: number;
};

export type Ticket = Target & { tag: string; receipt: string };
export type Timer = Target & { id: string; note: string };

function target(thread: unknown, seconds: number): Target {
  const threadId = requireThread(thread);
  if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > MAX_SECONDS) {
    throw new Error("Delay must be an integer between 1 and " + MAX_SECONDS + " seconds.");
  }
  const armedAt = Date.now();
  return { threadId, armedAt, dueAt: armedAt + seconds * 1000 };
}

export async function armTimer(thread: unknown, seconds: number, note: string): Promise<Timer> {
  const text = note.trim();
  if (!text || text.includes("\0") || text.length > MAX_NOTE) {
    throw Error("A non-empty note of at most " + MAX_NOTE + " characters without NUL is required.");
  }
  const timer = { ...target(thread, seconds), id: randomUUID(), note: text };
  await launch(timer);
  return timer;
}

// The original probe keeps its separate, temporary receipt and fixed message.
export async function armProbe(thread: unknown, seconds: number): Promise<Ticket> {
  const times = target(thread, seconds);
  const dir = await mkdtemp(join(tmpdir(), "codex-timer-"));
  const ticket: Ticket = {
    ...times,
    tag: "p0-" + randomBytes(8).toString("hex"),
    receipt: join(dir, "receipt.json"),
  };
  try {
    await launch(ticket);
    return ticket;
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

async function launch(ticket: Timer | Ticket) {
  const worker = fork(new URL("./worker.ts", import.meta.url), [], {
    detached: true,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    execArgv: [],
    env: {
      // npm's Codex launcher uses /usr/bin/env node, even when the app started us by absolute path.
      PATH: [dirname(process.execPath), process.env.PATH].filter(Boolean).join(delimiter),
      HOME: process.env.HOME, TMPDIR: process.env.TMPDIR,
      USER: process.env.USER, LANG: process.env.LANG,
      CODEX_HOME: process.env.CODEX_HOME, CODEX_BIN: process.env.CODEX_BIN,
      CODEX_TIMER_HOME: process.env.CODEX_TIMER_HOME,
    },
  });
  try {
    const ready = Promise.race([
      once(worker, "message").then(([m]) => m),
      once(worker, "exit").then(() => { throw Error("Worker exited before arming"); }),
    ]);
    worker.send(ticket);
    if (await ready !== "armed") throw Error("Timer worker could not arm the timer");
  } catch (error) {
    worker.kill();
    throw error;
  } finally {
    if (worker.connected) worker.disconnect();
    worker.unref();
  }
}
