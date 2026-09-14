# Pi AgentHarness 接入与知识任务 Implementation Plan

> **Implementation record:** 本文件记录本次破坏性切换的实施范围与验收；完成状态以末尾记录和当前测试证据为准。

**Goal:** 基于官方 AgentHarness 建立可恢复、可检查结果的知识任务助手，复用现有知识工具和提案确认。用户已授权破坏性切换，不兼容旧 Agent checkpoint。

**Architecture:** AgentHarness/Session/AgentLane 负责执行、消息树、队列、摘要和恢复；DontsKb 负责 PostgreSQL 适配、宿主所有权、模型连接、任务契约与审批。确定采用 Harness，没有前置选型或“验证官方功能”的任务。

**Tech Stack:** TypeScript、NestJS、PostgreSQL/Drizzle、Pi Agent Core/pi-ai、React/assistant-ui。

**Spec:** [架构设计](../specs/2026-09-14-agent-task-harness-design.md)。

## Global Constraints

- Node >=22.22；使用仓库固定 corepack pnpm。
- 当前发布基线 Pi 0.85.1；允许升级，按发布文档同步固定兼容版本，不使用 main 接口推断已发布行为。
- 每 Run 12 次模型请求、32 次工具调用、300 秒活动时间；重试、摘要、反馈共用预算，恢复不清零。
- PostgreSQL 测试仅使用专用 TEST_DATABASE_URL；增量迁移由执行时 Drizzle 分配，不改既有迁移。
- 模型凭据不出现在 URL、日志或测试产物；普通请求和摘要都走现有安全传输。
- 未确认不写正式正文，未知写入结果不报成功；不改变 Tiptap JSON 权威格式。
- 不编写第二套模型循环、持久反馈队列、摘要算法、运行状态机或流帧 reducer。
- 不擅自提交、部署或清理数据。

## 官方能力到实施项

| 官方契约 | 实施任务 |
| --- | --- |
| Storage commit / queries / Session | 1 |
| AgentHarness.create / main lane / accept / drive | 2 |
| Models / toolContext / invocation / replay | 3 |
| before_run_end / before_run / transform_context | 4、6 |
| lane.watch / reduceLaneSnapshot / usage | 5 |
| resources.skills / 原生 compaction | 6 |
| 官方版本化接口与破坏性切换 | 1、7 |

实施依据为设计中链接的 v0.85.1 官方规范及公共类型；如果升级，按对应发布标签更新接口。以下文件均为当前路径或明确的新文件，不把临时原型列为交付。

## Task 1：PostgreSQL Session 存储适配

**Files:** 新增 `apps/api/src/modules/agent/infrastructure/pi-postgres-storage.ts`、`pi-session-repository.ts`；修改 `apps/api/src/db/schema.ts` 并生成增量迁移；新增 `apps/api/tests/integration/modules/agent/infrastructure/pi-postgres-storage.integration.test.ts`。

**Interfaces:** 实现官方 Storage，直接 import 官方 Entry/Write/CommitResult/查询类型。Repository 将工作区和会话绑定到 Storage，维护 piVersion/storageVersion 与宿主 fencing，不重新定义 Pi 操作状态。

- [ ] 阅读实施时的稳定版 changelog，若版本没变直接使用 0.85.1；若升级，只改相关精确依赖并保留他人锁文件差异。
- [ ] 先写数据库契约测试：一个 commit 的混合写全成或全败、session-wide seq 单调、重复 ID 拒绝、parent 同事务引用、list 游标、跨会话读取拒绝、陈旧 fencing 写入拒绝。
- [ ] 实现 entries/values/list-elements/usage 表及索引；commit 在事务内分配序号与更新 stats。close 关闭实例，不销毁数据。
- [ ] 实现 bounded scanBranch、scanEntries、scanUsage；新 Session 查询不扫描旧 Agent 聚合历史。
- [ ] 实现 Session 创建/打开与版本分派，未知格式明确拒绝写入；保存原始数据供升级转换。

```sh
corepack pnpm --filter @dontskb/api db:generate
DATABASE_URL="${TEST_DATABASE_URL:?需要专用测试库}" corepack pnpm --filter @dontskb/api db:migrate
corepack pnpm test:integration tests/integration/modules/agent/infrastructure/pi-postgres-storage.integration.test.ts
```

