# Agent 工具、执行策略与交互统一改造 Implementation Plan


2026-11-15 最新主流程契约修正：用户明确要求从工具与原生Harness暂停恢复解决语义问题。当前唯一执行工具改为 `apply_document_candidate(candidateRef)`：执行前原生ASK暂停，产品确认并完成业务事务后，同一次调用返回正式 `status` 与 `receipt`。旧请求型工具名不再注册，新增审批SYSTEM事实分支撤销；权限和正式写入仍由产品控制。以下旧工具名称保留为原计划记录，当前实现与验收以该执行契约为准。

2026-11-15 最新收尾要求（优先于原验收节奏）：用户明确要求停止扩边界，只收尾 MySQL 图文生成、产品内审批、正式保存及正确告知结果；仅修阻断主流程的已确认缺陷与修复直接引入的安全问题。先排净定向失败、夹具和检查器，稳定后集中必要最终验收，不再重复Web/性能/长TTL或在已知失败构建上反复运行真实模型；其他边界后置并如实报告。未新增提交、推送、合并或部署授权。

2026-11-15 追加范围（优先于下文原阶段约束）：用户要求前后端只保留当前逻辑，统一删除旧协议、旧存储迁移和开发预览／阶段门禁；此前要求保留 v1 工具、旧轮次回退、旧单模型 API、partialText 投影和生产入口关闭的条目均由此替代。只保留当前协议和当前数据读写，已存在数据与已应用迁移原样保留；鉴权、owner、撤销、ACL、实际配置与用户授权继续生效。历史构建、跨版本恢复记录仅为阶段证据，当前实现需要重新验收。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. 用户已于2026-11-15明确授权派遣Terra实施；按依赖分批并行，不提交、推送、合并或部署。

**Goal:** 让模型通过真实工具自行纠错，长任务有充足执行空间，用户通过统一审阅和明确状态完成结果确认。

**Architecture:** 保持Java模块化单体与AgentScope Java；用户已于2026-11-15允许升级官方正式2.0.5，不保留SDK补丁或响应改写层。产品持久化能力目录、版本引用、执行策略、工作集和正式回执；框架执行使用同一策略。前端复用鼠尾草kit，性能优化保持事务围栏、提交后SSE与精确恢复。

**Tech Stack:** Java 25、Spring MVC、Reactor、MyBatis-Plus/PostgreSQL/Flyway、Redis/Redisson、S3、AgentScope Java 2.0.5、E2B；React/严格TypeScript、现有kit、Vitest、Playwright、corepack pnpm。

**Spec:** [正式设计方案](../specs/2026-11-15-agent-tools-execution-interaction-design.md)。执行者同时阅读设计与本计划。

## Global Constraints

- 服务端根目录S：`/Users/donts/Desktop/DontsKb-server`；客户端根目录C：`/Users/donts/Desktop/DontsKb`。下文S/C文件路径是精确的仓库根相对路径，不是新的目录。
- 每个切片开始检查两仓库git status和相关差异。当前服务端存在端口/沙箱/持久化分包重构；核对实际路径与接口，保留所有未提交工作，不回退他人修改。
- 每个行为变更先写失败测试并确认目标失败，再最小实现、绿测、切片回归。因尚未创建的类而编译失败可作为初次红测，后续必须有行为断言；不得仅改断言掩盖现有失败。
- 默认每轮60分钟、128次模型请求、512次工具扣减、1048576累计输出token；单候选16次、目标64次修正；连续3次同错误且无进展停止。部署默认上限240分钟、512次模型、2048次工具、4194304输出token。
- 单次模型默认16384输出token、180秒总期限/90秒模型事件空闲；effort可配置，未设置省略，已有low绑定保留。2.0.4的事件空闲不能冒充TCP字节空闲，另设不随事件重置的绝对期限。任务策略、框架和传输按设计4.4派生。
- 生产 `backendCapabilities.agent=false`、`legacyAgentEnabled=false` 保持，不新增独立引擎或恢复Pi/Nest。
- 只新增增量迁移；编号取实施时最大值之后。数据库测试仅显式专用TEST_DATABASE_URL，优先用仓库隔离runner。
- 不覆盖.env、不打印凭据、不重启Docker Desktop、不删既有容器/卷/附件/测试数据库。认证浏览器禁用trace/HAR。
- 新工具契约仅用于新任务；旧在途任务固定旧版本并精确恢复。引用、工作集和MCP readOnlyHint不能代替服务端授权。
- kit与kb主题是唯一公共外观来源。业务状态不塞进公共Button/Dialog；不顺带重排目录或批量格式化。
- 第二批反馈纳入任务14至17：多模型、简洁情境composer、记忆/技能管理与博客一级导航。现已进入实施；只有本次代码、测试和实际验收满足的子项才可勾选，不将切片等同整项完成。
- 最新修订：模型按请求记录，不整任务锁定。会话显式切换后，尚未派发的后续请求（含排队、继续及ASK后生成）使用最新已确认选择；在途响应、已确认提案与历史调用不改，额度不重置。
- 服务端当前另有官方Responses Builder/hooks改动；实施时核对最新模型扩展点，不恢复已删除的受控HTTP或shadow实现。
- 公共API改动先服务端OpenAPI，再生成C镜像/类型；不手改生成文件。每切片只格式化本次触碰文件。
- 本计划没有git commit步骤；交付前也不自动暂存、提交、推送、合并或部署。

## Review Focus

1. 旧ASK断点跨部署恢复：不得批准最新候选替代原版本；任务2/3/4覆盖旧契约、摘要和额度。
2. 任务中途失租/撤销且缓冲未刷：不得产生新sequence或旧目标片段；任务7/8覆盖提交边界和崩溃。
3. 用户拒绝后指代“刚才那篇”：必须找到实际对象、保留拒绝、重读最新revision；任务5/11覆盖。
4. 多个只读工具并发冻结同一材料：不能混版本、超材料/调用上限或串owner；任务9覆盖。
5. 检查点/历史结果已过期：不能复用失效对象或静默查询新内容冒充原返回；任务6/10覆盖。

## 工作切片与依赖

实施证据逐批记录在[首批报告](../reports/2026-11-15-agent-tools-first-slices.md)、[第二批报告](../reports/2026-11-15-agent-tools-second-slices.md)、[第三批报告](../reports/2026-11-15-agent-tools-third-slices.md)和[第四批报告](../reports/2026-11-15-agent-tools-fourth-slices.md)。任务1–9及11–17的生产接线、确定性测试和所列隔离切片已落地；旧补丁构建的三次真实 MySQL 图文任务曾通过；该构建已退役，不能作为当前官方2.0.5或当前清理构建的成功证据。任务10的续期、物理归档复用和受控失败恢复已经实现，正在完成最终完整回归。下列原始复合步骤保留具体测试名和预定命令；实际类名或执行组合变化时，以报告中的真实命令、断言和边界为准，不把未执行的原命令勾为已运行。

