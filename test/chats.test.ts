import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chatLabels, labelsFor } from "../src/sidebar/chats.ts";

test("prefer explicit projects, then the nearest unique root, then a folder", () => {
  const labels = chatLabels([
    { id: "explicit", name: "Build", projectId: "web", cwd: "/lab/models" },
    { id: "nested", name: "Build", cwd: "/lab/models/run" },
    { id: "secondRoot", cwd: "/sandbox" },
    { id: "ambiguous", cwd: "/shared" },
    { id: "prefix", cwd: "/laboratory" },
    { id: "sameName", cwd: "/other/laboratory" },
    { id: "missing", name: "  ", cwd: homedir() },
  ], [
    { id: "web", name: "Website", roots: [{ path: "/lab" }, { path: "/shared" }] },
    { id: "ml", name: "Model Lab", roots: [{ path: "/lab/models" }, { path: "/sandbox" }, { path: "/shared" }] },
  ]);
  assert.equal(labels.get("explicit")?.project, "Website");
  assert.equal(labels.get("nested")?.project, "Model Lab");
  assert.equal(labels.get("nested")?.projectKey, labels.get("secondRoot")?.projectKey);
  assert.equal(labels.get("ambiguous")?.project, "shared");
  assert.equal(labels.get("prefix")?.project, "laboratory");
  assert.notEqual(labels.get("prefix")?.projectKey, labels.get("sameName")?.projectKey);
  assert.equal(labels.get("missing")?.chat, undefined);
  assert.equal(labels.get("missing")?.project, undefined);
  assert.doesNotMatch(JSON.stringify([...labels.values()]), /\//);
});

test("read metadata once per active chat, tolerate missing chats and refresh renamed titles", async t => {
  const dir = mkdtempSync(join(tmpdir(), "timer chats "));
  const bin = join(dir, "mock-codex");
  const previous = process.env.CODEX_BIN;
  t.after(() => {
    if (previous) process.env.CODEX_BIN = previous;
    else delete process.env.CODEX_BIN;
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.CODEX_BIN = bin;
  writeFileSync(bin, `#!/usr/bin/env node
const fs = require("node:fs");
if (process.argv.slice(2).join(" ") !== "app-server --stdio") process.exit(1);
require("node:readline").createInterface({ input: process.stdin }).on("line", line => {
  const { id, method, params } = JSON.parse(line);
  const reply = result => console.log(JSON.stringify({id, result}));
  if (method === "initialize" && params.capabilities.experimentalApi) reply({});
  else if (method === "initialized") return;
  else if (method === "project/list") reply(params.cursor
    ? { data: [{ id: "p", name: "Model Lab", roots: [] }] } : { data: [], nextCursor: "more" });
  else if (method === "thread/read" && params.includeTurns === false) {
    fs.appendFileSync(__dirname + "/reads", params.threadId);
    if (params.threadId === "b") console.log(JSON.stringify({id,error:{code:-1}}));
    else reply({thread:{id:params.threadId, name:fs.readFileSync(__dirname+"/name","utf8"),
      projectId:"p", preview:"private message", cwd:"/private/path"}});
  } else process.exit(1);
});
`, { mode: 0o700 });
  writeFileSync(join(dir, "name"), "Training");
  const first = await labelsFor(["b", "a", "a"], false);
  assert.equal(first.size, 1);
  assert.equal(first.get("a")?.chat, "Training");
  assert.equal(first.get("a")?.project, "Model Lab");
  assert.doesNotMatch(JSON.stringify([...first]), /private/);
  writeFileSync(join(dir, "name"), "Fine-tuning");
  assert.equal(await labelsFor(["a", "b"], false), first);
  assert.equal((await labelsFor(["a", "b"], true)).get("a")?.chat, "Fine-tuning");
  assert.equal((await labelsFor([], false)).size, 0);
  assert.equal(readFileSync(join(dir, "reads"), "utf8"), "abab");
});
