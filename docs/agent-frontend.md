# Agent 工作区

Web 是交互基准。两端的 Agent 沿用工作区主题的背景、边框、强调色和状态色，控件结构与间距沿用 Cuelark。会话阅读区以用户消息、执行记录和回答为主，产物按需打开。Flutter 用原生控件呈现相同结构，桌面支持并排阅读，窄屏通过抽屉或单独面板查看详情。Web 的 Cuelark 源文件、固定版本、许可证和本地改动见[上游清单](../apps/web/src/features/personal-agent/cuelark/UPSTREAM.md)。

| 操作 | 客户端行为与数据来源 |
| --- | --- |
| 回首页、新对话、打开历史 | 全局 Agent 入口回到首页。首页和新对话入口共享未发送的草稿，桌面可直接键入，触屏点输入框开始编辑。历史和任务深链定位指定会话。页面切换只改变阅读位置，已发送任务由 Java 继续执行。 |
| 发送、切模型、选技能 | 输入区负责本地编辑、焦点、选择和发送反馈。任务、模型和排队状态由已有请求控制器维护。发送中的用户消息在服务器确认后接续同一条记录。 |
| 切换审批模式 | 输入区模型选择器左侧提供 `默认审批` / `Bypass 免审批` 切换胶囊（未建立会话前调整本次草稿初选，建立后直接调用会话切换接口并同步订阅 `approval_mode_changed` SSE；发送消息自动携带 `expectedApprovalMode`）。「设置 → Agent」提供账号级新对话默认审批策略（Web 复用 Cuelark 分段 `ToggleGroup`，Flutter 复刻对应分段控件，均带 `baseRevision` 乐观锁与 409 自动刷新）。 |
| 阅读文章引用 | 用户消息分别展示发送快照里的附带文章与编辑目标、标题及版本。回答下的来源来自该次回答的证据。打开文章时按当前权限读取，历史消息仍保留当时的标题。 |
| 了解进度、作出决定 | 在会话内沿时间线查看步骤。点开任一次工具调用可读其脱敏参数和结果，模型公开的思考摘要另行折叠。终端输出、结束状态和耗时取自服务端记录。提问和审批使用原任务的决策接口，确认结果以服务端回执为准。 |
| 打开任务结果 | 有保存回执的文章可从回答中直接打开，从「文章操作」查看本次变更。在 `Bypass` 模式下自动完成的文章编辑（`autoApproved && baseRevision >= 1`）渲染为 Cuelark `Checkpoint`（Web `cuelark/checkpoint.tsx`，Flutter `agent_checkpoint.dart`），支持「查看变更」与一键「恢复改前」（调用 `POST /api/v1/documents/{id}/versions/{baseRevision}/restore` CAS 恢复；若文档后续已被修改则返回 409 冲突提示）；其他自动应用的新建文章、收集与服务操作卡片显示 `Bypass` 徽标，并在 SSE 到达时自动去重触发文档/收集视图刷新。单独交付的文件可直接预览。文章附带的任务文件或多份并列文件归在一个默认收起的入口，点开可逐份查看。文件到达时保持当前阅读位置。「文件」视图按工作区路径组织目录，选择文件即可预览，完整路径区分不同目录下的同名文件。 |
| 查定时任务 | 定时任务目录跨会话展示计划和运行历史，单次执行定位到对应的会话及任务。会话回执使用同一份计划。 |
| 查看与控制子任务 | 主对话以 2~3 行紧凑卡片呈现角色、状态/短错因、实时动作、轮次与耗时，支持行内「单停」与失败「重试」。点击卡片后在桌面右侧工作区 `子任务` Tab（Web `WorkspacePane`、Flutter `AgentWorkspacePane`）或窄屏抽屉/`⌘J` 面板二级页按需拉取完整背景、增量步骤轨迹（运行中仅随 `traceVersion` 按 `afterStep` 增补，未点开零请求）、温和失败诊断、完整 Markdown 产出与冻结材料直跳预览。详见[派生子 Agent 设计](designs/agent-subagents.md)。 |
| 上下文压缩与窗口配置 | 「设置 → 模型服务」高级设置提供可选「上下文窗口（tokens）」输入（留空按模型族自动推断，显式填写需在 `8,192–4,000,000` 且大于最大输出）。任务内触发 L2 自动压缩时，执行时间线内联展示 `已自动压缩较早上下文 · 释放约 Xk tokens` 轻提示行，点击展开交接摘要。会话顶栏提供「压缩上下文」按钮（Web 复用 Popover、Flutter 复用 `showDialog`，支持可选保留重点，运行中或无可压缩历史时禁用），完成后在时间线插入默认收起的暖纸细线 `compaction_summary` 分割条，点击展开完整交接摘要并保留上方全部原始消息。详见[上下文压缩设计](designs/agent-context-compaction.md)。 |

定时任务首次入队时即记录来源。历史会话按已有运行账本识别定时事件。Flutter 在应用运行期间按账号和会话保存普通输入草稿，进程退出后这类草稿会清空。首次发送后等待服务端受理的提交另行持久化，重启后可继续核对。

## 工作区代码入口

| 旧入口或职责 | 当前实现 |
| --- | --- |
| Web 通用 kit 中的 `chain-of-thought.tsx` | Agent 局部的 Cuelark `chain-of-thought`、`tool`、`subagent` 组合出执行记录。开发图库使用同一组组件。 |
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
