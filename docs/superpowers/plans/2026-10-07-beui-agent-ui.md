# BeUI Agent 对话界面重写实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 接通 Pi 的真实流式回答，完整重写 Agent 消息、输入、任务、活动、引用、历史与审批界面，复用 BeUI Agent 组件，并保持现有知识操作正确。

**Architecture:** 单一 `useAgentConversation`/session 提供运行事实；feature controller 持有应用/审阅控制；纯 view-model 负责消息与状态映射，BeUI 公共组件负责呈现和交互。Message Scroller 是唯一会话滚动控制者，Prompt Input 是唯一 composer。

**Tech Stack:** 继承总计划版本；直接使用当前锁文件已有的 `react-markdown@10.1.0` 和 `remark-gfm@4.0.1` 替代 assistant-ui Markdown 上下文依赖；代码高亮按需复用 Web 现有 lowlight/highlight.js。

**Spec:** [设计第 4–9 节](../specs/2026-10-07-beui-reuse-agent-ui-design.md)；先读[总计划](2026-10-07-beui-reuse-agent-ui.md)。前置：[通用组件 T1–T4](2026-10-07-beui-common-components.md)。

## Global Constraints

- 继承总计划全部约束；公共组件不导入 `@dontskb/api-client`、Web feature 或后端。
- 保留 `AgentPanelProps` 与 `attachSelectionToAgent` 导出，`AgentProvider`、stream、application policy、block citation、Tiptap inline diff/preview 的业务契约。
- 面板目标 420px，允许 380–480px；展开审阅对话约 360px，容器 ≥900px 双区，小于该宽度单区返回；沿用现有外壳而不新增路由。
- 标题、任务摘要、唯一消息区、输入区四层；任务摘要最多两行，展开计划进入消息区域；来源与过程默认折叠。
- 桌面精确指针 Enter 发送、Shift+Enter 换行，触屏 Enter 换行；保留 compositionRef、16000 字符、12 个上下文上限及实际模型图片能力。
- 无模型自动附带当前页面，无额外模型循环/会话 store；未知结果继续核验原 proposal/digest/decision operation，不创建新确认身份。
- 独立 Task、Run、Message、Proposal 状态；`applied` 不推出 Task `completed`，连接中断不等于运行失败。
- 正文仅取 Pi 的 text block；同时处理 `text_delta`、规范化的 block/message 和拥塞 snapshot，按实际内容追加或替换；不公开 `thinking_delta`，不伪造 token。回答正文的临时展示不能绕过 `onYield/checkResult`、Task 验收或正式确认。
- 采用整改后的 `Task.runId`、公开 `decisionOperationId`、`snapshot.live/sequence` 和完整验收判定；不根据 Run 数组末项猜继续目标，不从提案/步骤完成数重算 Task completed，不恢复已移除的 checkpoint 抽象。

## Review Focus

总计划后四项由 T0/T1/T3/T4/T5/T6 覆盖；补查 live 与正式回答交叠、修正轮和恢复时文本重复、旧分页 Run 不抢当前恢复目标、审批的 create/move/trash/restore、过期引用/外部 URL、StrictMode 和 WebKit pointer blur。下面分别写入归属任务，不用最终截图代替行为断言。

## 文件与接口地图

| 位置 | 文件与职责 |
| --- | --- |
| 后端流式链路 | `apps/api/src/modules/agent/infrastructure/pi-agent-engine.ts`：转发真实增量与核对阶段；`drizzle-agent-store.ts`：同一快照序列内恢复最新临时文本；现有 service/事件协议保留最终回答与租约边界 |
| 公共源码 | `packages/ui/src/beui/agents/{message,message-bubble,message-scroller,prompt-input,streaming-response,citations,agent-activity,agent-loading-states,todo-list,tool-result,approval-card,code-block}.tsx`；实际 registry 的必要子文件同目录维护 |
| 公共入口 | `packages/ui/src/agent-{message,scroller,prompt,response,citations,activity,task,tool-result,approval,code-block}.tsx`，对应 package exports；按任务接入，不先创建空文件 |
| 事实映射 | `agent-view-model.ts`：消息/运行/提案关联；`agent-source-view.ts`：已有来源提取；`agent-markdown.tsx`：安全独立 Markdown |
| 业务控制 | `agent-panel-props.ts`：原 props；`use-agent-panel-controller.ts`：迁移原 panel 内应用/核验/审阅控制，不替代运行 hook |
| 新视图 | `agent-chat-shell.tsx`、`agent-conversation.tsx`、`agent-turn.tsx`、`agent-composer.tsx`、`agent-task-summary.tsx`、`agent-run-activity.tsx`、`agent-sources.tsx`、`agent-proposal-card.tsx`、`agent-proposal-review.tsx`、`agent-history-view.tsx` |
| 整合入口 | `agent-panel.tsx`：原 props 到 controller/新视图的组合；保留必须的几何/滚动/预览 CSS，删除被替换的旧外观 |
| 验证 | 既有 `apps/web/tests/unit/features/agent/` 回归 + 下述新测试；新增 `tests/e2e/fixtures/agent-chat.{html,tsx}` 和 `tests/e2e/agent-chat-fixture.spec.ts`，使用真实生产组件与内存 API |

