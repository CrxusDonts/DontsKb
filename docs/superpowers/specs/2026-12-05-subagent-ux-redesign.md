# Agent 子智能体（Subagent）行内 UI & UX 重构设计规格

- **状态**：已实施（Web 与 Flutter 已按本规格落地并通过验证）
- **适用范围**：Web（`apps/web`）与 Flutter 原生客户端 macOS / Android（`apps/flutter_client`）100% 跨端对等
- **视觉母本**：[DESIGN.md](../../../DESIGN.md) · [Native 设计系统](../../design/design-system.md) · [产品共识](../../product.md)
- **演进关系**：本规格取代 [Agent 概览与 Cuelark 组件升级规格](2026-12-05-agent-overview-cuelark-design.md) 中“对话流行内子任务卡片（独立重卡片 + 灰方块机器人图标 + 行内虚线速览轨）”交互部分；与右上角「概览」浮层、右侧 `WorkspacePane`（`SubagentsTab`）及 `TraceWaterfall` 完全协同
- **零后端改动**：100% 复用现有 OpenAPI v1 `AgentDelegatedTask` / `AgentDelegatedTaskDetail` 契约，不改后端接口与 `@dontskb/api-client` 生成物

---

## 1. 现状诊断：为什么当前子智能体看起来「怪」

结合实机截图与 Web / Flutter 源码逐行核查，当前子智能体在对话流内存在 **5 处根源性体验缺陷**，它们叠加在一起导致界面显得像“贴错位置的调试日志卡片”：