**交付:** 真正使用 PostgreSQL 的官方 Session 后端，不包含新产品行为；测试聚焦本后端实现，不复制 Pi 全部状态机用例。

## Task 2：会话宿主和 Harness 生命周期

**Files:** 新增 `application/agent-session-host.ts`、`infrastructure/pi-harness-engine.ts`；修改 `application/agent-engine.ts`、`application/agent-service.ts`、`application/agent-store.ts`、`domain/agent-state.ts`（均位于 agent 模块）；新增 `apps/api/tests/unit/modules/agent/application/agent-session-host.test.ts`。

**Interfaces:** 一个 Conversation 对应一个 Session 与 main lane；应用 Run 记录固定 Pi operationId。宿主负责 acquire/release、acceptRequest、driveOperation、requestStop、readPresentation；引擎暴露应用契约，领域层不依赖 Pi 内部结构。

```ts
// 官方原语调用形状；request 使用官方 OperationRequest，包含固定 operationId。
const { harness, open } = await AgentHarness.create(options, context);
const lane = await harness.lane('main', context);
const admission = await lane.accept(request, context);
const outcome = await lane.drive({ operationId, waitForRetry: false }, context);
// Result 的错误分支必须按官方类型处理；不能把返回对象视为成功。
```

- [ ] 先测受理已持久但 HTTP 断开、重复 clientOperationId、并发 send、过期操作取消不影响新操作。
- [ ] 保留宿主会话独占租约，创建 Harness 后由宿主驱动；open 是恢复清单，不触发隐藏自动执行。
- [ ] 用受理记录解决“应用 Run 已创建/Pi 尚未 accept”与反向映射窗口：固定 ID 查询结果及当前 operation，缺失才继续受理。
- [ ] 普通新任务保留应用待运行请求记录，在 idle 后 accept；不要同时向 Pi inbox 放入同一待运行请求。Pi inbox 只承载明确当前任务 steer/followUp 等输入。
- [ ] requestAbort 用于用户停止；页面关闭只断开 watch；进程卸载调用 close，后继宿主恢复同 operation。已有取消不重新执行。
- [ ] drive 返回 waiting 时只安排宿主唤醒，不重写 Pi retry 状态；初期不启用 deferred provider 模式。

```sh
corepack pnpm --filter @dontskb/api exec vitest run tests/unit/modules/agent/application/agent-session-host.test.ts
```

**交付:** 可持久受理、停止和恢复的 Harness 宿主；不保留旧引擎或双写路径。

## Task 3：安全模型连接与知识工具适配

**Files:** 新增 `infrastructure/pi-models.ts`、`infrastructure/pi-knowledge-tools.ts`；修改 `application/agent-tools.ts`、`application/agent-tool-failure.ts`；复用 `modules/settings/infrastructure/safe-provider-fetch.ts`；新增对应 agent infrastructure 单元测试。

**Interfaces:** 构建官方 Models registry 和 AgentHarnessTool 数组；toolContext 为应用授权上下文，invocationId/operationId 传递给现有幂等边界。禁止工具获得 Session 控制地址。

- [ ] 先测普通请求、摘要和重试都经过安全传输、动态凭据解析、冻结模型配置和取消路径。
- [ ] 将现有知识工具映射为 Harness 工具，保持 safe 错误 code/retryable/detail 与 schema 错误投影；不要依赖 after_tool 捕获未执行的合成失败。
- [ ] 只读声明 replay safe；提案/材料创建初期 never，使用稳定 invocationId 做幂等。原 provider toolCallId 仅用于显示和关联，不能作为全局唯一键。
- [ ] 在实际请求适配与工具执行入口持久化预算预留，包含摘要/重试；预算耗尽阻止新请求，before_request hook 只作配置/观测，不能承担失败即忽略的硬限制。
- [ ] 用实际 Harness + 项目适配验证“提案已落库、Pi 尚未结算”的中断：恢复核对回执，不重复创建，不声称已保存。