上表 feature 文件均位于 `apps/web/src/features/agent/`。新公共入口不要求 Web 重复写转发文件；feature 可直接按现有工作区包约定从 `@dontskb/ui/agent-*` 导入。公共来源记录/exports 随拥有组件的任务更新。

### T0：Pi 真实文本流式输出、最终核对与断线恢复

2026-10-07 用户明确要求将此项纳入计划。计划编写时安装的 Pi 1.0.4 已提供文本增量，旧适配器忽略 `message_update`，等待 `submission.wait()` 后一次性发整段 `text_delta`；当前已按下述契约替换。现有“只发布修正后最终回答”测试应保留最终发布约束，同时允许提前展示临时文本。本任务先完成，再进入 T1；与并行架构整改的最新 Run、快照 sequence、租约及确认身份契约衔接。

**Files:** 修改 `apps/api/src/modules/agent/infrastructure/{pi-agent-engine,drizzle-agent-store}.ts`、`apps/api/src/modules/agent/application/agent-store.ts` 的返回契约和 `apps/api/src/modules/agent/interfaces/http/agent.dto.ts`；必要的事件映射在既有 application service 内完成；修改 `apps/web/src/features/agent/use-agent-conversation.ts`。扩展 `apps/api/tests/unit/modules/agent/infrastructure/pi-agent-engine.test.ts`、`drizzle-agent-store.test.ts`、`apps/api/tests/unit/modules/agent/application/agent-service.test.ts`、`apps/api/tests/integration/modules/agent/infrastructure/agent-store.integration.test.ts`、`apps/web/tests/unit/features/agent/use-agent-conversation.test.tsx` 和内存 store 支持；同步 `docs/agent-runtime.md`，重新生成 `packages/api-client/{openapi.json,src/schema.d.ts}`。

**Interfaces 与行为：**

- 保留 `text_delta: { text: string }` 的追加语义；新增 `text_replace: { text: string }` 的完整替换语义，新助手生成轮以空字符串重置，恢复中的 Pi partial 以完整文本覆盖，再追加后续增量。Run 仍由事件 `runId` 隔离，序列仍由现有持久化链路分配。
- 新增 `response_phase: { phase: 'generating' | 'checking' | 'repairing' }`，分别表示实际生成、最终回答核对、收到补齐反馈；普通工具调用结束不触发“回答已核对”。前端从既有事件/快照推导阶段，不创建另一会话 store。
- `assistant_message: { text, recovered? }` 只发布检查通过的最终文本，接管同 Run 的临时行；删除执行结束时重发整段 `text_delta` 的逻辑。已有完成 submission 的恢复仅发布其权威结果，不重放生成动画。
- 多次工具/补齐生成使用同一临时回答位置，切换轮次时替换正文；显示“正在补齐”，不把不同候选答案拼为一段。临时文本不可作为最终交付或驱动提案确认。
- `snapshot.live: Record<string, string>` 保持原形状；在同一快照 sequence 内按最新 `text_replace` 加其后增量恢复正文，无替换事件的既有记录按原追加语义读取。读取范围为活跃 Run 及当前消息页关联 Run；停止/失败后有临时正文仍可显示“已停止／未完成”，不伪造正式 assistant message。已有正式回答优先。
- 快照新增可选 `responsePhases: Record<string, 'generating' | 'checking' | 'repairing'>`，由同一读快照内各 Run 最新持久 `response_phase` 投影；正式消息或 Run 终态优先，缺失阶段只显示已知运行状态，不猜“核对中”。消息分页响应新增可选 `live`、`responsePhases` 与 `sequence`，复用按本页 Run 限定的投影，使已停止的部分正文可随历史页恢复；旧页只合并其关联非活跃 Run，不重设 SSE 游标或覆盖当前活跃正文。上述字段在 DTO/生成契约中同步，不依赖前端最近 2000 条事件保住阶段。
- 窗口重连先以快照覆盖临时文本，再仅消费 `sequence > snapshot.sequence` 的事件；会话切换、过期 Run、重复事件不串写。进程恢复以 Pi 的当前 partial/最终 entry 校准，不将已经展示的前缀再追加一次。
- 保留 R12 的 `value.sequence >= streamSequence.current` 与 selectionVersion 保护，过期响应不覆盖新文字/阶段。应用 lease 丢失仍标 interrupted/blocked，继续仍创建新 Run；不将 Pi partial 恢复测试解释为自动恢复旧应用 Run。
- 在一次 watcher batch 内合并同轮连续文本增量，保留阶段/替换/工具事件顺序；经原异步 emit 持久化后转发，不为每个模型 token 新建独立数据库事务。emit 失败沿用现有中止与错误传播。