- [x] 任务1–3：能力目录、结构化参数、精确引用和候选收口，实际审批写入与回执验证。
- [x] 任务4–6：统一执行策略、工作集与大结果读取，正式 SDK 请求及专用 PG/S3验证。
- [x] 任务7–9：围栏、微批、队列与取消；已执行同构性能对照，单次测量不外推 p95。
- [x] 任务11–13：材料/步骤异步状态、单一审阅容器、加载外壳、焦点和恢复；真实浏览器证据见报告。
- [x] 任务14–15：多配置目录、请求边界切换、ASK后与中断后换模型、情境输入区；提供方合成，不称两个外部模型均已验证。
- [x] 任务16–17：记忆/技能管理、统一导航与博客一级入口；实际博客草稿/发布恢复另有独立冻结构建证据。
- [x] 官方2.0.5升级阶段：同一72bacaa2…构建完整experience与专用PG验收通过，具体跳过项和边界见升级报告。
- [x] 最新收敛主流程切片：执行工具 `apply_document_candidate`、原生ASK/同调用回执、正文精确诊断；当前定向73项、客户端65项通过。同一7d3aab…制品真实主流程1轮133.071秒通过，证据b3adf2e3daa4，见[当前收尾报告](../reports/2026-11-15-agent-current-only-cleanup.md)。
- [ ] 原完整综合验收未整体声明完成：新执行契约版本的三轮真实模型、全部跨端/外部服务等按用户最新要求后置，不继续扩展本轮；完整experience的c227构建证据与当前制品区分。

最终阶段出现并行源码变更：用户在另一会话明确要求删除 SDK 补丁模块并只用官方依赖，该清理不由本计划回退。此前真实模型成功和完整质量结果仍只属于各自冻结 JAR。纯官方依赖下再跑一次原始 MySQL 任务已实际失败于模型执行阶段（cfe13417dc5a），当前真实图文验收仍未通过，详见第四报告；不能恢复补丁或伪造成功。当前前端已完成1630项全量测试、类型检查、构建与实际技能恢复；旧冻结 JAR 的剩余浏览器复验只验证相应界面，不作为当前服务端验收。

用户随后明确允许升级官方2.0.5继续修复和验收，最新状态见[2.0.5升级与最终验收](../reports/2026-11-15-agent-tools-official-205.md)。当前不可信用量统一保留预留，SDK新记忆读取入口已有owner隔离适配；旧2.0.4的阻塞不作为当前结论，最终仍以新构建证据为准。

| 任务 | 可独立验收的交付 | 依赖 |
| --- | --- | --- |
| 1 | 能力目录、分段提示和结构化输入 | 当前代码 |
| 2 | 精确版本引用与prepare内联核对 | 1 |
| 3 | 停止/放弃收口及未完成解释 | 2 |
| 4 | 宽松策略、模型选项与所有执行期限统一 | 1；与2/3完成后联合验收 |
| 5 | 会话工作集及正确上下文注入 | 3 |
| 6 | 大型只读结果的精确引用与折叠 | 2、5 |
| 7 | 性能基线与轻量围栏存储 | 当前代码；微批前 |
| 8 | 流式微批、按消息分段及恢复 | 3、7 |
| 9 | 控制隔离、虚拟线程准入、唤醒与有界只读并发 | 4、7 |
| 10 | 沙箱TTL与物理检查点复用 | 4、9 |
| 11 | 材料/步骤/连接的统一异步状态 | 3；不等待全部性能任务 |
| 12 | 紧凑审批卡、单一审阅面板与完成卡 | 2、3、11 |
| 13 | 外壳加载、对话阅读、焦点和动效 | 11、12 |
| 14 | 多模型目录、会话切换、按请求绑定及设置页 | 4、11 |
| 15 | 情境composer与当前会话模型选择 | 13、14 |
| 16 | 记忆和可复用技能的统一设置交互 | 11 |
| 17 | Agent首位与博客一级模块、旧入口兼容 | 13；可独立于模型工作验收 |
| 18 | 联合回归、性能复测和三次真实模型任务 | 全部 |

## 执行约定与公共接口

服务端快速测试命令模板Q，工作目录S（每任务的TESTS替换为明确列出的类名，不把变量当作已有环境）：

```sh
./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dtest='TESTS' -Dsurefire.failIfNoSpecifiedTests=false test
```

Spotless跳过只用于隔离既有无关格式差异；执行前检查原因并记录。任务末对触碰Java路径用 `-DspotlessFiles` 正则运行Spotless apply/check，不格式化其他模块。

新签名均为计划中的接口，不代表当前已经存在：

- `ExecutionLimits(activeMillis, modelRequests, toolCalls, outputTokens, candidateRepairs, goalRepairs)`：domain/task/model不可变值，时间/token用long。
- `ModelExecutionOptions(maxOutputTokens, requestTimeoutSeconds, idleTimeoutSeconds, reasoningEffort)`：模型修订绑定的有效选项，effort可空。
- `ExecutionPolicySnapshot(version, budgetEpoch, limits, modelOptions)`：application/task/dto，持久化的有效策略。
- `ModelRequestBinding(requestId, selectionRevision, configurationVersionId, modelOptions)`：每次请求不可变的实际配置及凭据引用；ExecutionPolicySnapshot.modelOptions是初始历史值，切换后实际派发选项读取本次binding，总额度仍沿同一轮次。
- `AgentExecutionOutcome(answer, goalSatisfied, blocker)`：application/task/dto；goalSatisfied=false不写成功结果。
- `ConversationContextSnapshot(history, workingSet, omitted)`：application/conversation/dto；本任务冻结的数据，不是权限。
- `StreamDeltaBatch(batchId, runId, ordinal, goalRevision, fencing, parts)`：application/task/dto；parts按接收顺序保留kind/text和消息边界，持久化摘要与batchId支持精确重放。

### Task 1：按能力装配工具与降低参数噪音

**Files:** S在 `agent/src/main/java/com/donts/backend/agent/` 下新增 `application/task/TaskCapabilities.java`、`application/task/dto/CapabilitySnapshot.java`、`TaskAdmissionContext.java`、`infrastructure/engine/TaskToolCatalog.java`；修改application/task/AgentService、AgentScopeEngine、HarnessFactory、engine/contentedit/CandidateTools、engine/mcp/McpTools/McpActionTools、engine/sandbox/CodeArtifactTools/SandboxExecution及 `agent/src/main/resources/agent-prompts/`。测试目录 `agent/src/test/java/com/donts/backend/agent/` 下增加CapabilityCatalogTest、StructuredToolInputTest、PromptContextTest。后续任务的S agent Java/测试短路径同样相对这两个包根目录。

**Interfaces:** `TaskAdmissionContext(taskId, goalRevision, kind, executionInputs, frozenMcpScopes)`；`TaskCapabilities.freeze(ownerId, TaskAdmissionContext): CapabilitySnapshot`，在受理事务中使用已冻结权限；`TaskToolCatalog.expected(CapabilitySnapshot): Set<String>`。快照声明工具名、ASK角色、可用作品kind及技能/MCP冻结范围，写入任务元数据。领取/恢复只读取已受理快照，不能到执行时扩大工具范围。

