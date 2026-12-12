# Agent 工作区

[文档](README.md) / [个人 Agent](internal-agent.md) / Web 与 Flutter

**切到别的页面，又回到这次任务时，应当看到什么？** 编辑中的文字来自本机草稿，正在发送的消息按 `operationId` 与回执合并，已受理的任务按会话快照和增量事件还原。这三个阶段分别有自己的数据来源。

[图解一次请求和两次排队](agent-protocol.md) · [查看完整报文](examples/agent-edit.json) · [查阅 API](agent-runtime.md#核心接口速查)

## 打开对话

- **Web** 的 [Agent 完整页](../apps/web/src/features/personal-agent/agent-page.tsx)和文章右侧面板复用会话逻辑。完整页不重复挂载面板。在侧栏打开文件或产物时可以定位到完整页的对应任务。
- **Flutter** 从 [Agent 首页](../apps/flutter_client/lib/features/agent/agent_home.dart)发起对话。桌面可并排阅读，窄屏用自适应面板逐层查看材料、执行详情和设置。Android 首屏与导航见 [Android 客户端](android.md)。
- **跨端定位**使用会话、任务和提案 ID。Web 支持 `/agent?c=<conversationId>&task=<taskId>&proposal=<proposalId>`。定时任务的单次运行同样可以回到原会话。定位到提案后仍由用户决定是否确认。

界面的颜色和文字层级见[设计系统](design/design-system.md)。Web 基础组件来自 `@dontskb/ui/kit`，执行过程、引用和上下文表盘使用 [Cuelark 组件](../apps/web/src/features/personal-agent/cuelark/UPSTREAM.md)。

## 从输入到回执

在 Web 文章侧栏里新开对话，输入框会显示一条可移除的文章引用。直接问“这篇笔记里最多重试几次？”就能用到它。还没开始起草时，引用随当前文章切换。开始输入后，草稿保留当时看到的引用和修订号。手动移除引用、恢复已有草稿或接着聊时，界面不会自动追加文章。切回某篇文章时，侧栏记住的是这篇文章上次选择的对话。

| 时机 | 客户端怎么做 |
| --- | --- |
| 还没发送 | 首页和新对话共用起草内容。已有会话的输入草稿按 API origin、账号与会话隔离。用 `@` 添加引用、`/` 选择技能或执行 `/compact`，在模型选择器里调整支持的思考强度。 |
| 点了发送 | 首条消息触发建会话。先显示本地消息，服务器受理后合并回执。发出后继续输入的下一条草稿独立保留。请求结果未知时，用原操作 ID 核实或重试。 |
| 前一轮还在跑 | 新请求可排队，排队中的文字能修改或移除。要调整当前目标，可把纯文字补充给当前任务。附件、引用和技能随独立任务发送。 |
| 等待决定 | 区分提案、问题和授权。切换会话审批模式时同步 `approval_mode_changed`，发送携带 `expectedApprovalMode`。账号默认值只影响新会话。[审批范围](internal-agent.md#哪些事需要我决定) |
| 想修改上一条 | 仅在最近一轮符合条件时显示「编辑」。暂存当前草稿，回填有效目标与可恢复引用。取消后恢复草稿，提交时带上 `replaceTaskId` 和 `replaceTaskRevision`。遇到 `409` 保留输入。已落库的文章、计划和记忆不会随替换自动撤销。 |

## 在 Web 上核对一次修改

以“预发的回调超时改为 6 秒，生产保持 3 秒”为例。勾选「本次只读」时，限制覆盖本次任务及其补充和继续。在同一对话发送新任务时单独选择权限。

| 看到什么 | 怎样判断结果 |
| --- | --- |
| 查看差异 | 待确认的正文修改优先展示增删行，检查是否只改了预发。新建文章默认预览全文。图表、作品和没有文字差异的排版变更优先看预览。 |
| 同一篇文章有多份提案 | 切换时看标题前的状态。补充要求使旧提案取消，主动放弃的提案显示为已拒绝。点开历史提案可以回看，实际保存结果以回执为准。 |
| 文章已更新 | 旧提案未应用。「起草重试请求」会把重新读取最新版并保留其他改动的要求填进输入框。检查后自行发送，新提案仍需按当前审批模式处理。 |

任务还在运行时，可以在输入框上方的「待处理任务」里编辑或移除排队的消息。比如“生产保持 3 秒”需要马上生效，点「补充到当前任务」。继续留在队列里则会作为新任务执行。编辑队列时，输入框里未发送的草稿会保留。[桌面和窄屏验收](../apps/web/scripts/agent-queue-acceptance.mjs)同时检查两条排队消息占用的高度、刷新恢复和草稿保留。

## 读懂一轮回答

执行记录按任务归组。先看服务端给出的动作标题、分类、路径和退出码，再按需展开参数与结果。同类只读调用可以合并显示。子任务有独立的状态与操作，主任务仍负责最终交付。

| 看到的内容 | 打开后读到什么 |
| --- | --- |
| 用户消息上的文章 | 发送时的标题、用途与版本留在消息上。进入原文需要当前访问权限。 |
| 回答中的来源 | `dontskb-material:` 指向任务读取过的材料，可从[材料预览](../apps/web/src/features/personal-agent/workspace/inline-material-preview.tsx)分页阅读。 |
| 回答中的文章、收集卡片或文件 | `dontskb-ref:` 链接用于打开对应对象，不能单凭链接认定它是回答的证据。参见 [Web](../apps/web/src/features/personal-agent/messages/inline-work-ref-chip.tsx) 和 [Flutter](../apps/flutter_client/lib/features/agent/agent_inline_ref.dart) 的行内展示。 |
| 上下文表盘 | 快照与事件中的 `contextUsage` 提供占用和用量统计。需要整理历史时，从表盘提示或 `/` 菜单回到输入框执行[会话压缩](designs/agent-context-compaction.md)。 |

**把回答带到别处。** Web 保留引用文字，点编号可查看当时读到的资料。「复制回答」保留 Markdown 和普通链接，将正文中的内部引用和工作区链接转为可读文字。代码示例原样保留。

**阅读和复制公式。** Web 按需加载 KaTeX，将 `\(…\)`、`\[…\]` 和 `$$…$$` 中的公式显示为 MathML。复制回答时保留公式源码。无法解析的公式显示原文，单个美元符号表示的金额、Shell 变量及代码示例按普通 Markdown 处理。

Web 概览分别统计产物、文件和资料。回答结束后，普通代码块上的「下载到本地」把这一段文字保存在浏览器本地。标记为 `md` 或 `markdown` 的块保存为 `.md`，其他代码按 `.txt` 保存。这个动作不上传附件，也不产生服务端文件交付回执。

## 停止后还能看到什么

比如查阅 PiAgent 笔记时点了停止。若只执行了搜索，Web 和 Flutter 显示「已停止 · 尚未生成回答」。已有回答文字时显示「已停止 · 已保留生成的回答」。两端都能在执行详情里查看这轮使用的模型（服务端有记录时）。

停止后不再把回答列为待处理。其他未交付项标为未完成，结果未知的外部操作仍需核实。已经保存的文章不会因停止而撤回。是否可以继续取决于[任务状态和恢复权限](agent-protocol.md#换条路径任务会停在哪里)。

## 断线后怎样恢复

先取快照，再从快照的 `sequence` 续订。遇到序列缺口或过期游标时重取快照。服务端每 15 秒保活，24 秒轮换连接。两端观察器约 30 秒无响应后重连，退避为 1–15 秒。遇到 `401/403/404` 停止重连。离开会话只会断开观察，主动停止要发送取消请求。

Flutter 流式接收超时为 45 秒。两端手动压缩都为同步响应预留 105 秒。Flutter 的 MCP 写入确认与工具探测预留 40 秒，博客元数据建议预留 55 秒。排查超时时，应先区分普通 HTTP、事件流和后台任务三者的状态。

| 排查方向 | Web | Flutter |
| --- | --- | --- |
| 发送、草稿和回执 | [任务操作](../apps/web/src/features/personal-agent/runtime/use-agent-task-actions.ts) · [待发送消息](../apps/web/src/features/personal-agent/runtime/pending-messages.ts) | [任务请求](../apps/flutter_client/lib/features/agent/agent_task_requests.dart) · [待确认请求存储](../apps/flutter_client/lib/features/agent/agent_submission_store.dart) |
| 快照与事件合并 | [API](../apps/web/src/features/personal-agent/personal-agent-api.ts) · [会话订阅](../apps/web/src/features/personal-agent/runtime/use-conversation-stream.ts) | [会话观察器](../apps/flutter_client/lib/features/agent/agent_conversation_observer.dart) |
| 回答顺序与阅读位置 | [流式合并](../apps/web/src/features/personal-agent/runtime/task-stream-reconcile.ts) · [消息](../apps/web/src/features/personal-agent/messages/) | [组装](../apps/flutter_client/lib/features/agent/agent_transcript.dart) · [列表](../apps/flutter_client/lib/features/agent/agent_thread_view.dart) · [单轮](../apps/flutter_client/lib/features/agent/agent_run_turn.dart) |

## 复现跨端验收

在根目录准备当前 Java 构建、固定 Flutter SDK、Web 依赖和可用于隔离测试的 Docker。以下命令创建临时账号、数据库、对象存储和可控模型服务。每次执行使用独立资源。

```sh
python3 apps/flutter_client/scripts/test_java_workspace.py --agent-review \
  --jar backend/backend-app/target/donts-backend.jar --flutter "$(command -v flutter)"
```

脚本向隔离账号写入文章和一次定时运行，通过 Java API 等待运行完成，再输出私有配置文件的位置。Web 和原生端可使用同一份测试数据，对照首页、会话、计划目录以及单次运行详情。配置含临时账号口令，勿纳入截图和提交。结束脚本会释放本次创建的服务。

原生首发验收将网络受理分为三个可控阶段，检查发送反馈、正在输入的草稿、确认后的用户消息、文章访问状态和运行深链。在同一命令中把 `--agent-review` 改为 `--agent-first-send` 即可在 macOS 上运行。额外传入 `--android-emulator <序列号>` 可在专用 Android 模拟器上运行，测试会安装调试版应用。浏览器的执行长列表、审批、产物与模型选择场景见[测试说明](testing-and-environments.md)。