- [ ] **1. 回归测试：** `streams_text_before_submission_settles` 用受控 provider 暂停完成，断言已收到真实文本事件而没有 `assistant_message`；扩展 `publishes only the final answer after an in-run repair turn`，断言临时 Draft 可见、补齐时重置、只有 Final 正式发布、最终文本不再整段追加。覆盖工具后新生成、checking/repairing 阶段、thinking 不外发、取消/失败保留未完成状态、emit 失败中止、恢复 partial/已完成 submission 不重复。store 和 hook 断言快照切点前后无丢字/重复、旧记录兼容、最新替换轮恢复、停止/失败文本可读、会话切换与历史 Run 不串写；`restores_checking_phase_from_snapshot_without_replaying_events` 验证刷新后的正文/核对阶段同时恢复，`pages_interrupted_text_without_overwriting_active_stream` 验证旧页不会重置当前流。保留现有 hook 的审批重挂载、snapshot 游标、历史 SSE 和过期 snapshot 四组整改回归；最终回答到达后同 Run 只有一行，正式状态始终与临时状态分离。
- [ ] **2. 确认失败：** `corepack pnpm --filter @dontskb/api exec vitest run tests/unit/modules/agent/infrastructure/pi-agent-engine.test.ts tests/unit/modules/agent/infrastructure/drizzle-agent-store.test.ts tests/unit/modules/agent/application/agent-service.test.ts`；`corepack pnpm --filter @dontskb/web test tests/unit/features/agent/use-agent-conversation.test.tsx`。失败应来自真实流式/替换恢复缺失，不删除现有验收断言使测试通过。
- [x] **3. 实现：** 在现有 Pi watcher、`onYield` 与提交恢复路径接上述事件，不新增模型循环；修改当前快照/分页投影和 hook 的追加/替换/阶段恢复/最终清理，保留 snapshot.sequence、fencing 与 Task 最终验收逻辑。事件及投影变更同步运行文档；运行 `corepack pnpm --filter @dontskb/api openapi:generate` 并检查生成差异。
- [ ] **4. 通过与检查点：** 复跑上述单测、`corepack pnpm --filter @dontskb/api check` 与 `corepack pnpm --filter @dontskb/web check`；按测试文档，仅用显式专用 `TEST_DATABASE_URL` 执行 `corepack pnpm --filter @dontskb/api test:integration tests/integration/modules/agent/infrastructure/agent-store.integration.test.ts`，验证数据库投影与事件顺序。T3/T7 的真实组件浏览器夹具接入这些增量/替换/阶段事件，证明确有执行结束前的正文更新。无专用库时记录具体阻塞；受控 provider 与真实模型证据分别记录，不以静态样稿代替。

### T1：真实会话映射与独立安全 Markdown

**Files:** 新增 `agent-view-model.ts`、`agent-markdown.tsx`；修改 `agent-panel.tsx` 的旧 Markdown 包装；修改 `apps/web/package.json` 与 `pnpm-lock.yaml` 的直接依赖；新增 `tests/unit/features/agent/{agent-view-model.test.ts,agent-markdown.test.tsx}`。

**Interfaces:**

- `buildAgentConversationView(input: { snapshot: AgentSnapshot | null; live: Readonly<Record<string, string>>; events: AgentEvent[]; sendFeedback?: AgentSendFeedback }): AgentConversationView`。
- `AgentConversationView` 包含 `conversationId: string | null`、`rows: AgentMessageView[]`、`phase: 'idle' | 'preparing' | 'sending' | 'waiting' | 'responding' | 'checking' | 'repairing'`；phase 是显示派生值，不写回 session。
- `AgentMessageView` 包含 `key/id/runId/role/text`、`streaming: boolean`、`answerStatus?: 'provisional' | 'final' | 'interrupted'`、`contexts: AgentContext[]`、可选对应 `run`、本 run 的 `proposals/events`；DTO 类型从现有 `AgentSnapshot`/`AgentEvent` 推导，role 为 `user | assistant`。助手生成/核对/补齐中的正文为 provisional，只有正式 message 为 final，终止且未正式发布为 interrupted。
- `AgentMarkdown(props: { text: string; streaming?: boolean }): ReactElement`，直接消费 text，无 assistant-ui runtime。
- 当前任务恢复目标只由 `snapshot.tasks[].runId` 定位对应 Run；消息分页仅扩充历史，不改此指针。正式回答、proposal receipt、Task status 分别呈现，`task.check.hasFinalDelivery` 不由 live 文本推导。

