# BeUI 复用与 Agent 界面重写实施总计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用 BeUI 现成组件承担通用交互和 Agent 界面，接通 Pi 的真实文本流式输出，减少重复实现，并完整保留知识操作、草稿与运行状态契约。

**Architecture:** 分为两个可独立验收的子计划。公共 UI 采用可追溯的 BeUI 源码与薄适配；Agent 先接通 Pi 增量事件、校验阶段和恢复投影，再将现有业务控制与新视图分开，继续使用同一公开 API、session 和运行 hook。

**Tech Stack:** Node >=22.22、pnpm 11.25.0、React 19.2.8、严格 TypeScript、Tailwind 4.3.3、Motion 14.0.0、Floating UI 1.8.0、Phosphor、Vitest 5、Playwright 1.62.1。

**Spec:** [已确认设计](../specs/2026-10-07-beui-reuse-agent-ui-design.md)。2026-10-07 用户随后明确要求“你开干吧”，已授权本会话实施；没有提交、推送或部署授权。

## Global Constraints

- 先读设计与本计划，再执行对应子计划；使用 `corepack pnpm`，保留工作区包导入。
- 沿用 BeUI；不引入 HeroUI、Pro、MCP，不执行 `shadcn init` 或启用 Preflight。
- 配色唯一来源为 `packages/ui/src/tokens.css`；UI 13–14px、回答 14–16px，以 rem 支持 200% 字体；卡片 12px、输入区 16px 圆角。
- 标准控件至少 40px，工具栏 32px，触摸命中至少 44px；普通文字 4.5:1，必要控件边界/焦点 3:1。
- 140–200ms 克制动效；reduced-motion 取消位移和跟随动效；不模拟打字、推理过程或进度百分比。
- 真实流式输出纳入 Agent 子计划 T0：生成文本是待核对内容，只有通过既有最终回答检查后才发布正式回答；Task 完成与提案应用仍按原权威契约判定。
- 普通通知与撤销回执分开；草稿、revision、proposal/digest、decision operation 与服务器回执保持权威。
- 只改本次文件/差异，不覆盖 `.env` 或并行工作，不手改生成 API 类型；无数据库迁移、生产变更、自动提交/推送/合并。

## Review Focus

| 高风险输入/条件 | 预期行为 | 验证归属 |
| --- | --- | --- |
| 中文候选确认与嵌套弹层 Escape | 不误发、不关闭外层，焦点正确返回 | 通用 T1/T3/T4、Agent T4/T7；物理 IME 另验 |
| 异步候选消失、未知模型、同名页面 | ID/路径正确，未知值保留，不确认失效候选 | 通用 T3、Agent T4 |
| 上翻时到达新消息、修正轮替换、断线恢复、live 转正式 | 阅读锚点不跳、文本不重复或跨轮拼接、只一个滚动控制者 | Agent T0/T1/T3/T7 |
| 已应用但任务未完成、执行中断/核验未知 | 仅按相应权威状态显示，不解锁重复决策 | Agent T2/T5/T6/T7 |
| 长文本/长标题、200% 字体、手机键盘/短视口 | 输入与审批操作可达，内容可滚动 | 两份子计划的浏览器验收 |

## 顺序与独立交付

1. [通用组件计划](2026-10-07-beui-common-components.md)：T1 Tooltip → T2 普通 Toast → T3 Combobox → T4 右键菜单。每步包含源码、来源记录、接入与对应测试；不为后续 Agent 添加空壳组件。
2. [Agent 重写计划](2026-10-07-beui-agent-ui.md)：T0 Pi 真实流式输出、最终核对与恢复 → T1 真实会话映射与安全 Markdown → T2 提取业务控制 → T3 消息/滚动/外壳 → T4 输入 → T5 任务/工具/引用 → T6 审批/历史 → T7 整体验收与删除旧界面。T3–T6 有部分中间过渡，不能单独宣称完整重写交付。

两份子计划都先保持原公共入口，按用户可感知行为验收。Agent 在通用 T1–T4 完成后推进，复用 Tooltip、Combobox 与菜单；不并行修改公共组件接口。

## 与架构整改收尾的衔接（2026-10-07）

已读取关联会话的最新收尾进展，并核对当前源码与[整改记录](../../reviews/2026-10-07-architecture-remediation.md)。R01–R13 已完成整体复核并合并到本地 main，合并提交 `970f75a0`；本轮在该提交上的 `codex/beui-agent-ui` 实施。以下是本计划的实现基线，不是本轮重新执行的测试结果。

| 已落地契约 | 本计划的调整 | 归属 |
| --- | --- | --- |
| R02 稳定审批身份及公开 decisionOperationId | 原 hook 决定操作身份；核实沿用原动作，不另造 UUID、不用拒绝绕过 executing | Agent T2/T6 |
| R03/R04 单一任务验收、Task.runId 是最新 Run | 展示服务器 Task 状态；继续精确取 task.runId，缺失时刷新；历史 Run 不抢恢复目标 | Agent T1/T5 |
| R12 snapshot.live 与 sequence 同读快照，SSE 从该游标继续 | T0 扩展现有投影，保留旧快照/事件去重保护，增加刷新后的回答阶段恢复 | Agent T0/T1/T7 |
| R01/R05 独立编辑 session 与幂等创建 intent | 审批前检查完整影响范围的未同步草稿；树菜单仍调用原创建/离开保护，不复制旧槽位/创建逻辑 | 通用 T4、Agent T2/T6 |
| R06/R07 上传登记与 claim | composer 沿用现有附件 API/回执和失败阻塞；公共 BeUI 组件只呈现，不接管存储生命周期 | Agent T4 |
| R08 标签查询与分页 | Combobox 适配只替换交互，保留服务器过滤/分页、权威候选查询与业务禁用条件 | 通用 T3 |
| R13 checkpoint 已退出运行路径 | 不从旧 panel/test fixture 恢复 checkpoint store；仅复用当前 Pi Durable 和 session | Agent T0/T2/T7 |

