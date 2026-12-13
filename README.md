# agent-timer

English · [简体中文](README.zh-CN.md) · [MIT](LICENSE)

**One-shot timers that bring your agent back to the same chat.** Keep talking while the timer runs. When it fires, Codex can use the latest messages to pick up where you left off. No Schedule is created.

**Currently supports Codex only. Tested on macOS.**

🚧 We're still testing and improving agent-timer. Found a bug or have an idea? [Let us know in an issue](https://github.com/RickyL-2000/agent-timer/issues).

> Use `$agent-timer` to check the build in 10 minutes. If it fails, show me the first error.

![Two timers in one chat. Codex answers a side question, then reports A +372 and B +34 using updated counts.](docs/media/demo.gif)

*15-second replay of a [desktop test](docs/p1.md) with sample data. The conversation was translated, shortened and redrawn. The counters illustrate the timing.*

## Install for Codex on macOS

You'll need Node.js 22.18+, npm, the Codex desktop app and a CLI that supports [`codex queue`](https://learn.chatgpt.com/docs/developer-commands?surface=cli#codex-queue). Use the same account and Codex data directory for both.

[Download the source](https://github.com/RickyL-2000/agent-timer/archive/refs/heads/main.zip), unzip it and double-click [install.command](install.command) in Finder. Or use the terminal.

```sh
git clone https://github.com/RickyL-2000/agent-timer.git
cd agent-timer
npm run setup
```

Restart Codex and open a new chat. Try this quick check.

> Use `$agent-timer` to reply “back” here in 30 seconds. End this turn once the timer is set. Don't create a Schedule.

Keep the Mac awake, the app running and the chat loaded. Expect a visible note followed by a reply. Queueing and inference add time after the deadline. **Each delivery can start a turn that uses model quota.**

The installer copies the runtime to `~/.local/share/agent-timer/`, installs locked production dependencies, registers the user-level `agent-timer` MCP server and links the [skill](skills/agent-timer/SKILL.md) at `~/.agents/skills/agent-timer`. Run setup again to update. To select a specific CLI, use `CODEX_BIN=/absolute/path/to/codex npm run setup`.

<details>
<summary>Prefer to use it in just one project?</summary>

Skip the user-level installer. Run `npm ci --ignore-scripts` in this repository, then copy or link `skills/agent-timer` to `.agents/skills/agent-timer` in the target project. Add this [project configuration](https://developers.openai.com/codex/mcp/) to the trusted project's `.codex/config.toml`, replacing all three paths.

```toml
[mcp_servers.agent-timer]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/agent-timer/src/mcp.ts"]

[mcp_servers.agent-timer.env]
CODEX_BIN = "/absolute/path/to/codex"
```

To undo a manual installation, cancel any pending timers, then remove the configuration above and the project skill.

</details>

## Keep talking

| Say this in the same chat | MCP tool |
| --- | --- |
| “Check build A in 10 minutes.” | `set_timer(seconds, note)` |
| “What are we waiting for?” | `list_timers()` |
| “Move A to 5 minutes from now. Only report failures.” | `update_timer(id, seconds?, note?)` |
| “Cancel the check for A.” | `cancel_timer(id)` |

The skill guides Codex when plans change. If the only goal was to wait for a result and you confirm it arrived, Codex can cancel the timer. If you asked for a second check later, it should keep it. If “cancel that one” could mean A or B, it should ask which one. [See the conversation tests](docs/p1.md).

Timers belong to the chat that created them. The host supplies `_meta.threadId`. You can edit or cancel a pending timer by ID. A new delay counts from the edit. Changing only the note keeps its deadline. Once delivery starts, the message can't be recalled.

## Uninstall

Double-click [uninstall.command](uninstall.command) or run this from the repository root, then restart Codex.

```sh
npm run remove
```

This cancels **all pending timers in the configured store**, removes the MCP registration, skill link and managed runtime, and keeps local history. Messages already sent to a chat remain there.

## How it works

- Each timer starts a local Node.js worker. At the deadline it calls `codex queue` once with the original thread ID and note. The worker exits after sending or cancellation. A killed worker won't restart automatically.
- Notes appear as user messages in chat history and in CLI arguments. Keep secrets out of notes. The local store at `~/.agent-timer/timers.sqlite` retains timestamps and receipts. It clears the note field on cancellation or after a delivery attempt. Set `AGENT_TIMER_HOME` during setup to choose a different directory.
- The delay is 1–2,147,483 whole seconds. Notes can contain up to 4,096 UTF-16 code units. `list_timers` returns pending notes in deadline order, with UTC timestamps and seconds remaining.

## Development

```sh
npm ci --ignore-scripts
npm run check
npm test
```

The tests use a stand-in for the CLI. An optional `npm run test:setup` exercises installation and removal with the real CLI and npm in a temporary home directory. Neither test suite sends messages to a chat.

More in Chinese · [Desktop probe](docs/p0.md) · [Conversation tests](docs/p1.md) · [Comparison with agent-cron and Snooze MCP](docs/timer-comparison.md)
