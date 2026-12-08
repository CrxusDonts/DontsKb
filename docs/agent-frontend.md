# Agent 工作区

[首页](../README.md) / [文档中心](README.md) / 个人 Agent

Web 是交互基准。Web 与 Flutter 端的 Agent 均遵循 [Native 设计系统](design/design-system.md)（Native 液态玻璃，视觉母本见 [DESIGN.md](../DESIGN.md)），沿用工作区主题的背景、边框、强调色和状态色。Web 基础原语统一收口至 `@dontskb/ui/kit`（无 `gsap` 依赖，保留第三层级弱文字令牌与统一字号阶梯），`cuelark/` 仅承载 Agent 领域复合组件。会话阅读区以用户消息、执行记录和回答为主，产物按需打开；在 `/agent` 完整页禁止重复挂载右侧 `AgentPanel`，侧栏面板内的产物与文件卡片可直接跳转至完整页对应任务。Flutter 用原生控件呈现相同结构，桌面支持并排阅读，窄屏通过自适应 `BottomSheet`（`showAgentAdaptiveSheet`）与 `PopScope` 逐层返回承载详情。Web 的 Cuelark 源文件、固定版本、许可证和本地改动见[上游清单](../apps/web/src/features/personal-agent/cuelark/UPSTREAM.md)。

