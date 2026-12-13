# codex-timer

本地 P0 验证。让已经打开、当前空闲的 Codex 桌面对话在指定延时后自动继续，整个过程不创建 Schedule。

**实测可行。** 本地计时进程到点后调用 `codex queue`，桌面应用从队列取出消息并运行原对话。探针在历史里显示为一条用户消息，可能消耗模型额度。详见[桌面实测记录](docs/p0.md)。

另见 [agent-cron 与 Snooze MCP 对比实测](docs/timer-comparison.md)，覆盖多计时器、倒计时中继续聊天、按上下文改期和取消、误取消及断线补发。对比使用独立的测试环境，本仓库的 P0 仍只发送固定探针。

## 离线验证

环境为 Node.js 22.18+、npm。已在 macOS 上测试。以下测试用替身模拟 CLI，运行测试不向真实会话发送消息。

```sh
npm ci --ignore-scripts
npm run check
npm test
```

## 复现实测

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

## 组件与边界

- [测试客户端](src/probe.ts) 把测试会话 ID 放进请求元数据，调用本地 stdio MCP 后关闭连接。它不会改动用户的 MCP 配置。
- [MCP 服务](src/mcp.ts) 提供 `timer_probe`，工具参数只有整数秒数。目标从宿主传入的 `_meta.threadId` 读取，缺少 ID 会拒绝执行。需要单独启动服务时用 `node src/mcp.ts`。
- [计时器](src/timer.ts) 等到独立工作进程确认计时后返回。[工作进程](src/worker.ts) 到点后以参数数组执行一次 CLI，随后退出。没有常驻服务、自动重试、额外 App Server 或数据库写入代码。
- 回执存储在当前用户的临时目录，含测试会话 ID。`armed` 表示已开始计时，`queued` 表示 CLI 已确认入队，`unknown` 表示无法确认，`failed` 表示找不到 CLI。要验证唤醒成功，请核对桌面端新一轮的实际回复。
- P0 不接受自定义指令，不提供取消、周期触发或重启恢复。计时进程被终止时可能没有最新回执。桌面退出、会话卸载、机器休眠及多设备场景均未验收。
