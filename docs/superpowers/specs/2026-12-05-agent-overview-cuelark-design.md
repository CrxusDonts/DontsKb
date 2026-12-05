# Agent 右上角「概览」中心、对话流降噪与 Cuelark 组件升级设计规格

- **状态**：待评审与 Stitch 视觉稿确认（仅设计规格，未改产品代码）
- **适用范围**：Web（`apps/web`）与 Flutter 原生客户端 macOS / Android（`apps/flutter_client`）100% 跨端对等
- **视觉母本**：[DESIGN.md](../../../DESIGN.md) · [Native 设计系统](../../design/design-system.md)
- **前置基线**：[Bypass 模式设计稿](2026-12-04-agent-bypass-mode-design.md) · 本地未提交基线 `checkpoint-layout-fix`（Web `checkpoint.tsx` 与 Flutter `agent_checkpoint.dart` 单行胶囊修复）
- **上游参考**：[cuelark/ui @ bfd8c632](https://github.com/cuelark/ui/tree/bfd8c632cd9f7266c62a57101eb02094c7104552)（`subagent.tsx`、`trace-waterfall.tsx`、`task.tsx`、`branch.tsx`，详见 [UPSTREAM.md](../../../apps/web/src/features/personal-agent/cuelark/UPSTREAM.md)）

---

## 1. 背景与核心意图（Intent & Why）

结合当前实机体验（macOS `0.2.47` 多 Agent + Bypass 自动编辑会话）与业界高频 Agent 工作台范式，当前 DontsKb Agent 界面存在三类核心信息架构与视觉噪音问题：

1. **顶栏右上角碎片化 + “单一胜出”盲区**：
   - 在 Flutter 桌面独立对话页中，右上角同时摆放了「Agent 设置」「新对话」（与左侧栏重复）与单一胜出胶囊（如 `审阅 · 5`）；Web 对话页在非首页时则仅展示单一胜出胶囊，且没有设置/定时任务入口。
   - 现有顶栏胶囊按硬编码优先级（`审阅 > 产物 > 子任务 > 文件`）只展示**一个**维度，且 Web 侧仅读取最后一条有内容的任务。当一次复杂多 Agent 对话同时包含 5 处文章自动编辑、多份产物/参考材料、沙箱终端命令与十余个并行子智能体时，其余维度全部被隐藏，用户无法一眼掌握会话全局，也无法一键跳到任意子智能体或执行轨迹。
2. **Bypass 连续自动编辑在对话流内形成卡片墙**：
   - 当 Agent 在 Bypass 模式下连续对同一篇或多篇文章执行 5 次自动编辑时，对话末尾会垂直堆叠 5 条独立横线与 `已自动编辑《…》` 胶囊（即便经过 `checkpoint-layout-fix` 压缩为单行，5 条完整分隔带仍大幅拉长对话、遮蔽正文收尾并制造重复操作视觉噪音）。
3. **子智能体与执行时序缺少高信息密度可视化**：
   - 对话流中的子智能体卡片尚未融入上游 Cuelark `Subagent` 的动态活动微光（`TextShimmer`）、完成微动效（`flash`/`pop`）与可折叠行内虚线速览轨；Flutter 端卡片也缺少运行中的实时耗时刷新。
   - 多 Agent 并行委派时，现有线性 `ChainOfThought` 列表难以直观展示“主任务模型调用—工具调用—并行子智能体扇出”的时间重叠与耗时瓶颈，接入 Cuelark `TraceWaterfall` 瀑布图可以零后端成本补齐这一视角。

本设计采用**方案 A**：以右上角统一 Native 液态玻璃 **「概览」** 悬浮中心（桌面 Popover / 移动 Bottom Sheet）收拢会话级审阅、产物文件、终端、执行轨迹、技能连接与全会话子智能体目录，点击即直达右侧 `WorkspacePane` 对应标签与对象；同步对对话流执行连续自动编辑折叠，并按 Native 设计语言在 Web 与 Flutter 双端同步落地 `Subagent` 与 `TraceWaterfall`。

---

## 2. 目标、非目标与反目标（Goals, Non-Goals & Anti-Goals）

### 2.1 目标
1. **右上角「概览」统一信息中枢（Web + Flutter 100% 对等）**：
   - 聚合**整段会话所有有效任务**（不再局限于单条任务）的审阅/变更、产物/文件、终端、执行轨迹、技能与连接快捷入口及子智能体列表。
   - 一次点击直达右侧 `WorkspacePane` 精确目标（特定提案、特定产物/文件、终端、执行轨迹瀑布图或 `(taskId, childId)` 子智能体详情）。
2. **对话流安静降噪**：
   - 同一任务内连续 `>= 2` 条 Bypass 自动编辑 `Checkpoint` 自动折叠为 1 条单行 Native 玻璃分组胶囊，展开后在统一 `24px` 面板中列出逐条修订与独立的「查看变更 / 恢复改前」。
3. **上游 Cuelark 精选组件 Native 化落地**：
   - 双端落地 `Subagent`（实时 shimmer + 完成微动效 + 点击打开右侧详情 / 箭头展开行内速览轨）与 `TraceWaterfall`（三层真实 span 时间轴 + 运行中实时生长条 + 点击定位）。
   - 对 `Task` 与 `Branch` 基于真实 OpenAPI 数据给出诚实取舍结论（见第 6.4 节）。
4. **零新增后端接口与严格性能/稳定性护栏**：
   - 100% 复用现有 OpenAPI v1 契约，不新增或修改后端接口、数据库迁移与 `@dontskb/api-client` 生成类型。
   - 打开「概览」浮层**零额外网络请求**；`TraceWaterfall` 与工作区详情严格按需懒拉取。

### 2.2 非目标
- 不新增“按整段会话一键批量撤销所有自动编辑”的批量回滚接口（单条恢复继续复用文档版本恢复 API 与 CAS 冲突保护）。
- 不在「概览」浮层内嵌预览器、diff 编辑器或终端控制台——浮层只做轻量目录与直达导航，重交互全部落入右侧 `WorkspacePane`。
- 不修改独立公开博客站点（`backend/blog/frontend`）或共享编辑器包（`packages/editor`）。
- 不新增成本金额（`$cost`）或逐工具 token 统计（后端 OpenAPI 当前不提供这些字段）。

### 2.3 反目标（必须严守的工程红线）
- **绝不伪造后端不存在的指标**：`AgentProposal` 不含行级 diff `+/-` 统计，禁止在「概览」浮层中造假数字（如仿抄参考图的 `+451 -165`），也禁止打开浮层时并发预请求 N 次 `GET /api/v1/agent/proposals/{id}` 计算 diff。
- **绝不破坏 Web 样式边界测试**：`apps/web/tests/unit/style-boundaries.test.ts` 锁定全仓 `.css` 文件集合与 `cuelark/theme.css` 选择器白名单；本次迭代**不新增任何 `.css` 文件**，且无需修改 `cuelark/theme.css`。
- **绝不破坏 `#87` 横向溢出防线**：所有新增与升级的 Web 组件（`AgentOverviewHub`、`CheckpointGroup`、`cuelark/subagent.tsx`、`cuelark/trace-waterfall.tsx`、`TraceTab`）禁止使用裸 `grid`（必须 `grid-cols-1 min-w-0 max-w-full`），所有长标题/UUID/URL 必须具备 `truncate` 或 `[overflow-wrap:anywhere]`。
- **绝不破坏 `#93`/`#95`/`#96` 零 Remount 与 WebView 安全护栏**：
  - Flutter 严禁在 `EditorView`、`AppKitView`、`AndroidViewSurface` 或内嵌 `HtmlRuntimePreview` 之上叠加 `BackdropFilter`，严禁对平台视图宿主施加 `Opacity`、`Scale` 或动态圆角裁切动画；`AgentWorkspace` 的 `KbAnimatedIndexedStack` 必须维持 `unanimatedIndices: { outputs.index, files.index }`。
  - Web `WorkspacePane` 维持 `keepWorkspaceMounted` 与已访问 Tab 的 `forceMount` + `data-[state=inactive]:hidden`，禁止把 `activeTab` 放回 `workspaceRefreshKey`。
- **绝不回退 `#115`（`checkpoint-layout-fix`）**：保留单条 `Checkpoint` / `AgentCheckpoint` 在桌面单行胶囊与 Flutter `Center(widthFactor: 1, heightFactor: 1)` 按钮收缩宽度修复。
- **绝不违背 `DESIGN.md` Native 硬性规则**：禁止 `12px–16px` 卡片圆角（统一 `8px` / `24px` / `26px` / `28px` / `9999px`）、禁止玻璃套玻璃、禁止每屏超过 1 个 Glow 主胶囊、禁止白字配黄/琥珀、禁止为普通状态引入第二强调色或系统蓝、禁止对中文 UI 标签使用 `font-mono` 或全大写宽字距。

---

## 3. 方案比选与已拍板决策（Approaches Considered & Approved Decision）

| 维度 | 方案 A（已选）：右上角「概览」浮层 + 右栏直达 + 流内降噪 | 方案 B（放弃）：顶栏平铺多枚独立入口胶囊 / 独立总览抽屉 |
| --- | --- | --- |
| 顶栏安静度 | 桌面独立对话页右上角仅保留 **1 枚「概览」玻璃胶囊**，消除「设置 / 新对话 / 单一胜出胶囊」堆叠 | 多枚胶囊（审阅 / 文件 / 终端 / 子任务 / 轨迹 / 设置）挤占标题宽度，窄屏与 340px 伴随面板无法容纳 |
| 全会话可发现性 | 1 次点击展开所有 5 大工作区维度 + 全会话子智能体目录，无盲区 | 单一胜出胶囊隐藏次级维度；全屏总览遮断当前对话阅读上下文 |
| 与右侧 `WorkspacePane` 协作 | 浮层即目录，点击任意条目直达右侧已有的 `WorkspacePane` 对应 Tab 与对象，零重复画布 | 若在抽屉里再做一遍详情视图，会与 `WorkspacePane` 形成双套状态与缓存撕裂 |
| 跨端一致性 | 桌面 Popover + 移动 Bottom Sheet 原生适配 Web 与 Flutter macOS / Android | 桌面平铺按钮在移动端被迫全部折进 `…` 菜单，两端心智割裂 |

**已确认结论**：采用**方案 A**，并同步完成对话流降噪（连续自动编辑折叠 + Cuelark `Subagent` & `TraceWaterfall`）。

---

## 4. 实测协议与可用数据盘点（Verified Real Data Inventory）

本节所有字段均核对自 [openapi.yaml](../../../backend/backend-app/src/main/resources/static/openapi.yaml)、Web [task-stream.ts](../../../apps/web/src/features/personal-agent/runtime/task-stream.ts) 与 Flutter [agent_protocol.dart](../../../apps/flutter_client/lib/features/agent/agent_protocol.dart)，作为所有 UI 指标与 Span 映射的唯一事实源：

| 数据对象 | 加载时机 | 真实可用字段 | 明确不存在的字段（禁止虚构） |
| --- | --- | --- | --- |
| `AgentSnapshot.conversation` | 会话打开即有 | `id`、`title`、`sequence`、`approvalMode`（`default \| bypass`）、`attention[]`、`updatedAt` | 无会话级总 token/费用字段 |
| `AgentTask`（`snapshot.tasks[]`） | 会话打开即有 + SSE 实时 | `id`、`goal`、`goalRevision`、`status`、`modelId`、`modelRequests`、`toolCalls`、`activeMillis`、`createdAt`、`updatedAt`、`plan`（**纯字符串**）、`currentAction`、`executionUsage`（`modelAttempts`、`toolAttempts`、`inputTokens`、`outputTokensUsed`、`outputTokensReserved`、`cachedTokens`、`latestInputTokens`）、`materials[]`、`proposals[]`、`deliveries[]`、`delegatedTasks[]`、`sandbox`（`status`、`executionStatus`、`allowInternet`、`resumable`、`idleUntil`）、`inputAssets[]`、`workspaceOutputs[]`、`queueDisposition` | 初始 `/snapshot` **不含** `sandboxCommands` 与完整 `files` 目录列表；`executionUsage` **无 `cost`（金额）字段** |
| `AgentProposal`（`task.proposals[]`） | 会话打开即有 + SSE 实时 | `id`、`taskId`、`kind`（`document_edit \| document_create \| capture_note \| mcp_action \| mcp_access \| user_input`）、`targetId`、`baseRevision`、`goalRevision`、`summary`、`digest`、`status`（`pending \| applied \| rejected \| conflicted \| expired \| cancelled \| executing \| unknown`）、`expiresAt`、`receipt`（`action`、`targetId`、`revision`、`operationId`）、`autoApproved`、`updatedAt` | **无** `addedLines` / `removedLines` / `changedBlockIds`（须拉取 `AgentProposalDetail` 才可客户端算 diff） |
| `AgentWorkRefSummary`（`snapshot.references[]` / `visibleRefs`） | 会话打开即有 + SSE 实时 | `ref`（含 `document:{id}:r{rev}`）、`title` | 仅覆盖会话可见引用；缺失时回退 `proposal.summary` 或已缓存详情标题 |
| `AgentTaskWorkspace`（`GET /tasks/{id}/workspace`） | **懒加载**（打开右栏或有缓存时） | `sandbox`、`inputAssets[]`、`outputs[]`、`files[]`、`commands[]`（每项含 `callId`、`command`、`state`、`exitCode`、`durationMs`、`startedAt`、`finishedAt`） | 历史会话未打开右栏前，`commands[]` 与完整 `files[]` 尚未在前端内存 |
| `AgentExecutionItem`（实时 SSE `activity` + `GET /tasks/{id}/execution-items`） | 实时事件在内存；历史分页**懒加载** | `id`、`taskId`、`callId`、`kind`（`tool \| message \| compaction`）、`name`、`status`（`running \| waiting_confirmation \| completed \| failed \| needs_correction \| rejected \| interrupted \| unknown \| final_candidate`）、`preview`、`outputPreview`、`errorCode`、`durationMillis`、`startedAt`、`finishedAt`、`revision`、`displayLabel`、`category`、`batchable`、`workspacePath`、`exitCode` | **无**单步 `tokens`、**无**单步 `cost`、无独立 `llm_request` 枚举（模型回复由 `kind === 'message'` 体现） |
| `AgentDelegatedTask`（`task.delegatedTasks[]`） | 会话打开即有 + SSE 实时 | `id`、`goal`、`role`、`status`（`running \| succeeded \| failed \| cancelled`）、`summary`、`currentActivity`、`iterationCount`、`maxIterations`、`toolCallCount`、`traceVersion`、`durationMs`、`errorCode`（含 **`timeout`**、`max_iterations`、`budget_exhausted`、`model_gate_timeout`、`model_error`、`empty_result`、`cancelled_by_user`、`parent_cancelled`、`internal_error`）、`errorMessage`、`truncated`、`fullResultChars`、`startedAt`、`finishedAt` | `timed_out` 不是 `status` 值，而是 `status === 'failed' && errorCode === 'timeout'`；无子任务级 `tokens` |
| `AgentDelegatedTaskDetail`（`GET /tasks/{id}/delegated/{childId}`） | **懒加载**（打开子任务详情或展开瀑布图子节点时） | `task`、`context`、`fullOutput`、`outputTruncated`、`errorDiagnostic`、`steps[]`（每项含 `id`、`stepNo`、`kind: thinking \| tool_call \| error`、`status: running \| completed \| failed \| cancelled`、`title`、`detailSummary`、`durationMs`、`startedAt`、`finishedAt`）、`materials[]` | 仅在用户主动查看/展开时按 `afterStep` 增量拉取 |
| 会话级定时任务、技能与连接 | 定时任务在会话内已挂载查询；技能与连接位于设置页 | 会话定时任务：`agent.schedulesByTask`（Web）/ `controller.schedules`（Flutter）；技能管理 `/api/v1/agent/skills`；MCP 连接 `/api/v1/agent/connections` | 无需在打开「概览」浮层时预拉全量技能/MCP 列表 |

---

## 5. 特性一：右上角「概览」Overview Hub（Web + Flutter 100% 对等）

### 5.1 统一顶栏布局矩阵

| 视口与容器场景 | 左侧区域 | 右侧区域（保留） | 移入「概览」的控件 |
| --- | --- | --- | --- |
| **桌面独立对话页（有任务 / 新对话）**<br>Web `≥768px` · Flutter `≥680px`（`onClose == null`） | 侧栏显隐钮 / macOS 红绿灯留白 + 对话标题 + 重命名铅笔图标 | **仅 1 枚 `「概览」` 液态玻璃胶囊**（高 `32px`，`rounded-full`） | 原单一胜出胶囊（`审阅/产物/子任务/文件`）、原 Flutter 顶栏 `Agent 设置` 与 `新对话`（桌面侧栏已有常驻「新对话」） |
| **桌面 Agent 首页（`home` 空态 Hero）** | 侧栏显隐钮 + 「新对话」静默眉标 | 保持现有 `定时任务` + `Agent 设置`（无任务上下文，不展示空的「概览」胶囊） | 不变 |
| **移动端紧凑对话页**<br>Web `<768px` · Flutter `<680px`（`onClose == null`） | 抽屉按钮 + 截断对话标题 | `「概览」` 胶囊（`min-h-11` / `44px` 触控区，点击弹出 Native Bottom Sheet）+ `…` 紧凑菜单（仅含「重命名对话」「新对话」） | 原单一胜出胶囊、`Agent 设置`、快捷工具入口 |
| **伴随侧栏面板（文档/收集箱旁）**<br>Web `AgentPanel`（`340px`）· Flutter `onClose != null` | 标题/会话历史切换按钮 + 重命名 | 当 `tasks.length > 0` 时展示紧凑 `「概览」` 触发器（`≥300px` 胶囊、`<300px` 图标+注意点）+ `新对话` + `展开为完整页` + `关闭` | 伴随面板内「概览」点子智能体直接打开面板内 `SubagentInspector`；点审阅/产物/终端/轨迹在 Flutter 打开工作区弹窗、在 Web 展开至完整页对应 Tab |

### 5.2 触发胶囊 `「概览」` 四态规范

触发胶囊使用 `LayoutGrid`（`14px`，与「产物」的 `Layers` 区分）+ `概览` + 可选紧凑动态标记 + `ChevronDown`（`12px`，浮层打开时 `rotate-180`）：

| 状态 | 触发条件 | 外观与 Token（严格遵守 `DESIGN.md` 琥珀预算） |
| --- | --- | --- |
| **1. `idle-empty`（空新对话）** | `tasks.length === 0`（非 `home` 页） | Web `kb-glass-chrome text-kb-ink-2 hover:text-kb-ink`；Flutter `kb.glassFallback` + `0.5px kb.rimFlat` + `kb.ink2`。无计数、无圆点。 |
| **2. `idle`（静默有内容）** | `tasks.length > 0`，无待确认项，无运行中子智能体/命令，浮层与右栏均未开 | `kb-glass-chrome text-kb-ink`（图标 `kb-ink-2`），仅展示 `[LayoutGrid] 概览 [ChevronDown]`，保持顶栏极致安静。 |
| **3. `attention`（待确认或运行中）** | 存在任意 `pending` 提案，**或**存在 `running` 子智能体 / 终端命令 | • 若有 `pending` 提案（最高优先级）：琥珀圆点 `6px`（`bg-kb-amber`）+ `ring-1 ring-kb-amber/35` + `概览 · {pendingTotal}`（`kb-tabular`），计作 1 处琥珀标记。<br>• 否则若有运行中子智能体或命令：呼吸琥珀点（尊重 `prefers-reduced-motion` / `KbMotion.shouldAnimateAmbient`）+ 宽屏显示 `概览 · {runningCount} 运行中`（窄屏简化为呼吸点 + `概览`）。 |
| **4. `active`（浮层展开或右栏开启）** | Popover/Sheet 打开，或右侧 `WorkspacePane` 处于打开态 | • 浮层打开：`ring-1 ring-kb-amber/30`，图标转 `kb-amber`，`ChevronDown` 顺时针旋转 `180°`（`dur-fast` / `KbMotion.fastOf`）。<br>• 右栏已开但浮层收起：柔和 `bg-kb-well` 选中态 + `kb-amber` 图标提示工作区处于活跃态；点击胶囊依然**打开「概览」浮层**以便跨维度跳转（关闭右栏由右栏自身 `X` 或浮层顶栏快捷按钮完成）。 |

### 5.3 浮层（Desktop Popover）与底部抽屉（Mobile Bottom Sheet）解剖结构

#### 容器材质与平台视图安全护栏
- **Web 桌面（`≥768px`）**：复用 `cuelark/popover.tsx`（`PopoverContent align="end" sideOffset={8}`），宽 `320px`（伴随面板 `min(300px, calc(100vw - 24px))`），圆角 `rounded-kb-panel`（`26px`），材质 `kb-glass-chrome`（Light `rgba(255,255,255,0.82)` / Dark `rgba(44,44,48,0.78)` + `blur(26px)` + `0.5px` 顶光白边 + `shadow-kb-overlay`），内边距 `p-2`（由内部行提供节奏）。
- **Web 移动（`<768px`）**：复用 `cuelark/sheet.tsx`（`SheetContent side="bottom"`），顶部圆角 `28px`（`rounded-t-kb-hero-panel`），顶部居中 `36×5px` `bg-kb-ink-3` 拖拽条，最大高度 `78dvh`，底部叠加 `env(safe-area-inset-bottom)`。
- **Flutter 桌面（`≥680px`）**：使用 `ShadPopover` + `KbMotion.overlayInEffects(context)` / `KbMotion.overlayOf(context)`，宽 `320px`。
  - **关键 WebView 免模糊护栏**：当 `workspaceOpen == true`（右侧可能挂载 `HtmlRuntimePreview` / `EditorView`）或处于伴随模式（`onClose != null`，背景可能为文档 `EditorView`）时，浮层容器**强制使用无模糊 `KbGlassPanel.reading`**（`kb.readingSurface` + `0.5px kb.rimFlat` + `kb.shadowOverlay`）；仅当独立对话页且右栏关闭（纯 Flutter 对话流）时允许使用 `KbGlassPanel.chrome`。
- **Flutter 移动（`<680px`）**：复用 `showKbBottomSheet`（`28px` 顶部圆角、`36×5px` `kb.ink3` 拖拽条、最大高度 `0.78 * viewport.height`，内包 `SafeArea(top: false)`）。

#### 浮层内部结构（对应参考图并适配 Native 语法）

```text
┌──────────────────────────────────────────────────────────┐
│ 概览                                    [收起工作区]      │  ← Header：13px/600 ink-2；仅右栏已开时显示右侧轻按钮
├──────────────────────────────────────────────────────────┤
│ [FilePenLine]  审阅与变更             待确认 2 · 自动 5   │  ← Row 1（有待确认时唯一琥珀 current 行）
│ [Layers]       产物与文件                 2 产物 · 4 文件 │  ← Row 2
│ [Terminal]     终端                            ● 2 条命令 │  ← Row 3
│ [Activity]     执行轨迹                    18 次 · 42.3s │  ← Row 4（直达 WorkspacePane 轨迹瀑布图）
│ [Blocks]       技能与连接                              > │  ← Row 5（展开/切换二级快捷菜单）
│ ─────────────────────── 0.5px hairline ───────────────── │  ← 仅 totalSubagents > 0 时渲染
│ 子智能体                                          12   v │  ← 折叠区标题：13px/600 ink + tabular 计数 + 旋转箭头
│   [◉ amber]    知识调研 · 梳理 Pi Agent Core 架构  2/8 轮 │
│   [✓ success]  协议对照 · 核对 OpenAPI 字段差异      14s  │
│   [⏱ danger]   深度检索 · 检索历史文章引用          超时  │
│   [⊘ ink-3]    结构审阅 · 检查第 02 篇衔接        已取消  │
│   [✓ success]  ...（默认展示前 6 项）                     │
│   展开其余 6 个子智能体                                   │  ← totalSubagents > 6 时显示
└──────────────────────────────────────────────────────────┘
```

- **行高与内边距**：桌面浮层主行 `min-h-[40px]`、`px-3`、行圆角 `rounded-kb-ribbon`（`8px`，严格对齐 `DESIGN.md` 菜单项刻度）；移动端 Bottom Sheet 主行 `min-h-[54px]`、`px-4`（满足 `DESIGN.md` 54pt 触控行规范）。
- **裸图标原则**：所有行首图标为裸 `16px`（桌面）/ `18px`（移动）线性图标，不加彩色底块或圆底；默认色 `kb-ink-2`，当前待确认行使用 `kb-amber`（全浮层至多 1 条 `current` 行）。

### 5.4 全会话跨任务聚合模型（`ConversationOverviewSummary`）与跳转契约

两端实现同构纯函数（Web `overview/overview-summary.ts` · Flutter `agent_overview_summary.dart`），输入为：
- `tasks`: 过滤掉 `queueDisposition === 'removed' || queueDisposition === 'applied'` 的全部会话任务；
- `cachedWorkspaceDetails`: 已经按需加载到内存的 `AgentTaskWorkspace` 映射（**绝不触发新请求**）；
- `conversationSchedulesCount`: 会话内已读取的定时任务数（可选）；
- `approvalMode`: 当前会话 `default | bypass`。

#### 聚合与展示规则（逐项核对真实字段）

1. **`审阅与变更`（Reviews & Changes）**
   - **数据聚合**：遍历所有 `tasks`，收集全部文档提案 `docProposals`（`kind ∈ {'document_edit', 'document_create'}`），保留 `(taskId, taskIndex, proposal)`；另统计非文档待确认提案 `pendingOtherProposals`（`kind ∈ {'user_input', 'mcp_access', 'mcp_action', 'capture_note'} && status === 'pending'`）。
   - **统计字段**：
     - `pendingDocCount`: `docProposals` 中 `status === 'pending'` 的数量；
     - `autoAppliedDocCount`: `docProposals` 中 `status === 'applied' && autoApproved === true` 的数量；
     - `appliedDocCount`: `docProposals` 中 `status === 'applied' && !autoApproved` 的数量；
     - `totalDocCount`: `docProposals.length`；
     - `pendingOtherCount`: `pendingOtherProposals.length`。
   - **行尾文案（tabular，禁止无源绿/红行数）**：
     - `pendingDocCount > 0`：主标签 `待确认 {pendingDocCount}`（琥珀 `kb-amber` `font-semibold`，本行激活 `current` 态）；若同时 `autoAppliedDocCount > 0`，追加 `· 自动 {autoAppliedDocCount}`（`kb-ink-2`）；
     - 否则若 `pendingOtherCount > 0`：`待处理 {pendingOtherCount}`（琥珀 `current` 态）；
     - 否则若 `autoAppliedDocCount > 0`：`已自动编辑 {autoAppliedDocCount}`（若 `totalDocCount > autoAppliedDocCount`，显示 `共 {totalDocCount} 项`）；
     - 否则若 `totalDocCount > 0`：`{totalDocCount} 项变更`；
     - 否则：`暂无`（`kb-ink-3`，行禁用）。
   - **点击跳转**：
     - 关闭浮层；
     - 若 `pendingDocCount === 0 && pendingOtherCount > 0`：滚动并聚焦至最新待处理的非文档提案（Web `scrollToTaskReq` + `[data-proposal-id]`；Flutter `_scrollToTask`）；
     - 否则按优先级选择默认提案：`最新 pending 文档提案` → `最新 autoApproved applied 文档提案` → `最新文档提案`，打开右侧 `WorkspacePane` 并切换至该提案所属 `taskId`、`tab = 'outputs'`、`activeReviewProposalId = target.proposal.id`。
     - **多提案切换体验**：右侧 `WorkspacePane` 的上下文条（Web `showOutputSwitcher` / Flutter `showMultiOutputPills`）原生展示该任务下全部文档提案胶囊；若提案跨多个任务，右栏顶部任务切换器（`Select` / `_buildTaskSwitcher`）支持在全部含内容任务间一键切换。

2. **`产物与文件`（Outputs & Files）**
   - **数据聚合**：遍历所有 `tasks`：
     - `deliverables`: 每任务 `workspaceOutputs`（合并已缓存 `detail.outputs`）经 `isPrimaryDeliverableOutput` / `isWorkspaceDeliverable` 过滤的交付物；
     - `filesAndInputs`: 每任务已缓存 `detail.files` ∪ `inputAssets` ∪ 全部 `workspaceOutputs` 去重路径数；
     - `materials`: 按 `material.id` 跨任务去重计数；
     - `hasActiveSandbox`: 任一任务满足 `sandbox != null && sandbox.status !== 'not_started'`。
   - **行尾文案**：
     - 同时有交付物与其他文件/材料：`{deliverablesCount} 产物 · {otherFilesCount} 文件`；
     - 仅有交付物：`{deliverablesCount} 项产物`；
     - 仅有文件/材料：`{otherFilesCount} 份文件`；
     - 均为 0 但 `hasActiveSandbox`：`工作区就绪`；
     - 否则：`暂无`（禁用）。
   - **点击跳转**：关闭浮层；若有交付物，打开最新含交付物任务的 `WorkspacePane` → `tab = 'outputs'`（清掉活跃审阅态，展示其首个主交付物）；否则打开最新含文件/材料/沙箱任务的 `tab = 'files'`。

3. **`终端`（Terminal）**
   - **数据聚合**：遍历所有 `tasks`，按 `callId` 合并已缓存 `detail.commands` 与实时 `task.sandboxCommands`：
     - `commandCount`: 合并后总命令数；
     - `runningCommandCount`: `state === 'dispatched' && finishedAt == null && exitCode == null` 的命令数；
     - `hasSandboxTerminal`: 任一任务 `sandbox != null && sandbox.status !== 'not_started' && sandbox.executionStatus !== 'not_run'`（准确覆盖刷新后尚未懒拉 `workspace` 详情的历史沙箱会话）。
   - **行尾文案**：
     - `runningCommandCount > 0`：呼吸琥珀点 + `{runningCommandCount} 运行中`；
     - `commandCount > 0`：`{commandCount} 条命令`；
     - `commandCount === 0 && hasSandboxTerminal`：`点击查看`（诚实提示懒加载，不造假数字 `0`）；
     - 否则：`未使用`（禁用）。
   - **点击跳转**：关闭浮层，打开最新含命令或沙箱任务的 `WorkspacePane` → `tab = 'terminal'`（若该任务尚未拉取 `GET /tasks/{id}/workspace`，右栏已有懒加载链路会自动补齐完整命令历史）。

4. **`执行轨迹`（Execution Trace → `TraceWaterfall`）**
   - **数据聚合**：遍历所有 `tasks`：
     - `totalToolCalls`: 累加 `task.executionUsage?.toolAttempts ?? task.toolCalls`；
     - `totalActiveMillis`: 累加 `task.activeMillis`；
     - `hasRunningTask`: 任一任务 `status ∈ {'running', 'stopping'}`。
   - **行尾文案**：
     - `tasks.length === 0`：`暂无`（禁用）；
     - `hasRunningTask`：呼吸琥珀点 + `执行中`；
     - `totalToolCalls > 0`：`{totalToolCalls} 次调用 · {formatCompactDuration(totalActiveMillis)}`；
     - 否则：`{tasks.length} 轮任务 · {formatCompactDuration(totalActiveMillis)}`（耗时为 0 时省略时长段）。
   - **点击跳转**：关闭浮层，打开当前运行中任务（或最新任务）的 `WorkspacePane` → **`tab = 'trace'`**，触发 `TraceTab` 懒加载 `GET /tasks/{id}/execution-items` 并渲染 `TraceWaterfall`。

5. **`技能与连接 >`（Skills, Connections & Agent Settings）**
   - **行尾提示**：右侧 `ChevronRight`（`13px kb-ink-3`）；若 `approvalMode === 'bypass'` 可在箭头左侧附轻文字 `Bypass`，若会话存在定时任务可显示 `{scheduleCount} 定时`。
   - **点击行为**：在浮层内就地切换/展开二级快捷面板（Desktop Popover / Mobile Sheet 内均可无跳转抖动地通过 `DisclosureBody` / `KbAnimatedDisclosure` 展开 4 项入口，不叠加二次嵌套 Popover，避免 Web/Flutter 焦点陷阱与移动端多重弹窗）：

| 二级入口 | 图标 | Web 路由跳转 | Flutter 跳转行为 |
| --- | --- | --- | --- |
| **技能管理** | `Sparkles` | `/settings?section=agent&tab=skills&returnTo=/agent...` | 打开 `AgentSettings` 并定位 `AgentSettingsTab.skills`（独立页可进设置页对应分区，伴随模式弹窗直达） |
| **MCP 连接与授权** | `Plug` | `/settings?section=connections&conversation={id}&returnTo=/agent...` | 打开设置 `连接与授权`（`AgentSettingsTab.connections`）并传当前 `conversationId` |
| **定时任务** | `CalendarClock` | `/agent?view=schedules`（附会话内已建定时数） | `_go(agentLocation(AgentView.schedules))` |
| **全部 Agent 设置** | `SlidersHorizontal` | `/settings?section=agent&returnTo=/agent...` | 调用现有 `_openSettings()`（记忆 / 模型 / 执行限制 / 审批默认） |

6. **分割线 + 折叠区：`子智能体`（`N v`）**
   - **显示条件**：全会话汇总 `allSubagents.length > 0` 时渲染（上方配 `0.5px` `kb-hairline` 分割线）；为 `0` 时整区隐藏，避免单 Agent 对话出现空占位。
   - **排序规则**：按优先级稳定排序——① `status === 'running'` 置顶；② 其余按任务倒序（最新任务在前）、同任务内按委派顺序（`index` 升序）。确保正在执行与最新分派的子智能体始终一眼可见。
   - **状态图标与文案映射（100% 匹配真实 OpenAPI `status` + `errorCode`）**：

| 真实状态条件 | 图标（`15px`） | 颜色 Token | 行尾紧凑信息（tabular） |
| --- | --- | --- | --- |
| `status === 'running'` | 呼吸琥珀点 / `14px Spinner` | `kb-amber` | 优先 `{iterationCount}/{maxIterations} 轮` 或实时耗时 `12s` |
| `status === 'succeeded'` | `CheckCircle2` | `kb-success` | 耗时（如 `14s`） |
| `status === 'failed' && errorCode === 'timeout'` | `Clock` | `kb-danger` | `超时` |
| `status === 'failed'`（其余 `errorCode`） | `AlertCircle` | `kb-danger` | `delegatedErrorShortLabel(errorCode)`（如 `轮次上限`/`模型异常`/`失败`） |
| `status === 'cancelled'` | `Ban` | `kb-ink-3` | `已取消` |

   - **默认展示上限与展开阈值**：
     - 折叠区默认展开（`expanded = true`）；可点击 `子智能体 {N} v` 整行折叠收起。
     - 列表默认展示前 **6** 项；若 `allSubagents.length > 6`，底部显示静默文字按钮 `展开其余 {N - 6} 个子智能体`（展开后列表包裹在 `max-h-[300px] overflow-y-auto` 可滚区域内，避免超长列表撑破桌面视口）。
   - **单行结构与选中态**：
     - 行高 `36px`（桌面）/ `48px`（移动）；标题：`{role}`（若非默认 `'子任务'`）+ ` · ` + 截断 `{goal}`（单行 `truncate`，完整 `goal` 放 `title` / Tooltip）。
     - 若当前右侧 `WorkspacePane` 正停留在 `(entry.taskId, entry.child.id)`，该行应用 `bg-kb-well font-semibold text-kb-ink`。
   - **一键跳转**：点击任意子智能体行，立即关闭浮层并调用 `openDelegatedTask(entry.taskId, entry.child.id)`（Web）/ `_openDelegatedTask(entry.taskId, entry.child.id)`（Flutter），直接切到右侧 `WorkspacePane` 的 `子任务` 标签并选中该子智能体。

### 5.5 键盘导航、焦点管理与无障碍
- 触发胶囊声明 `aria-haspopup="dialog"`（Web）与 `aria-expanded={open}`，无障碍名称包含动态状态（如 `概览，2 项待确认` / `概览，3 个子智能体运行中`）。
- 浮层内支持 `Tab` / `Shift+Tab` 顺序遍历与 `Escape` 关闭并归还焦点至触发胶囊；组合输入期间（`isImeComposing`）不截获 `Escape`。
- 移动端所有可点击行与触发胶囊严格满足 `min-h-11`（`44px`）触控目标。

---

## 6. 特性二：对话流降噪与上游 Cuelark 组件升级

### 6.1 连续 `已自动编辑` Checkpoint 自动分组（Web + Flutter 对等）

#### 6.1.1 精确分组规则（`groupTaskProposals`）
在单个任务的提案渲染层（Web `TaskRow` 的 `articleProposals` 渲染管线 / Flutter `AgentRunView` 的 `proposals` 循环）引入纯函数分组：
- **判定条件（沿用既有精确条件，不放宽）**：
  - `kind === 'document_edit'` 且 `status === 'applied'` 且 `autoApproved === true` 且 `baseRevision >= 1` 且存在合法文章回执（`receipt` / `appliedArticleRef(proposal) != null`）。
- **连续合并算法**：
  - 遍历任务提案序列，将**相邻连续**满足判定条件的提案归为一段 `run`：
    - `run.length === 1` → 保持渲染单条 `#115` 单行 `Checkpoint` / `AgentCheckpoint`（零额外嵌套与点击成本）。
    - `run.length >= 2` → 渲染 1 个 `CheckpointGroup` / `AgentCheckpointGroup`。
  - 任意非自动编辑提案（`pending`、`document_create`、`conflicted`、`rejected`、`user_input`、`mcp_access` 等）立即打断连续段并独立原样渲染。
- **默认展开态与深链自动展开**：
  - 默认 `expanded = false`。
  - 若当前定位目标（Web `focusTarget.proposalId` / Flutter `locateAttention`）命中组内某条提案，或组内某条提案正在报错（如 409 恢复冲突），自动设置 `expanded = true` 以保证 DOM 可聚焦与错误可见。

#### 6.1.2 折叠态与展开态视觉规格

1. **折叠态单行胶囊**（延续 `#115` 视觉语言）：
   - 两侧 `0.5px` `--kb-hairline` 水平细线，居中单行 `kb-glass-chrome` 胶囊（桌面 `>=420px` / `sm+` 为 `rounded-full flex-nowrap`；窄屏 `<420px` 为 `rounded-kb-tile` 紧凑折行，按钮使用 `Center(widthFactor: 1, heightFactor: 1)` 杜绝宽度撑满）。
   - 组成元素（左 → 右）：
     - 琥珀 `BookmarkIcon`（`12–13px`）
     - 汇总文案（按去重 `receipt.targetId ?? targetId` 统计文章数 `uniqueDocs`）：
       - `uniqueDocs === 1`：`已自动编辑《{articleTitle}》· {N} 处修订`
       - `uniqueDocs >= 2`：`已自动编辑 {uniqueDocs} 篇文章 · 共 {N} 处修订`
     - 时间区间（`kb-tabular` `11px` `kb-ink-2`）：首尾 `HH:mm` 相同时显示 `16:21`，不同时显示 `16:21–16:26`。
     - 快捷操作 1：**`查看变更`**（`EyeIcon`）→ 直接在右侧 `WorkspacePane` 打开该组**最新一条**自动编辑的 diff 审阅面板（右栏顶部胶囊条可一步切换同任务其他 4 条变更）。
     - 快捷操作 2：**`展开明细`** / **`收起`**（带 `180°` 旋转 `ChevronDownIcon`，`aria-expanded={expanded}`）。
2. **展开态明细面板**：
   - 使用 `DisclosureBody`（Web，`300ms` 展开 / `140ms` 收起）与 `KbAnimatedDisclosure`（Flutter，`200ms easeOutCubic`）在胶囊下方展开 1 张静谧 `24px`（`rounded-kb-tile`）`kb-glass-panel` / `kb.glassSolid` 列表面板（**不再为每条子项重复绘制左右横贯分隔线**），子项之间用 `0.5px` `--kb-hairline` 分隔。
   - 每行展示：`《{articleTitle}》`（单行截断，tooltip 显示完整标题与 `summary`）+ `HH:mm`（tabular）+ **`查看变更`** + **`恢复改前`**（保留完整恢复中转环、`已恢复改前` 态与 `409` 冲突提示）。
   - **同篇文章多条连续编辑的恢复提示**：当组内同一 `targetId` 存在多条修订时，仅最新一条的 `receipt.revision` 对应文档最新头版本；较早条目仍保留安全的后端 CAS 恢复调用（遇 409 显示明确提示引导前往版本历史），并在界面上以轻字标注 `较早修订` 降低误点预期。

#### 6.1.3 关键工程不变量：Web `ProposalReviewPortal` 与标题免预请求
- **Portal 挂载不变量（Web 专属红线）**：在 Web 中，右侧 `WorkspacePane` 的 `ReviewPanel` 是由各 `ProposalViewer` 内部的 `<ProposalReviewPortal>` 通过 `createPortal(review, reviewHost.target)` 挂载的。当 `CheckpointGroup` 处于折叠态时：
  - 绝不能卸载组内 `ProposalViewer` 或把 `ProposalReviewPortal` 包裹在未挂载条件分支内；
  - 实现方式：在 `CheckpointGroup` 中，将展开态明细 DOM 放在 `DisclosureBody`（折叠时 `inert` + `aria-hidden`）内，同时保持每个子提案的 `<ProposalReviewPortal>` 始终挂载在 `ReviewHost` 作用域内（因为 `createPortal` 渲染目标在 `WorkspacePane` 的 `reviewPortalTarget` 中，不受源树 `inert` 影响），保证无论从分组胶囊还是顶部「概览」点击 `查看变更`，右侧 `ReviewPanel` 均即时呈现。
- **标题解析免预请求**：Web 同步对齐 Flutter `agent_run_turn.dart` 的 `articleTitle()` 策略，优先从 `snapshot.references` 中按 `document:{receipt.targetId}:r{receipt.revision}`（或匹配同 `documentId` 的最新引用）同步读取文章标题，其次使用已缓存的 `ProposalDetail.afterTitle/beforeTitle`，最后回退 `proposal.summary`；避免 5 条折叠检查点同时触发 5 次只为读标题的网络请求。

---

### 6.2 上游 Cuelark `Subagent` 接入（Web + Flutter 对等）

#### 6.2.1 组件定位与 API 适配
基于上游 `cuelark/ui/src/registry/cuelark/ui/subagent.tsx`，新增 Web 原语 `apps/web/src/features/personal-agent/cuelark/subagent.tsx`，并由 `messages/delegated-task-list.tsx` 消费；Flutter 在 `apps/flutter_client/lib/features/agent/agent_delegated_tasks.dart` 实现视觉与交互 1:1 对等升级。

| 属性 / 能力 | 上游 `subagent.tsx` | DontsKb Native 适配版（Web & Flutter 统一契约） |
| --- | --- | --- |
| 容器造型 | `rounded-xl border bg-card`（`12px`，违反 `DESIGN.md`） | `kb-glass-panel rounded-kb-tile`（`24px` 连续圆角、`0.5px` 顶光白边、单柔影）；选中态左侧 `3px` `kb-amber`（失败 `kb-danger`）竖条 + 柔和 ring |
| 角色名 `name` | `font-mono` | 改为系统字 `font-kb-ui` `kb-well` 胶囊（适配中文角色如「知识调研」「协议对照」），内包 `truncate` 防 340px 窄栏溢出 |
| 状态枚举 `status` | `'running' \| 'done' \| 'error'` | 扩展为 **`'running' \| 'done' \| 'error' \| 'cancelled'`**，直接映射 `AgentDelegatedTask.status`（`succeeded → done`、`failed → error`）；配合 `statusLabel` 显示中文（含 `errorCode === 'timeout'` 的 `超时`） |
| 运行中动态活动 `activity` | `TextShimmer` | Web 直接复用现有 `cuelark/text-shimmer.tsx`（`cue-text-shimmer` 已在 `theme.css`）；Flutter 新增 `KbTextShimmer`（`ShaderMask` 线性扫光，尊重 `KbMotion.shouldAnimateAmbient`） |
| 完成微动效 | `flash(ref)` + `pop(done)`（WAAPI） | Web 复用 `cuelark/motion.ts` 的 `flash` 与 `pop`（纯 WAAPI，尊重 `prefers-reduced-motion`）；Flutter 在状态由 `running → succeeded` 时触发 420ms 弹性缩放（`0.5 → 1.06 → 1.0`）+ 轻琥珀边光脉冲（尊重 `KbMotion.isReduced`） |
| 指标与快捷操作 | 仅 `duration` | 扩展 `metrics`（tabular `2/8 轮 · 14s`，**补齐 Flutter 运行中基于 `startedAt` 的 1s 实时计时**）与 `actions`（`单停` / `重试`，`stopPropagation`） |
| 双模式交互 | 点击整卡展开 `CollapsibleContent` | 提供 `onInspect?: () => void`：**点击卡片主区**直达右侧 `WorkspacePane` `SubagentsTab`；**点击右侧独立折叠箭头钮**（`aria-label="展开速览"`）在卡片下方虚线左轨（`border-s-[1.5px] border-dashed border-kb-hairline`）展开完整目标、摘要/报错及「在右侧查看完整轨迹与产出 →」按钮；无 `onInspect`（如测试或无右栏场景）时点击卡片直接展开行内速览 |
| `#87` 宽度防溢出 | 缺少 `grid-cols-1` 与 `overflow-hidden` | 根节点强制 `min-w-0 max-w-full overflow-hidden`，内部网格全部 `grid grid-cols-1 min-w-0`，所有 `goal`/`activity` 均设 `min-w-0 max-w-full truncate`，展开区设 `[overflow-wrap:anywhere] break-words` |

---

### 6.3 上游 Cuelark `TraceWaterfall` 接入（Web + Flutter 对等）

#### 6.3.1 上游缺陷修复与 Native 化改造清单
移植上游 `cuelark/ui/src/registry/cuelark/ui/trace-waterfall.tsx` 至 `apps/web/src/features/personal-agent/cuelark/trace-waterfall.tsx`（Flutter 原生实现 `apps/flutter_client/lib/features/agent/agent_trace_waterfall.dart`），并**强制修复**上游源码中发现的 6 处问题：

1. **网格线对齐修复**：上游用 `left-[min(14rem,40%)]` 硬编码网格线位置，与行网格 `minmax(9rem,14rem)_1fr` 在 `360–500px` 右栏下错位。改为网格线层复用同一双列 Grid 并在第二列（`col-start-2`）绘制纵向 `0.5px` `kb-hairline` 刻度线，任意宽度零偏移。
2. **流式新增节点默认展开**：上游用 `useState(() => new Set(initialIds))` 存储展开集，导致 SSE 新到达的子智能体默认折叠。改为维护 `collapsedIds: Set<string>`，所有含子节点的 Span 默认展开，用户点击折叠后加入 `collapsedIds`。
3. **空数据防护**：上游 `Math.max(...all.map(...))` 在空数组时返回 `-Infinity`。明确保底 `Math.max(0, ...)` 并在无可执行步骤时展示 Native 空态（`暂无执行轨迹`）。
4. **减少动效与低功耗实时刷新**：
   - 上游在运行态无条件执行 60fps `requestAnimationFrame` 且未检查 `prefers-reduced-motion`。
   - Web：尊重 `usePrefersReducedMotion()`，开启减少动效时禁用条尾呼吸光效并降频至 `1000ms` 步进；常规模式下使用 `150ms` 节流时钟更新 `now`（丝滑且 CPU 占用下降 ~90%）。
   - Flutter：仅在 `widget.active && hasRunningSpan` 时运行时钟；尊重 `KbMotion.shouldAnimateAmbient(context)`（减少动效或测试禁用连续动画时停止周期动画，仅随 SSE 快照更新）。
5. **长任务刻度自适应与 Native 色彩**：
   - 时间轴步长数组扩展为 `[0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]`（覆盖 5–10 分钟多 Agent 长任务）。
   - 容器改用 `kb-reading-sheet rounded-kb-panel`（`26px`），彻底移除 `rounded-xl` 与虚假 `$cost` 金额显示。
   - 条形色阶严格收敛至 Native 体系：
     - `agent`（主任务 / 子智能体）：`bg-kb-ink/15 ring-1 ring-kb-ink/25`（暗色 `kb-ink/20`）
     - `llm`（模型思考 / 回复输出）：**`bg-kb-amber`**（唯一 Native 琥珀色）
     - `tool`（工具调用）：`bg-kb-ink/65`
     - `error`（失败 / 超时）：`bg-kb-danger`
     - `cancelled`（已取消）：`bg-kb-ink-3/55`
6. **交互点击定位（`onSelectSpan`）**：
   - 点击子智能体 Span 行 → 跳转右侧 `WorkspacePane` 的 `subagents` 标签并选中该子智能体；点击该行左侧箭头 → 原地展开/收起其步骤子条（若该子智能体尚未拉取详情且 `traceVersion > 0`，展开时按需触发单次 `delegatedTaskDetail` 拉取）。
   - 点击工具 Span 行 → 在瀑布图下方（或行内展开区）展示该 `executionItem` 的摘要输入/输出预览，并可按需调用既有 `GET /tasks/{id}/execution-items/{itemId}` 查看完整详情；若带 `workspacePath`，附「在文件中查看」直达 `FilesTab`。

#### 6.3.2 真实三层 Span 构建算法（`buildTaskTraceSpans`）

Web（`workspace/trace-builder.ts`）与 Flutter（`agent_trace_builder.dart`）采用完全一致的纯函数构建逻辑：

```ts
export type TraceSpanMeta =
  | { kind: 'task'; taskId: string }
  | { kind: 'execution_item'; taskId: string; itemId: string; workspacePath?: string }
  | { kind: 'subagent'; taskId: string; childId: string; traceVersion: number; hasLoadedSteps: boolean }
  | { kind: 'subagent_step'; taskId: string; childId: string; stepNo: number };
```

- **时间零点 `t0`**：取 `task.createdAt`、所有 `executionItems[].startedAt` 与所有 `delegatedTasks[].startedAt` 中最早的有效时间戳（ms）。
- **第 0 层（Root `agent`）**：
  - `id = "task:{task.id}"`，`name = 截断 task.goal（最多 28 字）`，`start = 0`。
  - `end`：任务为 `running | stopping` 时置 `undefined`（实时生长）；终态取 `max(所有子 span 最大 end, task.activeMillis / 1000)`。
  - 若任务曾经历长时间 `waiting_confirmation` 等待人工审批导致墙钟跨度远大于 `activeMillis`，Tooltip 明确标注 `墙钟 {wallSec}s · 主动执行 {activeSec}s`，避免误解。
  - `tokens`：仅当 `task.executionUsage` 提供非空 `inputTokens` 或 `outputTokensUsed` 时写入总和；否则为 `undefined`（页脚仅展示真实存在的 `模型 N 次 · 工具 M 次` 及可选 `· X tok`）。
- **第 1 层（主任务执行项 & 子智能体）**：
  - **`executionItems`**（过滤与 `TaskProgress` 一致的冗余 `final_candidate`）：
    - `kind === 'message'` → `SpanKind = 'llm'`，名称 `'模型输出'`；
    - `kind === 'compaction'` → `SpanKind = 'tool'`，名称 `'自动压缩上下文'`；
    - `kind === 'tool'` → `SpanKind = 'tool'`，名称 `displayLabel || tools[name] || name`；
    - `start = max(0, (parse(startedAt) - t0) / 1000)`；
    - `end`：`status === 'running'` 时为 `undefined`；否则优先 `finishedAt`，回退 `start + max(0.05, durationMillis / 1000)`；
    - `error = isExecutionFailure(status)`。
  - **`delegatedTasks`**：
    - `SpanKind = 'agent'`，名称 `delegatedRoleLabel(child)`（附截断 `goal` 作副标题/Tooltip）；
    - `start = max(0, (parse(child.startedAt) - t0) / 1000)`；
    - `end`：`status === 'running'` 时为 `undefined`；否则优先 `child.finishedAt`，回退 `child.durationMs != null ? start + max(0.1, child.durationMs / 1000) : start + 0.1`；
    - `error = child.status === 'failed'`，`cancelled = child.status === 'cancelled'`；
    - **自动归巢**：若存在 `name === 'delegate_tasks'` 的父工具 Span 且其时间窗口 `[start - 2s, end + 2s]` 覆盖该子智能体的 `startedAt`，将该子智能体挂载在该 `delegate_tasks` Span 的 `children` 下（清晰呈现并行扇出！）；否则直挂 Root `agent` 下。
- **第 2 层（按需加载的子智能体步骤 `AgentDelegatedTaskStep[]`）**：
  - 当 `delegatedDetails[child.id]` 已在缓存中（或用户点击该子智能体节点展开拉取）时，将其 `steps[]` 映射为子 Span：
    - `kind === 'thinking'` → `'llm'`；`kind === 'tool_call'` → `'tool'`；`kind === 'error'` → `'tool'` + `error: true`；
    - 时间起止按 `startedAt` / `finishedAt` / `durationMs` 计算并下界钳制在父子智能体 `start` 之后。

#### 6.3.3 `WorkspacePane` 统一 5-Tab 排布与防拥挤策略
- **统一 Tab 枚举与顺序**（Web `WorkspaceTab` & Flutter `AgentWorkspaceTab`）：
  1. `outputs`（`产物` 或无交付物仅有文档提案时显示 `审阅`）
  2. `files`（`文件`）
  3. `subagents`（`子任务`）
  4. **`trace`（`轨迹`，新增）**
  5. `terminal`（`终端`）
- **不拥挤排布规则**：
  - 延续动态显隐机制：`trace` 标签在 `activeTab === 'trace'` 时必显；当任务有工具调用或子任务时，若当前可见标签数 `<= 3` 直接并排展示，若可见标签数 `>= 4` 且右栏宽度 `< 560px`（Web `@max-[560px]` / Flutter `width < 560`）时，分段胶囊省略非活跃标签的 `(N)` 数字后缀（仅保留 `产物 | 文件 | 子任务 | 轨迹 | 终端`，总宽约 `212px`，为左侧标题留足空间），移动端则归入现有「浏览文件与视图」下拉菜单。
  - 同时在对话内 `TaskProgress`（「查看完整记录」旁）与 Flutter `AgentTaskExecution` 展开区末尾提供一个轻入口「查看轨迹瀑布图」，点击同样直达 `WorkspacePane` 的 `trace` 标签。
- **零 Remount & 无闪烁刷新契约（继承 `#93`/`#95`/`#96`）**：
  - Web：`TabsContent value="trace" forceMount={hasVisitedTab('trace') ? true : undefined}` + `data-[state=inactive]:hidden`；在 `TraceTab` 内按 `(scope, taskId, goalRevision)` 缓存已分页拉取的 `executionItems`，刷新时保留既有瀑布图并仅在顶部显示轻量 `Spinner`，绝不清空回退骨架。
  - Flutter：`AgentWorkspace` 的 `KbAnimatedIndexedStack` 扩展为 5 槽位，保持 `unanimatedIndices: { AgentWorkspaceTab.outputs.index, AgentWorkspaceTab.files.index }` 不变；`AgentWorkspaceTrace` 接收 `active: resolvedTab == AgentWorkspaceTab.trace`，切离 Tab 时暂停实时刷新计时器并保留滚动与展开状态。

---

### 6.4 对上游 Cuelark `Task` 与 `Branch` 的诚实评估结论

| 上游组件 | 决策 | 真实数据核验结论 |
| --- | --- | --- |
| **`Task`（`task.tsx`）** | **本轮不引入**（保留现有 `Plan` + `ChainOfThought`） | 上游 `Task` 依赖结构化待办数组 `{ label, status: 'done' \| 'active' \| 'todo' }[]` 与实时完成进度条。核验 OpenAPI 后确认：`AgentTask.plan` 为**自由 Markdown 字符串**（由模型自由撰写，后端不维护逐项完成态），硬解析 Markdown 复选框脆弱且易与实际执行脱节；`AgentDeliveryItem[]` 为结果交付核验而非过程待办清单。因此保持现有 `Plan` 展示工作计划、`ChainOfThought` 展示可观测步骤；待未来后端引入结构化 `AgentPlanStep[]` 协议后再接入 `Task`。 |
| **`Branch`（`branch.tsx`）** | **不引入**（保留现有 `ConversationForkMenu` / Flutter 分支菜单） | 上游 `Branch` 用于同一条助手消息的原位多版本重新生成翻页（`< 2 / 3 >`）。DontsKb 的分支能力基于 `POST /api/v1/agent/conversations/{id}/forks` 与 `AgentConversationForkAnchor`，语义是**从任意锚点另开一条独立新会话**，消息与任务本身不存储原位 `versions[]` 数组。强行套用 `Branch` 与产品模型不符；保留现有「从这里另开对话」交互最清晰诚实。 |

---

## 7. 精确文件地图与构建器实施边界（Exact File Map & Builder Plan Boundaries）

实现阶段可并行拆分 **Web Builder**（仅修改 `apps/web/**`）与 **Flutter Builder**（仅修改 `apps/flutter_client/**`），双方**零文件交集**，且均**不触碰 `backend/**`、`packages/**` 与 `.css` 文件**。

### 7.1 Web 端文件地图（`apps/web/src/features/personal-agent/`）

| 文件路径 | 操作 | 职责与核心约束 |
| --- | --- | --- |
| `overview/overview-summary.ts` | 新增 | 纯函数 `buildConversationOverview(...)`：跨全会话聚合审阅/产物文件/终端/轨迹/子智能体（零网络请求） |
| `overview/agent-overview-hub.tsx` | 新增 | 顶栏 `「概览」` 触发胶囊 + 桌面 `Popover`（`320px` `kb-glass-chrome`）/ 移动 `Sheet side="bottom"` + `技能与连接 >` 展开区 + `子智能体` 折叠列表（前 6 条 + 展开其余 N 个） |
| `proposals/checkpoint-group.tsx` | 新增 | 纯函数 `groupTaskProposals(...)` + `CheckpointGroup` 单行分组胶囊 + `DisclosureBody` 展开 `24px` 面板；保持所有子 `ProposalReviewPortal` 位于 `inert` 外常驻挂载，优先从 `snapshot.references` 解析标题 |
| `cuelark/subagent.tsx` | 新增 | 移植并 Native 化 Cuelark `Subagent`（`24px` 玻璃卡、4 态、`TextShimmer`、`flash`/`pop`、`onInspect` + 行内虚线速览轨、严守 `#87` `grid-cols-1 min-w-0 max-w-full overflow-hidden`） |
| `cuelark/trace-waterfall.tsx` | 新增 | 移植并 Native 化 Cuelark `TraceWaterfall`（修复网格对齐、`collapsedIds`、空数据、降频/减少动效、移除 `$cost`、支持 `onSelectSpan` 与按需展开子节点） |
| `workspace/trace-builder.ts` | 新增 | 纯函数 `buildTaskTraceSpans(...)`：映射 `PersonalTask` + `executionItems` + `delegatedTasks` + 可选 `delegatedDetails` 为三层 `TraceSpan[]` |
| `workspace/trace-tab.tsx` | 新增 | `WorkspacePane` 的 `trace` 标签宿主：懒加载 `execution-items`（切页保活、不擦除旧数据）、按需拉取展开的子智能体 steps 与工具详情抽屉 |
| `cuelark/UPSTREAM.md` | 修改 | 在 `Files adopted` 表中补充 `subagent` 与 `trace-waterfall`，记录 Native 适配说明（MIT 声明沿用 `/licenses/Cuelark-MIT.txt`） |
| `agent-page.tsx` | 修改 | 顶栏替换单一胜出胶囊为 `AgentOverviewHub`；扩展 `activeTab` 支持 `'trace'`；新增 `openWorkspaceTrace`、`openOverviewReview`、`openWorkspaceTerminal` 回调；保持 `keepWorkspaceMounted` 与 `workspaceRefreshKey`（不含 `activeTab`） |
| `agent-panel.tsx` | 修改 | 伴随面板接入紧凑 `AgentOverviewHub`（点子智能体切面板内 `SubagentInspector`，其余跳转完整页对应 Tab） |
| `workspace/workspace-types.ts` & `workspace/workspace-state.ts` | 修改 | `WorkspaceTab` 扩展 `'trace'`；导出共享辅助供 `overview-summary.ts` 复用 |
| `workspace/workspace-pane.tsx` | 修改 | 接入 `trace` Tab（第 4 位、`forceMount` 懒保活、宽窄自适应省略非活跃计数、透传 `executionApi` 与 `onOpenFile`） |
| `messages/delegated-task-list.tsx` | 修改 | 使用新 `cuelark/subagent.tsx` 替换旧手写卡片，保留全部既有 `data-delegated-card` 测试契约与 `#87` 溢出防线 |
| `messages/task-row.tsx` & `proposals/proposal-controller.tsx` | 修改 | `articleProposals` 接入 `groupTaskProposals` + `CheckpointGroup`；`ProposalViewer` 支持 `group-row` 与 `snapshot.references` 标题透传，不改动 `cuelark/checkpoint.tsx` 的 `#115` 单条修复 |
| `messages/task-progress.tsx` | 修改 | 在「查看完整记录」旁补充轻入口「查看轨迹瀑布图」（回调打开右侧 `trace` Tab） |
| `tests/unit/features/personal-agent/**` | 新增/修改 | 新增 `overview/overview-hub.test.tsx`、`proposals/checkpoint-group.test.tsx`、`workspace/trace-waterfall.test.tsx`；更新 `agent-page.test.tsx`、`workspace-pane.test.tsx`、`messages/subagent-overflow.test.tsx` |

### 7.2 Flutter 端文件地图（`apps/flutter_client/lib/features/agent/`）

| 文件路径 | 操作 | 职责与核心约束 |
| --- | --- | --- |
| `agent_overview_summary.dart` | 新增 | 纯 Dart 全会话聚合器 `AgentOverviewSummary.fromTasks(...)`（与 Web `overview-summary.ts` 1:1 逻辑对等） |
| `agent_overview_hub.dart` | 新增 | `AgentOverviewTrigger` 胶囊 + 桌面 `ShadPopover`（WebView 场景自动用免模糊 `KbGlassPanel.reading`）/ 移动 `showKbBottomSheet` + `技能与连接 >` 内嵌折叠项 + `子智能体` 折叠目录 |
| `agent_checkpoint_group.dart` | 新增 | `groupAgentTaskProposals(...)` + `AgentCheckpointGroup` 单行分组胶囊 + `KbAnimatedDisclosure` 展开 `24px` 面板（基于 `#115` `AgentCheckpoint` 复用按钮收缩实现，不破坏单条 `AgentCheckpoint`） |
| `agent_trace_builder.dart` | 新增 | 纯 Dart 三层 Span 构建器 `buildAgentTraceSpans(...)`（与 Web `trace-builder.ts` 1:1 对等） |
| `agent_trace_waterfall.dart` | 新增 | Native `AgentTraceWaterfall`（自定义时间轴网格绘制 + 树形折叠 + 点击定位 + `KbMotion.shouldAnimateAmbient` 守卫的运行条）+ `AgentWorkspaceTrace` 懒加载 Tab 宿主 |
| `agent_conversation_header.dart` | 修改 | 桌面独立页移除碎片化「Agent 设置 / 新对话 / 单一胜出胶囊」改挂 `AgentOverviewTrigger`；移动紧凑页保留 `AgentOverviewTrigger` + 精简 `…`（仅重命名/新对话）；伴随模式按需展示紧凑触发器 |
| `agent_screen.dart` | 修改 | 接入 `AgentOverviewHub` 全部跳转回调（审阅、产物、文件、终端、轨迹、子智能体、技能/连接/定时/设置）与关闭右栏回调 |
| `agent_workspace_selection.dart` & `agent_workspace_pane.dart` | 修改 | `AgentWorkspaceTab` 扩展 `trace`（顺序 `outputs, files, subagents, trace, terminal`）并支持 `openTrace(taskId)` / `openTerminal(taskId)` |
| `agent_workspace.dart` & `agent_workspace_header.dart` | 修改 | `KbAnimatedIndexedStack` 增第 4 槽 `AgentWorkspaceTrace`（严守 `unanimatedIndices: { outputs.index, files.index }`）；顶栏分段器支持 5-Tab 宽窄自适应防拥挤 |
| `agent_delegated_tasks.dart` & `agent_ui_kit.dart` | 修改 | 升级 `_DelegatedTaskCard` 为 Cuelark `Subagent` Native 对等体（新增 `KbTextShimmer`、1s 实时计时器、完成弹跳微动效、独立折叠箭头 + `KbAnimatedDisclosure` 行内速览轨） |
| `agent_run_turn.dart` & `agent_task_execution.dart` | 修改 | `AgentRunView` 提案渲染接入 `groupAgentTaskProposals` + `AgentCheckpointGroup`；`AgentTaskExecution` 展开区增加「查看轨迹瀑布图」轻入口 |
| `test/features/agent/**` | 新增/修改 | 新增 `agent_overview_hub_test.dart`、`agent_checkpoint_group_test.dart`、`agent_trace_waterfall_test.dart`；同步更新 `agent_approval_mode_test.dart`、`agent_subagents_test.dart`、`agent_workspace_test.dart` |

### 7.3 既有不变量保护核对表
- **`#115` 兼容**：Web `cuelark/checkpoint.tsx` 与 Flutter `agent_checkpoint.dart` 仅按需提取内部按钮子组件供 `CheckpointGroup` 复用，保留单条胶囊 `sm:flex-nowrap` 与 `Center(widthFactor: 1, heightFactor: 1)` 回归测试全绿。
- **`#87` 兼容**：Web 新增测试覆盖 340px 伴随面板与 393px 移动视口下超长中文+UUID `Subagent`、`CheckpointGroup`、`TraceWaterfall` 与 `AgentOverviewHub`，断言 `scrollWidth <= clientWidth`。
- **`#93`/`#95`/`#96` 兼容**：打开「概览」浮层不得触发额外网络请求；切 Tab 至 `trace` 再切回 `outputs`/`files`/`subagents` 不销毁既有 DOM/Flutter State，也不重复请求附件或覆盖当前滚动位；Flutter `AgentWorkspace` 严禁对 `outputs`/`files` 槽位施加动画或模糊遮挡。

---

## 8. 验证与视觉验收矩阵（Verification & Visual Acceptance Matrix）

实现完成后，按以下矩阵逐项验证并输出真实命令结果与截图证据：

### 8.1 自动化测试与静态检查
1. **Web 静态与单元回归**：
   - `corepack pnpm --filter @dontskb/web check`（`tsc --noEmit`）
   - `corepack pnpm --filter @dontskb/web build:bundle`（`vite build`）
   - `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/style-boundaries.test.ts tests/unit/features/personal-agent`
   - `corepack pnpm exec biome check <modified-and-added-web-files>`
2. **Flutter 静态与 Widget 回归（使用仓库固定 Flutter SDK）**：
   - `dart format --output=none --set-exit-if-changed lib test`
   - `flutter analyze --no-pub`
   - `flutter test --no-pub test/features/agent test/ui/core/kb_motion_test.dart test/app/workspace_shell_stability_test.dart test/app/mobile_overhaul_regression_test.dart`
3. **Flutter macOS 实机构建与集成测试**：
   - `flutter build macos --debug --no-pub`
   - `flutter test --no-pub integration_test/editor_test.dart -d macos`（验证 `WKWebView` / `EditorView` 在伴随面板打开「概览」浮层时零渲染/合成退化）
4. **仓库文档与格式检查**：
   - `corepack pnpm check:docs`
   - `git diff --check`

### 8.2 真实浏览器 Playwright 与跨端视觉验收矩阵

| 验收场景 | 视口 / 平台 | 核心验收断言 |
| --- | --- | --- |
| **1. 顶栏与「概览」Popover（有待确认 + 多子智能体）** | Web `1280×1050` Light & Dark · Flutter macOS | 右上角仅 1 枚「概览」胶囊（琥珀点 + 计数）；打开后 320px Native 玻璃浮层无裁剪，5 主行真实计数准确，子智能体按运行中→最新倒序展示前 6 项并出现「展开其余 N 个」；点击任意行准确关闭浮层并打开右栏对应 Tab/对象 |
| **2. 「概览」移动端 Bottom Sheet** | Web `393×852` · Flutter Android | 顶栏「概览」胶囊与 `…` 触控区均 `≥44px`；点击弹出 `28px` 顶圆角 + `36×5px` grabber 的底部抽屉；行高 `≥54px`，内容可滚动且不遮挡安全区 |
| **3. 伴随面板紧凑态 + WebView 免模糊** | Web `340px` 侧栏 · Flutter macOS 伴随文档编辑 | 「概览」浮层不溢出窄栏；Flutter 伴随浮层使用无模糊 `KbGlassPanel.reading`，底层文档 `EditorView` 无闪烁、无黑块、无裁切 |
| **4. 5 连 `已自动编辑` 自动折叠与展开** | Web `1280×1050` & `393×852` · Flutter macOS & Android | 5 条自动编辑收起为 1 条单行胶囊（`已自动编辑 2 篇文章 · 共 5 处修订 · 16:21–16:26`）；折叠态点击「查看变更」仍可成功在右侧打开 `ReviewPanel`；点击「展开明细」平滑展示 `24px` 面板 5 行明细，每行独立支持「查看变更」与「恢复改前」；单条自动编辑仍渲染原 `#115` 单行胶囊 |
| **5. Cuelark `Subagent` 升级与零溢出** | Web `1280px` / `393px` / `340px` · Flutter macOS | 运行态呈 `TextShimmer` + 实时秒表；完成态播 `flash`/`pop`（减少动效下静止）；点卡主区开右栏 `SubagentsTab`，点折叠箭头展开行内虚线速览轨；超长中文+UUID 下严格 `scrollWidth === clientWidth` |
| **6. Cuelark `TraceWaterfall` 瀑布图** | Web Split Pane `420px` & `640px` · Flutter macOS & Android | 从「概览 → 执行轨迹」进入 `trace` Tab，三层嵌套（Root → `delegate_tasks` → 并行子智能体 → 懒展开步骤）刻度线与条形零错位；无 `$cost` 假数据；点击子智能体条直达 `SubagentsTab`；在 `outputs / files / subagents / trace / terminal` 间来回切换零 remount、零重复拉取、零骨架闪烁 |