- [ ] 红测 `omitsUnavailableToolsAndChecksRequiredRoles`：`assertThat(names).doesNotContain("execute", "write_file")`；沙箱提示词不存在；构造不启动沙箱；无MCP范围时没有对应工具；缺必需工具和多余未授权工具均失败。
- [ ] 红测：manifest/args接受对象而非JSON字符串；operations有type与高频字段；空材料不注入USER消息；提示词之间有两个换行且角色只声明一次。
- [ ] 用Q运行 `CapabilityCatalogTest,StructuredToolInputTest,PromptContextTest,UnifiedHarnessTest,Harness204Test`，记录红因。
- [ ] 最小实现目录计算、对象schema与分段提示；现有工具调用的撤销/ACL复验不动，不能只放松大白名单断言。协议v1适配保留给旧任务。
- [ ] 本切片可先交付目录/提示改善；v2对象schema先在显式测试装配验证，任务2引用闭环完成后才对新任务启用v2，不能把部分v2目录暴露给真实任务。
- [ ] 同命令绿测，加 `McpSecurityTest,CodeSkillHarnessTest,SandboxEngineAdmissionTest`。新增迁移只用于冻结元数据；同步服务端专题与本任务红绿证据。

### Task 2：版本引用、首次/修正分离与prepare核对

**Files:** S新增 `application/content/ModelReferences.java`、`dto/ModelReference.java`、`dto/CandidateVerification.java`、`port/ModelReferenceStore.java`、`infrastructure/persistence/content/MybatisModelReferenceStore.java`/`ModelReferenceMapper.java`；修改DocumentCandidates、DocumentArtifacts、ArtifactReferences、CandidateTools/ArtifactTools、DocumentTool/ArtifactTool及存储端口。新增 `ModelReferenceTest.java`、`PrepareVerificationTest.java`；扩展 `DocumentCandidatePersistenceTest.java`。

**Interfaces:** `ModelReferences.issue(lease, kind, objectId, version, digest): ModelReference`；`resolve(lease, ref, kind): ModelReference`。`CandidateVerification`输出changedBlocks、nodeCounts、before/after摘要、warnings和complete/omitted范围。

- [ ] 红测 `firstPrepareRejectsInventedIdentity`：`assertThat(issue.code()).isEqualTo("unexpected_field")`，首次创建拒绝candidateId/expectedVersion；真实ref可跨run恢复；篡改、旧目标、跨owner及过旧版本不能提交；同call同输入重放、异输入冲突。
- [ ] 红测：prepare摘要完整时直接request成功，省略内容明确标注；Mermaid返回正常codeBlock/language语义并附真实图片，draw.io页不能丢失。
- [ ] Q运行 `ModelReferenceTest,PrepareVerificationTest,ArtifactVisionTest,CandidateApprovalBoundaryTest` 确认失败。
- [ ] 增量迁移保存精确引用与契约版本；实现v2 prepare/revise/inspect/request签名及临时artifactRef编译。旧ASK仍绑定原ID/version/digest，不自动取最新版；模型只是少抄参数，不减少服务端校验。
- [ ] 同Q绿测；将引用/CAS/并发/旧ASK断点断言加入隔离JDBC的DocumentCandidatePersistenceTest与AgentPersistenceAcceptanceIT。由runner显式TEST_DATABASE_URL执行，不手填日常连接。

### Task 3：候选停止与放弃的权威收口

**Files:** S修改AgentEngine、AgentScopeEngine、AgentWorker、TaskLifecycle、DocumentCandidates、DocumentArtifacts和TaskView；新增 `application/content/dto/CandidateSettlement.java`、`application/task/dto/AgentExecutionOutcome.java`；模型工具增加文档/作品discard。新增 `CandidateSettlementTest.java`，扩展CandidateEngineTest与AgentPersistenceAcceptanceIT。

**Interfaces:** `DocumentCandidates.settlement(lease): CandidateSettlement`，作品对应同语义；`AgentEngine.execute(...): AgentExecutionOutcome`。收口状态为clear/needs_approval/needs_correction/incomplete，模型循环外判定，不靠异常null丢掉解释。

- [ ] 红测 `stoppedCandidateKeepsIncompleteExplanation`：`assertThat(outcome.goalSatisfied()).isFalse()`；STOPPED与ABANDONED保留解释且非completed；仅参数错误无候选不挂死；READY漏request只补一次；模型自行放弃不能伪造成功。
- [ ] 红测：pending提案不可discard；未知上传和executing/unknown业务写入不可discard；旧ASK恢复仍只写一次并返回原回执。
- [ ] Q运行 `CandidateSettlementTest,CandidateEngineTest,CandidateApprovalBoundaryTest,ArtifactHarnessTest` 确认红因。
- [ ] 最小实现ABANDONED及显式discard，finish支持有解释的未达成结果；保持partial_text回退与已决回执。不要全局将STOPPED视为completed。
- [ ] 同Q绿测，隔离runner加入拒绝后收口与无效候选不阻断后续任务；更新OpenAPI后生成C类型，再由任务11使用新outcome。

### Task 4：统一宽松执行策略、推理与所有期限

**Files:** S新增 `domain/task/model/ExecutionLimits.java`、`application/model/dto/ModelExecutionOptions.java`、`application/task/ExecutionPolicies.java`、`application/task/dto/ExecutionPolicySnapshot.java`、`application/task/policy/port/ExecutionPolicyStore.java`、`infrastructure/persistence/task/MybatisExecutionPolicyStore.java`/`ExecutionPolicyMapper.java`、`interfaces/http/task/ExecutionSettingsController.java`；修改BudgetReservations、AgentMapper、TaskLifecycle、ExecutionLease、HarnessFactory、AgentScopeEngine、AgentEngineConfiguration、AgentModelFactory、StatelessResponsesModel及当前官方模型hooks/模型配置DTO与Mapper；新增 `backend-app/src/test/java/com/donts/backend/integration/AgentExecutionPolicyAcceptanceIT.java` 并加入 `backend-app/pom.xml` 的agent-integration显式includes。C新增 `apps/web/src/features/personal-agent/settings/execution-settings.tsx`，修改 `apps/web/src/features/personal-agent/settings/agent-settings-page.tsx` 和personal-agent-api；个人模型编辑UI/API留给任务14。后续C feature短路径相对 `apps/web/src/`，test短路径相对 `apps/web/tests/`。

**Interfaces:** `ExecutionPolicies.forNewEpoch(ownerId, taskId, budgetEpoch, modelBinding): ExecutionPolicySnapshot`，在受理/继续的原事务中冻结轮次总限制及初始选项；GET/PUT execution-settings采用operationId/baseRevision幂等CAS，返回requested/effective/deploymentBounds。本切片只冻结模型选项默认值和初始历史记录，未配置effort省略；任务14引入每请求ModelRequestBinding后，预留与传输读取该次选项，不再从原任务绑定禁止切换。新个人选项写API/UI由任务14的profile契约提供，不扩展旧model-settings。

