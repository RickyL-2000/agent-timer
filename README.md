# agent-timer

English · [简体中文](README.zh-CN.md) · [Install](#install) · [MIT](LICENSE)

**Tell Codex what to wait for, then keep chatting.**

> `$agent-timer` When training finishes, run the benchmark.

Codex estimates **10 hours**, sets a local timer, and ends its turn. You can keep working in the same chat without creating a Schedule.

Two hours in, you mention that training is twice as fast. Codex checks the new rate and works out that there are **4 hours left**. It moves the same timer to **hour 6** without you having to ask.

![You mention that training sped up. Codex moves the check from hour 10 to hour 6, checks again when 183 steps remain and runs the benchmark once the final checkpoint is ready.](docs/media/training.gif)

*Real timers, simulated training and benchmark. The animation skips ahead. [Test notes](docs/p2.md).*

🚧 **Alpha · Codex only · Tested on macOS** — [Install from `main`](#install) to try the training example and grouped sidebar. [Feedback welcome!](https://github.com/RickyL-2000/agent-timer/issues)

## When the timer fires

Each timer sends one visible message to the original chat. Codex uses the latest context to pick up where you left off.

- **“Check once in 10 minutes.”** Codex reports what it finds and stops, even if the job is still running.
- **“When training finishes, run the benchmark.”** If training is still progressing, Codex can estimate the time left and set another timer. It runs the benchmark once it confirms that training finished normally and the final checkpoint is ready. The [skill](skills/agent-timer/SKILL.md) tells Codex to stop and explain if training fails, stalls, or can’t be verified.

The timer doesn’t poll the job. If training speeds up and you don’t mention it, Codex may only find out at the next check. It needs access to the job status and the benchmark command.

## When should I use a timer?

| What you want | Which tool fits |
| --- | --- |
| “Training has a minute left. I’ll wait.” | Native [`sleep`](https://github.com/openai/codex/pull/55644) keeps the current turn open. You can still steer Codex. |
| “Run the benchmark after training. Let’s debug the data loader while we wait.” | **agent-timer** frees up the chat. Codex can adjust the next check as the estimate changes. |
| “Check training every 30 minutes until it finishes.” | [Schedule](https://learn.chatgpt.com/docs/automations?surface=app#schedule-a-task-inside-a-chat) runs at a fixed interval and can use the same chat’s context. |
| “Book a review with the team at 3 pm.” | A [calendar plugin](https://chatgpt.com/plugins/plugin_connector_1p_f8509de903288191b14a160c6c5d20b0) schedules the meeting. |

For short waits, let Codex choose. To free up the chat right away, ask for `$agent-timer` explicitly.

<details>
<summary>Desktop test · Two timers in one chat</summary>

While both timers count down, Codex answers a math question. The new step counts arrive **after** the timers are set. Codex uses them in two separate replies, `A +372` and `B +34`.

![Codex answers 323 while both countdowns continue. It later reports the two changes using the updated counts.](docs/media/demo.gif)

[Desktop test notes](docs/p1.md) · A 15-second replay with sample step counts, translated and redrawn.

</details>

## Install

You’ll need the Codex desktop app, Node.js 22.18+, npm, and a Codex CLI that supports [`codex queue`](https://learn.chatgpt.com/docs/developer-commands?surface=cli#codex-queue). The app and CLI should use the same account and Codex data directory.

[Download the ZIP](https://github.com/RickyL-2000/agent-timer/archive/refs/heads/main.zip), unzip it, and double-click [install.command](install.command). You can also install from a terminal.

```sh
git clone https://github.com/RickyL-2000/agent-timer.git
cd agent-timer
npm run setup
```

Setup installs the timer tools, skill, and sidebar. The sidebar requires local plugin support in both the Codex CLI and desktop app. If the panel is missing or stuck loading, restart Codex.

**Try it in a new chat**

> `$agent-timer` In 30 seconds, tell me the last color I mentioned. So far it’s blue.

Once Codex confirms the timer, send “Actually, green. Wait for the timer.” When the timer fires, Codex should say **green**.

**Keep your Mac awake, Codex running, and the chat loaded.** The local countdown uses no model tokens. Each check can use model quota, and delivery can take time. Notes appear as user messages, so keep secrets out of them.

<details>
<summary>Update, choose a CLI, or install for a single project</summary>

To update a Git checkout, run `git pull --ff-only` followed by `npm run setup`. If you installed from a ZIP, download a fresh copy, extract it, and run `install.command` again.

To choose a CLI, use `CODEX_BIN=/absolute/path/to/codex npm run setup`. The installer copies the runtime to `~/.local/share/agent-timer/`, installs the pinned production dependencies, registers the user-level `agent-timer` MCP server, and links the skill at `~/.agents/skills/agent-timer`.

For a single project, you can install the timer tools and skill manually without the user-level sidebar. Run `npm ci --ignore-scripts` in this repository and copy or link `skills/agent-timer` to `.agents/skills/agent-timer` in the target project. Add this [project configuration](https://developers.openai.com/codex/mcp/) to the trusted project’s `.codex/config.toml`, replacing the three paths.

```toml
[mcp_servers.agent-timer]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/agent-timer/src/mcp.ts"]

[mcp_servers.agent-timer.env]
CODEX_BIN = "/absolute/path/to/codex"
```

To undo a manual install, cancel pending timers and remove the project configuration and skill.

</details>

## How much time is left?

Click **View timers** in a reply or choose **+ → Agent Timer** on the right side of a chat. The [sidebar](docs/media/sidebar.en.png) shows this chat first and groups the rest by project and chat. Click a chat name to jump back. You can add five minutes or cancel a timer without sending a message.

If prompted, open `Timers.agenttimer` with Agent Timer. This shortcut contains no task data.

The sidebar follows the Codex interface language. It shows Simplified Chinese for Chinese locales and English otherwise. Notes stay in their original language.

## What if plans change?

Say “Check GPU usage in 10 minutes and let me know when the dataset export finishes.”

| You say | What Codex can do |
| --- | --- |
| “What are we waiting for?” | List both timers and the time left on each. |
| “Push the GPU check back 5 minutes.” | Move only the GPU check. |
| “The export finished. I checked the file.” | Cancel the timer for the export. |
| “Cancel that one.” | Ask which timer you mean if either could fit. |

If you asked for a second check at a specific time, “looks good so far” should leave that timer in place. [See the conversation tests](docs/p1.md).

## Uninstall

Double-click [uninstall.command](uninstall.command) or run `npm run remove` from the repository root. Restart Codex.

This cancels **all pending timers across chats in the configured store**. It removes the MCP registration, skill link, sidebar plugin, local marketplace, shortcut, and managed runtime. Local history and messages already sent are kept.

<details>
<summary>MCP tools, delivery, and storage</summary>

| Tool | Effect |
| --- | --- |
| `set_timer(seconds, note)` | Set one timer in the chat identified by the host’s `_meta.threadId`. |
| `list_timers()` | List pending timers in this chat by deadline, with IDs, notes, UTC deadlines, and seconds remaining. |
| `update_timer(id, seconds?, note?)` | A new delay starts now. Editing only the note keeps the deadline. |
| `cancel_timer(id)` | Cancel a pending timer. Delivery can’t be recalled once it starts. |

These four tools operate within the current chat. The sidebar plugin `agent-timer-view@timer-local` reads the same local database. While visible, it refreshes the list every 10 seconds and updates countdowns every second. Opening and refreshing the sidebar sends no chat messages.

The sidebar asks the local Codex CLI for project names and chat titles for active timers. It doesn’t request the chat history. If it can’t identify a project, it shows the folder name or **Ungrouped**. Click **Refresh** after renaming a project or chat.

Each timer starts a local Node.js worker that calls `codex queue` once at the deadline. The worker exits after delivery or cancellation. A terminated worker won’t restart automatically. Delays must be whole seconds from 1 to 2,147,483. Notes can contain up to 4,096 UTF-16 code units.

Notes appear in CLI arguments and chat history. The local store at `~/.agent-timer/timers.sqlite` keeps timestamps and receipts. It clears the note field on cancellation or after a delivery attempt. Set `AGENT_TIMER_HOME` during setup to use another directory.

</details>

<details>
<summary>Development and test notes</summary>

```sh
npm ci --ignore-scripts
npm run check
npm test
```

The tests use a stand-in for the CLI. An optional `npm run test:setup` exercises installation, updates, and removal with the real CLI and npm in a temporary home directory. Neither suite sends messages to a chat.

[Training simulation](docs/p2.md) · [Desktop probe (中文)](docs/p0.md) · [Conversation tests (中文)](docs/p1.md) · [Comparison with agent-cron and Snooze MCP (中文)](docs/timer-comparison.md)

</details>