- [ ] **1. 回归测试：** `keeps_live_and_final_message_single_with_stable_key` 用同 run 的 live/正式回答重叠断言只呈现正式回答、最后助手行 key 不变；`keeps_each_turn_context_sources_and_proposals_local` 断言不同 run 的提案/事件不串轮；无回答时可有运行状态行但不能制造存储消息。Markdown 断言原始 HTML不执行、unsafe URL 被过滤、系统链接保留 block/修饰键导航、外链 noopener/no-referrer、远程图片不请求、未闭合代码围栏在流式更新中仍安全。
- [ ] **2. 确认失败：** `corepack pnpm --filter @dontskb/web test tests/unit/features/agent/agent-view-model.test.ts tests/unit/features/agent/agent-markdown.test.tsx`，因新映射/独立渲染缺失失败。
- [x] **3. 实现：** 复用 `runMessageAnchor`，同 run 最后助手行及 live/运行占位行使用稳定 `assistant-${runId}` key，其他消息用 message ID；正式行保留真实 message ID。添加直接依赖 `corepack pnpm --filter @dontskb/web add react-markdown@10.1.0`，不另加 GFM/raw HTML/smooth 插件。迁移现有 `safeAgentUrl`、`agentDocumentTarget` 和 `<Link>` 规则。旧 `Markdown()` 暂经 `useMessagePartText()` 把 text 交给新渲染器，直到 T3 删除这层上下文桥接。
- [ ] **4. 通过与检查点：** 复跑新测试及 `agent-stream.test.ts`、`agent-turns.test.ts`、`agent-panel.test.tsx`；`corepack pnpm --filter @dontskb/web check`。确认 package/lock 只改变相关直接依赖，不升级其他包。

### T2：提取业务 controller，保留原界面行为

**Files:** 新增 `agent-panel-props.ts`、`use-agent-panel-controller.ts`；修改 `agent-panel.tsx` 的状态/控制部分；必要时提取原 composer 为临时 `legacy-agent-composer.tsx`，保持旧界面可运行；扩展原 `agent-panel.test.tsx`。不覆盖并行修改的 `use-agent-conversation.ts`。

**Interfaces:** `useAgentPanelController(props: AgentPanelProps)` 返回原运行 hook 为 `agent`、真实 `view`、`canSend`、`review`/preview position 状态和以下动作：`approve(proposal: AgentProposal): Promise<void>`、`reject(proposal: AgentProposal): Promise<void>`、`verifyReceipt(): Promise<void>`、`openReview(proposalId: string, trigger?: HTMLElement): void`、`closeReview(): void`、`refine(proposal: AgentProposal): void`、`openAppliedProposal(proposal: AgentProposal): Promise<void>`。导出 `AgentPanelController = ReturnType<typeof useAgentPanelController>`。`AgentPanelProps` 保留当前全部字段，不增加第二个 session。

审批继续调用原 `agent.decide`：优先使用服务器公开 `proposal.decisionOperationId`，缺失时沿用 hook 对 proposalId/digest/action 的稳定派生；controller 不生成 UUID、不复制身份算法。未知结果保留原 application/conversation 绑定和动作，不能用拒绝请求核实已开始的确认。

- [ ] **1. 回归测试：** 原 `restores an executing proposal lock...`、`keeps the same send operation...`、dirty article、上传失败、选区引用、StrictMode、WebKit trigger blur 保持有效；增加 `reconciles_only_the_original_proposal_after_unknown_result`，核验调用原 hook 的 `decide`，没有创建 UUID/复制 HTTP 客户端；关闭/切换页面不取消运行、不清草稿。
- [ ] **2. 确认基线与新用例失败：** `corepack pnpm --filter @dontskb/web test tests/unit/features/agent/agent-panel.test.tsx tests/unit/features/agent/use-agent-conversation.test.tsx tests/unit/features/agent/agent-application-policy.test.ts`。保留并行测试新增断言。
- [x] **3. 实现：** 从当前 panel 迁移 approve/verifyReceipt、application lock、预览位置/ready/failed、目标跳转与原回执释放条件；调用 `canApplyAgentProposal` 和原 session，保留原 beforeApply/onApplyingChange/onApplied。只把显示映射交给 T1，DOM/焦点所有权交给后续 shell；不要简化 `pending/executing` 或未知回执恢复。
- [ ] **4. 通过与检查点：** 复跑上述测试和 Web 类型检查，旧 panel 行为全部保留；检查 API/运行 hook 没有无关变动。此任务只重组职责，不宣称已完成新 UI。

