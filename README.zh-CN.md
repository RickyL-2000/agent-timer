# agent-timer

[English](README.md) · 简体中文 · [安装](#安装) · [MIT 许可](LICENSE)

**告诉 Codex 等什么，你就能接着聊。**

> `$agent-timer` 等训练跑完，帮我跑一遍 benchmark。

Codex 估计训练要跑 **10 小时**，设好本地计时器就结束这一轮。你可以在原对话里接着聊，不用创建 Schedule。

两小时后，你只说了一句“训练速度翻倍了”。Codex 核实进度，算出还剩 **4 小时**，主动把检查提前到 **第 6 小时**。

![你在聊天中提到训练提速，Codex 把检查从第 10 小时提前到第 6 小时。临近结束还剩 183 步，它又等了 16 秒，确认最终权重就绪后跑了一次 benchmark。](docs/media/training.zh-CN.gif)

*动图快进了等待过程。计时器实际运行，训练和 benchmark 均为模拟。[查看实测记录](docs/p2.md#模拟训练)*

🚧 **Alpha 测试中，目前仅支持 Codex，已在 macOS 上验证。** 想试试训练示例和分组侧栏，请[从 `main` 安装](#安装)。欢迎[反馈](https://github.com/RickyL-2000/agent-timer/issues)！

## 到点了，Codex 会做什么？

每个计时器到点后都会给原对话发一条可见消息。Codex 会结合最新的对话内容，按你当初的要求继续。

- **“10 分钟后查一次。”** 到点报告进度。即使任务还在跑，也不会再约下一次。
- **“等训练跑完，帮我跑一遍 benchmark。”** 训练还在正常推进时，Codex 可以重估剩余时间，再设一个计时器。确认训练正常结束、最终权重可用后，它才会跑 benchmark。如果训练失败、停滞或无法核实进度，[Skill](skills/agent-timer/SKILL.md) 会引导它停下来说明情况。

计时器本身不会轮询训练任务。如果训练提速了，你没在对话里提起，Codex 可能要到下次检查才会发现。这个例子需要 Codex 能查到训练进度，也知道怎么跑 benchmark。

## 什么时候适合用计时器？

| 你想做什么 | 适合用什么 |
| --- | --- |
| “训练还剩一分钟，我就在这儿等。” | 原生 [`sleep`](https://github.com/openai/codex/pull/55644) 让当前这轮继续等待，中途也能用 Steer 插话。 |
| “训练结束后跑 benchmark。我们先看看数据加载怎么优化。” | **agent-timer** 让你继续用原对话。预计完成时间变了，Codex 也能跟着改期。 |
| “每半小时查一次训练，直到结束。” | [Schedule](https://learn.chatgpt.com/docs/automations?surface=app#schedule-a-task-inside-a-chat) 按固定节奏检查，也可以沿用当前对话的上下文。 |
| “下午三点约团队一起评审结果。” | [日历插件](https://chatgpt.com/plugins/plugin_connector_1p_f8509de903288191b14a160c6c5d20b0) 把评审会安排到日历上。 |

只等一小会儿，可以让 Codex 自己选。想马上接着聊，就在请求里写上 `$agent-timer`。

<details>
<summary>桌面实测 · 在同一个对话里同时跑两个计时器</summary>

Codex 回答乘法题时，右边的两个计时器都在倒计时。你在计时开始后才告诉它新的步数。两个计时器先后到点，Codex 用新步数分别算出了 `A +372` 和 `B +34`。

![Codex 回答 323 时，两个计时器都还在跑。到点后，它分别用后来补充的步数计算增量。](docs/media/demo.zh-CN.gif)

根据[桌面实测记录](docs/p1.md)脱敏重绘，步数为模拟数据。

</details>

## 安装

需要 Codex 桌面端、Node.js 22.18+、npm 和支持 [`codex queue`](https://learn.chatgpt.com/docs/developer-commands?surface=cli#codex-queue) 的 Codex CLI。桌面端和 CLI 要使用同一账号和 Codex 数据目录。

[下载源码](https://github.com/RickyL-2000/agent-timer/archive/refs/heads/main.zip)，解压后双击 [install.command](install.command)。也可以在终端里安装。

```sh
git clone https://github.com/RickyL-2000/agent-timer.git
cd agent-timer
npm run setup
```

默认一起安装计时工具、Skill 和侧栏。侧栏需要 Codex CLI 和桌面端都支持本地插件。如果入口没出现或一直在加载，重启 Codex 再试。

**在新对话里试一下**

> `$agent-timer` 30 秒后，告诉我最后提到的颜色。现在是蓝色。

等 Codex 确认设好计时器，再发一句“改成绿色，到点再答”。时间一到，它应该回答 **绿色**。

**请让 Mac 保持唤醒，确保 Codex 正在运行、原对话已加载。** 本地倒计时不消耗模型 token。每次到点检查可能消耗模型额度，排队和推理也需要时间。便签会以用户消息的形式出现在对话里，请勿写入密钥。

<details>
<summary>更新、指定 CLI 或只给一个项目安装</summary>

通过 Git 安装的用户，先在仓库里运行 `git pull --ff-only`，再运行 `npm run setup`。如果用的是 ZIP，重新下载最新源码，解压后双击 `install.command`。

需要指定 CLI 时，使用 `CODEX_BIN=/absolute/path/to/codex npm run setup`。安装程序会把运行文件复制到 `~/.local/share/agent-timer/`，按锁文件安装运行依赖，注册用户级 MCP 服务 `agent-timer`，并把 Skill 链接到 `~/.agents/skills/agent-timer`。

只给一个项目安装时，可手动配置计时工具和 Skill，跳过用户级侧栏。在源码仓库运行 `npm ci --ignore-scripts`。将 `skills/agent-timer` 复制或链接到目标项目的 `.agents/skills/agent-timer`，再将下面的[项目级配置](https://developers.openai.com/codex/mcp/)加入该受信任项目的 `.codex/config.toml`，替换三个绝对路径。

```toml
[mcp_servers.agent-timer]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/agent-timer/src/mcp.ts"]

[mcp_servers.agent-timer.env]
CODEX_BIN = "/absolute/path/to/codex"
```

卸载手动配置的版本时，先取消待触发的计时器，再移除上面的配置和项目内的 Skill。

</details>

## 还剩多久？点一下就知道

点回复里的「查看计时器」，或在对话右侧选 **＋ → Agent Timer**。[侧栏](docs/media/sidebar.png)会把当前对话放在最上面，其他计时器按项目和对话分组。点对话名就能跳回去。你也可以直接把计时器延后 5 分钟或取消，不用发消息。

首次打开 `Timers.agenttimer` 时，若弹出提示，选择用 Agent Timer 打开。这个快捷文件不含任务内容。

侧栏跟随 Codex 的界面语言。中文环境显示简体中文，其他语言环境显示[英文](docs/media/sidebar.en.png)。便签保留原文。

## 计划变了，接着说就行

假设你说“10 分钟后查一次 GPU 利用率，等数据导出完了告诉我”。

| 你接着说 | Codex 可以怎么做 |
| --- | --- |
| “我们还在等什么？” | 列出两项检查和各自的剩余时间。 |
| “GPU 检查再往后推 5 分钟。” | 只推迟 GPU 检查，导出检查时间不变。 |
| “导出好了，文件我已经检查过了。” | 主动取消等待导出的计时器。 |
| “把那个取消吧。” | 如果两项都有可能，先问你指哪一个。 |

如果你约好“10 分钟后再复查一次”，即使中途说“现在看着正常”，计时器也应该保留。[查看对话实测](docs/p1.md)

## 卸载

双击 [uninstall.command](uninstall.command)，或在仓库根目录执行 `npm run remove`，然后重启 Codex。

卸载会取消当前数据库中**所有对话里尚未触发的计时器**，移除 MCP 注册、Skill 链接、侧栏插件及其本地来源、快捷文件和运行目录。本机历史记录和已经发到对话里的消息都会保留。

<details>
<summary>MCP 工具、投递和存储</summary>

| 工具 | 效果 |
| --- | --- |
| `set_timer(seconds, note)` | 在当前对话设置一次性计时器。宿主通过 `_meta.threadId` 提供会话 ID。 |
| `list_timers()` | 按到期顺序列出本对话中尚未触发的计时器，包含 ID、便签、UTC 到期时间和剩余秒数。 |
| `update_timer(id, seconds?, note?)` | 新的延时从修改时刻起算，只改便签会保留原时间。 |
| `cancel_timer(id)` | 取消尚未触发的计时器。已经开始投递或入队的消息无法撤回。 |

这四个工具只操作当前对话。侧栏插件 `agent-timer-view@timer-local` 使用同一份本地数据库，前台每 10 秒刷新列表，每秒更新倒计时。打开面板和刷新列表都不会向对话发消息。

侧栏通过本机 Codex CLI 查询项目名和有待执行计时器的对话标题，不请求对话历史。无法确定项目时，显示文件夹名或「未分组」。改名后点 **刷新** 即可更新。

每个计时器都会启动一个本地 Node.js 进程，到点后调用一次 `codex queue`。投递或取消后进程退出。进程被终止后不会自动恢复。延时范围为 1 至 2,147,483 秒，只支持整数。便签最多 4,096 个 UTF-16 代码单元。

便签内容会出现在 CLI 参数和对话历史中。默认数据库 `~/.agent-timer/timers.sqlite` 保留时间和回执，取消或投递结束后清空对应的便签内容。安装时可用 `AGENT_TIMER_HOME` 指定其他目录。

</details>

<details>
<summary>开发验证与实测记录</summary>

```sh
npm ci --ignore-scripts
npm run check
npm test
```

默认测试用替身模拟 CLI。另可运行 `npm run test:setup`，在临时用户目录里用真实 CLI 和 npm 验证安装、更新与卸载。两套测试都不会向对话发送消息。

[模拟训练](docs/p2.md#模拟训练) · [桌面探针](docs/p0.md) · [对话与计时器测试](docs/p1.md) · [与 agent-cron 和 Snooze MCP 的对比](docs/timer-comparison.md)

</details>
