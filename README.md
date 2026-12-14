# agent-timer

English · [简体中文](README.zh-CN.md) · [Install](#install) · [MIT](LICENSE)

**Tell Codex what to wait for, then keep chatting.**

> `$agent-timer` When this training run succeeds, run the smoke tests.

Codex checks progress, decides when to come back and sets a local timer. The turn ends, so you can keep using this chat. No Schedule needed.

In our [training simulation](docs/p2.md), Codex set a **10-hour timer**. Two hours in, we mentioned that training was twice as fast. Codex verified the speedup, worked out there were **4 hours left** and moved the check to hour 6 on its own.

🚧 **Codex only · Tested on macOS · Alpha.** Install from [`main`](#install) for the training example and grouped sidebar. [Feedback welcome!](https://github.com/RickyL-2000/agent-timer/issues)

## What happens when the timer fires?

Each timer sends one visible note back to this chat. Your wording matters.

- **“Check once in 10 minutes.”** Codex reports what it finds, even if the job is still running.
- **“Run the tests when training succeeds.”** Codex checks for success before testing. If training is still progressing, it can set another timer based on the latest speed. The [skill](skills/agent-timer/SKILL.md) tells Codex to stop and explain if the job fails, stalls or can’t be verified.

The local countdown uses no model tokens. Codex can learn about changes when you chat or a check runs. It needs access to the job status and test command.

## When should I use a timer?

| What you want | What fits |
| --- | --- |
| “The build needs another minute. I’ll wait here.” | Native [`sleep`](https://github.com/openai/codex/pull/55644) keeps the current turn open. You can steer Codex mid-wait. |
| “Run tests after training. Meanwhile, let’s debug the data loader.” | **agent-timer** leaves the chat free. You can move or cancel each countdown separately. |
| “Check training every 30 minutes until it finishes.” | [Schedule](https://learn.chatgpt.com/docs/automations?surface=app#schedule-a-task-inside-a-chat) runs at a set interval and can also use this chat’s context. |
| “Book a review with the team at 3 pm.” | A [calendar plugin](https://chatgpt.com/plugins/plugin_connector_1p_f8509de903288191b14a160c6c5d20b0) puts the meeting on the calendar. |

For short waits, you can let Codex choose. To free up the chat right away, ask for `$agent-timer` explicitly.

<details>
<summary>Example · What if I rerun the build?</summary>

> `$agent-timer` Check the latest build in 10 minutes. If it fails, find the first error.

You set the timer during **#42**, mention the new build **#43**, then change the subject. Codex uses your update and checks **#43**.

![Three illustrated steps. You ask for one check, mention a new build while chatting, and Codex returns with the first error from build 43.](docs/media/build.gif)

*[View the 15-second illustration](docs/media/build.gif) · This example assumes Codex can read your build logs.*

</details>

<details>
<summary>Desktop test · Two timers in one chat</summary>

Watch the countdowns while Codex answers a math question. Both keep running. You give Codex the new counts **after** setting the timers, and it uses them in two separate replies, `A +372` and `B +34`.

![Codex answers 323 while both countdowns continue. It later reports the two changes using the updated counts.](docs/media/demo.gif)

[Desktop test notes](docs/p1.md) · Sample counts, translated and redrawn for a 15-second replay.

</details>

## How much time is left?

Click **View timers** in a reply or choose **+ → Agent Timer** on the right side of a chat. The [sidebar](docs/media/sidebar.en.png) puts this chat first and groups other timers by project and chat. Click a chat name to jump back. No extra message needed.

Add five minutes or cancel a timer right there. If prompted, open `Timers.agenttimer` with Agent Timer. This shortcut contains no task data.

The sidebar follows the Codex interface language. It uses Simplified Chinese for Chinese locales and English otherwise. Your notes stay in their original language.

## Change plans in the same chat

Say “Check the build in 10 minutes and the export in 20.” The [skill](skills/agent-timer/SKILL.md) helps Codex decide what to do next.

| You say | How Codex can respond |
| --- | --- |
| “What are we waiting for?” | List both timers and the time left on each. |
| “Give the build another 5 minutes.” | Move just the build check back 5 minutes. |
| “The export finished. I opened the file and it looks good.” | Cancel the check if its only purpose was to wait for that file. |
| “Cancel that one.” | If both are plausible, ask which one first. |

A second look is different. If you asked to **check again in 10 minutes**, an early “looks good” should leave the timer in place. [See the conversation tests](docs/p1.md).

## Install

You'll need the Codex desktop app, Node.js 22.18+, npm and a CLI with [`codex queue`](https://learn.chatgpt.com/docs/developer-commands?surface=cli#codex-queue). The app and CLI should use the same account and Codex data directory.

[Download the ZIP](https://github.com/RickyL-2000/agent-timer/archive/refs/heads/main.zip), unzip it and double-click [install.command](install.command). Or run these commands.

```sh
git clone https://github.com/RickyL-2000/agent-timer.git
cd agent-timer
npm run setup
```

Setup installs the timer tools, skill and sidebar together. The sidebar needs a Codex CLI and desktop app with local plugin support. Try this in a new chat. If the panel is missing or stuck loading, restart Codex.

> `$agent-timer` In 30 seconds, tell me the last color I mentioned. So far it's blue.

Once Codex confirms, send “Actually, green. Wait for the timer.” When it comes back, it should say **green**.

**Keep your Mac awake, Codex running and the chat loaded.** Each check adds a visible user message and can use model quota. Queueing and inference take extra time. Keep secrets out of notes.

<details>
<summary>Update, choose a CLI or install for just one project</summary>

Run `npm run setup` again to update. To select a CLI, use `CODEX_BIN=/absolute/path/to/codex npm run setup`. The installer copies the runtime to `~/.local/share/agent-timer/`, installs locked production dependencies, registers the user-level `agent-timer` MCP server and links the skill at `~/.agents/skills/agent-timer`.

For a single project, you can install the timer tools and skill manually without the user-level sidebar. Run `npm ci --ignore-scripts` in this repository and copy or link `skills/agent-timer` to `.agents/skills/agent-timer` in the target project. Add this [project configuration](https://developers.openai.com/codex/mcp/) to the trusted project's `.codex/config.toml`, replacing the three paths.

```toml
[mcp_servers.agent-timer]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/agent-timer/src/mcp.ts"]

[mcp_servers.agent-timer.env]
CODEX_BIN = "/absolute/path/to/codex"
```

To undo a manual install, cancel pending timers and remove the project configuration and skill.

</details>

## Uninstall

Double-click [uninstall.command](uninstall.command) or run `npm run remove` from the repository root. Restart Codex.

This cancels **all pending timers across chats in the configured store** and removes the MCP registration, skill link, sidebar plugin, local marketplace, shortcut and managed runtime. Local history and messages already sent are kept.

<details>
<summary>MCP tools, delivery and storage</summary>

| Tool | Effect |
| --- | --- |
| `set_timer(seconds, note)` | Set one timer in the chat identified by the host's `_meta.threadId`. |
| `list_timers()` | List pending timers in this chat by deadline, with IDs, notes, UTC times and seconds remaining. |
| `update_timer(id, seconds?, note?)` | A new delay starts now. Editing only the note keeps the deadline. |
| `cancel_timer(id)` | Cancel a pending timer. Delivery can't be recalled once it starts. |

These four tools operate within the current chat. The sidebar plugin `agent-timer-view@timer-local` reads the same local database. While visible, it refreshes the list every 10 seconds and updates countdowns every second. Opening and refreshing the sidebar sends no chat messages.

The sidebar asks the local Codex CLI for project names and titles of chats with active timers. It requests no conversation turns. When a project is unknown, it uses the folder name or **Ungrouped**. Click **Refresh** to pick up renames.

Each timer uses a local Node.js worker that calls `codex queue` once at the deadline. The worker exits after sending or cancellation. Killed workers don't restart automatically. Delays are 1–2,147,483 whole seconds. Notes can contain up to 4,096 UTF-16 code units.

Notes appear in CLI arguments and chat history. The local store at `~/.agent-timer/timers.sqlite` keeps timestamps and receipts. It clears the note field on cancellation or after a delivery attempt. Set `AGENT_TIMER_HOME` during setup to use another directory.

</details>

<details>
<summary>Development and test notes</summary>

```sh
npm ci --ignore-scripts
npm run check
npm test
```

The tests use a stand-in for the CLI. An optional `npm run test:setup` exercises installation and removal with the real CLI and npm in a temporary home directory. Neither suite sends messages to a chat.

In Chinese · [Desktop probe](docs/p0.md) · [Conversation tests](docs/p1.md) · [Comparison with agent-cron and Snooze MCP](docs/timer-comparison.md)

</details>
