# AgentScope 2.0.4 全接入审查（2026-11-14）

修复状态与后续实际验证见[接入修复报告](2026-11-14-agentscope-audit-fixes.md)。下文保留修复前的审查结论与证据。

## 结论与范围

当前接入不能笼统判为“全部符合”。Harness、Toolkit、产品审批与框架恢复的两阶段协议、JDBC、自管沙箱和可信技能的基本接法有发布 API 依据；发现五项需要修复的接入问题、一项计划提示冲突，以及文档漂移和升级耦合点。

这是审查记录，不是修复完成报告。本轮没有修改生产逻辑、HTTP 契约、迁移、配置或开关，没有调用真实模型、MCP 或 E2B，没有提交、推送或重启服务。工作树包含先前工作及并行修改，不能将整个 Git diff 算成本轮工作。

审查覆盖当前服务端全部 **48 个直接引用 `io.agentscope` / `com.openai` 的生产 Java 文件**，并追踪对应任务、审批、记忆、沙箱账本、事件持久化和客户端消费链路。覆盖指 API 使用和相关调用链审查，不代表对全部业务逻辑、并发场景或第三方服务完成动态验收。

## 版本与资料判据

1. [用户提供的 v2 文档](https://java.agentscope.io/v2/zh/docs)首页明确基于 `v2.0.4`。项目 `agentscope.version=2.0.4`。
2. 实际比较 Maven Central 与本地 core、harness、openai-official、jdbc、sandbox-e2b 的二进制及 sources，共 **10 项 SHA-1 全部一致**。不能仅凭本地目录名判断版本；本轮已验证来源。校验结果见[包校验记录](2026-11-14-agentscope-usage-audit/artifact-integrity.json)。
3. 发生差异时，以这批发布包源码与字节码判断当前行为，同时保留官网差异。官网“会话操作与恢复”出现的 `AgentSession`、`AgentExecutionHost`、`ThreadRecovery` 等类型在实际 2.0.4 core/harness 包中不存在；不能据此要求本项目直接调用。
4. 官网自管 sandbox 示例注释说 call 结束会 stop；实际 2.0.4 `SandboxManager.release()` 对 user-managed 实例直接返回，并不 stop/shutdown。产品持有生命周期并负责回收合理。2.0.4 技能源码中的 `@Deprecated(since="2.2.0")` 也确实存在于已核实的正式包，不是本地混入 main 的证据。

主要依据：[固定版模型说明](https://github.com/agentscope-ai/agentscope-java/blob/v2.0.4/docs/v2/zh/integration/model/openai-official.md)、[消息与事件](https://java.agentscope.io/v2/zh/docs/building-blocks/message-and-event)、[上下文](https://java.agentscope.io/v2/zh/docs/building-blocks/context)、[权限](https://java.agentscope.io/v2/zh/docs/building-blocks/permission-system)、[工具](https://java.agentscope.io/v2/zh/docs/building-blocks/tool)、[Plan](https://java.agentscope.io/v2/zh/docs/harness/plan-mode)、[Memory](https://java.agentscope.io/v2/zh/docs/harness/memory)、[Sandbox](https://java.agentscope.io/v2/zh/docs/harness/sandbox)、[Skill](https://java.agentscope.io/v2/zh/docs/harness/skill)。

## 需要修复的问题

### A1 · P2 · 推理摘要缺少原生配置，最终元数据转换不是真正的推理增量

- [AgentModelFactory](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/AgentModelFactory.java) 只固定 `store=false`，没有配置官方说明中的 `reasoning.summary`。
- [StatelessResponsesModel](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/StatelessResponsesModel.java) 的逐调用参数检查进一步拒绝除 `store=false` 外的一切 additionalBodyParams，包括官方支持的 `reasoning.summary=auto`。允许无状态请求并不意味着必须禁止摘要参数。
- 发布版 `ResponsesStreamingAssembler` 对 `response.reasoning_summary_text.delta` 立即产生 ThinkingBlock；对 `response.reasoning_text.delta` 只累计，直到终止事件才放入 `openai.reasoning.text` 元数据。
- [ReasoningTextTranslator](2026-11-14-agentscope-usage-audit/ReasoningTextTranslator.before.java.txt) 在收到最终元数据后才转换，无法把已经累计完毕的文本恢复成先前时刻的流。其注释中“增量还原”的表述会让人高估及时性。

**动态证据：**本地 HTTP 服务 flush 第一段后，用 latch 阻止它继续发送。摘要事件能在终止前到达；普通 reasoning_text 在相同阶段没有 ThinkingBlock，终止后才出现。两条路径的回答文本都能在终止前到达，加密推理信息保留。另一个探针确认 documented summary 参数在 delegate 被调用前就被应用拒绝。

因此不能将现象一概归因于模型慢，也不能说所有文本都被假流式缓存。后续应先让受支持模型使用原生摘要配置，再核实当前供应商实际事件和首片延迟；不应先重写事件类型。并非每个模型都支持推理摘要，本轮未验证真实供应商支持范围，也不建议盲目给所有模型发送同一参数。

### A2 · P2 · 自定义工具参数累计遮蔽官方工具生成进度

- `StatelessResponsesModel.normalize()` 把所有 ToolUseBlock 片段放入自建 map，直到 `finishReason=completed` 才输出完整工具块。
- 2.0.4 原生 `ToolCallsAccumulator` 已支持参数片段和最终累积；框架提供 ToolCallStart/Delta/End。当前封装让这些事件无法随原始参数生成进度及时出现。
- [AgentScopeEngine.consume](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/AgentScopeEngine.java) 又没有消费 ModelCallStart/End、ToolCallStart/Delta/End。工具活动目前在预算预留、实际 acting 时记录。生成较长 Mermaid 源码等工具参数时，界面容易长时间没有对应动作。

**动态证据：**向真实应用封装注入一个 ToolUseBlock 参数片段，订阅者当时看不到该工具块；再注入 completed，才收到唯一完整调用。

修复必须保留最终参数严格校验、缺少终止不得成功、未完成 JSON 不得派发的边界。展示“正在准备参数”不等于提前执行工具。不能直接删除累计代码而丢掉既有安全检查。

### A3 · P2 · 工具预算耗尽后，未执行 PENDING 被误当外部回执阶段

- [TaskExecutionMiddleware](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/TaskExecutionMiddleware.java) 在调用下一层 acting 前预留预算。耗尽会抛出 `AGENT_BUDGET_EXHAUSTED`。
- 2.0.4 ReActAgent 已先将 assistant 工具调用写进上下文，随后才进入此中间件。权限评估和 ASKING/ALLOWED 状态在下一层发生，所以此时保留的是 **PENDING 且尚未派发**。
- 发布框架会在这种非中断异常后保存 AgentState。
- [ApprovalResumption.input](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/checkpoint/ApprovalResumption.java) 把所有非 ASKING 的 pending 调用都当成外部执行待回执。普通读取工具名称被拒绝，写工具则因不存在对应正式回执被拒绝。

**动态证据：**本轮运行真实 ReActAgent、内存状态存储和当前 TaskExecutionMiddleware，以确定性 TaskStore 端口返回预算耗尽：工具实际执行次数为 0；保存断点的调用状态为 PENDING；将此真实断点交给当前 ApprovalResumption，继续时抛业务冲突。

这覆盖框架状态到应用恢复分支的断路，未执行 PostgreSQL/HTTP 全链路实验。修复应按真实 ToolCallState 区分未执行调用、ASK 确认及 SUBMITTED 外部回执，不得为了恢复而自动重放未知副作用。

### A4 · P2 · 合法多行记忆超过 2000 行后静默遗漏

- [PersonalMemoryModel](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/memory/PersonalMemoryModel.java) 每次固定读取 `memoryGet(...,1,2000)`。
- [记忆规则](../../agent/src/main/java/com/donts/backend/agent/domain/memory/service/PersonalMemoryPolicy.java) 允许多行，每条最多 1024 码点，总量最多 50 条。实际允许规模可以超过 2000 行。
- 正式 MemoryGetTool 不会为此次行数裁剪附加截断标记；模型又没有补读记忆工具。

**动态证据：**11 条每条 201 行、均通过 PersonalMemoryPolicy 的合法记忆，最后一条标记存在于权威输入，却不在 PersonalMemoryModel 发给 delegate 的任何消息中。并未出现明确 limitations。

应按产品允许的完整规模读取，或设计明确的总量预算、选择规则和截断说明；不能悄悄把较新的确认记忆排除。

### A5 · P2 · MCP 目录限制晚于 SDK 全量分页，缺少累计资源上限

- [McpGateway.open](../../agent/src/main/java/com/donts/backend/agent/infrastructure/mcp/McpGateway.java) 先 `wrapper.initialize()`；实际 2.0.4 McpAsyncClientWrapper 会在初始化时调用完整 `listTools()` 并缓存目录。
- 固定 MCP SDK 0.17.2 的无参 listTools 使用 cursor expand/reduce 读取并累积全部页面。
- [CatalogProbes](../../agent/src/main/java/com/donts/backend/agent/infrastructure/mcp/CatalogProbes.java) 的 20 个工具/64 KiB 检查发生在完整发现之后，而且再次 listTools；query/perform 初始化同样会全量发现。
- [BoundedMcpHttpClient](../../agent/src/main/java/com/donts/backend/agent/infrastructure/mcp/transport/BoundedMcpHttpClient.java) 的 512 KiB 仅限制单个响应。15 秒期限不能替代页数、总数量、累计字节上限。

**证据等级：静态发布源码与应用调用链确认。**本轮未运行恶意分页端点或内存压力实验。应分离握手与有界目录发现，在累计之前限制页数、数量及字节；不能只在返回后检查 size。

### A6 · P3 · 研究 Plan 的工具目录与框架提示冲突

[HarnessFactory](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/HarnessFactory.java) 的只读研究配置启用原生 Plan Mode，再删除 plan_exit。产品提示正确要求保持只读，但发布包 PlanModeMiddleware 和 plan_enter 工具文案仍要求完成后调用 plan_exit。

这是确定的提示冲突；真实模型是否被诱导调用不可用工具尚未实验。应统一提示与实际工作流，不能为了消除冲突而恢复研究任务的写权限。

## 已核对为合理的接法

| 领域 | 核对结论与边界 |
| --- | --- |
| Harness 与执行线程 | Harness 原生工具循环及 middleware 实际在用；`streamEvents().doOnNext(...).blockLast()` 本身与官方消费方式一致，blockLast 不等于等整轮结束才分发。执行离开 Servlet，由有界调度器承载。 |
| Toolkit | 显式 ToolBase、ToolCallParam、Mono、工具 ID/名称、ERROR 结果用法匹配发布契约；正式业务工具不必全部包装成 MCP。候选准备与正式写入分离合理。 |
| Permission/HITL | DONT_ASK 配显式 ASK 在正式 2.0.4 中有效：先匹配显式规则，默认模式才兜底。不能据网页模式表误判所有 ASK 都被 DENY。 |
| 产品审批 | SchemaOnlyTool 标识 externalTool；ConfirmResult 不增加永久放行规则；外部正式业务写入由产品执行，框架续接匹配回执。审批结果与 AgentResult 不自动等于任务完成。A3 是异常恢复分支缺口，不代表整个审批协议无效。 |
| JDBC 与租约 | Flyway V21 的框架表与 PostgresDialect 一致；autoCreateTable=false；FencedAgentStateStore 完整转发版本/CAS 并保留当前 AgentState 字段。owner、task/goal checkpoint、run/fencing 的映射合理。 |
| Memory | 用户确认的 PostgreSQL 记忆通过受控 WorkspaceManager + MemoryGetTool 注入，不写回框架会话；关闭自动文件记忆是合理产品选择，A4 是读取预算缺口。 |
| Skills/Plan | frozen 可信技能、RuntimeContextSkillRepository/LazyResourceCapable 及远端只读资源投影符合正式扩展点；没有因此获得宿主执行权限。 |
| MCP | 模型面对受控网关工具；服务端 ACL、冻结授权和写入审批未被 readOnlyHint 替代；关闭 RuntimeContext metadata 透传。A5 是资源控制不足，不是已证明的审批绕过。 |
| Sandbox/E2B | PinnedSandboxFilesystem + externalSandbox、自管生命周期与按需创建匹配 SPI；SandboxFileTransfer 失败不回退宿主执行。业务服务器不负责运行浏览器。 |
| E2B 回收与回执 | 正式 2.0.4 E2bSandboxClient.delete 是空实现，产品控制面 kill/对账有必要。ArtifactDeliveryTarget 的 success 表示文件归档，CodeArtifacts.commit 另有正式回执，不能混为一谈。 |
| 模型传输 | store=false、完整历史、禁托管工具、禁止隐式重试/重定向、取消真实 Call 的目标合理。受控同包桥接是已记录的版本耦合例外，不是纯公共 Builder 接入，见 ADR 0014。 |
| SSE/客户端 | 业务事件持久化后通知；SseEmitter 按 sequence 发送；authenticated fetch 逐帧读取和应用，没有找到显式整轮 collect 后再推正文的逻辑。本轮未通过真实 MVC/SSE/代理测首片延迟，不能排除运行环境缓冲或负载问题。 |

## 脆弱封装、文档漂移及未确认问题

- Model 装饰链（包括 ResponsesProvider/StatelessResponsesModel/PersonalMemoryModel/MeteredModel）主要只转发 stream/name，没有完整保留 context window 和 native structured output 能力；StatelessResponsesModel 还未透传 ChatResponse metadata。当前禁用 compaction、未见此路径使用原生结构化输出，列为能力丢失与升级隐患，不夸大为已经发生的业务失败。
- ControlledResponsesModel 同包子类、字节码可见的 SDK HTTP 构造器、内置工具名称移除、检查点字段手工重绑均需固定版合约测试；[ADR 0014](../decisions/0014-responses-controlled-client.md)已承认桥接边界。
- McpGateway.close 未用 finally 保障自定义 HTTP 资源释放；当前没有 close 抛错的动态证据。凭据“每请求延迟解密”的注释也不准确：固定 SDK builder 的 customizeRequest consumer 在构建时执行，但发送前授权回调仍在，不能据此宣称撤销绕过。
- Sandbox execute 保存执行前快照，命令账本可回放输出；需要补验“命令改变文件、结果已记录、下次快照前进程丢失”时，框架断点与工作区字节是否一致。现有命令回放测试不能证明文件副作用恢复正确，本轮暂不列确认故障，也不建议重派未知命令。
- PlanFilesystem 的 exists/read offset 简化当前未暴露为实际错误；扩展读取能力前须补齐直观语义。
- [运行说明](../agent-runtime.md)开头仍写旧 11 工具、旧 ASK 边界及无代码/技能，与后文候选工具、按需沙箱矛盾。[依赖说明](../dependencies.md)仍保留旧 Chat 和本机 Playwright 的现状描述，与后文移除说明冲突。应统一当前说明，历史报告保留历史时间范围。
- 当前工具预算按 acting 尝试计费，ASK 前及确认恢复后各计一次。隔离验收已有显式注释和断言，这是既有产品选择；但文档又说“每个实际业务工具调用计一次”。应先准确写明计费口径，不能作为框架 bug 擅自改为 callId 去重。
- 调查初期的前端“已有思考仍提示等待”红用例曾失败；审查期间并行 UI 工作已改为 TaskProgress，本轮重跑相关 46 测试通过。不能把初期截图或旧红日志当成当前前端仍失败的证明，也不能宣称是本轮审查修复了 UI。

## 执行证据与验证结果

证据源目录：`.local/agentscope-usage-audit-20261114/`。可长期复核的摘要与探针另保存在[本报告证据目录](2026-11-14-agentscope-usage-audit/probe-output.txt)。

### 发布 API 与确定性诊断

- 公网读取上述官方文档和固定版本源码；实际比对 10 个发布文件校验和，全部一致。
- 用已有可执行 JAR 的依赖，在独立目录通过 javac **重新编译当前源码**的 StatelessResponsesModel、ReasoningTextTranslator、ApprovalResumption、PersonalMemoryModel、PersonalMemoryWorkspace、TaskExecutionMiddleware；不以旧 JAR 的这六个实现替代当前源码。其他协作者类型来自已有 JAR，这不是全工程新构建。
- 执行 [UsageAuditProbe](2026-11-14-agentscope-usage-audit/UsageAuditProbe.java)，**22 项诊断断言成立，退出 0**。这些断言确认包含缺陷的当前行为，不表示修复后测试已绿。HTTP 上游为本地确定性服务；恢复用真实 ReActAgent/内存状态存储及可控 TaskStore 端口；没有冒充真实供应商、数据库、MCP 或 E2B。

```sh
javac -cp '.local/agentscope-usage-audit-20261114/lib/*' \
  -processorpath "$HOME/.m2/repository/org/projectlombok/lombok/1.18.48/lombok-1.18.48.jar" \
  -d .local/agentscope-usage-audit-20261114/classes \
  agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/StatelessResponsesModel.java \
  agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/ReasoningTextTranslator.java \
  agent/src/main/java/com/donts/backend/agent/infrastructure/engine/checkpoint/ApprovalResumption.java \
  agent/src/main/java/com/donts/backend/agent/infrastructure/engine/memory/PersonalMemoryModel.java \
  agent/src/main/java/com/donts/backend/agent/infrastructure/engine/memory/PersonalMemoryWorkspace.java
javac -cp '.local/agentscope-usage-audit-20261114/classes:.local/agentscope-usage-audit-20261114/lib/*' \
  -processorpath "$HOME/.m2/repository/org/projectlombok/lombok/1.18.48/lombok-1.18.48.jar" \
  -d .local/agentscope-usage-audit-20261114/classes \
  agent/src/main/java/com/donts/backend/agent/infrastructure/engine/TaskExecutionMiddleware.java \
  .local/agentscope-usage-audit-20261114/UsageAuditProbe.java
java -cp '.local/agentscope-usage-audit-20261114/classes:.local/agentscope-usage-audit-20261114/lib/*' UsageAuditProbe
```

探针故意核对发布行为；最初把 raw reasoning 与 summary 都要求立即产出的未验证假设用例已归档到本地调查目录，没有为满足错误假设改生产协议。

### 服务端定向回归

```sh
./mvnw -q -pl agent -am -Dspotless.check.skip=true \
  -Dtest='Harness204Test,FrameworkResumeTest,ResearchHarnessTest,PersonalMemoryTest,ModelBoundaryTest,AgentModelFactoryTest,McpTransportTest' \
  -Dsurefire.failIfNoSpecifiedTests=false test
```

退出 0，Surefire 汇总 **25 测试、0 失败、0 错误、0 跳过**。日志存在取消类 onErrorDropped 及负向配置绑定告警，不等于日志完全无告警。早先调查构建曾被并行 knowledge 构造器冲突阻断；本次重新执行已经通过，旧阻断日志不是本次结果。

具体用例统计见[定向结果](2026-11-14-agentscope-usage-audit/directed-tests.json)。这些既有测试未覆盖 A3/A4 边界，故其通过不能推翻探针确认的问题；本轮未运行全套集成/数据库/真实模型测试。

### 客户端定向回归

```sh
corepack pnpm --filter @dontskb/web test \
  tests/unit/features/personal-agent/task-stream.test.ts \
  tests/unit/features/personal-agent/messages/task-message.test.tsx \
  tests/unit/features/personal-agent/messages/task-progress.test.tsx
```

退出 0，**3 文件、46 测试通过**。本轮没有浏览器验收，没有真机、物理输入法、原生壳或屏幕阅读器证据。

## 全部直接接入文件覆盖清单

[源文件指纹清单](2026-11-14-agentscope-usage-audit/source-inventory.json)记录审查时路径和 SHA-256。下表均位于 `agent/src/main/java`，扩展阅读的产品端口/存储/Controller 不计入 48。

| 区域 | 文件 |
| --- | --- |
| engine（4） | AgentEngineConfiguration、AgentScopeEngine、HarnessFactory、TaskExecutionMiddleware |
| engine/model（6） | AgentModelFactory、CancellableModelHttpClient、MeteredModel、ReasoningTextTranslator、ResponsesProvider、StatelessResponsesModel；另读不直接 import 框架的 ResponsesUsageCompatibility、AgentModelProperties |
| SDK 同包桥接（1） | io/agentscope/extensions/model/openaiofficial/ControlledResponsesModel |
| engine/checkpoint（2） | ApprovalResumption、FencedAgentStateStore |
| engine/completion（2） | CompletionReviewer、DocumentReadEvidenceReader |
| engine/research（3） | KnowledgeTools、PlanFilesystem、TrustedSkills |
| engine/capture/contentedit（4） | CaptureTools、ArtifactTools、CandidateTools、EditTools |
| engine/memory（2） | PersonalMemoryModel、PersonalMemoryWorkspace |
| engine/mcp（2） | McpTools、McpActionTools |
| engine/tavily（1） | TavilyTools |
| engine/sandbox（5） | AssetArtifactDeliveryTarget、CodeArtifactTools、PersonalCodeSkillRepository、SandboxExecution、SandboxToolBindings |
| infrastructure/mcp（4） | ActionExecutor、CatalogProbes、CredentialCodec、McpGateway；另读 transport 及权限协作 |
| infrastructure/sandbox（11） | DemandSandbox、E2bExecutionSession、E2bFiles、E2bRunSession、E2bRuntime、E2bSessionBridge、E2bWorkspaceFiles、FencedSandbox、ManagedSandbox、SandboxSkills、WorkspaceFileChannel |
| infrastructure/content/render（1） | E2bArtifactRenderer |

文件总数按 JSON 清单为准；表中辅助文件和路径分组不是额外生产入口。检查还确认其他 Maven 模块没有直接依赖这些 Java API。

文档检查：`python3 scripts/check_docs.py` 实际输出 `Checked 161 Markdown files; 0 broken local links.`；两仓库 `git diff --check` 均退出 0。48 个接入源文件在清单保存后再次核对，未发生指纹变化。

## 后续修复顺序与边界

先处理 A1/A2 的原生模型配置和实时事件消费，保留最终参数校验与无状态协议；随后修复 A3 恢复状态分类、A4 明确记忆预算、A5 有界 MCP 发现，再统一 A6 的计划提示和当前专题文档。每项先补能独立变红的回归测试，再做最小修复；真实供应商首片延迟、真实 MCP、E2B 文件副作用恢复须单独验收。

本轮不据文档宣传页声称所有恢复点都可用，也不把受控端口探针当作真实业务回执或外部服务通过证明。生产开关继续关闭。