- [ ] 红测 `ExecutionPolicyTest.defaultsAreGenerousAndBounded`：`assertThat(limits.activeMillis()).isEqualTo(3600000L)`；默认128/512/1048576、修正16/64，部署上限14400000ms/512/2048/4194304；边界、部署下调、并发计量和跨epoch累计正确。
- [ ] 红测 `ExecutionPolicyHarnessTest`：默认maxIters=剩余128+2，engine不在300/600秒截断；Harness/SDK统一180秒且取剩余期限，idle≤total；旧任务不自动获新额度。
- [ ] 红测配置单次期限为300秒时，工厂、Harness及官方SDK不能仍被180秒硬限制；沿当前官方公开Builder/hooks的请求选项派生，不恢复已删除HTTP适配或修改共享客户端全局状态。并行工具的重叠时间只计一次。
- [ ] 红测 `ModelExecutionOptionsTest`：旧low绑定保留，新null不传，unsupported拒绝；输出预留按有效maxOutput，可信usage结算，未知保守保留；逻辑ASK恢复不重复扣减，实际尝试仍记录。
- [ ] Q运行上述三类与 `PersonalModelFactoryTest,TaskPolicyTest,FrameworkResumeTest` 确认失败，再用可控时钟与本地官方SDK传输最小实现。不得靠等60分钟测试期限。
- [ ] 增量迁移替换agent_budget_limit的实现为读取冻结策略，保留旧轮次兼容；同步所有framework/transport常量，不仅改SQL。
- [ ] 绿测及 `AgentExecutionPolicyAcceptanceIT` 隔离JDBC并发；公开契约生成后实现Agent设置的高级执行额度区域，跑对应Web测试、check。个人模型高级选项留给任务14；UI不在主composer展示额度。

### Task 5：工作集与正确消息注入

真实两轮、拒绝、修订重读、多对象澄清、回收站不可读取及跨 owner 拒绝均通过；本产品没有独立的对象级权限撤销，使用现有回收站和归属边界验收。provider 为合成，不代表真实模型必然澄清。下列指定 Q 命令未原样执行，等价定向和完整回归证据见本地 `task-5-report.md`。

**Files:** S新增 `application/conversation/ConversationWorkingSet.java`、`dto/ConversationContextSnapshot.java`、`dto/WorkingSetEntry.java`；修改HistoryWindow、ConversationExchange、TaskLifecycle历史查询/冻结、ExecutionLease、AgentScopeEngine.initialInput、当前PersonalMemoryContext/hook和context提示词。新增 `ConversationWorkingSetTest.java`、`ContextInjectionTest.java`，扩展HistoryWindowTest。

**Interfaces:** `ConversationWorkingSet.freeze(owner, conversationId): ConversationContextSnapshot`。最多12轮/24000字符；工作集最多16对象/8KiB；完整对象不截断，返回omitted计数与原因。

- [x] 红测 `followupResolvesActualDocumentAndReReadsRevision`：`assertThat(workingSet.documentId()).isEqualTo(firstRead.documentId())`；上一轮读文章后“精简刚才那篇”、拒绝后“别删第三段”、多对象需澄清、旧revision要求重读；已回收/外owner对象不能恢复为可用权限；当前无独立对象级权限撤销。
- [x] 红测：blocked/cancelled/拒绝的真实解释和状态可进入近期上下文；无记录原因不补造；checkpoint恢复不重复注入历史，省略明确告知模型。
- [ ] Q运行 `ConversationWorkingSetTest,ContextInjectionTest,HistoryWindowTest,PersonalMemoryTest`；确认现状缺少对象/空材料/顺序的失败。
- [x] 原子冻结可信对象事实，私密记忆作为数据放在静态规则后且按当前目标锚点注入；不新增高优先级动态SYSTEM。编辑仍从当前文档重读，旧ref不跨任务审批。
- [ ] 同命令绿测；扩展既有 `test_agent.py --scenario history` 隔离场景，串联两轮真实HTTP任务与一次拒绝，验证工作集恢复、owner隔离及上下文窗口；任务18再纳入experience总场景。

### Task 6：大型只读结果的有界折叠

当前实现和真实 PG/S3/本地 SDK 组合证据见第四批报告与本地 `task-6-report.md`。三项独立评审 Important 已修复；515项 agent、171项 backend-app、77项专用 PG 的检查点通过，随后整体 HTTP 的取消失败属于任务9，不能将整条验收勾绿。指定 Q 测试类名与实际拆分不同，其命令项不伪称原样执行。

**Files:** S新增 `application/material/ExecutionResults.java`、`port/ExecutionResultStore.java`、`infrastructure/engine/context/ToolResultProjection.java`、`ResultReadTool.java`、持久化结果映射；修改模型装饰链与工具目录。新增 `ToolResultProjectionTest.java`、`ExecutionResultReadTest.java`。

**Interfaces:** `ExecutionResults.store(lease, callId, content): resultRef`；`read(lease, ref, offset, limitBytes): ResultPage`。读工具最多16KiB一页；较早>8KiB结果折叠到≤1KiB，最近4次完整结果优先，内联目标128KiB。

- [ ] 红测 `evictedResultReadsExactOriginalBytes`：`assertThat(restoredBytes).isEqualTo(originalBytes)`；折叠后call/output成对，角色不变，指针可精确读回；UTF-8页边界、重复读、过期、跨owner/目标拒绝；不能读取变更后的文件冒充旧结果。
- [ ] 红测：审批、当前基准、未知写入、最近有效图片不折叠；未持久化结果不折叠；保护内容超界返回scope_required，绝不盲删。
- [ ] Q运行 `ToolResultProjectionTest,ExecutionResultReadTest,ModelBoundaryTest,Harness204Test` 确认失败。
- [ ] 基于2.0.4正式API实现请求投影，原始结果按大小落PG/S3；保持框架默认compaction/eviction关闭，不另起循环，不以内联展示截断字段为权威源。
- [ ] 同命令绿测，再用正式SDK本地Responses服务校验重放JSON和恢复后读取指针。记录实际输入字节/token，不宣称固定缓存收益。

### Task 7：隔离性能基线与轻量围栏SQL

**Files:** S新增 `scripts/agent_performance_acceptance.py`、`scripts/tests/test_agent_performance.py`、`infrastructure/persistence/task/StreamFenceRow.java`、`agent/src/test/java/com/donts/backend/agent/StreamPersistenceTest.java`；修改MybatisTaskStore、TaskLifecycle、TaskExecutionStore和AgentMapper；扩展AgentPersistenceAcceptanceIT。性能场景接入test_agent.py。

**Interfaces:** 现有delta/thinking入口先接轻量围栏查询；`StreamFenceRow`只返回已通过SQL围栏的事件标识和thinking字节信息，owner/状态/goal/fence/lease在同一锁定查询验证。保留固定锁顺序和会话sequence分配。appendDeltas与批次DTO随任务8的首个实际调用者落地，不在本步引入未使用接口。

- [x] 先为performance runner写Python红测：拒绝非专用DB、只生成指定受控负载、只清理本次资源。运行 `python3 -m unittest scripts.tests.test_agent_performance` 确认失败，实现runner并同命令绿；接入performance新参数。
- [x] 保存修改SQL之前的基线JAR与同构基线：两并发任务，每任务2000个16字节片段、每5ms输入一个；记录SQL/重投影次数、事务/锁等待、WAL、首个已提交片段与取消延迟，不能用日常库。
- [x] 红测 `StreamPersistenceTest.appendDoesNotLoadTaskView`：`assertThat(taskViewQueryCount).isZero()`；delta/thinking不调用TaskView重投影；旧goal/fence和撤销拒绝；sequence与片段同事务回滚；正式写入仍受事务围栏。
- [x] Q运行该测试及TaskPolicyTest确认红因；最小拆轻量查询，不把锁完全改成无保护SELECT。
- [x] 同Q绿测与真实JDBC竞态验证；增加 `test_agent.py --scenario performance`（新入口，任务18再运行）保存JSON与原始指标，不预设10倍提升。