| 操作 | 客户端行为与数据来源 |
| --- | --- |
| 回首页、新对话、打开历史 | 桌面端 Web 与 Flutter 共用唯一常驻外层左侧栏（顶部固定衬线 `DontsKb` 字标、搜索框与 `首页 → 收集箱 → Agent` 一级导航，底部固定 `博客管理`、`设置` 与账号/主题切换/快速收集行），切换模块时仅替换分隔线下的业务上下文与右侧主区，外框零重建、零闪烁；`Agent` 起始页取消重复大卡片，呈现安静居中起草态与至多 2 条轻恢复行。移动端（Android 与窄屏 Web）默认落地 `首页`，底部采用 Native 悬浮 3-Tab 玻璃胶囊（`首页 / 收集箱 / Agent`，软键盘弹起时自动隐藏）加右侧独立 62px 圆形按钮（默认搜索，Flutter 收集箱页切换为快速收集 `+`），`博客管理` 与 `设置` 收纳于覆盖底栏的左上角 `☰` 抽屉，全站底部弹层统一通过根导航弹出覆盖底栏。首页和新对话入口共享未发送草稿，页面切换只改变阅读位置，已发送任务由 Java 继续执行。 |
| 发送、切模型、调强度与 `/` 菜单 | 输入区采用 Cuelark 紧凑风格（单行起跳自动增高、底部严格单行工具栏：无框 `+` 附件、轻态审批、统一的「模型 · 思考强度」选择器、`ContextMeter` 上下文环与 `32px` 精巧发送/停止圆钮，零额外第 5 颗强度胶囊，触屏通过透明外扩热区保证易点且不膨胀排版）。点开模型选择器可在底部固定分段控件一站式调整会话级思考强度（非推理模型自动隐藏）；输入 `/` 弹出快捷菜单时 `命令 /compact` 置顶于 `技能` 之前。任务、模型和排队状态由已有请求控制器维护；`回到最新` 改为绝对悬浮胶囊，贴底时零占位。发送中的用户消息在服务器确认后接续同一条记录。 |
| 修改最近一次消息 | Web 与 Flutter 均对当前会话**最近一条符合条件的用户消息**（终态 `completed` / `blocked` / `cancelled` 或 `waiting_confirmation`，非定时/非工作流、无未决外部写入、无后续任务或压缩边界）提供「编辑」入口（Web 位于最近一条用户消息 `MessageActions` 复制按钮左侧，Flutter 位于消息操作区并与「复制」「从这里另开对话」并列；`queued` 任务仍沿用既有原地排队编辑）。点击后在内存备份当前未发送草稿，将原正文（若曾 `steer` 则取完整有效 `task.goal`）与可恢复的 `@` 引用/产物目标回填到底部主输入框，并在输入区上方展示「正在修改上一条消息 · 取消」轻条；若上一轮已产生已应用文档变更、定时任务或未撤销记忆更新，则附带一行静谧轻提示说明已落库副作用不会自动撤销。点「取消」无损恢复编辑前草稿且原回答零变化；用户可自由改正文、调整引用/附件/技能或切换模型与思考强度后正常发送，复用唯一 `POST /api/v1/agent/conversations/{id}/messages`（附带 `replaceTaskId` + `replaceTaskRevision`）完成原子替换与幂等重放。收到 HTTP `task_replaced` 回执或另一端 SSE 推送 `supersededByTaskId` 时，两端时间线、上下文统计与总览立即隐藏已替换任务及其关联消息与 `memoryUpdates`；若期间状态变化返回 `409`，保留用户输入并提示确认后重发。 |
| 切换审批模式 | 输入区模型选择器左侧提供 `默认审批` / `Bypass 免审批` 切换胶囊（未建立会话前调整本次草稿初选，建立后直接调用会话切换接口并同步订阅 `approval_mode_changed` SSE；发送消息自动携带 `expectedApprovalMode`）。「设置 → Agent」提供账号级新对话默认审批策略（Web 复用 Cuelark 分段 `ToggleGroup`，Flutter 复刻对应分段控件，均带 `baseRevision` 乐观锁与 409 自动刷新）。 |
| 阅读文章引用 | 用户消息分别展示发送快照里的附带文章与编辑目标、标题及版本。回答下的来源来自该次回答的证据。打开文章时按当前权限读取，历史消息仍保留当时的标题。 |
| 了解进度、作出决定 | 执行时间线采用 Cuelark `ChainOfThoughtStep` 极简无边框竖轨与服务端权威下发的中文语义动作标题、图标分类、工作区路径与退出码（`AgentExecutionItem.{displayLabel,category,batchable,workspacePath,exitCode}`），原始工具名与参数收进展开详情（Flutter 已与 Web 对齐为语义化视图优先、原始 JSON 折叠在后）；领域系统工具（`capture` 管理收集箱、`manage_doc` 管理文档、`manage_blog` 管理博客与分享、`workspace` 工作区管理，兼容历史 `create_capture` 轨迹）呈现对应领域中文标题与图标；连续 2 次及以上同类只读工具调用自动折叠为单行批次，点击展开按需拉取并缓存脱敏参数与结果，失败、运行中、写入、命令执行与自动压缩保持独立醒目。阻塞提示优先消费服务端 `TaskView.blockerMessage`，MCP 提案优先消费结构化 `ProposalDetail.mcpAction`，系统操作提案（`kind = system_action`）由 Web `SystemActionCard` 与 Flutter 对应卡片统一消费 `ProposalDetail.systemAction` 呈现中文标题、领域标签、低/中/高风险徽标、目标资源跳转、字段级前后变更明细与确认/拒绝操作；其中博客公开发布（`publish`）与创建分享链接（`share_create`）带「对外公开操作」醒目提示且即使在 `Bypass` 模式下也强制人工确认；其余可逆内部系统写操作在 `Bypass` 模式下显示 `Bypass` 徽标并在确认或 SSE 到达时自动刷新受影响的文档树、收集箱、博客分享、技能列表与外观偏好。回答中的行内编号引用（`[1]`、`[2]`）采用 Cuelark `InlineCitation`（Web 悬停预览来源卡并用伪元素扩展触屏热区、Flutter 触屏自适应预览 BottomSheet/Popover，点击打开材料阅读器），Markdown 表格在两端均支持横向滚动与复制。提问和审批使用原任务的决策接口，确认结果以服务端回执为准。 |
| 打开任务结果 | 有保存回执的文章可从回答中直接打开，从「文章操作」查看本次变更。在 `Bypass` 模式下自动完成的文章编辑（`autoApproved && baseRevision >= 1`）渲染为 Cuelark `Checkpoint`（Web `cuelark/checkpoint.tsx`，Flutter `agent_checkpoint.dart`），支持「查看变更」与一键「恢复改前」（调用 `POST /api/v1/documents/{id}/versions/{baseRevision}/restore` CAS 恢复；若文档后续已被修改则返回 409 冲突提示）；其他自动应用的新建文章、收集与服务操作卡片显示 `Bypass` 徽标，并在 SSE 到达时自动去重触发文档/收集视图刷新。单独交付的文件可直接预览。文章附带的任务文件或多份并列文件归在一个默认收起的入口，点开可逐份查看。文件到达时保持当前阅读位置。「文件」视图按工作区路径组织目录，选择文件即可预览，完整路径区分不同目录下的同名文件。 |
| 查定时任务 | 定时任务目录跨会话展示计划和运行历史，单次执行定位到对应的会话及任务。会话回执使用同一份计划。 |
| 查看与控制子任务 | 主对话中子任务位于回答正文之前，采用两态静谧设计：全部完成时默认收起为单行无框摘要线（点击可展开）；存在运行中、超时、失败或取消项时自动展开为单一 Native 分组面板（行间 `0.5px` 分隔、裸状态图标、以 `role` 为主标题，不暴露原始 `goal` / Markdown / UUID），支持行内「单停」与失败「重试」。点击行或 `›` 后在桌面右侧工作区 `子任务` Tab（Web `WorkspacePane`、Flutter `AgentWorkspacePane`）或窄屏抽屉/`⌘J` 面板二级页按需拉取委派指令、完整背景、增量步骤轨迹（运行中仅随 `traceVersion` 按 `afterStep` 增补，未点开零请求）、温和失败诊断、完整 Markdown 产出与冻结材料直跳预览。详见[派生子 Agent 设计](designs/agent-subagents.md)。 |
| 上下文压缩与占用表盘 | 「设置 → 模型服务」高级设置提供可选「上下文窗口（tokens）」与思考强度自定义（留空均由服务端按模型族自动推断，上下文窗口显式填写需在 `8,192..4,000,000` 且大于最大输出）。全平台（Web 与 Flutter 桌面/移动）均将 Cuelark `ContextMeter` 环形表盘（Flutter 原生 `CustomPainter` 1:1 对齐，70% 琥珀警戒 / 90% 警示红）置于输入框底部工具栏、紧邻模型选择器（桌面向上弹 Popover、移动根导航弹 BottomSheet），以精简左对齐单列只读面板呈现真实模型窗口分母（`used / hardWindowTokens`，如 `1M`，副标题注明自动压缩阈值）、服务端实时推送的 `contextUsage` 占用与分项明细（系统与工具 / 压缩摘要 / 对话历史 / 工作集 / 当前任务）、真实 `promptCache` 缓存命中率、超窗提示、会话用量统计及底部静谧 `输入 /compact 压缩较早上下文 ›` 回填入口（无内嵌表单或大按钮）；手动压缩统一通过输入框 `/compact [保留重点]` 触发，任务内 L2 自动压缩在时间线呈现轻竖轨项，手动压缩在时间线插入默认折叠的细线 `compaction_summary` 分割条。详见[上下文压缩设计](designs/agent-context-compaction.md)。 |