### T3：BeUI 消息、单滚动区与响应式外壳

**Files:** 接入 Message、Message Bubble、Message Scroller、Streaming Response、Agent Loading States 源码；新增对应公共 `agent-message/scroller/response`（loading state 可随 response 导出）；新增 feature `agent-chat-shell.tsx`、`agent-conversation.tsx`、`agent-turn.tsx`；修改入口/CSS/exports/来源；新增 `tests/unit/ui/agent-scroller.test.tsx` 与 `tests/unit/features/agent/agent-conversation.test.tsx`，创建真实 `agent-chat` 浏览器夹具。

**Interfaces:**

- `AgentMessage(props: { role: 'user' | 'assistant'; children: ReactNode; label: ReactNode; streaming?: boolean }): ReactElement`，调用者在外层标记 row key/真实 ID。
- `AgentScroller(props: { conversationId: string | null; rowsKey: readonly string[]; loadEarlier?: () => Promise<void>; hasEarlier: boolean; loadingEarlier: boolean; children: ReactNode; viewportRef?: Ref<HTMLDivElement> }): ReactElement`；组件自己持有每会话 `anchorKey/anchorOffset/scrollTop/follow`，不由 feature 再监听第二套滚动。
- `AgentConversation(props: { controller: AgentPanelController; composer: ReactNode; extras: (row: AgentMessageView) => ReactNode }): ReactElement`；T3 的 extras 暂接原 turn result，T5/T6 替换，不能把临时组件当最终交付。
- `AgentChatShell(props: { open: boolean; onClose: () => void; expanded: boolean; onExpandedChange: (value: boolean) => void; review: ReactNode; children: ReactNode }): ReactElement | null`；管理现有桌面非 modal、手机/展开审阅 modal 语义、焦点和 inert 生命周期。

- [ ] **1. 回归测试：** 上翻后新增 token 不跟随，距离底部 <48px 才恢复跟随；前插历史保留同 row/offset；live 转正式不跳；T0 的生成→核对→补齐/正文替换→最终回答保持同 row key，阶段文案真实，补齐不跨轮拼接；停止/失败正文标记未完成；引用展开/字体变化/展开返回保留锚点；会话切换恢复各自位置且只请求一次分页。浏览器验证长内容真实滚动、长 code/pre 表格局部滚动、无横溢、输入和审批区在边界内。空态建议只填草稿；状态只播报阶段而非每 token。
- [ ] **2. 确认失败：** `corepack pnpm --filter @dontskb/web test tests/unit/ui/agent-scroller.test.tsx tests/unit/features/agent/agent-conversation.test.tsx tests/unit/features/workspace/assistant-layout.test.tsx`；总计划 E2E 模板运行 `tests/e2e/agent-chat-fixture.spec.ts` 的滚动/布局用例。
- [x] **3. 实现：** 审核并接入上述源码、统一 tokens/Phosphor/ref；在 BeUI scroller 内补历史锚点和会话恢复。替换 `ThreadPrimitive.Root/Viewport/Messages/ScrollToBottom`、`MessagePrimitive`、external-store-runtime、MessageExtras/context 桥接；新 layout 显式 `min-height:0`，header/composer shrink-0。保留历史“加载更早消息”及其失败重试入口，不自动耗尽分页。阶段显示来自 T1，未知等待不循环播报推理语句。沿用原外壳事件与触发焦点记录；临时 composer 消费同 controller。
- [ ] **4. 通过与检查点：** 复跑上述测试、原 panel 业务测试及 `agent-long-document-layout.spec.ts`、`agent-review.spec.ts` 中布局部分；更新旧 CSS selector 断言为对应真实视图/语义，保留行为。来源同步，确认只有一个会话 viewport/scroll-follow。

### T4：BeUI Prompt Input 与上下文

**Files:** 接入 Prompt Input 与公共 `agent-prompt.tsx`；新增 feature `agent-composer.tsx`；替换临时 composer/`agent-attachments.tsx` 的手写弹层；新增 `tests/unit/features/agent/agent-composer.test.tsx`，保留/适配 `agent-attachments.test.tsx`；扩展真实夹具。

**Interfaces:** 公共 `AgentPrompt` 使用 `value/onChange: ChangeEventHandler<HTMLTextAreaElement>`、`textareaRef: Ref<HTMLTextAreaElement>`、`onSubmit: () => void`、`onStop?: () => void`、`sending: boolean`、`disabled: boolean`、`actions/modelControl/context: ReactNode`、`maxLength: number`；其 ref/事件适配不重复创建受控草稿。feature `AgentComposer(props: { controller: AgentPanelController }): ReactElement`，模型控制消费通用 Combobox，动作消费已有公共 Popover/Menu。