验收证据见[首批报告](../reports/2026-11-15-agent-tools-first-slices.md)及本地`task-7-report.md`；同构实验未观察到WAL改善，不代表任务8微批或最新全部并行代码的性能。任务18仍须按最终代码复测。

### Task 8：微批、按消息追加与流式恢复

冻结405413…构建已通过专用真实 Java/PG/SSE/浏览器验证：11消息总计70021字节、固定分页与 SSE 去重、旧目标迟到拒绝、在途 JVM 中断恢复、浅深色桌面及390px。提供方为合成。另按同一源码/JAR跑逐片与生产微批同构单次性能对照，保留 SQL/WAL/首提交与负载后取消原始指标；不是 p95。详见第四批报告，最终统一代码仍需回归。

**Files:** S新增 `infrastructure/engine/stream/StreamDeltaBuffer.java`、`application/task/dto/StreamDeltaBatch.java`/`DeltaPart.java`及分段消息持久化映射/迁移；沿用任务7的轻量围栏，新增`TaskExecutionStore.appendDeltas(lease, StreamDeltaBatch)`原子批次入口，修改AgentScopeEngine.consume、AgentWorker、MybatisTaskStore及TaskView兼容投影。新增 `StreamDeltaBufferTest.java`、`StreamMessageRecoveryTest.java`。

**Interfaces:** `StreamDeltaBuffer.append(kind, text)`、`flush(boundary)`、`terminate(outcome)`；每run独立，100ms或4KiB触发，最多一批提交中、一批收集中；大输入按UTF-8边界拆分并背压。独立虚拟线程提交，不把定时flush排入被append阻塞的同一共享池。输出仅调用本任务新增的原子appendDeltas，复用任务7已验证的锁顺序和归属校验。

- [ ] 红测 `flushPreservesOrderAndTerminalTail`：`assertThat(committedText).isEqualTo(allAcceptedText)`；1万个小片段按原顺序合并，文本/思考切换和控制事件前刷出，正常完成最后一批不丢；队列有界且慢存储背压。
- [ ] 红测：取消/失租/新goal后缓冲不能落库；崩溃只损失未提交未展示的有界片段；提交响应丢失后同batchId重放不新增sequence，异内容拒绝；两个run不混合。
- [ ] 红测：多个过程消息总长>64KiB仍可继续；单消息64KiB上限、最终回答约束保留；claim/resume不能通过清空partial_text删除旧消息段，旧字段兼容迁移与读取不丢历史。
- [ ] Q运行 `StreamDeltaBufferTest,StreamMessageRecoveryTest,TaskPolicyTest`，先确认红；再最小实现分段存储、当前消息投影及afterCommit通知。不得先发SSE后补库。
- [ ] 同Q绿测；隔离验收包含真正断开SSE、JVM中断及旧目标迟到片段，复测任务7同构负载并报告批次数及WAL变化。

### Task 9：调度控制隔离、即时唤醒与有限并发

**Files:** S新增 `infrastructure/execution/task/AgentLeaseKeeper.java`、`TaskQueueSignal.java`、`engine/BoundedAgentIo.java`；修改AgentWorker、AgentEngineConfiguration、TaskExecutionMiddleware、任务enqueue/confirm/resume提交点和KnowledgeTools/TavilyTools。新增 `AgentSchedulingTest.java`、`ReadToolConcurrencyTest.java`。

**Interfaces:** `AgentLeaseKeeper.start(lease): AutoCloseable`，提供1秒检查、8秒续租，30秒TTL不变；`TaskQueueSignal.afterCommitWake()`；I/O准入返回可关闭permit，工具8/模型4/队列64，活跃任务仍2。

- [ ] 红测 `blockedToolsDoNotStarveLeaseControl`：可控时钟8秒时 `assertThat(renewals).isEqualTo(1)`；阻塞所有工具时控制通道仍检测取消并续租；队列满拒绝、排队取消不派发，所有permit在失败/取消后释放；事务不跨线程。
- [ ] 红测：回滚不唤醒，enqueue/confirm/resume提交即唤醒，丢信号1秒轮询仍领取；同任务不会双领。SSE每个delta不触发Worker唤醒。
- [ ] 红测：仅已验证的search_knowledge/tavily_search可并发；read_document 因连续前缀读证据的真实 SDK+PG 逆序反例保持串行；同材料冻结不混revision，材料/预算总量不超；MCP和文件/写工具不自动放开。
- [ ] Q运行 `AgentSchedulingTest,ReadToolConcurrencyTest,McpSecurityTest` 确认失败；实现独立控制调度和虚拟线程准入，不能只替换为无界线程池。
- [ ] 同Q绿测及真实锁等待/两任务压力；记录取消/首字p95、队列和连接池占用。2秒取消观察目标在可中断依赖下验收，不把未知命令当已取消。

### Task 10：沙箱时限与检查点物理复用

**Files:** S修改 `infrastructure/sandbox/e2b/E2bControlClient.java`、E2bCreatePolicy/E2bRuntime/E2bExecutionSession、FencedSandbox、application/sandbox/SandboxRuns与WorkspaceCheckpoints；新增 `WorkspaceFingerprint.java`、`SandboxLeaseRenewalTest.java`、`CheckpointReuseTest.java`，扩展SandboxCommandReplayTest。

**Interfaces:** `E2bControlClient.renew(sandboxId, timeoutSeconds)`后GET核实endAt；`WorkspaceFingerprint.read(session)`返回稳定规范化路径/内容摘要。逻辑before/after记录可共享同一归档引用，不能合并命令事实。

- [ ] 红测 `renewalLossVerifiesSameSandbox`：`assertThat(createdSandboxCount).isEqualTo(1)`；任务>600秒不因硬编码实例TTL失败；剩余不足120秒且任务需要时续10分钟，受任务/部署/提供方上限约束；丢响应必须核实原实例，不能创建第二个。
- [ ] 红测：write后内容指纹一致时execute before复用原归档，after仍核验；后台改变、扫描不稳定、跨实例/goal、未知命令或归档过期均不复用。
- [ ] Q运行 `SandboxLeaseRenewalTest,CheckpointReuseTest,SandboxCommandReplayTest,WorkspaceCheckpointTest` 确认红因。
- [ ] 依据正式控制面API实现受控续期，2.0.4客户端没有高层同名方法时沿现有控制适配，不猜测方法；刷新DB事实必须重新fence。
- [ ] 同Q绿测与隔离PG/S3恢复；真实E2B后再记录续期/归档次数与字节。远端服务缺失不能只靠合成测试勾选真实生命周期验收。

### Task 11：统一材料、步骤与会话异步状态

**Files:** C新增 `features/personal-agent/runtime/async-state.ts`、`messages/agent-load-state.tsx`；修改material-viewer、task-progress、task-message、task-row、runtime/task-stream及personal-agent-api。新增 `messages/material-viewer.test.tsx`、扩展task-progress.test与task-stream.test。

**Interfaces:** `AsyncContentState<T>`区分loading/ready/empty/initial_error/loading_more/more_error；失败保存作用域与retry，不用text是否为空推导状态。读取支持AbortSignal和请求身份比对。

