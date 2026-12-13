# codex-timer

给未来的 Codex 留一张一次性便签。倒计时期间可以继续聊别的事情。到点后，本地工作进程用 `codex queue` 把便签发回原会话，Codex 可以结合这期间的新消息继续工作。不会创建 Schedule。

> 现在 A 是 8200 步，B 是 2036 步。用 codex_timer 在 45 秒后回来算 A 的增量，65 秒后回来算 B 的增量。都以这段对话里的最新步数为准。

**P1.3 · 本地试用版。** 可以在当前对话里查询、改期、修改正文和取消。到期的便签会作为可见的用户消息进入历史，可能消耗模型额度。详见[对话与桌面实测](docs/p1.md)。

配套的 [codex-timer Skill](skills/codex-timer/SKILL.md) 帮助 Codex 判断什么时候该动便签。只为等结果时，结果提前确认就可以取消。约好到点再复查时，提前看过也保留。明确想改却有多张可能的便签时，先问清楚。

## 管理当前对话的便签

| 你可以说 | MCP 工具 | 效果 |
|---|---|---|
| 30 分钟后回来检查 A | `set_timer(seconds, note)` | 创建一张一次性便签 |
| 现在还有哪些提醒？ | `list_timers()` | 按到期先后列出 ID、正文、UTC 到期时间和剩余秒数 |
| A 改成从现在起 10 分钟后，只汇报增量 | `update_timer(id, seconds?, note?)` | 原 ID 上修改时间、正文或两者。省略的字段保持原值 |
| 取消 B 的提醒 | `cancel_timer(id)` | 停止等待，清空该便签的正文 |

查询只返回本会话尚未开始投递的便签。修改时 `seconds` 从本次调用起算，只改正文不会重置时间。取消和修改都按 ID 操作。已经开始投递或已入队的消息无法撤回，工具会返回错误。

## 接入本地 Codex

需要 Node.js 22.18+、npm，以及与桌面端使用相同账号和数据目录、支持 [`codex queue`](https://learn.chatgpt.com/docs/developer-commands?surface=cli#codex-queue) 的 CLI。在仓库根目录执行 `npm ci --ignore-scripts`。

要让测试项目使用这份 Skill，把本仓库的 `skills/codex-timer` 目录复制或链接到该项目的 `.agents/skills/codex-timer`。它可以自动匹配，也可以在对话中点名 `$codex-timer`。实际计时由下面的 MCP 提供。

以下是[项目级 MCP 配置](https://developers.openai.com/codex/mcp/)示例。把路径替换为本机绝对路径，放入已信任的测试项目的 `.codex/config.toml`。配置只用于希望接入的项目。桌面端加载后，在新会话中检查 `codex_timer` 是否提供上表的四个工具。

```toml
[mcp_servers.codex_timer]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/codex-timer/src/mcp.ts"]

[mcp_servers.codex_timer.env]
CODEX_BIN = "/absolute/path/to/codex"
```

- `set_timer(seconds, note)` 每次设置一张独立便签。延时为 1 至 2,147,483 的整数秒，正文最多 4,096 个 UTF-16 单元。目标会话来自宿主的 `_meta.threadId`，工具不接收目标 ID。
- 返回 `armed`、便签 ID、UTC 到期时间和延时。设置完成后可以结束当前轮次。保持电脑唤醒、桌面端运行、目标会话已加载。排队和模型响应需要额外时间。
- 每张便签使用一个独立的 Node.js 进程，改期时沿用该进程，取消或投递后退出。进程被终止时没有自动恢复，收件结果不明时也不会重复发送。
- 状态保存在 `~/.codex-timer/timers.sqlite`，可用 `CODEX_TIMER_HOME` 指定目录。投递完成后清空表中对应的正文值，保留时间与回执。正文会出现在 CLI 参数和会话历史中，请勿写入密钥。

## 离线验证

环境为 Node.js 22.18+、npm。已在 macOS 上测试。以下测试用替身模拟 CLI，运行测试不向真实会话发送消息。

```sh
npm ci --ignore-scripts
npm run check
npm test
```

## 复现 P0 固定探针

需要带有 [codex queue](https://learn.chatgpt.com/docs/developer-commands?surface=cli#codex-queue) 的本地 CLI。请使用和桌面应用相同的账号及 Codex 数据目录，保持 Mac 唤醒、桌面应用运行、测试会话已加载。这个样例只适合专门的测试对话。

1. 在桌面应用新建测试对话，替换下文的校验词，发送后等到回复 `P0-READY`。
2. 从该对话的链接取得 UUID。不要使用标题或最近一次对话。
3. 在仓库目录运行探针命令。若要指定 CLI 可执行文件，设置环境变量 `CODEX_BIN`。

> 只在本对话中记住校验词「山茶-4821」。这一轮只回 P0-READY。后续收到 P0-WAKE 和编号时，只回 P0-ACK、编号和首轮校验词，用空格分隔。全程不要调用任何工具，不要创建定时任务。

```sh
TEST_THREAD_ID='替换为测试会话的 UUID'
npm run --silent probe -- "$TEST_THREAD_ID" 15
```

启动器会打印一条 JSON，包含探针编号、到期时间和回执文件位置，随后退出。计时进程只投递一次固定格式的 `P0-WAKE <随机编号>`。预期在原对话看到 `P0-ACK <同一编号> 山茶-4821`。第二条消息不含校验词，因而可以验证上下文是否保留。

[探针客户端](src/probe.ts) 使用 `node src/mcp.ts --probe`，仅在此模式下暴露 `timer_probe`。临时目录下的回执只记录投递状态，`queued` 表示 CLI 确认入队，实际响应需要在目标对话中核对。

另见 [P0 桌面实测](docs/p0.md)和 [agent-cron 与 Snooze MCP 对比实测](docs/timer-comparison.md)。