- [ ] **1. 回归测试：** composition Enter 不发送；精确指针 Enter 发送一次、Shift+Enter/触屏 Enter 换行；maxLength=16000，context 上限=12；失败上传未移除前不能发送；不支持图片的模型具体提示；未知当前模型保留；无模型时保留草稿并给设置入口；选区引用已开面板时正确聚焦；服务器确认只清已提交 draft，期间新增文字/附件保留。
- [ ] **2. 确认失败：** `corepack pnpm --filter @dontskb/web test tests/unit/features/agent/agent-composer.test.tsx tests/unit/features/agent/agent-attachments.test.tsx tests/unit/features/agent/agent-panel.test.tsx`。
- [x] **3. 实现：** 获取 Prompt Input 源码，保留 autosize/send/stop 组合，改为原生 onChange/ref 和可组合 slot。上游已有 native isComposing，补现有 compositionRef 和精确指针策略。发送/取消/上传/上下文添加删除继续调用 controller.agent；`canSend` 决定发送可用性，不能将发送禁用条件错误用于停止按钮，停止按实际可取消 Run 独立启用。保留隐藏 native file input，取消文件选择恢复焦点；不使用 demo models/actions/timer/favicon。删除临时 composer 和被替换 attachment 弹层。
- [ ] **4. 通过与检查点：** 复跑上述单测与 `agent-chat-fixture.spec.ts` composer 用例；合成事件只证明逻辑，物理中文输入法单列验收。短视口/触屏 keyboard 下输入区可达，模型和附件弹层 Escape 优先关闭自身，失败后草稿可恢复。

### T5：真实任务、工具活动、引用与代码

**Files:** 接入 Todo List、Agent Activity、Citations、Tool Result、Code Block 与相应公共入口；新增 `agent-task-summary.tsx`、`agent-run-activity.tsx`、`agent-sources.tsx`、`agent-source-view.ts`；替换旧 `agent-task-progress.tsx`、`agent-execution-progress.tsx`/`agent-turn-result.tsx` 的对应呈现。复用 `executionSteps`、`AgentCitation`/`parseBlockCitation`、必要高级执行详情；新增 `tests/unit/features/agent/agent-task-summary.test.tsx`、`agent-run-activity.test.tsx`，保留 citation/执行详情测试。

**Interfaces:** `AgentTaskSummary({ task, artifacts, busy, onResume })` 的类型沿用现有 Task/Artifact；其计划详情作为 transcript 内容，顶部 summary 不无限增高。`AgentRunActivity({ run, events, busy, onCancel, onResume })` 沿用原 run/event 与 Promise<void> 动作；`AgentSources({ sources, onOpenDocument })` 使用 `collectAgentSources(run, events)` 的返回类型，提取当前 sourcesFrom 规则，保留 citation ID/版本。公共组件消费通用 presentation props；Todo List item 支持 pending/in-progress/completed/blocked，根 task label 另传。Code Block 消费 `code/language/renderCode?: (code: string, language?: string) => ReactNode`，默认纯文本，不强依赖 Shiki。

- [ ] **1. 回归测试：** Task active/waiting_input/waiting_confirmation/blocked/completed/cancelled 文字分别准确；零步骤不出现 0/1，blocked 不计完成；applied+active 不显示完成，全部提案已 applied 但验收未满足或缺最终交付时仍显示 blocked。snapshot 终止 span 不被旧 SSE started 重开；失败/未知事件有真实文字而不猜百分比；`resumes_task_run_id_after_older_run_is_paged_in` 断言继续传 task.runId，缺少其 Run 元数据时刷新且禁用继续，不回退数组末项；新 Run 创建后旧 Run 迟到结果不改当前任务呈现。引用旧版本可见、内部链接含 block、展开 abort 正确，来源不跨 turn。代码只在确有围栏时按需加载，复制真实 code，不执行 HTML。
- [ ] **2. 确认失败：** `corepack pnpm --filter @dontskb/web test tests/unit/features/agent/agent-task-summary.test.tsx tests/unit/features/agent/agent-run-activity.test.tsx tests/unit/features/agent/agent-citation.test.tsx tests/unit/features/agent/agent-execution-details.test.tsx`。
- [x] **3. 实现：** 接入上游真实组件并记录源码。Todo List 删除缺省模拟百分比，补 blocked；activity 工具 status 映射 started/running→running、completed/success→success、failed→error、cancelled→cancelled，未知只显示真实事件说明。`executionSteps` 仍负责去重，不新建 tool store。继续目标精确查 `runs.find(run => run.id === currentTask.runId)`，缺失先刷新；替换旧 panel 按同 task 逆序取末个 Run 的逻辑，不重算服务端 Task 完成状态。CodeBlock 的 Shiki/演示高亮改为 renderCode slot，Tool Result 的代码输出同样复用该入口，删除它独立的 Shiki 依赖；Web 在代码路径按需复用既有 lowlight，不把高亮引入普通回答/扩展默认入口。
- [ ] **4. 通过与检查点：** 复跑上述与原 execution-progress/preview 测试；运行 `agent-chat-fixture.spec.ts`、`agent-ux-activity.spec.ts` 和 `agent-review.spec.ts` 的任务/来源用例。新增来源 slot 不删除引用版本校验；原高级详情只在明确展开时出现，不暴露隐藏推理链/凭据。来源文档同步。