- [ ] 红测 `initialErrorReplacesLoadingAndHasOneClose`：`expect(screen.queryByText("正在读取…")).not.toBeInTheDocument()`；初次失败不再显示加载占位；空内容是empty；追加失败保留旧正文；切换/关闭后迟到请求不覆盖；唯一关闭按钮及焦点返回。
- [ ] 红测：已有步骤加局部失败不显示空态；只用kit重试按钮；全局连接错误不在每个工具重复；后端未达成解释保留且不显示已完成。
- [ ] 在C运行 `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/messages/material-viewer.test.tsx tests/unit/features/personal-agent/messages/task-progress.test.tsx tests/unit/features/personal-agent/task-stream.test.ts`，确认红后实现。
- [ ] 同命令绿测和Web check；受影响契约若变化先生成类型。把错误/重试文案和作用域同步Agent专题，不将错误状态放进公共Button。

### Task 12：单一审阅面板与结果卡

**Files:** C新增 `features/personal-agent/approval/review-panel.tsx`；修改proposals/proposal-card、proposal-controller、artifact-reports、proposal-diff-view、approval协调器及shell面板装配；新增review-panel.test，扩展proposal-card.test和artifact-reports.test。

**Interfaces:** `ReviewPanel({proposal, api, onAdjust, onClose})`复用已冻结提案与现有operationId确认控制器。对话卡只提供“查看并确认”，审阅内才有创建/保存、调整和拒绝。

- [ ] 红测 `createReviewHasOnePreviewAndNoTechnicalReport`：`expect(screen.queryByText(/源码 SHA/)).not.toBeInTheDocument()`；新建无空白diff；修改在同一主区域切换预览/差异；仅一份图且draw.io全部页可查；无SHA/渲染器/机械成功文案。
- [ ] 红测：冲突禁用保存；丢确认响应重开面板仍核实同operationId；完成卡只显示已保存和打开文章；旧提案不重写历史。
- [ ] C运行 `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/approval/review-panel.test.tsx tests/unit/features/personal-agent/proposals/proposal-card.test.tsx tests/unit/features/personal-agent/proposals/artifact-reports.test.tsx`，确认红后实现单一桌面/移动审阅容器。
- [ ] 同命令绿测、Web check；在隔离experience浏览器场景验审批拒绝/过期/冲突/未知/恢复，不靠fixture回执冒充实际业务成功。

### Task 13：外壳过渡、阅读稳定与焦点

当前切片：稳定Shell内懒加载、真实骨架动效及reduced-motion、鼠标与键盘焦点区别已完成红绿；专用Java/PG/Redis/Bearer浏览器两场景通过，证据与其冻结构建边界见[第三批报告](../reports/2026-11-15-agent-tools-third-slices.md)。整项仍待与新审阅、会话流联合验收，下列复合项不提前勾选。

**Files:** C修改app/app.tsx、features/shell/shared-shell.tsx、personal-agent/conversation、messages/task-progress/task-row、composer；新增 `conversation/agent-route-loading.tsx`、`tests/e2e/agent-experience.spec.ts`，扩展conversation-attention和location测试。

**Interfaces:** 稳定Shell负责模块fallback，按conversationId隔离加载与草稿；业务状态由runtime提供，组件不伪造事件或进度。

- [ ] 红测 `routeLoadingKeepsShellAndConversationIdentity`：`await expect(page.getByRole("navigation", {name:"主导航"})).toBeVisible()`；冷启动/模块延迟保持导航和主区骨架；会话切换不串旧内容、草稿与审批；读取旧步骤时新增事件不卸载或强制收起。
- [ ] 红测：鼠标点击无绿色整框，Tab/程序定位仍有可达反馈；composer固定且仅一处停止；待确认无思考动效；关闭审阅回原入口。
- [ ] C先跑相关Vitest并在隔离runner增加受控慢网浏览器断言，确认真实失败再实现。主题/控件/motion仅用kit和kb token，尊重reduced-motion。
- [ ] 绿测并保存桌面/窄屏浅深色、加载、错误恢复及焦点截图。物理输入法/真机/原生壳不因浏览器通过而勾选。

### Task 14：多模型目录、请求边界切换与设置

**Files:** S在`application/model/`新增`ModelProfiles.java`、`TaskModelSelections.java`、`dto/ModelRequestBinding.java`、`ModelSelectionCommand.java`、`dto/ModelProfileView.java`、`ModelProfileCommand.java`、`ModelCatalogView.java`、`ModelSelection.java`；扩展`port/ModelConfigurationStore.java`及`infrastructure/persistence/model/`Mapper/Store，新增`interfaces/http/model/ModelProfilesController.java`、`ConversationModelController.java`及增量Flyway迁移。修改ModelSettings、AgentService.models/受理路径、TaskSubmission、AgentModelFactory、当前模型hooks、ApprovalResumption上下文投影及OpenAPI；新增`infrastructure/engine/model/SelectedTaskModel.java`请求边界适配；测试新增`ModelProfilesTest.java`、`ModelSelectionTest.java`、`ModelSwitchingTest.java`、`ModelContextCompatibilityTest.java`、`backend-app/src/test/java/com/donts/backend/agent/ModelProfilesPersistenceTest.java`，注册现有rich-content隔离测试入口。C修改`features/settings/model-settings.tsx`、`model-settings-api.ts`和settings-search/page，新增同目录`model-profile-editor.tsx`及`tests/unit/features/settings/model-profiles.test.tsx`；保留旧model-settings回归。

**Interfaces:** `ModelProfiles.list(owner, cursor, limit): ModelCatalogView`；`create/update/selectDefault/archive(owner, command)`返回对应视图/回执；`resolveForAdmission(owner, ModelSelection): ModelView`记录初始选择；`TaskModelSelections.change(owner, conversationId, command): ConversationModelSelection`按operationId/baseSelectionRevision更新服务端会话选择；`beginRequest(lease, requestId): ModelRequestBinding`在短事务内读取最新选择、复验权限并预留本次额度。明确该派发记录提交为请求开始边界，禁止将长网络请求放在事务中；精确requestId重放不能重派网络请求。ModelSelection含source、profileId、expectedModelVersion、expectedRevision、catalogRevision，系统默认不能伪造个人profile；expectedModelVersion是个人不可变配置ID或部署binding.version的opaque指纹，deployment的expectedRevision为空。默认页20项、单页最多50项、最多50个未归档profile（含暂停）；名称1至80个Unicode码点，模型标识/地址/Key沿现有上限200/2048/4096。跨owner游标无效，目录revision与默认元数据在分页时一致，变化则重新加载目录。