| # | 问题类别 | 影响端 | 源码锚点 | 实机表现与心智摩擦 |
| --- | --- | --- | --- | --- |
| 1 | **时序与位置倒置** | Web 独有 | [task-row.tsx](../../../apps/web/src/features/personal-agent/messages/task-row.tsx#L367-L374)<br>对比 Flutter [agent_run_turn.dart](../../../apps/flutter_client/lib/features/agent/agent_run_turn.dart#L382-L411) | Web 端 `<DelegatedTaskList>` 位于 `<TaskMessage>` 外部，直接悬空挂在最终回答正文与 `[复制] [...]` 操作栏**下方**。子智能体明明发生在回答生成之前，却像回答结束后的多余脚注；而 Flutter 端早已放在 `AgentTaskExecution` 与 `?answer` 之间，两端时序不一致。 |
| 2 | **信息层级彻底倒置** | Web + Flutter | [delegated-task-list.tsx](../../../apps/web/src/features/personal-agent/messages/delegated-task-list.tsx#L117-L119)<br>[subagent.tsx](../../../apps/web/src/features/personal-agent/cuelark/subagent.tsx#L154-L239)<br>[agent_delegated_tasks.dart](../../../apps/flutter_client/lib/features/agent/agent_delegated_tasks.dart#L532-L655) | 真正可读的人类标题 `role`（`读者视角审阅（第02篇）`）被缩成顶行 `11px` 灰胶囊配角；而主 Agent 写给子 Agent 的**内部机器提示词** `goal`（`请先用 read_document 通读第 02 篇全文（注意检查 hasMore 续读）…`）反而被抬成全卡片最粗最亮的 `13.5px` 主标题。连带右上角「概览」浮层（[agent-overview-hub.tsx](../../../apps/web/src/features/personal-agent/overview/agent-overview-hub.tsx#L87) / [agent_overview_summary.dart](../../../apps/flutter_client/lib/features/agent/agent_overview_summary.dart#L54-L59)）也把 `role · goal` 强行拼在一起泄露原始工具名。 |
| 3 | **原始 Markdown 与内部 UUID 泄露** | Web + Flutter | [delegated-task-meta.ts](../../../apps/web/src/features/personal-agent/messages/delegated-task-meta.ts#L143-L151)<br>[agent_delegated_tasks.dart](../../../apps/flutter_client/lib/features/agent/agent_delegated_tasks.dart#L853-L860) | 第 3 行摘要直接渲染未解析的 `**粗体**`、反引号 `` `code` `` 以及截断的内部 UUID 残片（如 ``以下复审基于全文精读第 01 篇……（材料 ID：`88131fac-5918-4...``），读起来像渲染崩溃的原始文本，且单行截断 30 字只剩开场白废话，几乎零信息量。 |
| 4 | **交互暗示互相打架** | Web + Flutter | [subagent.tsx](../../../apps/web/src/features/personal-agent/cuelark/subagent.tsx#L143-L221)<br>[agent_delegated_tasks.dart](../../../apps/flutter_client/lib/features/agent/agent_delegated_tasks.dart#L499-L639) | 卡片右侧唯一可见的导航图标是**向下箭头 `v`**（`ChevronDown`），用户直觉认为“点卡片 = 原地向下展开”；实际点卡片主体是打开右侧分栏 `SubagentsTab`，点小 `v` 才是展开行内虚线速览轨——而速览轨展开后又只是重复打印原始 `goal` + 未渲染 `summary` + 按钮 `在右侧查看完整轨迹与产出 →`，平白增加一层冗余套娃。 |
| 5 | **完成后视觉重量过载 + 违背 Native 视觉纪律** | Web + Flutter | [subagent.tsx](../../../apps/web/src/features/personal-agent/cuelark/subagent.tsx#L117-L139)<br>[agent_delegated_tasks.dart](../../../apps/flutter_client/lib/features/agent/agent_delegated_tasks.dart#L233-L299) | 每个子任务独立套一张重型圆角面板卡片，2 项已完成子任务堆出 ~240px 暗色双框，叠加冗余标题行（`子任务 · 2 项 · 2 已完成` + `并行委派`）与 `7/12 轮` 预算分母；Web 端还在左侧放了带灰色底块的机器人方块图标（`size-7 rounded-kb-ribbon bg-kb-well`），直接违背 [DESIGN.md](../../../DESIGN.md) §4/§7“**图标严禁放进底色方块或圆底中，必须为裸线条**”的硬规则。 |

---

## 2. 业界标杆对标（2025–2026 主流 Agent 产品调研）

针对 **对话流内嵌多智能体 / 子任务执行 UI**，横评 2025–2026 年最具代表性的 5 类产品与设计语言：

| 产品 / 设计语言 | 在回合中的位置 | 运行中呈现 | 完成后默认态 | 标题与摘要策略 | 详情钻取交互 | 对 DontsKb 的取舍 |
| --- | --- | --- | --- | --- | --- | --- |
| **Claude Code / Claude Desktop / Claude Research** | 严格在最终回答正文**上方**（归属执行步骤流） | 单行活跃状态 + 实时当前活动（自动折叠高频读文件循环）+ 局部单停控制 | **自动收折为静默单行摘要**，把阅读空间完整让给最终答案 | 展示**职责身份 + 简短人类意图**，不把长系统指令倾倒到主线程 | 点击进入独立转录视图 / 侧栏检查器，上下文隔离清晰 | **核心借鉴**：完成态极简收折、执行在正文之前、局部单停 |
| **Cursor Composer / Subagents** | 嵌于当前回合的思考与工具执行区内，位于回答与 Diff 之前 | 紧凑分组条目 + 活跃状态脉冲 + 实时动作提示 | 极轻的完成态条目，不抢占对话与 Diff 视觉重心 | 以**可读职责/专长名**领衔，右侧清晰指标 | 整行点击 + 右向钻取进入独立子智能体上下文面板 | **核心借鉴**：统一紧凑分组列表、可读角色标题、清晰的右向钻取 |
| **OpenAI Codex / ChatGPT Deep Research** | 最终回答正文正上方的一行极轻折叠摘要（如 `Thought & ran N tasks for Xm ›`） | 活跃呼吸态 + 当前里程碑单行 + 中途可干预 | **零重边框的单行静默入口**，完全融入正文顶部眉标 | 人类可读的阶段概括，屏蔽底层查询参数与 ID | 点击直接打开**右侧详情抽屉**查看来源、计划与完整执行轨迹 | **核心借鉴**：主对话即纯净阅读面、右侧工作区承接深度审计 |
| **Devin / Manus / Cuelark 上游卡片** | 强控制面：左侧指令流 + 右侧常驻 VM / 终端工作台；Cuelark 卡片偏开发者遥测 | 高密度实时遥测、多行卡片、机器人底块、行内虚线轨 | 卡片常驻展开或保留重边框卡片墙 | 偏重工程调试与命令暴露 | 双入口（行内速览 + 右侧全屏检查） | **明确反借鉴**：DontsKb 是**安静、内容优先的个人知识写作工作区**，重度 IDE 卡片墙与双入口套娃会破坏阅读沉浸感 |
| **Apple Native (iOS 26) & Linear Agent** | 过程日志与正文分层清晰，绝不喧宾夺主 | 单个当前活跃行使用唯一强调色（琥珀）+ 加粗 `600`，其余静默 | 历史条目退回低对比中性色；同类项归入**单个连续圆角容器** | 严格人类语言、表格等宽数字、零冗余装饰标签 | 裸线条状态图标 + `0.5px` 内缩分隔线 + 清晰 **`›` (`ChevronRight`)** 代表进入详情页/侧栏 | **直接落地为视觉规范**：与 [DESIGN.md](../../../DESIGN.md) 100% 同源 |

### 提炼的 5 条核心 UX 法则

1. **先过程、后结论（Chronological Fidelity）**：子智能体永远属于“思考与调研过程”，必须紧跟在 `思考过程` 下方、最终回答正文与 `[复制]` 操作栏**上方**。
2. **默认安静，异常与进行中才现身（Progressive Quietness）**：全部成功的历史子智能体默认收折为 **1 行无框静默摘要**；仅当存在 `running` / `failed` / `cancelled`、用户主动展开或右侧正选中某项时，展开为**单个统一 Native 分组容器**。
3. **只说人话，绝不泄露机器协议（Human Title, Zero Raw Leakage）**：对话流主标题只展示可读职责名 `role`；内部委派提示词 `goal`、原始 Markdown 语法、内部 `材料 ID: uuid` 与原始工具代号全部屏蔽出对话流，完整 `goal` 归位至右侧 `SubagentsTab` 检查器。
4. **单一清晰暗示（One Gesture, One Affordance）**：整行点击 = 在右侧 `WorkspacePane` 打开该子智能体，右侧统一用 **`›` (`ChevronRight`)** 表达“进入详情”，彻底移除令人困惑的 `v` 向下箭头与冗余行内虚线速览轨；`单停` / `重试` 作为独立胶囊动作隔离冒泡。
5. **Native 液态玻璃克制（One Container, Bare Icons, Rationed Amber）**：彻底去掉机器人灰底方块与双层堆叠厚卡片，改用**单个 `24px` 连续圆角分组容器 + `0.5px` 内缩 `hairline` + 裸线条 `15px` 状态图标**，全屏严格遵守琥珀色预算。

---

## 3. 方案比选与设计决策

| 维度 | 方案 A（推荐采用）：安静可折叠时间线 + 统一 Native 分组列表 | 方案 B（放弃）：保留展开卡片，仅微调文案与位置 |
| --- | --- | --- |
| 已完成历史回合占用高度（2 个子任务） | **32px**（1 行无框静默摘要，紧贴 `思考过程`） | ~140–180px（即使删第 3 行，依然在正文上方横亘一坨玻璃盒子） |
| 运行中 / 失败 / 超时可见性 | **自动展开为单个统一分组面板**，活跃行琥珀微光、失败行语义红原因与 `重试` 一步直达 | 展开态一致，但缺少“结束后自动归于安静”的节奏变化 |
| 交互心智成本 | 收起态 `▾` = 展开列表；列表行 `›` = 打开右侧详情，**零歧义** | 若保留行内折叠则继续存在 `v` vs 侧栏冲突 |
| 与 `DESIGN.md` 一致性 | 100% 遵循 List Panel + List Row + 裸线条图标 + `0.5px` 内缩分隔线规范 | 多张独立卡片堆叠违背“同类项归入同一玻璃面板”原则 |
| 跨端实现成本 | Web + Flutter 共用同一状态机与纯函数清洗器，删除冗余行内速览轨后**代码净减少** | 仍需维护双端卡片与行内速览轨两套渲染路径 |

**拍板结论**：采用 **方案 A**。

---

## 4. 回合内时序布局重构（Web 归位，对齐 Flutter）

### 4.1 统一回合垂直结构（Web & Flutter 100% 一致）

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ [Assistant Turn]                                                        │
│                                                                         │
│  1. TaskProgress / AgentTaskExecution  （思考过程 · 工具时间线）           │
│     ▸ 已回复 · 24 秒                                                     │
│                                                                         │
│  2. DelegatedTaskList / AgentDelegatedTasks  ◀── 子智能体归位至此！       │
│     [收起态 - 全部已完成]                                                 │
│     ⑂ 2 个子智能体已完成 · 读者视角审阅（第02篇）、连载读者复审…    216s ▾  │
│                                                                         │
│     [展开态 - 运行中 / 有异常 / 用户点开 / 右栏选中]                       │
│     ⑂ 2 个子智能体 · 1/2 已完成                                        ▴ │
│     ╭─────────────────────────────────────────────────────────────────╮ │
│     │ ✓  读者视角审阅（第02篇）                           7 轮 · 216s › │ │
│     │    ──────────────────────────────────────────────────────────── │ │
│     │ ●  连载读者复审（第01篇与衔接）           2/12 轮 · 48s [单停] ›  │ │
│     │    读取材料 · 第 1/2 页                                          │ │
│     ╰─────────────────────────────────────────────────────────────────╯ │
│                                                                         │
│  3. 最终回答正文（interim-prose + Agent 回答 Markdown）                   │
│     已完成《读懂 Pi AI》与《展开一次编码循环》两篇长文的交叉复审…           │
│                                                                         │
│  4. 文章修订胶囊（CheckpointGroup / ProposalViewer）与交付物（TaskFiles）  │
│                                                                         │
│  5. 回答底部操作栏（[复制] [...] [插入文档]）与 Sources 引用条             │
│     ◀── 严格位于最底部，下方不再出现子智能体！                            │
└─────────────────────────────────────────────────────────────────────────┘
```

### 4.2 Web 端精确移动方式（保持低耦合）

- **现状**：[task-row.tsx](../../../apps/web/src/features/personal-agent/messages/task-row.tsx#L367-L374) 将 `<DelegatedTaskList>` 放在 `<TaskMessage>` 之后（兄弟节点）。
- **改造**：
  1. 在 [task-message.tsx](../../../apps/web/src/features/personal-agent/messages/task-message.tsx#L263-L315) 的 `TaskMessage` props 中新增 `delegatedTasks?: ReactNode` 插槽（与现有 `articleProposals?: ReactNode`、`executionActions?: ReactNode` 模式完全一致）。
  2. 在 `TaskMessage` 的 `<Message from="assistant"><MessageContent>` 内（[task-message.tsx:520-531](../../../apps/web/src/features/personal-agent/messages/task-message.tsx#L520-L531)），紧接 `<TaskProgress ... />` 之后、`<div className="group min-w-0">`（`interim-prose` / `Agent 回答`）之前渲染 `{delegatedTasks}`。
  3. 在 [task-row.tsx](../../../apps/web/src/features/personal-agent/messages/task-row.tsx#L267-L375) 删除第 367–374 行的外部 `<DelegatedTaskList>`，改为通过 `delegatedTasks={delegatedTasksNode}` 传入 `TaskMessage`。
  4. **保留 `任务详情` 弹窗内的列表**：[task-row.tsx:409-430](../../../apps/web/src/features/personal-agent/messages/task-row.tsx#L409-L430) 继续在弹窗内渲染 `<DelegatedTaskList mode="details" ... />`（`mode="details"` 强制直接展开统一分组面板，不收起为单行摘要）。
- **Flutter 端核查**：[agent_run_turn.dart:379-411](../../../apps/flutter_client/lib/features/agent/agent_run_turn.dart#L379-L411) 已将 `AgentDelegatedTasks` 置于 `AgentTaskExecution` 与 `?answer` 之间，时序已正确，仅需补传 `taskId: task['id'] as String?`（用于在 `AgentDelegatedTasks` 内部按任务稳定维护展开态，防止列表复用/SSE 更新时状态串味）。

---

## 5. 状态机与渐进披露设计（核心交互规格）

### 5.1 折叠 / 展开状态机

定义以下纯派生信号（双端 100% 等价）：

- `allSucceeded = tasks.length > 0 && tasks.every(t => t.status === 'succeeded')`
- `hasActiveSelection = Boolean(activeChildId && tasks.some(t => t.id === activeChildId))`
- `manualOpen: boolean | null`（用户手动点击顶部摘要/眉标行产生的覆盖状态，按 `taskId` 作用域隔离；切换任务或 `taskId` 变化时重置为 `null`）

**实际展开态计算公式**：

```ts
// mode === 'details'（任务详情弹窗）永远展开，不提供单行收起态
const autoOpen = !allSucceeded || hasActiveSelection;
const expanded = mode === 'details' ? true : (manualOpen ?? autoOpen);
```

**关键流转规则（防止生硬跳变与违背用户意图）**：

```mermaid
stateDiagram-v2
    [*] --> ExpandedGroup: "存在 running / failed / cancelled"
    [*] --> CollapsedQuietLine: "初始加载即全部 succeeded 且未选中"
    [*] --> ExpandedGroup: "右侧已选中某项 (hasActiveSelection)"

    ExpandedGroup --> CollapsedQuietLine: "所有子项转为 succeeded 且 manualOpen 为 null 且无右侧选中"
    ExpandedGroup --> CollapsedQuietLine: "用户点击顶部眉标收起 (manualOpen = false)"
    CollapsedQuietLine --> ExpandedGroup: "用户点击摘要行展开 (manualOpen = true)"
    CollapsedQuietLine --> ExpandedGroup: "右侧从概览选中某项 (hasActiveSelection 变为 true)"
    CollapsedQuietLine --> ExpandedGroup: "出现新的 running / failed 子项 (重置 manualOpen = null)"
```

> **细节说明（防状态锁死）**：
> 1. 当用户在“已全部完成”的收起态从右上角「概览」浮层点击了该任务的某条子智能体导致 `hasActiveSelection` 从 `false → true` 时，即便此前 `manualOpen === false`，也应将 `manualOpen` 重置为 `null`，使分组自动展开并高亮对应选中行，让左右两栏视觉锚点始终同步。
> 2. 当任务中新增运行中子智能体或出现新失败（`allSucceeded` 从 `true → false`）时，重置 `manualOpen = null`，确保实时进度与错误原因立刻浮现。
> 3. 当所有运行中子任务全部成功收尾，若用户**未**手动固定展开且右侧**未**选中任何一项（`manualOpen === null && !hasActiveSelection`），在完成微动效后平滑收折为 1 行静默摘要（与 Claude Code / Deep Research 一致）；若用户正在右侧检查某个子任务，保持展开绝不打断阅读。

### 5.2 状态一：静默单行摘要（`allSucceeded && !expanded`）

当整批子智能体全部成功完成且未展开时，**零玻璃盒子、零描边、零阴影**，直接呈现为 1 行与 `ChainOfThought` 收起行视觉齐平的时间线触发行：

- **DOM / Widget 结构**：单个全宽 `<button type="button" aria-expanded={false}>`（Flutter `Semantics(button: true, expanded: false)` + `InkWell`）。
- **间距与高度**：紧贴 `TaskProgress` / `AgentTaskExecution` 下方（`my-1` / `margin: EdgeInsets.only(top: 2, bottom: 6)`），高度桌面 `min-h-8`（`32px`）、触控/移动 `min-h-11`（`44px`），水平内边距 `px-1.5`（悬停时显现轻柔 `hover:bg-kb-well/50 rounded-kb-ribbon` 反馈，默认透明）。
- **横向元素（从左到右，单行不换行）**：
  1. **前导图标**：裸线条 `GitFork`（Web `size-3.5` / Flutter `LucideIcons.gitBranch` `14px`），颜色 `text-kb-ink-3` / `kb.ink3`（hover 过渡到 `text-kb-ink-2`）。
  2. **摘要主文案（`min-w-0 flex-1 truncate`）**：
     - 字体：`13px` Regular（`font-normal`），颜色 `text-kb-ink-2` / `kb.ink2`（hover 过渡到 `text-kb-ink`），名称列表更轻一阶或同阶：
     - 1 项：`1 个子智能体已完成 · {title1}`
     - 2 项：`2 个子智能体已完成 · {title1}、{title2}`
     - ≥3 项：`{N} 个子智能体已完成 · {title1}、{title2} 等`
     - 窄屏（`<380px`）：`flex-1 truncate` 自动平滑截断后缀名称，永远保留前段 `{N} 个子智能体已完成` 可读。
  3. **右侧指标与展开指示（`shrink-0 flex items-center gap-1.5`）**：
     - 并行总耗时：`12px` `kb-tabular` `text-kb-ink-3` / `kb.ink3`（例如 `216s`，算法见 §6.4，绝不把并行耗时误相加）。
     - 向下箭头：`ChevronDown`（`14px`，`text-kb-ink-3` / `kb.ink3`），展开时平滑旋转 `180°`。

### 5.3 状态二：统一 Native 分组容器（`expanded === true`）

当展开时（运行中、有失败/超时/取消、用户点开摘要行、右侧选中或 `mode === 'details'`），由 **1 条轻量顶部眉标行** + **1 个统一 Native 玻璃分组容器** 构成：

#### A. 顶部眉标行（可点击收起，零冗余装饰）
- 布局与静默摘要行共享同一个 `<button aria-expanded={true}>` 触发头（在 `mode === 'details'` 下退化为非交互静态眉标 `<h3>`），彻底避免展开前后标题跳变或出现两套标题。
- 文案规则（去掉原右侧多余的 `并行委派` 重复标签）：
  - **全部已完成**：`{N} 个子智能体已完成`（右侧：`216s` + `ChevronDown rotate-180`）
  - **全部运行中**：`{N} 个子智能体并行执行中`（单条：`子智能体执行中`）
  - **混合运行中**：`子智能体 · {succeeded}/{N} 已完成`（若有失败追加语义红 `· {issueLabel}`）
  - **已结束且含失败/取消**：`{N} 个子智能体` + 可选 `· {succeeded} 已完成` + 语义红 `· {issueLabel}`（如 `1 超时` / `2 失败`）+ 可选 `· {cancelled} 已取消`
- 样式：`12px` `font-medium` `text-kb-ink-2`（含错误统计词使用 `text-kb-danger`），`GitFork` `13.5px`（运行中时可保持中性 `text-kb-ink-2`，将宝贵的琥珀预算留给真正运行中的子行呼吸点）。

#### B. 统一分组容器（One Unified Native Panel）
- **Web**：
  - `className="kb-glass-panel grid min-w-0 max-w-full grid-cols-1 overflow-hidden rounded-kb-tile py-1"`
  - 对应 `DESIGN.md` §4 List Panel：`24px` 连续圆角（`rounded-kb-tile`）、`0.5px` 顶光白边（`kb-rim`）、单层轻广阴影（`shadow-kb-glass`）、`py-1`（`4px`）上下内边距。
- **Flutter**：
  - `KbGlassPanel(radius: kb.radiusTile, padding: const EdgeInsets.symmetric(vertical: 4), enableBlur: false)`
  - **性能与 WebView 护栏**：对话流滚动列表内强制 `enableBlur: false`（采用 `kb.glassSolid` + `0.5px kb.rimFlat` + `kb.shadowGlass`），避免列表滚动掉帧及与 `EditorView`/`HtmlRuntimePreview` 叠加 `BackdropFilter`。
- **行间分隔线**：
  - `0.5px` `bg-kb-hairline` / `kb.hairline`，**左内缩 `40px`**（Web `ms-10` / Flutter `indent: 40`），右侧齐平，最后一行之后无分隔线——精准对齐前导状态图标右侧的文字起点（`DESIGN.md` §4）。

#### C. 单行解剖结构（`SubagentRow` / `_DelegatedTaskRow`）

```text
  ╭─────────────────────────────────────────────────────────────────────╮
  │  ✓   读者视角审阅（第02篇）                           7 轮 · 216s  › │  ← succeeded: 极简单行 (44px)
  │      ────────────────────────────────────────────────────────────── │  ← 0.5px hairline, inset 40px
  │  ●   连载读者复审（第01篇与衔接）           2/12 轮 · 48s  [单停]  › │  ← running: 2 行 (56px)
  │      读取材料 · 第 1/2 页                                            │     琥珀微光活动行 (TextShimmer)
  │      ────────────────────────────────────────────────────────────── │
  │  ◷   协议对照                                   3 轮 · 180s [重试] › │  ← failed(timeout): 2 行 (56px)
  │      执行超时 · 已保留前 2 份冻结材料                                 │     清晰人类原因 (kb-danger)
  │      ────────────────────────────────────────────────────────────── │
  │  ⊘   历史背景检索                                2 轮 · 18s [重试] › │  ← cancelled: 2 行 (56px)
  │      已手动停止                                                      │     静默原因 (kb-ink-2)
  ╰─────────────────────────────────────────────────────────────────────╯
```

逐槽位精确规范：

| 槽位 | 视觉与排版规范 | 状态差异规则 |
| --- | --- | --- |
| **整行热区** | 桌面单行 `min-h-[44px]` / 双行 `min-h-[54px]`；触控/移动 `min-h-[54px]` / `min-h-[64px]`；内边距 `px-3.5 py-2.5`；悬停 `hover:bg-kb-well/50`；按压微反馈（Flutter `0.985` / `100ms`，Web 柔和过渡） | **选中态**（右侧正在查看此项）：行底色 `bg-kb-well/75`（失败选中 `bg-kb-danger-tint/45`）+ 左侧 `2.5px` 圆头竖条（`inset-y-2 left-1 rounded-full bg-kb-amber` / 失败 `bg-kb-danger`），绝不外加厚重双环 `ring`。 |
| **左侧状态图标列** | 固定宽 `20px`（居中对齐首行文字中线 `mt-[2px]`），**100% 裸线条 `15px` 图标，严禁灰方块底框或圆底** | • `succeeded`：`Check` `15px` `text-kb-success`（`running→succeeded` 触发 `pop` 微动效，尊重 reduced-motion）<br>• `running`：呼吸琥珀圆点 `7px` `bg-kb-amber` + 柔和脉冲环（尊重 `motion-reduce` / `KbMotion.shouldAnimateAmbient`）<br>• `failed(timeout)`：`Clock` `15px` `text-kb-danger`<br>• `failed(other)`：`AlertCircle` `15px` `text-kb-danger`<br>• `cancelled`：`Ban` `15px` `text-kb-ink-3` |
| **中间主标题（Line 1）** | `13.5px` 系统 UI 字体，单行 `truncate`（`min-w-0`），来源为 `resolveDelegatedDisplayTitle(task)`（**人类角色名 `role` 优先**），`title` Tooltip 提供完整角色/短描述 | • `running`：`font-semibold text-kb-ink`（遵循 `DESIGN.md` 当前行 `w600`）<br>• `succeeded` / `failed`：`font-medium text-kb-ink`<br>• `cancelled`：`font-normal text-kb-ink-2`（遵循 `DESIGN.md` 失效/历史行降权） |
| **中间副行（Line 2，条件渲染）** | `12px` 系统 UI 字体（**绝不用 `font-mono` 渲染中文**），单行 `truncate`，与 Line 1 间距 `2px` | • **`succeeded`：不渲染第 2 行**（核心降噪！详见 §5.4 论证）<br>• `running`：渲染 `TextShimmer` / `KbTextShimmer` 包裹的 `formatDelegatedLiveActivity(task)`（无 `↳ ` 机械箭头）<br>• `failed`：渲染 `text-kb-danger` 的 `resolveDelegatedFailureReason(task)`（如 `执行超时 · 已保留前 2 份冻结材料`）<br>• `cancelled`：渲染 `text-kb-ink-2` 的 `resolveDelegatedCancelReason(task)`（如 `已手动停止` / `随父任务停止`） |
| **右侧指标** | `12px` `kb-tabular` `text-kb-ink-2`，单行 `shrink-0`，窄屏（Web `@max-[380px]` / Flutter `<340px`）自动隐藏轮次仅留耗时 | • `running`：`{iter}/{max} 轮 · {liveElapsed}`（每秒刷新）<br>• `succeeded`：`{iter} 轮 · {duration}`（**去掉 `/12` 上限分母**；若无 `iter` 仅显示 `{duration}`）<br>• `failed`：`max_iterations` 显示 `{iter}/{max} 轮 · {duration}`；其余显示 `{iter} 轮 · {duration}`（或 `{duration}`）<br>• `cancelled`：`{iter} 轮 · {duration}`（或 `{duration}`） |
| **右侧独立操作按钮** | 胶囊小按钮（`rounded-full h-6 px-2.5 text-[11.5px] font-medium`，移动/触控 `min-h-11`），点击严格 `stopPropagation`，禁止使用无固定宽度的 `Container(alignment: Alignment.center)`（`#115` 护栏） | • `running && canCancel`：`单停`（`bg-kb-well/80 hover:bg-kb-well text-kb-ink-2 hover:text-kb-ink`，取消中显示微 spinner + `停止中`）<br>• `(failed \|\| cancelled) && canRetry`：`重试`（失败态 `bg-kb-danger-tint/75 text-kb-danger`；取消态 `bg-kb-well/80 text-kb-ink-2`）<br>• `succeeded`：无按钮 |
| **最右导航箭头** | 裸线条 **`ChevronRight` (`›`)** `14px`，默认 `text-kb-ink-3`，行悬停亮起至 `text-kb-ink-2` 并轻移 `translate-x-0.5`（尊重 reduced-motion）；选中态转为 `text-kb-amber`（失败选中 `text-kb-danger`） | 仅当具备侧栏打开回调（`onOpenDelegatedTask` / `onSelect`）时显示 `›`。彻底移除 `ChevronDown` 行内展开按钮与 `subagent-rail` 虚线速览轨。 |
| **行内取消错误提示** | 若点击 `单停` 请求失败，在该行底部轻柔展开 1 行 `role="alert"`（`11.5px text-kb-danger`）：`停止请求尚未确认，请稍后重试。` | 仅在 `cancelError === true` 时显示 |

### 5.4 为什么坚决取消「已完成行第 2/3 行摘要」与「行内虚线速览轨」

1. **真实数据证明摘要预览是负信噪比**：后端 `AgentDelegatedTask.summary` 是子智能体回传给主 Agent 的 Markdown 报告前段（实机样本：`以下以**第一次接触 Pi、但写过 OpenAI/Anthropic 工具调用的后端/全栈开发者**视角，对《读懂 Pi AI：一套…`），在对话流里截成 1 行只剩“以下基于……视角”，既看不出结论又夹带原始 `**` 与材料 UUID。
2. **主回答已经替用户完成了综合阅读**：主 Agent 的最终回答正文紧随其下，用户不需要在每条已完成子任务下再读一遍半截开场白。
3. **点击 `›` 一步直达右侧高保真检查器**：相比“先点小 `v` 看未渲染纯文本速览 → 再点 `在右侧查看完整轨迹与产出 →`”，直接“整行点击 + `›` 一步打开右侧 `SubagentsTab`”少一次点击、少一套重复状态、零交互歧义，且右侧拥有完整的 Markdown 富文本排版、冻结材料跳转、工具执行轨迹与追问/复制底栏。
4. **无侧栏回调的兜底场景**：在极少数脱离工作区外壳的纯只读/测试渲染（未传入 `onOpenDelegatedTask` / `onSelect`）时，行不渲染 `›`、保持非跳转静态展示（鼠标样式 `default`），避免“点了没反应”的假按钮。

---

## 6. 跨端共享的数据清洗与格式化契约（Web & Flutter 100% 同构）

以下 4 个纯函数在 Web（[delegated-task-meta.ts](../../../apps/web/src/features/personal-agent/messages/delegated-task-meta.ts)）与 Flutter（[agent_delegated_tasks.dart](../../../apps/flutter_client/lib/features/agent/agent_delegated_tasks.dart)）实现完全一致的输入输出规则，并纳入双端单元测试矩阵：

### 6.1 `sanitizeDelegatedSnippet(raw)` / `agentDelegatedSanitizeSnippet(raw)`

按严格顺序执行，时间复杂度 $O(n)$，禁止回溯灾难正则：

1. **空白折叠**：将 `\r?\n`、`\t` 及连续空白替换为单个空格并 `.trim()`。
2. **剥离 Markdown 图片与链接**：
   - 将图片语法（如 `![alt](https://example.com/a.png)`）收敛为 `alt`
   - 将链接语法（如 `[label](https://example.com)` 或 `[label](dontskb-material:...)`）收敛为 `label`（自然剥除内部协议 URL）
3. **剥离括号包裹的内部 ID / UUID 标注（含后端截断导致的未闭合残片！）**：
   - 正则：`/[（(]\s*(?:材料\s*ID|文档\s*ID|material[_\s]?id|document[_\s]?id|task[_\s]?id|id)\s*[:：][^）)]*(?:[）)]|$)/gi` → 替换为空串。
   - 正则：清除游离完整 UUID `/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi` → 替换为空串。
   - **关键实机样本验证**：
     - 输入：``以下复审基于全文精读第 01 篇《展开一次编码循环：从三十行 while 循环到 Pi》（材料 ID：`88131fac-5918-4...``
     - 输出：`以下复审基于全文精读第 01 篇《展开一次编码循环：从三十行 while 循环到 Pi》`（尾部未闭合 UUID 残片彻底消失！）
4. **剥离 Markdown 块级与行内标记**：
   - 行首标题/引用/列表前缀：`^(?:#{1,6}\s+|>\s+|[-*+]\s+|\d+\.\s+)`
   - 行内成对强调与删除线：`**x**` / `__x__` / `~~x~~` / `*x*` → `x`；行内代码 `` `x` `` → `x`
   - 清理因截断留下的**孤立未闭合符号**（如末尾悬空的 `**`、`__`、`` ` ``）
5. **收尾修整**：合并多重空格，清除空括号 `（）`/`()` 与末尾悬空分隔符（`·`、`：`、`:`、`，`、`,`），空串返回 `null`。

### 6.2 `resolveDelegatedDisplayTitle(task)` / `agentDelegatedDisplayTitle(task)`

```text
1. 读取 role = task.role?.trim()
2. 若 role 非空 且 不属于通用占位集合 {'子任务', 'subagent', 'default', 'task'}（忽略大小写）:
     返回 sanitizeDelegatedSnippet(role) ?? role
3. 否则（role 缺失或为默认占位）:
     cleanedGoal = sanitizeDelegatedSnippet(task.goal)
     剥离常见前导机器工具指令前缀（如 `^请(?:先)?(?:用|使用|调用)\s*[a-z][a-z0-9_]{2,}\s*`）
     返回 cleanedGoal（由 UI 单行 truncate 处理）或回退 '子任务'
```

**跨界面一致性联动（同步收益）**：
- 右上角「概览」浮层中的子智能体目录（Web [agent-overview-hub.tsx:87](../../../apps/web/src/features/personal-agent/overview/agent-overview-hub.tsx#L87) 与 Flutter [agent_overview_summary.dart:54-59](../../../apps/flutter_client/lib/features/agent/agent_overview_summary.dart#L54-L59)）同步改为直接使用 `resolveDelegatedDisplayTitle(child)`，不再拼接 `${role} · ${child.goal}`，彻底消除「概览」浮层里的 `read_document` 机器指令噪音！

### 6.3 `formatDelegatedLiveActivity(task)` / `agentDelegatedLiveActivity(task)`

- 若 `task.currentActivity` 非空：
  - 检测是否以内部工具标识符开头（如 `read_document · 第 2/3 页`、`search_knowledge: Pi`、`tavily_search`），正则 `^([a-z][a-z0-9_]+)(?:\s*([·:：—–-])\s*(.*))?$`；
  - 若捕获的工具名存在于 `TOOL_DISPLAY_LABELS`（Web [task-progress.tsx:27-74](../../../apps/web/src/features/personal-agent/messages/task-progress.tsx#L27-L74)）/ `agentExecutionToolLabel`（Flutter `agent_execution_details.dart`），将其替换为中文友好动作名（如 `read_document · 第 2/3 页` → `读取材料 · 第 2/3 页`）；
  - 再经过 `sanitizeDelegatedSnippet(...)` 清洗。
- 若结果为空，回退：`task.toolCallCount > 0 ? '已调用 ${task.toolCallCount} 次工具…' : '正在执行…'`。

### 6.4 `computeDelegatedBatchDurationMs(tasks, nowMs?)`（并行挂钟跨度）

用于收起态静默摘要行右侧的批总耗时（例如 `216s`）：

1. 收集所有含合法 `startedAt` 的子任务时间戳：
   - `minStart = min(Date.parse(t.startedAt))`
   - 对每项估算结束点：`end = t.finishedAt ? Date.parse(t.finishedAt) : (t.status === 'running' ? nowMs : (t.durationMs != null ? start + t.durationMs : null))`
   - 若 `maxEnd > minStart`，返回 `maxEnd - minStart`（真实并行墙钟耗时）。
2. 若缺乏有效 `startedAt`（如历史/Mock 数据仅给 `durationMs`），退化为 **`max(t.durationMs)`**（**绝不把并行任务的 `durationMs` 求和**）。

### 6.5 `resolveDelegatedFailureReason(task)` 与 `resolveDelegatedCancelReason(task)`

- **失败态（`failed`）**：
  - `shortLabel = delegatedErrorShortLabel(task.errorCode)`（如 `超时`、`轮次上限`、`预算不足`、`模型异常`、`排队超时`、`无有效产出`、`执行异常`；默认 `执行失败`）
  - `cleanedMsg = sanitizeDelegatedSnippet(task.errorMessage)`
  - 组合策略：若 `cleanedMsg` 存在且未重复包含 `shortLabel` 开头，返回 `${shortLabel === '超时' ? '执行超时' : shortLabel} · ${cleanedMsg}`（例如 `执行超时 · 已保留前 2 份冻结材料`）；否则若 `cleanedMsg` 已自解释则直接返回 `cleanedMsg`；否则回退 `delegatedErrorBannerTitle(task)`（如 `执行超时`、`达到迭代轮次上限`）。
- **取消态（`cancelled`）**：
  - 优先 `sanitizeDelegatedSnippet(task.errorMessage)`，空时按 `errorCode` 回退 `parent_cancelled ? '父任务已停止，此子任务随之结束' : '已手动停止'`。

---

## 7. `cuelark/subagent.tsx` 架构处置与右侧 `SubagentsTab` 协同

### 7.1 `apps/web/src/features/personal-agent/cuelark/subagent.tsx` 明确去留与重构方案

经全仓检索，[cuelark/subagent.tsx](../../../apps/web/src/features/personal-agent/cuelark/subagent.tsx) 仅有 1 个业务调用方（`delegated-task-list.tsx`）与 1 个溢出单测（`subagent-overflow.test.tsx`）。为保证**零死代码、零冗余抽象、保留 Cuelark 动效资产**，采用直接演进方案：

- **将 `cuelark/subagent.tsx` 重构为 Native 分组原语族**，导出：
  1. **`SubagentGroup`**：
     - 承载 `Collapsible` 根、顶部可点击的静默摘要/眉标触发头（`data-slot="subagent-group-trigger"`）、以及 `CollapsibleContent` 内的统一 Native 玻璃面板容器（`data-slot="subagent-group-panel"`，`kb-glass-panel rounded-kb-tile py-1 overflow-hidden`）。
     - 支持 `collapsible` 属性（`mode === 'details'` 时设为 `false` 渲染静态眉标 + 面板）。
  2. **`SubagentRow`**：
     - 承载单个子智能体行（`data-slot="subagent-row"`，`data-status`、`data-selected`）：裸 `15px` 状态图标、主标题、条件副行（运行中用 `TextShimmer`）、`kb-tabular` 指标、独立 `actions` 槽位、`ChevronRight` 钻取指示、`running → done` WAAPI `pop` 微动效（对 `[data-part="done"]` 执行，保留平滑完成反馈；去掉整卡片刺眼 `flash`）。
     - **彻底删除**：灰底 `BotIcon` 方块、`ChevronDown` 速览触发器、`data-slot="subagent-rail"` 行内虚线速览轨、双套点击语义。
  3. **`SubagentStatus`**：保留 `'running' | 'done' | 'error' | 'cancelled'` 类型导出。
- 同步更新 [cuelark/UPSTREAM.md](../../../apps/web/src/features/personal-agent/cuelark/UPSTREAM.md) 中关于 `Subagent` 适配说明的段落，保持文档与代码 100% 真实一致。

### 7.2 对话流 vs 右侧 `WorkspacePane`（`SubagentsTab`）职责清晰分工

| 信息维度 | 对话流（`DelegatedTaskList` / `AgentDelegatedTasks`） | 右侧检查器（`SubagentsTab` / `AgentWorkspaceSubagents`） |
| --- | --- | --- |
| 角色名 `role` | **主标题**（`13.5px` Medium / Semibold） | **升格为检查器顶栏清晰主标题**（`15px` Semibold，不再只做 12px 灰胶囊），与左侧行标题 1:1 视觉锚定 |
| 完整委派指令 `goal` | **绝不展示为主标题**（仅当 `role` 缺失时清洗兜底） | **完整保留**：以柔和二级区块 + `委派指令` 轻量眉标展示（或超长时支持默认 3 行折叠展开），不与 `role` 抢主标题位 |
| 传入背景 `context` | 不展示 | 保留折叠胶囊 `传入背景（context · N 字）` |
| 失败诊断与重试 | 1 行人类可读短原因 + `重试` 胶囊 | 保留温暖诊断横幅、`带此目标重新委派` / `调整要求后重跑`、可折叠 `技术诊断` |
| 执行轨迹 `steps[]` | 运行中仅展示最新 1 行人类化 `currentActivity` | 保留增量拉取完整时间线步骤（思考摘要 / 工具调用 / 错误步骤） |
| 完整产出 `fullOutput` / `summary` | **已完成态绝不展示截断原始 Markdown 摘要** | 保留完整富文本 Markdown 渲染、字数标注、底部 `基于此结果追问` + `复制 Markdown` |
| 冻结材料 `materials[]` | 不堆叠胶囊 | 保留冻结材料列表与点击预览跳转 |

> 对右侧 `SubagentsTab` / `AgentWorkspaceSubagents` 的改动刻意收敛到最小（仅将头部 `role` 升格为清晰主标题并将 `goal` 标为柔和 `委派指令` 二级块），**零触碰** `useDelegatedTaskDetail` 增量游标、16 条 LRU 缓存与后台离屏防抢刷逻辑（严守 `#93`/`#95`）。

---

## 8. 响应式布局矩阵与视觉 Token 规格

### 8.1 四大核心视口响应式行为（严格对标 `#87` 实机矩阵）

| 视口场景 | 容器净宽 | 收起态静默摘要行 | 展开态单行规范 | 右侧元素降级策略 |
| --- | --- | --- | --- | --- |
| **桌面完整对话页**（`1280×1050`） | ~`720px` | `32px` 高，`13px` 文案展示完整前 2 项角色名 + 右侧 `216s ▾` | 单行 `44px` / 双行 `54px`，`13.5px` 标题充裕 | 展示完整指标（`7 轮 · 216s` / `4/12 轮 · 34s`）+ `单停`/`重试` + `›` |
| **桌面分栏模式**（`1280×1050` + 右栏开） | ~`496px` | 同上，超长角色串平滑单行 `truncate` | 同上；选中行带柔和底色 + 左侧 `2.5px` 琥珀竖条 + 琥珀 `›` | 完整展示指标 + 按钮 + `›`；主标题始终保留 `≥180px` 空间 |
| **移动端对话页**（`393×852`） | ~`361px` | `44px` 触控热区，保留 `{N} 个子智能体已完成 · …` + 耗时 + `▾` | 单行 `54px` / 双行 `64px`（对齐 `DESIGN.md` §4 触控高度）；`单停`/`重试` 扩展至 `44px` 触控区 | 宽度 `<380px` 时自动省略 `N 轮 ·`，保留耗时 `216s` + 按钮 + `›` |
| **窄伴随侧栏面板**（`340×852`） | ~`308px` | `36px`（鼠标）/ `44px`（触控），单行 `truncate` 零溢出 | 同上；`min-w-0 max-w-full overflow-hidden` 强约束 | 省略轮次字样，仅留紧凑耗时 + 按钮 + `›`；点击行在伴随面板内直接切入 `SubagentInspector` |

### 8.2 亮 / 暗模式语义 Token 映射（严格零硬编码色值）

| 视觉元素 | Web Tailwind / CSS Token | Flutter `context.kb` Token | 备注 |
| --- | --- | --- | --- |
| 统一分组面板表面 | `kb-glass-panel rounded-kb-tile` | `KbGlassPanel(radius: kb.radiusTile, enableBlur: false)` | `24px` 连续圆角 + `0.5px` 顶光白边；严禁 `12–16px` 圆角 |
| 行间分隔线 | `bg-kb-hairline`（`h-[0.5px] ms-10`） | `Divider(height: 0.5, thickness: 0.5, indent: 40, color: kb.hairline)` | 最后一行无分隔线 |
| 行悬停 / 选中底色 | `hover:bg-kb-well/50` · 选中 `bg-kb-well/75`（错误选中 `bg-kb-danger-tint/45`） | `Color.alphaBlend(kb.hover, kb.glassSolid)` · 选中 `kb.well.withValues(alpha: 0.72)` | 零玻璃套玻璃 |
| 选中左侧指示条 | `bg-kb-amber`（错误 `bg-kb-danger`） | `kb.amber`（错误 `kb.danger`） | 宽 `2.5px`，上下缩进 `8px`，圆头胶囊 |
| 状态图标（裸线条 `15px`） | 成功 `text-kb-success` · 运行中 `bg-kb-amber` 呼吸点 · 错误/超时 `text-kb-danger` · 取消 `text-kb-ink-3` | `kb.success` · `kb.amber` · `kb.danger` · `kb.ink3` | **禁止任何图标底框/圆底** |
| 主标题 / 副行 / 指标 / `›` | `text-kb-ink` / `text-kb-ink-2` / `kb-tabular text-kb-ink-2` / `text-kb-ink-3` | `kb.ink` / `kb.ink2` / `kb.tabularTextStyle(...)` / `kb.ink3` | 全程系统 UI 字体，严禁对中文使用等宽体 |

---

## 9. 零回归工程护栏清单（实现时必须逐项核验）

1. **`#87` 横向溢出防线（Web）**：
   - `DelegatedTaskList`、`<section>`、`<ul>`、`<li>`、`SubagentGroup`、`SubagentRow` 所有 Grid 容器必须显式声明 `grid-cols-1 min-w-0 max-w-full`，所有 Flex 行必须带 `min-w-0`，外层分组面板必须带 `overflow-hidden`。
   - 收起态摘要串、行主标题、运行中 `TextShimmer` 活动行、错误/取消副行全部强制 `min-w-0 max-w-full truncate`。
   - 长无空格中文 + UUID + URL 注入后，`role="log"` 滚动视口在 `1280px` / `544px` / `393px` / `340px` 四个宽度下均满足 `scrollWidth <= clientWidth` 且 `scrollLeft === 0`。
2. **`#93` / `#95` 零 Remount 与缓存稳定性（Web + Flutter）**：
   - 不修改 `WorkspacePane` 的 `keepMounted`、`forceMount`、`workspaceRefreshKey`（严禁把 `activeTab` 放回 `workspaceRefreshKey`）。
   - 不修改 `useDelegatedTaskDetail` 与 `AgentWorkspaceSubagents` 的 16 条 LRU 缓存和 `active: false` 后台防抢刷机制。
   - `DelegatedTaskList` / `AgentDelegatedTasks` 内部折叠态按 `taskId` 稳定保存；SSE 高频推送 `currentActivity` / `traceVersion` 时绝不重置用户已手动展开或收起的状态。
3. **`#96` Flutter Native 动效与平台视图安全（Flutter）**：
   - 收起态摘要行与分组面板的展开/收起统一使用 `KbAnimatedDisclosure` + `AnimatedRotation`（`KbMotion.fastOf` / `KbMotion.viewOf`，尊重 `KbMotion.isReduced`）。
   - 对话流内分组面板强制 `enableBlur: false`，严禁在滚动消息项上挂载 `BackdropFilter`，确保与 `EditorView` / `HtmlRuntimePreview` 平台视图及 60fps 滚动零冲突。
   - 运行中秒表计时器与琥珀呼吸点严格遵守 `KbMotion.shouldAnimateAmbient(context)`。
4. **`#115` Flutter 紧凑按钮防撑宽（Flutter）**：
   - `_SubagentQuickAction`（`单停` / `重试`）严禁使用无固定宽度的 `Container(alignment: Alignment.center)`；必须使用 `Center(widthFactor: 1, heightFactor: 1)` 或 `Padding` + `Row(mainAxisSize: MainAxisSize.min)` 保持自然收缩宽度。
5. **Web 样式归属护栏（`style-boundaries.test.ts`）**：
   - **零新增 `.css` 文件**，**零修改 `cuelark/theme.css`**，全部复用现有 Tailwind utility 与 `kb-*` token。
6. **无障碍与键盘导航（Web + Flutter）**：
   - 保留 `aria-label="子任务"` 区域语义；收起摘要头为原生 `<button aria-expanded={...}>`；每一行具备唯一主点击按钮（`aria-pressed={selected}`，`aria-label` 包含人类角色、状态与关键指标），独立 `单停`/`重试` 按钮不嵌套在 `<button>` 内部（使用相对定位 `after:inset-0` 覆盖层 + `relative z-10` 隔离操作区，避免非法嵌套 `<button>` 破坏辅助技术与点击冒泡）。

---

## 10. 跨端精确改造文件清单（Builder-Ready File Map）

### 10.1 Web 端（`apps/web`）

| 文件 | 变更类型 | 精确职责 |
| --- | --- | --- |
| [apps/web/src/features/personal-agent/messages/delegated-task-meta.ts](../../../apps/web/src/features/personal-agent/messages/delegated-task-meta.ts) | 扩展纯函数 | 新增 `sanitizeDelegatedSnippet`、`resolveDelegatedDisplayTitle`、`formatDelegatedLiveActivity`、`computeDelegatedBatchDurationMs`、`resolveDelegatedFailureReason`、`resolveDelegatedCancelReason`；保留现有导出函数兼容 |
| [apps/web/src/features/personal-agent/cuelark/subagent.tsx](../../../apps/web/src/features/personal-agent/cuelark/subagent.tsx) | 重构原语 | 重构为 `SubagentGroup` + `SubagentRow`（裸 15px 状态图标、统一 `kb-glass-panel rounded-kb-tile py-1` + `0.5px` 内缩 hairline、`ChevronRight` 钻取、`pop` 完成动效、`TextShimmer` 活动行、`#87` containment）；删除灰方块 `BotIcon` 与 `subagent-rail` 速览轨 |
| [apps/web/src/features/personal-agent/messages/delegated-task-list.tsx](../../../apps/web/src/features/personal-agent/messages/delegated-task-list.tsx) | 重写组合 | 接入 §5 状态机（全部成功默认 1 行静默摘要；运行中/失败/取消/选中/手点展开为统一分组面板）；新增 `mode?: 'timeline' \| 'details'`；不再渲染 `task.goal` 为主标题、不再渲染已完成态原始 Markdown 预览 |
| [apps/web/src/features/personal-agent/messages/task-message.tsx](../../../apps/web/src/features/personal-agent/messages/task-message.tsx) | 新增插槽 | 新增 `delegatedTasks?: ReactNode` prop，渲染在 `<TaskProgress />` 正下方、`interim-prose` / `Agent 回答` 正上方 |
| [apps/web/src/features/personal-agent/messages/task-row.tsx](../../../apps/web/src/features/personal-agent/messages/task-row.tsx) | 移动位置 | 将第 367 行外部 `<DelegatedTaskList>` 移入 `TaskMessage` 的 `delegatedTasks` prop；第 409 行弹窗内保留 `<DelegatedTaskList mode="details" ... />` |
| [apps/web/src/features/personal-agent/overview/agent-overview-hub.tsx](../../../apps/web/src/features/personal-agent/overview/agent-overview-hub.tsx) | 同步降噪 | 第 87 行改用 `resolveDelegatedDisplayTitle(child)`，停止向概览目录泄露机器 `goal` |
| [apps/web/src/features/personal-agent/workspace/subagents-tab.tsx](../../../apps/web/src/features/personal-agent/workspace/subagents-tab.tsx) | 轻量对齐 | 顶部以 `role` 作为主标题，下方以柔和 `委派指令` 二级区呈现完整 `goal`；不触碰任何数据请求/缓存逻辑 |
| [apps/web/src/features/personal-agent/cuelark/UPSTREAM.md](../../../apps/web/src/features/personal-agent/cuelark/UPSTREAM.md) | 同步文档 | 更新 `Subagent` 章节为 `SubagentGroup` / `SubagentRow` Native 分组原语说明 |

### 10.2 Flutter 端（`apps/flutter_client`）

| 文件 | 变更类型 | 精确职责 |
| --- | --- | --- |
| [apps/flutter_client/lib/features/agent/agent_delegated_tasks.dart](../../../apps/flutter_client/lib/features/agent/agent_delegated_tasks.dart) | 核心重构 | 新增与 Web 同构的纯函数（`agentDelegatedSanitizeSnippet`、`agentDelegatedDisplayTitle`、`agentDelegatedLiveActivity`、`agentDelegatedBatchDurationMs`、`agentDelegatedFailureReason`、`agentDelegatedCancelReason`）；将 `AgentDelegatedTasks` 升格为 `StatefulWidget` 实现 §5 折叠状态机 + `KbAnimatedDisclosure` + 静默单行摘要 + 统一 `KbGlassPanel(radius: kb.radiusTile, enableBlur: false)` 分组容器 + `0.5px` 内缩 `40px` `Divider` + 裸线条状态图标 + `ChevronRight`；移除 `Bot` 图标、`ChevronDown` 行内速览轨与已完成态原始摘要行；`_CardQuickAction` 遵守 `#115` 紧凑约束 |
| [apps/flutter_client/lib/features/agent/agent_run_turn.dart](../../../apps/flutter_client/lib/features/agent/agent_run_turn.dart) | 补传键 | 第 397 行向 `AgentDelegatedTasks` 传入 `taskId: task['id'] as String?` 以稳定隔离每条任务的展开/收起状态（顺序已在 `AgentTaskExecution` 与 `?answer` 之间，无需调序） |
| [apps/flutter_client/lib/features/agent/agent_overview_summary.dart](../../../apps/flutter_client/lib/features/agent/agent_overview_summary.dart) | 同步降噪 | 第 54–59 行 `displayTitle` 改用 `agentDelegatedDisplayTitle(task)`，与 Web 概览完全对齐 |
| [apps/flutter_client/lib/features/agent/agent_workspace_subagents.dart](../../../apps/flutter_client/lib/features/agent/agent_workspace_subagents.dart) | 轻量对齐 | 顶部以 `role` 为清晰主标题、`goal` 作为柔和 `委派指令` 块；零触碰 16 条 LRU 缓存与 `active` 离屏刷新守卫 |

---

## 11. 测试与真实浏览器验收计划（Test & Verification Plan）

### 11.1 单元测试（Web Vitest + Flutter Widget Test）

1. **纯函数清洗与格式化矩阵（新增覆盖，双端同测）**：
   - `sanitizeDelegatedSnippet`：原始 `**粗体**`、`` `code` ``、`[标题](dontskb-material:uuid)`、完整 `（材料 ID：`88131fac-5918-4b72-9c2a-1234567890ab`）`、**后端截断未闭合残片** ``（材料 ID：`88131fac-5918-4...``、孤立末尾 `**` 均能清洗干净且零异常。
   - `resolveDelegatedDisplayTitle`：有具体 `role` 时绝不泄露 `goal`；`role` 为 `null`/`""`/`"子任务"` 时剥离 `请先用 read_document ` 前缀回退可读短句。
   - `formatDelegatedLiveActivity`：`read_document · 第 2/3 页` → `读取材料 · 第 2/3 页`。
   - `computeDelegatedBatchDurationMs`：并行 `216s` + `116s` 返回真实并行挂钟跨度（约 `216s`），绝非 `332s`。
2. **交互、时序与状态机测试**：
   - 更新 [delegated-tasks.test.tsx](../../../apps/web/tests/unit/features/personal-agent/messages/delegated-tasks.test.tsx) 与 [agent_subagents_test.dart](../../../apps/flutter_client/test/features/agent/agent_subagents_test.dart)：
     - 全部成功态默认折叠为 1 行静默摘要（不显示每行详情、不出现重卡片与原始 `goal`），点击后平滑展开为统一分组面板；
     - 存在运行中 / 超时 / 失败 / 取消时自动展开，运行中展示中文微光活动行 + `单停`，失败展示可读错误原因 + `重试`；
     - 点击整行触发 `onOpenDelegatedTask` / `onSelect` 且右侧显示 `›`（不再有 `v` 展开速览轨）；点击 `单停` / `重试` 不触发行打开；
     - 右侧选中某项（`activeChildId` 命中）时即使全部成功也自动展开并高亮选中行；
     - Web `TaskRow` + `TaskMessage` DOM 顺序断言：`compareDocumentPosition` 验证 `[data-slot="subagent-group"]` 严格位于 `[data-slot="chain-of-thought"]` 之后，且严格位于 `[aria-label="Agent 回答"]` 与 `[aria-label="复制回答"]` **之前**！
3. **`#87` 溢出回归测试与样式边界测试**：
   - 更新 [subagent-overflow.test.tsx](../../../apps/web/tests/unit/features/personal-agent/messages/subagent-overflow.test.tsx) 适配 `SubagentGroup` / `SubagentRow`，验证所有 Grid 祖先保持 `grid-cols-1 min-w-0 max-w-full` 与单行 `truncate`；
   - 运行 `apps/web/tests/unit/style-boundaries.test.ts` 验证 CSS 边界零违规；
   - 运行 Flutter `dart format`、`flutter analyze --no-pub`、`flutter test --no-pub test/features/agent`。

### 11.2 真实浏览器 Playwright 视觉与布局验收（Web）

同步更新 [agent-overview-cuelark.tsx](../../../apps/web/tests/e2e/fixtures/agent-overview-cuelark.tsx) 演示夹具，在真实 Chromium 中对以下 **4 个视口 × 亮/暗双主题** 截屏与 DOM 测量验收：

1. **`1280×1050` 完整对话页（Dark & Light）**：
   - 核验已完成回合：`思考过程` → 1 行静默摘要（`2 个子智能体已完成 · 读者视角审阅（第02篇）、连载读者复审（第01篇与衔接）  216s ▾`）→ 正文 → `[复制] [...]`，子智能体严格在正文与复制栏上方；
   - 核验展开态 / 运行中回合：单个 `24px` 统一分组面板 + `0.5px` 内缩分隔线 + 裸线条图标 + 清晰 `›`，零机器人灰方块、零原始 `read_document` prompt、零 `**markdown**` / UUID；
   - 断言 `role="log"` 满足 `scrollWidth <= clientWidth`、`scrollLeft === 0`。
2. **`1280×1050` 桌面分栏（打开右侧 `SubagentsTab`）**：
   - 点击某行 `›` 打开右侧检查器，核验左侧该行柔和选中态 + 左侧琥珀竖条，右侧主标题与该行 `role` 一致且完整展示 `委派指令 (goal)`、轨迹与 Markdown 产出。
3. **`393×852` 移动端（Dark & Light）**：
   - 核验触控高度 `≥44px`（收起行）/ `≥54px`（列表行）、轮次自动降级隐藏、零横向裁切。
4. **`340×852` 窄伴随面板**：
   - 核验极窄列宽下标题、耗时、`单停`/`重试`、`›` 布局齐整不溢出。