```sh
corepack pnpm --filter @dontskb/api exec vitest run tests/unit/modules/agent tests/unit/modules/settings
corepack pnpm --filter @dontskb/api check
```

**交付:** 原有知识能力在 Harness 中工作，普通/摘要模型请求共享正确的权限和预算。

## Task 4：任务契约与 before_run_end 完成闭环

**Files:** 新增 `domain/agent-task.ts`、`application/agent-task-service.ts`、`application/agent-task-completion.ts`、`application/agent-task-tools.ts`、`infrastructure/pi-task-hooks.ts`；修改 schema/生成增量迁移与 `application/agent-proposal-service.ts`；新增对应 unit/integration tests。

**Interfaces:** Task 保存原始请求引用、goalRevision、delivery、criteria、progress、status；候选结果保存满足/未知/未满足与证据。拟新增工具 update_task_progress、submit_task_result 只绑定当前任务，不能改授权或业务 completed。

```ts
harness.hooks.on('before_run_end', async (event, context) => {
  // checkTaskBoundary 是应用函数：按 operationId + tip/candidate revision 幂等检查。
  const decision = await checkTaskBoundary(event.runId, context);
  if (decision.kind === 'repair') return { followUp: decision.feedback };
  return undefined;
});
// operation 完成后的应用投影还必须核对已提交检查记录，不能仅依赖 hook 没抛错。
```

- [ ] 先测旧 goalRevision 不完成、未知条件不当通过、自然结束有缺口、反馈最多两轮、同边界 hook 重入不重复计数。
- [ ] 简单纯回答可以走直接结束检查；有计划或修改的结构化任务必须交候选结果，不增加前置分类模型调用。
- [ ] completed operation 若没有完成检查记录，Task 显示结果未核实；hook 异常不能导致伪成功。运行失败/用户取消走单独映射。
- [ ] applied_change 等待正式回执，proposal 交付仅代表建议稿完成；确认、拒绝、冲突、过期和继续调整映射到设计状态表。
- [ ] 业务回执与任务结果更新在同事务或可重建投影中关联；未知或部分成功列出未完成项，不重复执行确认。

```ts
expect(checkCompletion({ ...facts, delivery: 'applied_change', receipts: [] }).status)
  .toBe('waiting_confirmation');
expect(checkCompletion({ ...facts, goalRevision: 2, checkedRevision: 1 }).status)
  .not.toBe('completed');
```

```sh
corepack pnpm --filter @dontskb/api exec vitest run tests/unit/modules/agent
corepack pnpm test:integration tests/integration/modules/agent/infrastructure/
```

**交付:** 首期核心业务闭环：不再把 Pi 运行终止当成用户目标完成。

## Task 5：公开快照、用户界面与观测

**Files:** 新增 `infrastructure/pi-agent-presentation.ts`；修改 `interfaces/http/agent.controller.ts`、现有 Langfuse 适配；修改 Web `agent-stream.ts`、`agent-types.ts`、`use-agent-conversation.ts`、`agent-panel.tsx`，新增 `agent-task-progress.tsx`；通过生成更新 API client。

**Interfaces:** 官方 lane.watch/reduceLaneSnapshot → 服务端应用 DTO → 现有 SSE/Web。snapshot 返回 Task 与应用运行状态，不直接泄露 Pi 内部 entries/控制值/凭据。

- [ ] 先测 snapshot + 增量无重复、compaction_end 不误当 run_end、run_suspend 不误当完成、重连恢复任务状态。
- [ ] 服务端使用官方 reducer，保留应用 SSE 传输序号；不自己再拼运行语义。历史消息 UI 投影可由 entries 重建。
- [ ] 展示进行中、待确认、已保存、部分结果/受阻；复杂任务清单默认折叠，简单回答不出现空计划卡；保留输入和编辑草稿。
- [ ] 从 usage ledger 映射用量，未知请求用量显式缺失，不与旧事件重复累计；保留审批独立 trace。官方完整 telemetry 尚未实现，不删除现有诊断路径。
- [ ] 生成 OpenAPI，验证 HTTP 和 Web 单元；浏览器验证关闭/重开、确认冲突、恢复和窄屏，使用隔离环境，trace/HAR 关闭。