### T6：Approval Card、审阅与历史完整接入

**Files:** 接入 Approval Card/公共 `agent-approval.tsx`；新增 `agent-proposal-card.tsx`、`agent-proposal-review.tsx`、`agent-history-view.tsx`；复用并调整现有 `agent-review.tsx` 的审阅职责、`agent-preview.tsx`/`agent-change-list.tsx` 算法和 `agent-history.tsx` 的业务；扩展原 review/history/panel 单测与夹具。

**Interfaces:** `AgentProposalCard({ proposal, onReview, busy })` 只摘要；`AgentProposalReview({ controller })` 使用 T2 的 review/controller 方法和原 PreviewPosition；`AgentHistoryView({ agent, onSelect, onBack })` 的 agent 为 `AgentPanelController['agent']`，沿用原 list/update/remove/setConversationId，不复制 HTTP。公共 `AgentApproval` 受控 `status: 'pending' | 'verifying' | 'applied' | 'rejected' | 'conflict' | 'expired'`、summary、details、actions；只承担审批表面。

`proposal.status === 'executing'` 或本地 application 结果未知时映射为 verifying，不当作 pending。审批检查沿用现有完整 affectedDocumentIds 和 DraftStore v2 的跨 session 草稿可见性；不清理其他编辑 session 的草稿，也不以“当前编辑器已保存”替代其他目标页面的保护。

- [ ] **1. 回归测试：** pending 不写库、dirty 文档/冲突/媒体失败/预览未 ready 禁用确认；未知结果锁住原决策并可核验，应用按钮不能生成新 operation；Applied 由真实 receipt 判定。五种动作 content/create/move/trash/restore 的目标与确认文案均保留。默认结果预览、变更切换、长文返回滚动/高亮位置、已核验 preview 再打开不清 ready。“暂不应用”仅关闭保留建议，“拒绝建议”显式调用原 reject，不能混淆。历史搜索/分页/归档恢复/删除保护/标题修改不丢，异步旧响应不得覆盖新会话。
- [ ] **2. 确认失败：** `corepack pnpm --filter @dontskb/web test tests/unit/features/agent/agent-review.test.tsx tests/unit/features/agent/agent-history.test.tsx tests/unit/features/agent/agent-panel.test.tsx tests/unit/features/agent/agent-preview.test.tsx`，先添加上述未覆盖断言并确认失败。
- [x] **3. 实现：** 用上游受控 Approval Card 组合原预览，保留业务条件与回执核验；根据 action 显示“应用修改/创建文章/确认移动/移入回收站/恢复文章”，不借用 Tool Approval“永久允许”。桌面展开审阅双区，窄屏单区返回，动作栏可达；保留 proposal ID 的 PreviewPosition，初次 view=result。历史进入当前助手区，保留搜索/原服务分页，不常驻新增侧栏。补齐 T3 extras 的审批/来源组合，移除旧 turn result/历史/审阅重复呈现，引用/差异业务模块保留。
- [ ] **4. 通过与检查点：** 复跑上述单测及 `agent-review.spec.ts`、`agent-long-document-layout.spec.ts`、`agent-ux-activity.spec.ts`、`agent-chat-fixture.spec.ts`；验证审阅与历史焦点返回、create/move/trash/restore 与 apply 同样受门控、正在执行时删除拒绝原因明确。

### T7：完整验收、旧界面删除与来源交付

**Files:** 收口 `agent-panel.tsx`、`agent-panel.css`、过渡组件与 exports；修改 `apps/web/package.json`、`pnpm-lock.yaml`（移除无消费者的 assistant-ui 两项）；更新 `packages/ui/src/beui/{README.md,provenance.json}`、`docs/components.md`，核对 `docs/agent-runtime.md` 的流式协议与受影响界面说明；新增 `docs/superpowers/reports/2026-10-07-beui-agent-ui-acceptance.md`。