定时任务首次入队时即记录来源。历史会话按已有运行账本识别定时事件。Web 与 Flutter 均按 API origin、账号和会话持久化未发送输入草稿（Flutter 通过防抖 `SharedPreferencesAsync` 落盘并在陪伴面板共享同一 `draftBook`），且两端站内链接均走 SPA/路由导航不中断在途 SSE。Flutter 流式输出通过每任务独立 `ValueNotifier` 与 ~28ms 帧合并、单调 `workspaceVersion` 与侧栏指纹隔离高频重建，并接入 `WidgetsBindingObserver`（切后台暂停 SSE、回前台重同步）与指数退避重连。首次发送后等待服务端受理的提交另行持久化，重启后可继续核对。

| 客户端超时护栏 | 说明 |
| --- | --- |
| SSE 观察看门狗 | 服务端每 15s 心跳、24s 主动轮换；Web 30s 看门狗 + 1s–15s 退避并在 `401/403/404` 立即停连；Flutter 流式 `receiveTimeout` 45s、观察器 30s 超时 + 1s–15s 退避与 `401/403/404` 停连，未知未来 SSE `kind` 前向跳过不触发重同步风暴。 |
| 同步长操作 | 手动压缩：Web 105s、Flutter 105s（高于 Cloudflare 100s / Spring 92s / 后端最坏 87s）；MCP 写入确认与工具探测：Flutter 40s；博客元数据建议：Flutter 55s；其余常规请求：Flutter 建连 12s / 读超时 20s。 |

