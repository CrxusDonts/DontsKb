<p align="center">
  <img src="apps/web/public/favicon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">DontsApp</h1>

<p align="center"><strong>自托管的个人工作区，和 AI Agent 一起收集、研究、写作与发布</strong></p>

<p align="center">
  <a href="docs/examples/pi-agent-loop.md">调研示例</a> ·
  <a href="#和-agent-一起改稿">Agent</a> ·
  <a href="#系统架构">架构</a> ·
  <a href="docs/development.md#本地全栈启动">本地运行</a> ·
  <a href="docs/README.md">文档</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workspace-dark.png">
  <img src="docs/assets/workspace-light.png" width="100%" alt="DontsApp 工作区。左侧是后端研发笔记，中间是 Pi Agent 调用日志工具的时序图，右侧是对 turn_end 的讨论。">
</picture>

<p align="center"><sub>Web 工作区 · Pi Agent 源码笔记与模拟对话</sub></p>

<details>
<summary><strong>看 18 秒实录</strong> · 补一条追记，问问 Agent</summary>

<img src="docs/assets/inbox-agent.webp" width="100%" alt="打开收集箱卡片，追记在第一次 turn_end 时关闭 SSE 后没收到回答。Agent 引用这张卡片，建议等到 agent_end 再关闭连接。收起详情后回到原卡片。">

<p align="center"><sub><a href="docs/assets/inbox-agent.webp">查看原尺寸</a> · 示例卡片，真实模型回复。操作略有加速，已剪短等待时间。</sub></p>

</details>

读框架源码时，浏览器里开着十几个标签页，终端里有一段复现日志，聊天记录里还有个挺有说服力的解释。过了两周，再回头看笔记，最难找的往往是**当时凭什么得出这个结论**。

DontsApp 把网页摘录、自己的推演和 Agent 查到的依据放在同一个工作区。你可以从一张收集卡片写起，边读代码边画时序图，让 Agent 核对其中一段，最后把定稿发布到自己的博客。

## 一次源码调研，从两个事件开始

> 我想把 Pi Agent 的事件转成 SSE。用户只问了一次，为什么我收到了两次 `turn_end`？

假设用户问的是「这个请求为什么超时」。模型先调用工具读取日志，拿到堆栈后再分析原因。如果后端在第一个 `turn_end` 就关掉连接，页面会显示「已完成」，用户却连一句诊断建议都没看到。

