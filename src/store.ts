import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Timer } from "./timer.ts";

export type Outcome =
  | { state: "queued"; queueId: string }
  | { state: "failed" | "unknown"; reason: string };

// Each worker opens the file only for a short operation, never while waiting.
function withStore<T>(run: (db: DatabaseSync) => T): T {
  const dir = process.env.CODEX_TIMER_HOME || join(homedir(), ".codex-timer");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, "timers.sqlite"));
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    return run(db);
  } finally {
    db.close();
  }
}

export function save(timer: Timer) {
  withStore(db => {
    db.exec(`CREATE TABLE IF NOT EXISTS timers (
      id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, note TEXT,
      armed_at INTEGER NOT NULL, due_at INTEGER NOT NULL,
      state TEXT NOT NULL, fired_at INTEGER, queue_id TEXT, reason TEXT
    )`);
    db.prepare(`INSERT INTO timers (id, thread_id, note, armed_at, due_at, state)
                VALUES (?, ?, ?, ?, ?, 'armed')`)
      .run(timer.id, timer.threadId, timer.note, timer.armedAt, timer.dueAt);
  });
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