- [ ] 红测`multipleProfilesKeepIndependentKeysAndVersions`：创建A/B、更新B不改变A；nullKey只保留同profile旧Key，复制须新Key；默认选择独立于保存；归档默认时替换选择和归档原子提交；无可用替代拒绝。`assertThat(requestA.configurationVersionId()).isEqualTo(originalVersion)`，后续选择B不得改写requestA。
- [ ] 红测：profile更新/目录默认变化后的旧revision受理失败并保留草稿；目录读取后部署模型环境改变，即使PG目录revision未变，也按expectedModelVersion拒绝静默替换；显式切换B后，排队首次请求、运行后续步骤、审批后的生成和继续处理都使用B；已进入派发的A保持完整响应。改账号默认不暗改现有会话。精确operationId重放优先于当前可用性；异输入冲突；分页/容量并发、owner/设备撤销、默认/归档CAS均覆盖。
- [ ] 红测`switchDuringStreamTakesEffectOnNextRequest`：控制A流未结束时选择B，`assertThat(first.model()).isEqualTo("A")`且`assertThat(second.model()).isEqualTo("B")`；工具执行期间切换不重放工具。切换与beginRequest竞态只产生完整的A本次/B下次或B本次，不混端点/Key；用可控同步点测试，不靠sleep。
- [ ] 红测`approvalFromAResumesWithBWithoutRewritingProposal`：A生成提案，切B后确认，原digest/operationId/回执不变且正式写一次，下一模型请求为B。切换不清零128/512等原轮次计数；最新选择跨JVM重启恢复。
- [ ] 红测：选择CAS冲突、丢响应精确重放、旧重放不覆盖新revision、旧selectionRevision发送不改当前选择、跨owner/设备撤销均拒绝；跨提供方不发送原previous_response_id/加密推理，完整call/result/图片保留；能力不兼容在派发前暂停，不换回A或重派已执行工具。
- [ ] 红测迁移：旧个人当前版本成为一个profile且默认/暂停语义不变，历史密文AAD/任务外键/操作回执不改；无个人配置仍用部署默认。旧API只能更新迁移profile，不能覆盖另一个profile、改默认或暴露部署Key。旧回执按原schema返回。
- [ ] Q运行`ModelProfilesTest,ModelSelectionTest,ModelSwitchingTest,ModelContextCompatibilityTest,PersonalModelFactoryTest`确认目标红因；再实现用例/存储/增量迁移/HTTP。同步任务4模型选项到每profile修订，按实施时当前官方Builder/hooks扩展，不能恢复旧控制客户端。
- [ ] 同命令绿测；执行`python3 scripts/test_rich_content.py --test-class ModelProfilesPersistenceTest`和既有`ModelSettingsPersistenceTest`。先确认runner已注册新类并使用自建专用数据库，覆盖迁移、JVM重启后的最新会话选择与旧ASK提案/回执、并发受理、模型切换及未知保存的精确重放。
- [ ] 生成OpenAPI镜像/类型后写前端红测：列表同时有A/B，编辑B不改默认A；新建/编辑/默认/归档各有明确状态；保存不称“连接正常”；Key不进URL/持久草稿/查询缓存，表单冲突保留输入。运行`corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/settings/model-profiles.test.tsx tests/unit/features/settings/model-settings.test.tsx`确认红。
- [ ] 实现模型列表和同级编辑子页；移除“启用个人模型”总开关，高级选项折叠；同命令绿测与Web check。在隔离model-settings浏览器场景增加双模型/离线重试/多设备冲突/旧任务恢复，记录浅深窄屏截图；不将合成提供方结果称作真实模型验收。

### Task 15：情境输入区与当前会话模型选择

**Files:** C修改`features/personal-agent/composer/agent-composer.tsx`、`attachment-picker.tsx`、runtime提交/队列/草稿、`personal-agent-api.ts`及模型目录hook；扩展`tests/unit/features/personal-agent/`下现有composer测试，新建`composer/model-selection.test.tsx`，扩展`apps/web/tests/e2e/agent-experience.spec.ts`。S复用任务14会话选择契约，不新增另一套选择规则。

**Interfaces:** `ConversationModelChoice`读取任务14服务端会话选择；picker确认调用change，不依赖发送消息。空白新会话先保留非秘密选择，创建会话时原子初始化；已有会话立即持久化。请求中/失败/待生效状态由选择revision及实际request binding决定，不能先显示切换成功再静默失败。本地draft仅缓存非秘密ID，key包含origin/owner/conversation；材料详情复用任务11查看器。

- [ ] 红测`contextChipReplacesFooterExplanations`：附加文章后只有一个可移除chip，没有重复附加按钮及常驻版本/未保存排除/关闭页面脚注；草稿 chip 可打开当前来源；受理后材料 chip 查看实际冻结 revision；有真实未保存编辑时才有简短状态。未附加时不伪称已附加。
- [ ] 红测：模型菜单选B并确认后，当前任务后续请求和排队/ASK/继续的下一请求使用B；当前在途A不混响应，显示必要的待生效状态。换模型不增加goalRevision、不发送引导、不自动继续或重置额度。配置变更/归档后提交保留草稿并要求确认新选择，不静默回退。切owner/会话后迟到目录和材料不串入。
- [ ] 运行`corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/composer/model-selection.test.tsx`及实施前用rg确认的既有composer测试，记录红；然后最小实现共享composer布局与模型菜单，Tooltip承载键盘提示。
- [ ] 同命令绿测、Web check。用隔离真实后端浏览器检查完整页、360px文章侧栏、收集箱侧栏的输入/材料移除/排队/引导/停止，以及浅深色和窄屏滚动；截图必须能看到实际模型选择与唯一停止入口。

### Task 16：记忆与可复用技能管理

**Files:** C修改`features/personal-agent/settings/agent-settings-page.tsx`、`memory-settings.tsx`、`code/code-skills-settings.tsx`、`code-skill-publisher.tsx`、`features/settings/settings-categories.ts`及settings-search/page；扩展`tests/unit/features/personal-agent/personal-settings.test.tsx`、`code/code-skills.test.tsx`，新增`settings/agent-preferences.test.tsx`。复用现有CodeArtifact选择/来源入口，只有真实跨feature复用才抽公共组件。

**Interfaces:** Agent设置内容内分记忆/可复用技能/高级执行；`tab=memory|skills`可定位组内详情，旧connections/permissions仍按原路由。记忆仍用原save/revoke/clear及持久操作意图，技能仍用固定版本publish/revoke；文案变更不扩大代码执行授权。

- [ ] 红测`memoryListPrecedesEditorAndRefreshIsRecoveryOnly`：初次加载骨架→空态/列表或错误互斥；初始不显示空textarea，“添加记忆”才展开；编辑/取消不丢其他条目；无常驻“重新读取”行。跨owner/卸载后旧请求不改当前列表。
- [ ] 红测：未知写入重试同operationId；冲突保留草稿；清空先确认数量；关闭记忆保留条目且后续模型按原规则不使用。技能空态入口可打开真实作品列表/选择器，已保存技能可查来源/版本；撤销未知/关闭重开保留恢复操作，已保存作品未删除。
- [ ] 运行`corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent/personal-settings.test.tsx tests/unit/features/personal-agent/code/code-skills.test.tsx tests/unit/features/personal-agent/settings/agent-preferences.test.tsx`确认红；用既有SettingsGroup/Row、kit控件和任务11异步组合最小实现。
- [ ] 同命令绿测、Web check；在隔离浏览器验证有/无记忆和技能、初次加载/失败/追加失败、撤销核实、来源导航和焦点。页面一句话解释用途，技术元信息只在详情；截图保存浅深、窄屏，认证禁trace/HAR。

### Task 17：主导航排序与博客一级模块