流式输出仍是新增工作：整改的 live 只覆盖 submission 完成后的两次事件之间，不代表已实现生成中输出。本计划 T0 不增加自动接管 interrupted Run；用户继续仍创建新的应用 Run/requestId。Pi 引擎同 requestId 重入的底层能力单独验证，不改变该产品行为。

## 执行前基线

- [x] 运行 `git status --short` 与相关 `git diff`，记录起始状态。起点只有四份本轮计划/设计文档未跟踪；架构变更已进入 `970f75a0`，没有覆盖并行修改。
- [x] 读取当前 `AGENTS.md`、`docs/components.md`、`docs/testing-and-environments.md`、`docs/agent-runtime.md` 与整改记录；实施前再确认整体复核是否有后续修复。专用集成库包含现有 0022/0023 增量迁移，不能用缺少整改的新 checkout 或旧 schema 作为 Agent 基线。T0 在既有事件内补充文本替换/阶段语义，并扩展公开快照的阶段与分页临时文本投影，不新增数据库结构；运行 `corepack pnpm --filter @dontskb/api openapi:generate`，纳入生成差异。
- [x] 使用 `list_artifacts` 检查已有工作树。若适合本次已批准状态则复用；当前树的并行 Agent 契约是实现依赖，不自动从远端默认分支建立缺少这些变化的 checkout。确需隔离时先明确可重现的起点，依工作树技能操作。
- [x] 执行 `corepack pnpm --filter @dontskb/ui check`、`corepack pnpm --filter @dontskb/web test tests/unit/ui tests/unit/features/agent`，记录真实基线；既有失败与新引起的失败分别报告。
- [x] 先确认下述夹具端口无人使用，再启动自己的 Vite 进程；若被占用选择其他空闲端口并同步 `E2E_BASE_URL`。不停止已有服务。

## 共同验证命令

以下由执行者直接运行；不是要求用户操作。浏览器夹具必须导入真实公共组件/feature，使用内存 API，不连接日常数据库。现有 `apps/web/vite.config.ts` 同时提供 Vitest 配置。

```bash
corepack pnpm --filter @dontskb/web exec vite --host 127.0.0.1 --port 5196 --strictPort
```

在单独工具会话中运行上述自己持有的服务。子计划内 E2E 命令使用：

```bash
E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://127.0.0.1:5196 E2E_BROWSER=all corepack pnpm --filter @dontskb/web exec playwright test <该任务指定的spec>
```

成功标准：指定测试执行且通过，不能把全部 skip 当成通过；Chromium/WebKit 分别报告，缺少引擎时报告具体缺项。trace/HAR 维持关闭。物理中文输入法、触屏实际键盘和 Tauri 实机体验单列证据，不用合成事件替代。

每个任务都先补会失败的行为回归，运行确认失败原因，再接入源码、适配并复跑；不写只镜像实现的测试。任务结束检查相关差异和 `git diff --check`。若用户另行授权提交，才按本任务文件/差异暂存，使用中文 Conventional Commits；不得提交其他架构工作。

## 最终交付条件

- [ ] 两份子计划的验收全部闭合，BeUI 原始源码/依赖摘要和适配差异齐全。
- [ ] 普通组件已使用 BeUI 交互，不仅复制 CSS；Agent 的旧消息/滚动/输入实现退出生产路径。
- [ ] 原业务回归保留，公开 API、Bearer 鉴权、Pi 运行、文档数据与正式确认协议保持正确。
- [ ] 模型执行结束前可见真实增量；补齐、停止、失败、重连与恢复不会把未核对文本当最终回答，不重复拼接或串会话；后端与真实浏览器均有当前证据。
- [ ] `docs/components.md`、来源说明、Agent 文档的界面/状态描述与验收报告同步；并行文档只纳入相关段落。
- [ ] 报告当前执行的检查、浏览器矩阵、人工验收限制、剩余风险；未满足条件不称重写完成。文档计划不包含部署授权。

## 执行交接

推荐在本会话顺序执行：共享组件与 Agent 视图有紧密接口依赖，先稳住公共契约可以减少返工。用户审阅本计划后选择执行方式：执行者在当前会话逐任务推进，或使用每任务独立实现/审阅的子代理方式。实施前读取对应执行技能；实施采用本会话顺序推进；按执行技能进行一次独立最终复核，问题均已修复并回归通过。

## 当前实施记录

通用 T1–T4 与 Agent T0–T6 已接入生产路径，实际检查和未验收项以[通用验收](../reports/2026-10-07-beui-common-components-acceptance.md)、[Agent 验收](../reports/2026-10-07-beui-agent-ui-acceptance.md)为准。原任务清单保留设计要求；未勾选的复合步骤不表示源码尚未接入，也不把未执行的人工项目标为完成。
