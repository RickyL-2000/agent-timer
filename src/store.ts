import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Timer } from "./timer.ts";

export type Outcome =
  | { state: "queued"; queueId: string }
  | { state: "failed" | "unknown"; reason: string };

const dir = process.env.AGENT_TIMER_HOME || join(homedir(), ".agent-timer");
export const databasePath = join(dir, "timers.sqlite");

// Open the file only for a short operation, never while waiting.
function withStore<T>(run: (db: DatabaseSync) => T): T {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(databasePath);
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec(`CREATE TABLE IF NOT EXISTS timers (
      id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, note TEXT,
      armed_at INTEGER NOT NULL, due_at INTEGER NOT NULL,
      state TEXT NOT NULL, fired_at INTEGER, queue_id TEXT, reason TEXT
    )`);
    return run(db);
  } finally {
    db.close();
  }
}

export function save(timer: Timer) {
  withStore(db => {
    db.prepare(`INSERT INTO timers (id, thread_id, note, armed_at, due_at, state)
                VALUES (?, ?, ?, ?, ?, 'armed')`)
      .run(timer.id, timer.threadId, timer.note, timer.armedAt, timer.dueAt);
  });
}

export type Pending = Pick<Timer, "id" | "note" | "dueAt">;
const notPending = "No pending timer with that ID in this conversation. Messages already sending or queued cannot be changed or recalled.";

export function pendingTimers(threadId: string): Pending[] {
  if (!existsSync(databasePath)) return [];
  return withStore(db => db.prepare(`SELECT id, note, due_at AS dueAt FROM timers
    WHERE thread_id = ? AND state = 'armed' ORDER BY due_at, id`).all(threadId) as Pending[]);
}

export function changeTimer(threadId: string, id: string, dueAt?: number, note?: string, expectedDueAt?: number): Pending {
  const row = withStore(db => db.prepare(`UPDATE timers
    SET due_at = COALESCE(?, due_at), note = COALESCE(?, note)
    WHERE thread_id = ? AND id = ? AND state = 'armed' AND due_at = COALESCE(?, due_at)
    RETURNING id, note, due_at AS dueAt`).get(dueAt ?? null, note ?? null, threadId, id, expectedDueAt ?? null));
  if (!row) throw new Error(notPending);
  return row as Pending;
}

export function cancelTimer(threadId: string, id: string, expectedDueAt?: number) {
  const result = withStore(db => db.prepare(`UPDATE timers SET state = 'cancelled', note = NULL
    WHERE thread_id = ? AND id = ? AND state = 'armed' AND due_at = COALESCE(?, due_at)`)
    .run(threadId, id, expectedDueAt ?? null));
  if (!result.changes) throw new Error(notPending);
}

export function pendingDeadline(timer: Timer) {
  return withStore(db => db.prepare(`SELECT due_at FROM timers
    WHERE thread_id = ? AND id = ? AND state = 'armed'`)
    .get(timer.threadId, timer.id)?.due_at as number | undefined);
}

export function takeNote(timer: Timer): string | undefined {
  // Never hold a transaction over a CLI call or automatically replay an uncertain send.
  return withStore(db => {
    const row = db.prepare(`UPDATE timers SET state = 'sending', fired_at = ?
      WHERE id = ? AND thread_id = ? AND due_at = ? AND state = 'armed'
      RETURNING note`).get(Date.now(), timer.id, timer.threadId, timer.dueAt);
    return row?.note as string | undefined;
  });
}

export function finish(timer: Timer, outcome: Outcome) {
  withStore(db => {
    db.prepare(`UPDATE timers SET state = ?, queue_id = ?, reason = ?, note = NULL
                WHERE id = ? AND thread_id = ? AND state = 'sending'`)
      .run(outcome.state, outcome.state === "queued" ? outcome.queueId : null,
        outcome.state === "queued" ? null : outcome.reason, timer.id, timer.threadId);
  });
}
