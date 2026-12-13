import { execFile } from "node:child_process";
import { rename, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { MAX_SECONDS, requireThread, type Ticket } from "./timer.ts";

const run = promisify(execFile);

async function writeReceipt(ticket: Ticket, fields: object) {
  const tmp = ticket.receipt + ".tmp";
  await writeFile(tmp, JSON.stringify({ ...ticket, ...fields }) + "\n", { mode: 0o600 });
  await rename(tmp, ticket.receipt);
}

async function fire(ticket: Ticket) {
  const threadId = requireThread(ticket.threadId);
  const delay = ticket.dueAt - ticket.armedAt;
  if (!/^p0-[a-f0-9]{16}$/.test(ticket.tag) || !Number.isSafeInteger(delay)
      || delay < 1000 || delay > MAX_SECONDS * 1000) throw Error("Invalid timer");
  await writeReceipt(ticket, { state: "armed" });
  process.send!("armed");

  // A one-shot worker outlives the MCP connection. Never retry a possibly accepted queue write.
  while (Date.now() < ticket.dueAt) {
    await sleep(Math.min(ticket.dueAt - Date.now(), 2_147_483_647));
  }
  const firedAt = Date.now();
  const args = ["queue", "--thread", threadId, "--message", "P0-WAKE " + ticket.tag];
  let outcome: object;
  try {
    const { stdout } = await run(process.env.CODEX_BIN || "codex", args, {
      timeout: 15_000, maxBuffer: 64 * 1024,
    });
    const match = stdout.match(/^Queued message ([\da-f-]+) for thread ([\da-f-]+)\.$/im);
    outcome = match?.[2].toLowerCase() === threadId
      ? { state: "queued", queueId: match[1] }
      : { state: "unknown", reason: "unrecognized CLI receipt" };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    outcome = { state: code === "ENOENT" ? "failed" : "unknown", reason: String(code ?? "CLI timeout") };
  }
  await writeReceipt(ticket, { ...outcome, firedAt, returnedAt: Date.now() });
}

process.once("message", (ticket: Ticket) => {
  fire(ticket).catch(() => { process.exitCode = 1; });
});
