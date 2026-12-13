# agent-timer

[English](README.md) · 简体中文 · [MIT 许可](LICENSE)

**让 Codex 到点回到原对话，继续刚才的任务。** 倒计时期间可以继续聊别的，Codex 回来时能看到这期间的新消息。每张便签只触发一次，不创建 Schedule。

**目前仅支持 Codex，已在 macOS 上验证。**

🚧 这个小工具还在测试和打磨中。遇到问题或有好点子，欢迎[提个 Issue](https://github.com/RickyL-2000/agent-timer/issues)！

> 用 `$agent-timer`，10 分钟后回来看看构建结果。如果失败，告诉我第一条报错。

![同一对话设置两个计时器。中途 Codex 回答了另一个问题，到点后用更新过的步数分别算出 A +372 和 B +34。](docs/media/demo.zh-CN.gif)

*15 秒演示。根据[桌面实测](docs/p1.md)的对话和时间记录脱敏、精简并重绘，步数为模拟数据。右侧倒计时用于说明过程。*

## 在 macOS 上为 Codex 安装

需要 Node.js 22.18+、npm、Codex 桌面端，以及支持 [`codex queue`](https://learn.chatgpt.com/docs/developer-commands?surface=cli#codex-queue) 的 CLI。桌面端和 CLI 要使用同一账号和 Codex 数据目录。

[下载源码](https://github.com/RickyL-2000/agent-timer/archive/refs/heads/main.zip)，解压后双击 [install.command](install.command)。也可以在终端里安装。

```sh
git clone https://github.com/RickyL-2000/agent-timer.git
cd agent-timer
npm run setup
```

重启 Codex，打开一个新对话。可以用这句话试一下。

> 用 `$agent-timer`，30 秒后回到这里，只回复「回来了」。设好就结束本轮，不创建 Schedule。

保持 Mac 唤醒、桌面端运行、对话已加载。到点后，原对话会先出现一条可见的便签，随后收到回复。排队和推理需要额外时间。**每次投递都可能开启新一轮对话，消耗模型额度。**

安装程序会把运行文件复制到 `~/.local/share/agent-timer/`，按锁文件安装运行依赖，注册用户级 MCP 服务 `agent_timer`，并把 [Skill](skills/agent-timer/SKILL.md) 链接到 `~/.agents/skills/agent-timer`。再次运行即可更新。需要指定 CLI 时，使用 `CODEX_BIN=/absolute/path/to/codex npm run setup`。

<details>
<summary>只想在一个项目里使用？</summary>

跳过用户级安装，在源码仓库运行 `npm ci --ignore-scripts`。将 `skills/agent-timer` 复制或链接到目标项目的 `.agents/skills/agent-timer`，再将下面的[项目级配置](https://developers.openai.com/codex/mcp/)加入该受信任项目的 `.codex/config.toml`，替换三个绝对路径。

```toml
[mcp_servers.agent_timer]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/agent-timer/src/mcp.ts"]

[mcp_servers.agent_timer.env]
CODEX_BIN = "/absolute/path/to/codex"
```

手动安装的项目要手动卸载。先取消待执行便签，再移除上面的配置和项目内的 Skill。

</details>

## 在对话里管理便签

| 你可以说 | MCP 工具 |
| --- | --- |
| “10 分钟后回来看看构建 A。” | `set_timer(seconds, note)` |
| “我们还在等什么？” | `list_timers()` |
| “A 改成从现在起 5 分钟后，只报失败。” | `update_timer(id, seconds?, note?)` |
| “取消 A 的检查。” | `cancel_timer(id)` |

计划变了，Skill 会引导 Codex 结合上下文判断。只为等一个结果，提前确认拿到就可以取消。约好到点再复查，提前看过也保留。如果“取消那个”可能指 A 或 B，就先问清楚。[查看实际对话测试](docs/p1.md)。

每张便签只属于创建它的对话，宿主通过 `_meta.threadId` 提供会话 ID。修改和取消都按便签 ID 操作。改期从修改时刻起算，只改正文会保留原时间。已经开始投递或入队的消息无法撤回。

## 卸载

双击 [uninstall.command](uninstall.command)，或在仓库根目录执行下面的命令，然后重启 Codex。

```sh
npm run remove
```

卸载会取消**当前计时数据库中所有对话的待执行便签**，移除 MCP 注册、Skill 链接和安装程序管理的运行目录。保留本机历史记录，已发出的消息仍会留在对话中。

## 工作方式

- 每张便签启动一个独立的本地 Node.js 进程。到点后，它用原会话 ID 和便签正文调用一次 `codex queue`。投递或取消后进程退出。进程被终止后不会自动恢复。
- 正文会作为用户消息出现在会话历史中，也会出现在 CLI 参数里。请勿写入密钥。默认数据库 `~/.agent-timer/timers.sqlite` 保留时间和回执，取消或投递结束后清空对应的正文字段。安装时可用 `AGENT_TIMER_HOME` 指定其他目录。
- 延时为 1 至 2,147,483 的整数秒，正文最多 4,096 个 UTF-16 单元。`list_timers` 按到期先后返回待执行便签、UTC 到期时间和剩余秒数。

## 开发验证

```sh
npm ci --ignore-scripts
npm run check
npm test
```

默认测试用替身模拟 CLI。另可运行 `npm run test:setup`，在临时用户目录里用真实 CLI 和 npm 验证安装、更新与卸载。两套测试都不会向对话发送消息。

更多实测 · [桌面探针](docs/p0.md) · [对话与计时器测试](docs/p1.md) · [与 agent-cron 和 Snooze MCP 的对比](docs/timer-comparison.md)