**Interfaces:** 原 `AgentPanelProps`、session/hook、公开 API保持兼容；`AgentPanel` 只组合 controller/shell/视图。既有消费者从原入口导入，不要求 workspace/documents 顺带重构。

- [ ] **1. 整体回归：** 实际生产 AgentPanel 的内存 API 夹具覆盖准备/发送/等待/增量/核对/补齐替换/停止/断流恢复/任务阻塞/输入补充/待确认/核验/已应用但未完成/完成/历史分页；不只演示静态组件。受控 provider 证明执行结束前已转发正文，浏览器证明同一 Run 的正文实时可见；补齐、重连与最终回答均无重复行/重复前缀，未核对文本不计交付。按 320/375/768/1024/1440/1920px、light/dark、reduced-motion、200% 字体和短视口断言布局、阅读跟随、焦点/44px、阶段读屏/对比度。用注入 SSE/响应证明行为，不把合成 provider 说成真实模型验收；真实模型首段/结束时序另行记录，缺少模型凭据时如实标记未验收，不打印凭据。
- [ ] **2. 运行必要矩阵：** `corepack pnpm --filter @dontskb/web test tests/unit/features/agent tests/unit/ui tests/unit/features/workspace`；总计划 E2E 模板运行 `tests/e2e/agent-chat-fixture.spec.ts tests/e2e/agent-review.spec.ts tests/e2e/agent-long-document-layout.spec.ts tests/e2e/agent-ux-activity.spec.ts tests/e2e/component-system-fixture.spec.ts tests/e2e/editor-selection-layout.spec.ts`。任何失败按受影响行为修复，不为了新结构删掉旧业务断言。
- [ ] **3. 删除与类型/产物检查：** 用 `rg -n '@assistant-ui|ThreadPrimitive|MessagePrimitive|useExternalStoreRuntime|legacy-agent-composer' apps/web/src apps/web/tests` 核实并迁移旧依赖的 fixture/mock；无生产消费者后运行 `corepack pnpm --filter @dontskb/web remove @assistant-ui/react @assistant-ui/react-markdown`。删除重复滚动/输入/消息/任务/审批代码及仅供旧界面的 CSS，保留专用预览算法与必要几何类；同步测试导入。运行 `corepack pnpm --filter @dontskb/ui check`、`corepack pnpm --filter @dontskb/web check`、`corepack pnpm check:deprecations`、`corepack pnpm --filter @dontskb/web build`、扩展 `check/build/test:artifact`。检查产物无默认 Agent/高亮被扩展轻量入口无端导入。
- [ ] **4. 证据与交付：** 真正手动确认物理中文 IME、手机 keyboard 与 Tauri 实机；无法执行的具体项明确记未验收。逐组件来源表记录“实际接入/适配内容/保留业务”，不把 Voice Orb/Image Generation/Tool Approval 或样稿算作已接入。来源与契约文档同步，`git diff --check`，只交付本次差异和当次测试证据；删除改动后只重跑受影响套件。提交/推送/生产部署各按当前用户授权。

## 自审与完成判定

设计第 3 节由通用计划覆盖；第 4 节布局/历史/空态→T3/T6，第 5 节组件→T3–T6，第 6 节状态与真实流式→T0/T1/T2/T4–T6，第 7 节视觉/响应式→T3/T7，第 8 节职责与删除→T2/T7，第 9 节验收→各任务/T7。

最终没有混用两套 scroll/runtime/composer，没有删除原业务门控，且必要浏览器/文档检查闭合，才可称完整重写完成。设计样稿与计划本身不算实现证据。当前实现与自动化验收已落地，人工验收限制见下方记录。

## 当前实施与调整

T0–T6 已接入；T7 的自动化验证已完成；外部模型和人工验收限制明确记录。文件职责以当前 controller/shell/conversation/composer/task/activity/sources/proposal 与现有 preview/history 组合为准，没有为满足预设文件名再造代理层。`AgentPanel` 已降为组合入口，旧 assistant-ui、重复输入/滚动和任务呈现退出生产路径。

Pi 1.0.4 会合并快速 delta，并在 observer 积压超过 100 帧时用最新 snapshot 替换批次；因此恢复规范化 text block 是必需调整。结构快照与 SSE 正文使用各自水位，慢快照仍可引入新 Run，不能因 token 持续到达而饿死回答/停止入口。阅读位置由常驻 controller 保存，滚动仍只由 Scroller 控制。

[当前验收记录](../reports/2026-10-07-beui-agent-ui-acceptance.md)区分自动化证据、真实外部模型、物理 IME/键盘与 Tauri。复用现有 history/preview 算法及业务测试，保留权威版本、草稿和原决策身份。