**先留住证据。** 用[浏览器扩展](apps/browser-extension/README.md)把 [Pi 的 `runLoop`](https://github.com/earendil-works/pi/blob/main/packages/agent/src/agent-loop.ts) 中处理工具结果的几行收到卡片里。回到终端复现问题，把脱敏的事件顺序追记在同一张卡片下。以后搜 `turn_end`，能同时找到摘录和自己的实验记录。

**再画出调用顺序。** 把卡片转成文章，用 Mermaid 画出模型、Agent Loop 和日志工具之间的消息。关键在于两条相邻的箭头。第一轮结束时，工具已把堆栈交给循环，模型要等下一次请求才看得到它。

**最后拿反例检验结论。** 在编辑器旁打开 Agent，附上源码摘录和当前文章，追问「如果工具成功返回，但第二轮推理被取消，这次任务算成功吗？」按 [Pi 的退出分支](https://github.com/earendil-works/pi/blob/main/packages/agent/src/agent-loop.ts#L232-L246)，运行中止时也会发出 `agent_end`。这就给事件消费者多补了一条值得测试的路径。

[阅读完整示例《Pi Agent 的工具调用循环》](docs/examples/pi-agent-loop.md) · [收集卡片](docs/capture-cards.md) · [搜索与版本对比](docs/navigation-and-history.md)

## 和 Agent 一起改稿

> 只改「待验证的假设」里那句话，分清 `turn_end` 和 `agent_end`。保留代码和时序图。

```diff
- 收到 turn_end，就可以把任务标记为完成。
+ turn_end 表示本轮结束。
+ 收到 agent_end 后，再判断任务成败。
```

默认审批下，Agent 先把改动交给你审阅。假设它读到的是第 7 版，确认时后端还会再检查一次修订号。另一台设备已经保存了第 8 版时，旧提案会停在冲突处，等你基于最新正文重新处理。

![DontsApp 的改稿时序。模型读取第 7 版文章并提议修正 turn_end 的说明，开发者确认后，后端保存第 8 版并把回执交还模型。](docs/assets/agent-sequence.svg)

这次改稿由 **DontsApp 的内置 Agent** 执行。它在 Java 后端通过 AgentScope 调用模型和工具，Pi 是笔记里的研究对象。等待你确认时，后端保留工具调用的进度，释放执行租约。确认后，保存回执会配回原来的调用，模型据此继续回答。

[跟着这次改稿读源码](docs/internal-agent.md#一次改稿经过哪些代码) · [系统提示词](backend/agent/src/main/resources/agent-prompts/core.md) · [工具目录](docs/designs/agent-tool-contract-audit.md#内置-agent-工具逐项决定)

### 如果调研要持续几天

| 你想继续做的事 | 工作区里可以怎么做 |
| --- | --- |
| 对比实现 | 让[只读子 Agent](docs/designs/agent-subagents.md) 分头读已收进知识库的资料，主对话汇总差异。打开某个子任务可以看它读过的材料。 |
| 另开分支 | 从一条历史消息另开对话，单独讨论取消、重试或断线恢复，原会话继续写主文。 |
| 复用方法 | 用 `SKILL.md` 写下「找入口、画调用链、列失败路径、给出源码依据」的阅读方法，下次用 `/` 选用。 |
| 压缩对话 | 用 `/compact` 指定要保留的源码链接、结论和待验证假设。原始聊天记录仍可翻阅。[上下文压缩](docs/designs/agent-context-compaction.md) |
| 扩展工具 | 可选接入 Tavily 检索网页、通过 [MCP](docs/designs/agent-mcp-connections.md) 查询已授权的服务，或在 [E2B 沙箱](backend/docs/features/agent-sandbox.md)里跑脚本、生成文件。 |

## 从故障复盘找回当初的设计依据

写 Pi Agent 笔记时，顺手引用已有的《SSE 断线与续传》。几个月后排查另一个服务的流式响应，打开那篇 SSE 笔记，就能从反向链接回到当时的时序图，看看上一次是在哪个事件上关早了连接。

- **组织文章。** 页面树适合按项目整理，标签让同一主题跨项目聚合。输入 `[[` 引用已有页面，详情栏能看到哪些文章引用了它。
- **把解释留在正文里。** 代码块旁边可以放表格、折叠段落、思维导图和图表。想让读者自己调参数，还可以嵌入一段在隔离环境运行的交互式 HTML。
- **保留推演过程。** 编辑先写本机草稿，再提交服务器。找回被删掉的段落时，可以对照历史版本。恢复旧稿会产生一个新修订，期间的版本仍然可查。

## 给同事看草稿，给读者看定稿

同事帮忙检查事件顺序时，发一条**单篇分享链接**。持有有效链接的人无需登录，每次打开都能读到最新保存的版本。审阅结束后，可以关闭链接或换一个新地址。

结论稳定后，把文章发布到**个人博客**。博客保留发布时的快照。第二天继续补实验或改代码，读者看到的仍是原来的版本，直到你再次发布。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/blog-preview-dark.png">
  <img src="docs/assets/blog-preview-light.png" width="100%" alt="Pi Agent 技术笔记的博客发布预览，展示修正后的事件判断、TypeScript 代码和章节目录。">
</picture>

<p align="center"><sub>同一篇笔记的博客预览 · 示例内容，未对外发布</sub></p>

博客有独立的阅读排版、文章目录、标签、归档、搜索和 RSS。分享链接和博客分别控制访问，撤回一边不会关闭另一边。[了解分享、发布快照和附件授权](docs/personal-blog.md)

## 从浏览器、手机和终端接入

[Web](apps/web/README.md) 和 [macOS](apps/flutter_client/README.md) 适合并排阅读文章与对话。[Android](docs/android.md) 可以接收系统分享，折叠屏展开后能同时查看目录和正文。任务由服务器执行，离开桌面后，可以在手机上接着看进度、审阅提案。

在终端里，完成设备授权后可以直接检索刚才的材料。

```sh
dontskb search 'turn_end' --scope all
```

[CLI](docs/cli.md) 随包提供收集、调研、收集箱整理、文章编辑和导入导出五项技能，供外部编码助手使用。自己的工具也可以通过 [TypeScript SDK](packages/sdk/README.md) 读取原生内容、预览局部编辑和提交修订。

## 系统架构

DontsApp 采用 Java 25 与 Spring Boot 构建模块化单体。身份、附件、知识库、收集、博客与 Agent 由同一个应用装配和交付。Web 与 Flutter 共用 Tiptap 块编辑器，各端按同一份 [OpenAPI](backend/backend-app/src/main/resources/static/openapi.yaml) 接入。

![工作区、自动化工具和公开阅读页连接同一个 Java 后端，PostgreSQL 保存正文与历史，Redis 管理会话和缓存，私有 S3 保存文件。](docs/assets/system-map.svg)

### 三个值得从源码里追的问题

**改一个段落，为什么搜索和反向链接也能跟着更新？** 正文以版本化 Tiptap JSON 保存，块有稳定的 `blockId`。知识库在同一事务里提交正文、修订历史和搜索、链接所需的数据。[保存时序与事务边界](docs/document-save.md) · [块级变更](docs/content-changes-api.md)

**浏览器断线，后台为什么还能继续跑？** 发送消息时，服务端在同一事务里记录消息和排队任务。Worker 领取任务后独立执行。客户端可从已处理的序号续订 SSE，缺失事件时用快照恢复。[图解前后端协议](docs/agent-protocol.md) · [后台执行与租约](backend/docs/agent-runtime.md) · [AgentWorker](backend/agent/src/main/java/com/donts/backend/agent/infrastructure/execution/task/AgentWorker.java)

**怎么知道文章真的改了？** 写入由知识库服务核对修订并提交。Agent 通过操作回执确认结果，恢复执行时把回执交还给原工具调用。即使开启 Bypass，发布博客和创建对外分享仍要人工确认。[审批与恢复](docs/internal-agent.md#哪些事需要我决定) · [ProposalDecisions](backend/agent/src/main/java/com/donts/backend/agent/application/approval/ProposalDecisions.java)

## 开始使用

有自己的服务后，可以先[写一篇文章](docs/user-guide.md)，再按需[接入模型](docs/internal-agent.md#第一次使用)。收集、编辑、检索和发布都可以独立使用。启用外部服务前，请先了解[哪些内容会发送给模型、代理和工具](docs/internal-agent.md#数据会发到哪里)。

| 从哪里开始 | 入口 |
| --- | --- |
| 在本机跑起项目 | [全栈开发环境](docs/development.md#本地全栈启动) · [Java 后端](backend/README.md) |
| 部署并保管自己的数据 | [自托管](docs/operations.md) · [联合备份与恢复](backend/docs/operations.md#停写式联合备份与空目标恢复) · [内容导入导出](docs/imports-and-trash.md) |
| 阅读和修改代码 | [架构与模块](docs/architecture.md) · [测试与隔离环境](docs/testing-and-environments.md) · [提交约定](docs/commit-convention.md) · [全部文档](docs/README.md) |

---

<sub>当前仓库尚未附带开源许可证。</sub>