**Files:** C新增`features/shell/workspace-areas.ts`统一目录及`features/blog/blog-page.tsx`；修改`features/shell/area-nav.tsx`、`sidebar.tsx`、`mobile-nav.tsx`、`shell-commands.ts`、`features/workspace/workspace-app-frame.tsx`及其他Frame实际导航装配，`app/app.tsx`、settings-categories/search/page和现有blog-settings装配/草稿离开保护。测试扩展`tests/unit/features/workspace/workspace-primary-navigation.test.tsx`、`features/settings/settings-categories.test.ts`、`settings-search.test.ts`、`features/blog/blog-settings.test.tsx`，新增`tests/unit/app/blog-management-route.test.tsx`及`tests/e2e/blog-management.spec.ts`。

**Interfaces:** `workspaceAreas(agentEnabled)`给出Agent、知识库、收集箱、博客的统一元数据；`WorkspaceArea/ShellArea`新增blog；新受保护路由`/publishing`承载BlogPage，旧settings blog入口replace重定向。公开reader路由不使用该模块。现有apps/web/Caddyfile把`/blog/*`代理给reader，故固定用`/publishing`；增加代理路径与原生壳导航回归，不能抢占任何公开slug。

- [ ] 红测导航：桌面展开/折叠、手机和命令面板顺序一致；关闭Agent开关仅隐藏Agent，不修改开关；设置无博客分类。断言`expect(labels).toEqual(['Agent','知识库','收集箱','博客'])`；另覆盖Agent关闭时三项顺序。Web/桌面`/`保持知识库；原生移动端保留裸`/`进入收集箱，显式知识库导航使用`/?home=knowledge`，登录落点不变。
- [ ] 红测路由：旧blog设置链接replace到管理页，浏览器返回无重定向循环，当前项正确；未登录仍鉴权，returnTo允许本地管理路径且拒绝外部地址。公开博客访问链接不被指向管理页。
- [ ] 红测离开/恢复：脏站点资料切模块先保护，取消回到原步骤；保存草稿后离开再进入内容/步骤正确；未确认发布先核实同operationId，不重复发布；切账号不恢复别人的表单。原Tabs、标签影响确认与发布回执断言保留。
- [ ] 在C运行`corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/workspace/workspace-primary-navigation.test.tsx tests/unit/features/settings/settings-categories.test.ts tests/unit/features/settings/settings-search.test.ts tests/unit/features/blog/blog-settings.test.tsx tests/unit/app/blog-management-route.test.tsx`确认红，再最小移动装配/目录/路由，复用原博客业务组件。
- [ ] 同命令绿测、Web check/build；真实浏览器验证旧入口、新入口、返回前进、草稿离开、实际发布恢复，桌面/手机浅深截图。同步design-system与博客专题描述，后端博客API和生产开关diff保持不变。

### Task 18：联合验收与交付报告

**Files:** S修改test_agent.py，新增experience并汇总任务7的performance场景及脚本测试；扩展test_agent_sandbox.py增加 `--scenario mysql --runs 3`；C新增 `apps/web/scripts/agent-experience-acceptance.mjs`；新增本轮验证报告，更新两仓专题及索引。

- [ ] 先为新runner分支写失败的Python单测：没有显式TEST_DATABASE_URL或专用资源即失败；无Key确定性可运行但真实模式失败；输出不包含Bearer/Key；只清理自己创建的资源。
- [ ] 在S执行 `python3 -m unittest discover -s scripts/tests`，实现后同命令绿。原有场景必须保持，不能把performance压测替代功能验收。
- [ ] 跑下方最终矩阵，失败按本切片回退修复或准确标注并行基线；不清库和不覆盖其他线程修改。
- [x] 在本次隔离环境，用原始中文MySQL请求跑三次独立任务：无人工ID/结构教学、无手动续跑，真实图片→自行纠正→审批→正式回执→刷新一致；全部失败也保留，不只选成功一次。冻结abdc084f…、三次d717151601d0已通过；详情加载就绪追加真实验证fa67eaefb054另记录，不把早期加载态截图充当详情证据。
- [ ] 同次验收涵盖双模型目录/请求边界切换与旧ASK提案恢复、文章/收集箱composer、记忆/技能用途与恢复、统一导航和博客旧链接/草稿/发布恢复；实际公开服务缺失时只标协议场景通过，不声称两种真实模型均可用。
- [ ] 报告红→绿、生成差异、实际耗时/token/额度、性能基线对照、截图、失败及外部服务/设备边界。仅在真实证据满足时勾选相应能力；保持生产开关关闭。

## 最终验证矩阵（实际执行范围与结果按批次报告记录）

S快速回归：

```sh
./mvnw -q -pl agent,backend-app -am -Dspotless.check.skip=true -Dsurefire.failIfNoSpecifiedTests=false test
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
python3 scripts/test_rich_content.py --test-class DocumentCandidatePersistenceTest
python3 scripts/test_rich_content.py --test-class ModelSettingsPersistenceTest
python3 scripts/test_rich_content.py --test-class ModelProfilesPersistenceTest
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario experience
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario performance
```

performance与experience是本计划新增入口，当前已实现，具体实际运行结果按批次报告记录。默认完整runner包含JDBC和浏览器；experience只在第一功能场景构建并执行JDBC，后续场景复用该冻结JAR。仅同一已验证构建的定向复跑才能明确使用skip选项，experience不接受部分跳过。

真实模型/E2B（任务18新增mysql/runs参数后）：

```sh
python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb --real-e2b --real-model --model-supports-vision --env-file agent-model.env --scenario mysql --runs 3
```

沿scripts/agent_config.py核实明确授权的本地Agent环境文件，再只向专用进程注入；需要指定文件时用既有 `--env-file`。不得覆盖.env、把Key写到命令行或将日常数据库用作测试。缺服务则记录未验证，不改为fixture后继续宣称真实模式通过。

`--model-supports-vision` 仅在已确认所选模型支持图片时使用。MySQL 验收通过公开 API 为本次独立账号创建该能力声明的个人配置，并原子初始化会话选择；不绕过请求边界的图片能力检查，也不修改日常账号。未声明的部署默认模型不作为图片检查的隐式回退。

C公开契约与客户端：

```sh
corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/web build
corepack pnpm check:docs
```

Biome仅检查实际触碰的客户端文件；Java仅对实际触碰文件Spotless。两仓 `git diff --check`，核对生成镜像与类型、生产开关、迁移追加及未提交范围。若新增DTO被CLI消费，同步CLI专题与契约测试。

## 文档与实现对应

| 设计范围 | 任务 |
| --- | --- |
| 目录、schema、提示词与纠错 | 1、2、3 |
| 执行策略、推理和跨框架期限 | 4、9、10 |
| 工作集、数据注入及结果折叠 | 5、6 |
| 流式存储、调度与性能 | 7、8、9、10 |
| 材料/步骤恢复、审阅和外壳 | 11、12、13 |
| 多模型目录、会话选择与每请求绑定 | 4、14、15 |
| 情境composer、记忆及可复用技能设置 | 15、16 |
| Agent首位与博客一级模块 | 17 |
| 协议、隔离验收、真实模型及边界 | 各切片和18 |

执行前再次核对当前重构路径；如端口已改名，做机械路径映射，不据此增加架构重构。相邻任务使用本计划同名DTO与接口；涉及新重大产品取舍时报告具体冲突，不以虚构能力补齐。
