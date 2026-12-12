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

| 时机 | 客户端怎么做 |
| --- | --- |
| 还没发送 | 首页和新对话共用起草内容。已有会话的输入草稿按 API origin、账号与会话隔离。用 `@` 添加引用、`/` 选择技能或执行 `/compact`，在模型选择器里调整支持的思考强度。 |
| 点了发送 | 首条消息触发建会话。先显示本地消息，服务器受理后合并回执。发出后继续输入的下一条草稿独立保留。请求结果未知时，用原操作 ID 核实或重试。 |
| 前一轮还在跑 | 新请求可排队，排队中的文字能修改或移除。要调整当前目标，可把纯文字补充给当前任务。附件、引用和技能随独立任务发送。 |
| 等待决定 | 区分提案、问题和授权。切换会话审批模式时同步 `approval_mode_changed`，发送携带 `expectedApprovalMode`。账号默认值只影响新会话。[审批范围](internal-agent.md#哪些事需要我决定) |
| 想修改上一条 | 仅在最近一轮符合条件时显示「编辑」。暂存当前草稿，回填有效目标与可恢复引用。取消后恢复草稿，提交时带上 `replaceTaskId` 和 `replaceTaskRevision`。遇到 `409` 保留输入。已落库的文章、计划和记忆不会随替换自动撤销。 |

## 读懂一轮回答

执行记录按任务归组。先看服务端给出的动作标题、分类、路径和退出码，再按需展开参数与结果。同类只读调用可以合并显示。子任务有独立的状态与操作，主任务仍负责最终交付。

| 看到的内容 | 打开后读到什么 |
| --- | --- |
| 用户消息上的文章 | 发送时的标题、用途与版本留在消息上。进入原文需要当前访问权限。 |
| 回答中的来源 | `dontskb-material:` 指向任务读取过的材料，可从[材料预览](../apps/web/src/features/personal-agent/workspace/inline-material-preview.tsx)分页阅读。 |
| 回答中的文章、收集卡片或文件 | `dontskb-ref:` 链接用于打开对应对象，不能单凭链接认定它是回答的证据。参见 [Web](../apps/web/src/features/personal-agent/messages/inline-work-ref-chip.tsx) 和 [Flutter](../apps/flutter_client/lib/features/agent/agent_inline_ref.dart) 的行内展示。 |
| 上下文表盘 | 快照与事件中的 `contextUsage` 提供占用和用量统计。需要整理历史时，从表盘提示或 `/` 菜单回到输入框执行[会话压缩](designs/agent-context-compaction.md)。 |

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
