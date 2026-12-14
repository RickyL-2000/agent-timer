# agent-timer

[English](README.md) · 简体中文 · [安装](#安装) · [MIT 许可](LICENSE)

**告诉 Codex 等什么，你就能接着聊。**

> `$agent-timer` 等这次训练成功，帮我跑一遍冒烟测试。

Codex 会根据进度估算什么时候回来，设好本地计时器就结束这一轮。你可以在原对话里聊别的，无需创建 Schedule。

在一次[模拟训练](docs/p2.md#模拟训练)中，Codex 先设了 **10 小时**的计时器。跑了两小时，我们说训练速度翻倍了。Codex 核实后算出**还剩 4 小时**，主动把检查时间提前到了第 6 小时。

🚧 **目前仅支持 Codex，已在 macOS 上验证，仍在测试中。** 训练示例和分组侧栏请从 [`main` 安装](#安装)。欢迎[提个 Issue](https://github.com/RickyL-2000/agent-timer/issues)！

## 到点了，Codex 会做什么？

每个计时器只往原对话投递一条可见便签。接下来怎么做，取决于你当初怎么说。

- **“10 分钟后查一次。”** 到点报告进度，即使还在跑也不再约下一次。
- **“训练成功后跑测试。”** Codex 会先核实结果。如果训练仍在推进，它可以根据最新进度再约一次检查。失败、停滞或查不清时，[Skill](skills/agent-timer/SKILL.md) 会引导它停下来说明情况。

本地倒计时不消耗模型 token。Codex 在聊天或到点检查时才会获知新进度。这个例子需要它能查询训练状态，也知道怎么跑测试。

## 什么时候适合用计时器？

| 你想做什么 | 适合用什么 |
| --- | --- |
| “构建还有一分钟，我就在这儿等结果。” | 原生 [`sleep`](https://github.com/openai/codex/pull/55644) 让当前这一轮继续等待，中途也能用 Steer 插话。 |
| “训练成功后跑测试。我们先聊聊数据加载怎么优化。” | **agent-timer** 让你继续用这个对话。每个倒计时都能独立改期、取消。 |
| “每半小时查一次训练，直到结束。” | [Schedule](https://learn.chatgpt.com/docs/automations?surface=app#schedule-a-task-inside-a-chat) 按固定节奏检查，也可以沿用当前对话的上下文。 |
| “下午三点约团队一起评审结果。” | [日历插件](https://chatgpt.com/plugins/plugin_connector_1p_f8509de903288191b14a160c6c5d20b0) 把评审会安排到日历上。 |

只等一小会儿，可以让 Codex 自己选。想马上接着聊，就在请求里写上 `$agent-timer`。

<details>
<summary>使用示例 · 构建重跑了，会查哪一次？</summary>

> `$agent-timer` 10 分钟后回来看看最新的构建。要是失败了，帮我找出第一条报错。

设好计时器时，构建 **#42** 还在跑。你说了句“重跑了，现在是 **#43**”，又聊起了别的。到点后，Codex 查的是 **#43**。

![三步情景演示。约好十分钟后查构建，中途换了构建又聊了别的，Codex 到点回来找出了新构建 #43 的第一条报错。](docs/media/build.zh-CN.gif)

*[放大看 15 秒情景演示](docs/media/build.zh-CN.gif) · 示例假设 Codex 可以读取构建日志。*

</details>

<details>
<summary>桌面实测 · 在同一个对话里同时跑两个计时器</summary>

留意右边的倒计时。Codex 回答乘法题时，两个计时器都在继续。新步数是**开始计时之后**才告诉它的，它回来时用这些新数字分两次算出了 `A +372` 和 `B +34`。

![Codex 回答 323 时，两个计时器都还在跑。到点后，它分别用后来补充的步数计算增量。](docs/media/demo.zh-CN.gif)

根据[桌面实测记录](docs/p1.md)脱敏重绘，步数为模拟数据。

</details>

## 还剩多久？点一下就知道

点回复里的 **查看计时器**，或在对话右侧选 **＋ → Agent Timer**。[侧栏](docs/media/sidebar.png)把当前对话放在最上面，其他计时器按项目和对话分组。点对话名就能跳回去，不用再发消息。

在侧栏里可以直接 **延后 5 分钟** 或 **取消**。首次打开 `Timers.agenttimer` 时，若弹出提示，选择用 Agent Timer 打开。这个快捷文件不包含任何任务内容。

侧栏跟随 Codex 的界面语言。中文环境显示简体中文，其他语言环境显示[英文](docs/media/sidebar.en.png)。便签保留原文。

## 计划变了，接着说就行

假设你说“10 分钟后查构建，20 分钟后查导出”。[Skill](skills/agent-timer/SKILL.md) 会引导 Codex 根据后续对话调整计时器。

| 你接着说 | Codex 可以怎么做 |
| --- | --- |
| “我们还在等什么？” | 列出两项检查和各自的剩余时间。 |
| “构建再往后推 5 分钟。” | 只推迟构建检查，导出时间不变。 |
| “导出好了，文件我打开看过了，没问题。” | 如果原来只是在等文件，主动取消导出检查。 |
| “把那个取消吧。” | 如果两项都有可能，先问你指哪一个。 |

如果你特意约好“10 分钟后**再复查一次**”，中途说“现在看着正常”，计时器就该保留。[查看对话实测](docs/p1.md)

## 安装

需要 Codex 桌面端、Node.js 22.18+、npm 和支持 [`codex queue`](https://learn.chatgpt.com/docs/developer-commands?surface=cli#codex-queue) 的 CLI。桌面端和 CLI 要使用同一账号和 Codex 数据目录。

[下载源码](https://github.com/RickyL-2000/agent-timer/archive/refs/heads/main.zip)，解压后双击 [install.command](install.command)。也可以在终端里安装。

```sh
git clone https://github.com/RickyL-2000/agent-timer.git
cd agent-timer
npm run setup
```

默认一起安装计时工具、Skill 和侧栏。侧栏需要支持本地插件的 Codex CLI 和桌面端。先在新对话里试试，如果入口没出现或一直在加载，再重启 Codex。

> `$agent-timer` 30 秒后告诉我，我最后提到的颜色是什么。现在是蓝色。

等它确认后，再发一句“改成绿色，到点再答”。等计时结束，看看它回来时回答的是不是**绿色**。

**请保持 Mac 唤醒、Codex 运行、对话已加载。** 每次到点检查都会在对话里留下一条可见的用户消息，可能消耗模型额度。排队和推理需要额外时间。请勿在便签中写入密钥。

<details>
<summary>更新、指定 CLI 或只给一个项目安装</summary>

再次运行 `npm run setup` 即可更新。需要指定 CLI 时，使用 `CODEX_BIN=/absolute/path/to/codex npm run setup`。安装程序会把运行文件复制到 `~/.local/share/agent-timer/`，按锁文件安装运行依赖，注册用户级 MCP 服务 `agent-timer`，并把 Skill 链接到 `~/.agents/skills/agent-timer`。

只给一个项目安装时，可手动配置计时工具和 Skill，跳过用户级侧栏。在源码仓库运行 `npm ci --ignore-scripts`。将 `skills/agent-timer` 复制或链接到目标项目的 `.agents/skills/agent-timer`，再将下面的[项目级配置](https://developers.openai.com/codex/mcp/)加入该受信任项目的 `.codex/config.toml`，替换三个绝对路径。

```toml
[mcp_servers.agent-timer]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/agent-timer/src/mcp.ts"]

[mcp_servers.agent-timer.env]
CODEX_BIN = "/absolute/path/to/codex"
```

手动安装的项目要手动卸载。先取消待执行便签，再移除上面的配置和项目内的 Skill。

</details>

## 卸载

双击 [uninstall.command](uninstall.command)，或在仓库根目录执行 `npm run remove`，然后重启 Codex。

卸载会取消**当前计时数据库中所有对话的待执行便签**，移除 MCP 注册、Skill 链接、侧栏插件及其本地来源、快捷文件和运行目录。保留本机历史记录，已发出的消息仍会留在对话中。

<details>
<summary>MCP 工具、投递和存储</summary>

| 工具 | 效果 |
| --- | --- |
| `set_timer(seconds, note)` | 在当前对话设置一次性便签。会话 ID 由宿主通过 `_meta.threadId` 提供。 |
| `list_timers()` | 按到期顺序列出本对话的待执行便签，包含 ID、正文、UTC 到期时间和剩余秒数。 |
| `update_timer(id, seconds?, note?)` | 改期从修改时刻起算，只改正文会保留原时间。 |
| `cancel_timer(id)` | 取消待执行便签。已经开始投递或入队的消息无法撤回。 |

这四个工具只操作当前对话。侧栏插件 `agent-timer-view@timer-local` 使用同一份本地数据库，前台每 10 秒刷新列表，每秒更新倒计时。打开面板和刷新列表都不会向对话发消息。

侧栏通过本机 Codex CLI 查询项目名和有待执行计时器的对话标题，不请求对话历史。无法确定项目时，显示文件夹名或「未分组」。改名后点 **刷新** 即可更新。

每张便签启动一个本地 Node.js 进程，到点后调用一次 `codex queue`。投递或取消后进程退出。进程被终止后不会自动恢复。延时为 1 至 2,147,483 的整数秒，正文最多 4,096 个 UTF-16 单元。

正文会出现在 CLI 参数和会话历史中。默认数据库 `~/.agent-timer/timers.sqlite` 保留时间和回执，取消或投递结束后清空对应的正文字段。安装时可用 `AGENT_TIMER_HOME` 指定其他目录。

</details>

<details>
<summary>开发验证与实测记录</summary>

```sh
npm ci --ignore-scripts
npm run check
npm test
```

默认测试用替身模拟 CLI。另可运行 `npm run test:setup`，在临时用户目录里用真实 CLI 和 npm 验证安装、更新与卸载。两套测试都不会向对话发送消息。

[桌面探针](docs/p0.md) · [对话与计时器测试](docs/p1.md) · [与 agent-cron 和 Snooze MCP 的对比](docs/timer-comparison.md)

</details>