## 工作区代码入口

| 旧入口或职责 | 当前实现 |
| --- | --- |
| Web 通用 kit 中的 `chain-of-thought.tsx` | Agent 局部的 Cuelark `chain-of-thought`、`tool`、`context-meter`、`inline-citation` 组合出执行记录与上下文仪表，基础原语统一委托给 `@dontskb/ui/kit/*`；`runtime/use-personal-agent.ts` 拆分为 `agent-storage.ts`、`use-conversation-stream.ts` 与 `use-conversation-model.ts`。 |
| Web `workspace/inputs-tab.tsx` 的独立输入材料页 | 执行和文件视图打开 `inline-material-preview.tsx` 阅读分页材料，用户随消息发送的文章在原消息里打开。 |
| Flutter `agent_hero_empty_state.dart` | `agent_home.dart` 提供会话入口，首页与新对话复用输入区。 |
| Flutter 的 `agent_message_projection.dart`、`agent_message_stream.dart`、`agent_task_card.dart` | `agent_transcript.dart` 以任务和消息 ID 组装一次对话。`agent_thread_view.dart` 维护列表和阅读位置，`agent_run_turn.dart` 按顺序呈现执行、回答及其材料。 |
| macOS 的 `CodePreview.swift` 与 Android 的空高亮通道 | `agent_workspace_syntax.dart` 在两端共享格式识别和语法标记。Flutter 从原文切片呈现高亮，未知格式显示原文。macOS 的 Mermaid 渲染仍由独立的 `MermaidRenderer.swift` 提供。 |

## 复现跨端验收

在根目录准备当前 Java 构建、固定 Flutter SDK、Web 依赖和可用于隔离测试的 Docker。以下命令创建临时账号、数据库、对象存储和可控模型服务。每次执行使用独立资源。

```sh
python3 apps/flutter_client/scripts/test_java_workspace.py --agent-review \
  --jar backend/backend-app/target/donts-backend.jar --flutter "$(command -v flutter)"
```

脚本向隔离账号写入文章和一次定时运行，通过 Java API 等待运行完成，再输出私有配置文件的位置。Web 和原生端可使用同一份测试数据，对照首页、会话、计划目录以及单次运行详情。配置含临时账号口令，勿纳入截图和提交。结束脚本会释放本次创建的服务。

原生首发验收将网络受理分为三个可控阶段，检查发送反馈、正在输入的草稿、确认后的用户消息、文章访问状态和运行深链。在同一命令中把 `--agent-review` 改为 `--agent-first-send` 即可在 macOS 上运行。额外传入 `--android-emulator <序列号>` 可在专用 Android 模拟器上运行，测试会安装调试版应用。浏览器的执行长列表、审批、产物与模型选择场景见[测试说明](testing-and-environments.md)。
