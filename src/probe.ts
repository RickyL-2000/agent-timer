// Local P0 harness. It stands in for the host that supplies MCP request metadata.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { requireThread } from "./timer.ts";

async function main() {
  const [target, delay, ...rest] = process.argv.slice(2);
  if (!target || !delay || rest.length) throw Error("Usage: node src/probe.ts <test-thread-uuid> <seconds>");
  const threadId = requireThread(target);
  const env: Record<string, string> = {};
  for (const key of ["TMPDIR", "CODEX_HOME", "CODEX_BIN"]) {
    const value = process.env[key];
    if (value) env[key] = value;
  }

  const client = new Client({ name: "codex-timer-test-host", version: "0.0.1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("./mcp.ts", import.meta.url)), "--probe"],
    env,
  });

  try {
    await client.connect(transport);
    const result = await client.callTool({
      name: "timer_probe", _meta: { threadId }, arguments: { seconds: Number(delay) },
    });
    const content = result.content;
    if (!Array.isArray(content) || content[0]?.type !== "text") throw Error("Unexpected MCP response");
    if (result.isError) throw Error(content[0].text);
    console.log(content[0].text);
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