```sh
corepack pnpm --filter @dontskb/api openapi:generate
corepack pnpm --filter @dontskb/api exec vitest run tests/http
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/agent
corepack pnpm --filter @dontskb/web check
# 使用已经启动的隔离 E2E_BASE_URL 和专用账号。
E2E_BROWSER=chromium corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/agent-review.spec.ts
```

**交付:** 可供用户使用的新会话 Agent，包含公共运行快照与任务进度界面。

## Task 6：可信 Skills、任务材料和原生摘要

**Files:** 新增 `resources/skills/knowledge-answer/SKILL.md`、`content-edit/SKILL.md`、`research-synthesis/SKILL.md`（位于 agent 模块）；新增 `application/agent-task-artifacts.ts` 与相应存储；扩展 pi-task-hooks、pi-models 和工具；补充 unit/integration tests。

- [ ] 通过官方 Skill 类型/resources 加载可信方法；使用 loadSourcedSkills 时提供最小只读资源环境，不开放宿主 bash。load_work_method 仅接受已注册名称，返回来源及版本。
- [ ] 方法给出阅读、整理与验收标准，模型按需选择；活动运行不调用 lane.skill 创建冲突 operation。
- [ ] evidence 绑定真实读取结果，note/draft 保存追加版本；校验设计中的数量/大小限额、归属、分页游标与附件保留。
- [ ] 配置 Pi 原生 compaction；before_compaction 提供保留目标与缺口的规则，transform_context 仅投影当前必要材料。摘要消耗共享预算，失败不增加无限恢复请求。
- [ ] 测试长文摘要后任务目标仍可读回、冻结草稿不被当前文章替换、无关历史不重复进入上下文；备份和会话删除纳入新材料表。

**交付:** 多材料任务具有工作方法、证据和可读回成果，复用官方摘要与资源体系。

## Task 7：破坏性切换与评估

**Files:** 删除旧执行入口的 checkpoint 读取；新增 `apps/api/tests/evals/agent-task-cases.json` 及评估入口；更新 `docs/agent-runtime.md`、`docs/testing-and-environments.md`。

- [x] 所有会话的新请求直接使用 Harness；不读取、不转换、不双写旧 checkpoint。
- [x] 保留旧产品消息、提案与正式回执供 UI/审批读取，但不把它们转换成 Pi operation。
- [x] 新 Session 记录并检查 Pi/storage 版本；不匹配时拒绝写入。
- [ ] 执行设计的 12 场景旧/新模型评估，各 3 次，记录质量、成本、延迟与失败；重点比较任务完成而非工具调用顺序。
- [ ] 业务安全测试全部通过、简单任务调用中位数不增加、复杂任务成功次数提高后，按发布授权逐步启用。未达到门槛保持新功能关闭并按具体失败修复。
- [ ] 若以后增加启用开关，只允许暂停兼容版本的 Harness 会话，不能回退到旧引擎重放。

```sh
corepack pnpm --filter @dontskb/api check
corepack pnpm --filter @dontskb/api build
corepack pnpm test:artifact:built
corepack pnpm test:integration tests/integration/modules/agent/infrastructure/
git diff --check
```

**交付:** 完成单引擎破坏性切换，并以实际任务证据决定后续质量优化；测试命令结果与限制写入本次报告。提交、推送、部署分别按实际授权处理。

## 当前执行状态

Task 1–6 已实现：PostgreSQL typed Storage、AgentHarness/main lane、固定 operationId 受理和恢复、Models 安全传输、知识工具、持久 Task 完成协议、`before_run_end` 验收反馈、`lane.watch` 公共快照、任务进度 UI、版本化 Skills、分层任务材料与原生 compaction 已联通。旧 checkpoint 不转换、不读取、不双写。

Task 7 已提供 `tests/evals/agent-task-cases.json`、确定性契约检查与可选的有界 provider/Harness smoke。smoke 不代替真实多材料、冲突和重启场景。完整真实模型 12 场景各 3 次的质量、token 与时延评估仍要求隔离供应商凭据及场景服务；本次环境没有模型/Tavily 凭据，因此没有生成虚假的模型质量结果。发布启用、提交、推送与部署不在本次执行授权内。
