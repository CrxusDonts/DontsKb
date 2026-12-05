# Agent Langfuse Cloud 全链路可观测性 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 `backend/agent` 接入基于 OpenTelemetry OTLP/HTTP 的 Langfuse Cloud 全链路可观测性，在不脱敏、不阻断业务且零数据库变更的前提下，全量上报全部 8 类 LLM 与工具调用。

**Architecture:** 在 `com.donts.backend.agent.infrastructure.engine.observability` 中构建独立 Spring 管理的 `OpenTelemetrySdk`（`BatchSpanProcessor` + `OtlpHttpSpanExporter` + `opentelemetry-exporter-sender-jdk`），不注册全局 OTel 也不采集 Web/JDBC 噪声。通过 `AgentTracer` 统一封装根 Span 与 `Flux<ChatResponse>` 模型生成流追踪（保留底层 `GeminiChatModel`/`OpenAIResponsesChatModel` 原始类型），并挂载外层 `LangfuseAgentMiddleware`（`order = 20000`）拆出单工具 Span 与 `delegate_tasks` 子 Agent 嵌套链路。

**Tech Stack:** Java 25, Spring Boot 4.1.2 (BOM manages OpenTelemetry 1.62.0), AgentScope Java 2.0.5 (`opentelemetry-api:1.62.0`, `opentelemetry-reactor-3.1:2.27.0-alpha`), `opentelemetry-sdk`, `opentelemetry-exporter-otlp` + `opentelemetry-exporter-sender-jdk`, `opentelemetry-sdk-testing`, JUnit 5, AssertJ, Python unittest.

**Spec:** `docs/superpowers/specs/2026-12-05-agent-langfuse-observability-design.md`

## Global Constraints

- 所有新增观测代码必须放在 `com.donts.backend.agent.infrastructure.engine.observability`（满足 `ArchitectureTest.agentScopeSdkMustStayInExplicitAdapters`、`agentTypesUseFeaturePackages` 与 `agentApplicationMustNotDependOnInfrastructureOrAgentScope`）。
- 禁止在 `com.donts.backend.agent..` 中直接导入 `tools.jackson..`，JSON 序列化一律使用 `com.donts.backend.common.json.JsonUtils`。
- 遵守 `backend/config/checkstyle-agent.xml`：禁止使用 `var`；圈复杂度 ≤ 20；所有类、record 与字段（含 `private`）须有 Javadoc；通过 Spotless (`google-java-format 1.30.0`)。
- 不注册 `GlobalOpenTelemetry`，不引入 `spring-boot-starter-opentelemetry`，不修改 PostgreSQL schema / Flyway 迁移，不改变 `ModelRequestObservation` 原有脱敏日志。
- 绝不破坏 `SelectedTaskModel`、`CaptureModelRunner`、`AgentConversationCompactionSummarizer`、`ContextCompactionMiddleware` 与 `TaskExecutionMiddleware` 对 `instanceof GeminiChatModel` / `OpenAIResponsesChatModel` 的判定。
- 业务 Prompt、消息、思考、回复和工具参数/返回值全量不脱敏上报；仅替换 `ImageBlock`/`DataBlock` 二进制字节为结构化占位，异常消息经 `SafeErrorRecorder` 剔除 API Key/Bearer/Langfuse Key 等运行凭据，真实密钥绝不打印或提交。

## Review Focus

- `DelegateTasksTool.driveStream` 第 367 行有 `.contextWrite(ignored -> Context.empty())`：若直接在其外部注入 OTel Context 会被清空，导致子 Agent Span 脱离父 Trace；必须在清空点写入仅含子 Span OTel Context 的 Reactor Context，并用单测锁定父子 `traceId`/`parentSpanId` 关系。
- 并行工具调用批次中 `ToolResultEndEvent` 与异常/取消提前终止：若 `onActing` 流发生 `onError` 或 `onCancel`，未收到 `ToolResultEndEvent` 的工具 Span 必须全部收口，避免内存与 Span 泄漏；用单测锁定。
- Gemini 与 OpenAI Responses 的缓存和思考 Token 属于 `inputTokens`/`outputTokens` 子集：若直接透传给 Langfuse 且未做互斥扣减会导致费用双计；用单测锁定 Gemini（含 `thoughtsTokenCount` + `cachedContentTokenCount`）与 Responses（含 `cachedTokens` + `reasoningTokens`）的互斥 `usage_details`。
- 上游 SDK 异常消息可能包含裸 `AIza...` Gemini Key、`sk-...`、`pk-lf-`/`sk-lf-`、`Bearer ...`、`x-goog-api-key` 或带签名参数的 URL：用单测锁定 `SafeErrorRecorder` 过滤全部凭据同时保留 HTTP 400/429 参数错误正文。
- 生产配置了非法或非 HTTPS 的 `LANGFUSE_BASE_URL`、或 `BACKEND_AGENT_LANGFUSE_ENABLED=true` 但缺 Key、或 Langfuse Cloud 返回 500/连接超时：绝不可令 Spring 启动失败或阻断 Agent 执行；用单测与本地 `HttpServer` 契约测试锁定。

---

### Task 1: Maven 依赖、配置属性、OTel SDK 装配与脚本/部署模板

**Files:**
- Modify: `backend/agent/pom.xml`
- Modify: `backend/backend-app/src/main/resources/application.yaml`
- Modify: `backend/scripts/agent_config.py`
- Modify: `backend/scripts/tests/test_agent_config.py`
- Modify: `backend/deploy/backend.env.example`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/observability/LangfuseTracingProperties.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/observability/LangfuseSdkHandle.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/observability/LangfuseObservabilityConfiguration.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/infrastructure/engine/observability/LangfuseTracingPropertiesTest.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/infrastructure/engine/observability/LangfuseOtlpExporterHttpTest.java`

**Interfaces:**
- Produces:
  - `LangfuseTracingProperties` (`@ConfigurationProperties(prefix = "backend.agent.langfuse")`): `isActive()`, `resolvedTracesEndpoint(boolean allowLoopbackHttp)`, `basicAuthHeaderValue()`, `effectiveEnvironment()`, `toString()` (secret masked)
  - `LangfuseSdkHandle implements AutoCloseable`: `OpenTelemetry openTelemetry()`, `boolean isEnabled()`, `String environment()`, `boolean forceFlush(Duration timeout)`, `void close()`
  - `LangfuseObservabilityConfiguration`: registers `LangfuseSdkHandle` Bean (`destroyMethod = "close"`), idempotent `ContextPropagationOperator` registration when enabled.

- [ ] **Step 1: 在 `backend/agent/pom.xml` 添加 OpenTelemetry 依赖**
  - 新增 `io.opentelemetry:opentelemetry-sdk`、`io.opentelemetry:opentelemetry-exporter-otlp`（排除 `opentelemetry-exporter-sender-okhttp`）、`io.opentelemetry:opentelemetry-exporter-sender-jdk`（`runtime`）、`io.opentelemetry:opentelemetry-sdk-testing`（`test`），版本继承父 BOM (`1.62.0`)。
- [ ] **Step 2: 写失败测试 `LangfuseTracingPropertiesTest`、`LangfuseOtlpExporterHttpTest` 与 `test_agent_config.py` 新增用例**
  - `LangfuseTracingPropertiesTest`: 覆盖 `enabled=null` 自动启用/未配全不启用、`enabled=false` 强制关闭、URL 归一化（根地址、`/api/public/otel`、`/api/public/otel/v1/traces`、尾斜杠）、非 HTTPS 拒绝与 `allowLoopbackHttp=true` 放行 `127.0.0.1`/`[::1]`、`toString()` 屏蔽 `secretKey`。
  - `LangfuseOtlpExporterHttpTest`: 启动本地 `HttpServer`，开启 `allowLoopbackHttp=true`，导出一条 Span 并 `forceFlush`，断言收到 `POST /api/public/otel/v1/traces`、`Authorization: Basic ...`、`x-langfuse-ingestion-version: 4`、非空 gzip protobuf 请求体；再测服务端返回 `500` 与非法 URL 时降级不抛异常。
  - `test_agent_config.py`: 验证 `LANGFUSE_BASE_URL`、`LANGFUSE_PUBLIC_KEY`、`LANGFUSE_SECRET_KEY`、`LANGFUSE_TRACING_ENVIRONMENT` 从 `agent-model.env` 和进程环境透传且不被 `retired_provider_setting` 拦截。
- [ ] **Step 3: 实现配置类、SDK 装配、`application.yaml`、`agent_config.py` 与 `backend.env.example`**
  - 在 `application.yaml` 绑定 `backend.agent.langfuse.*`（优先 `BACKEND_AGENT_LANGFUSE_*`，回退标准 `LANGFUSE_*`）。
  - 实现 `LangfuseTracingProperties`、`LangfuseSdkHandle`（配置非法/缺项降级 `OpenTelemetry.noop()` 并打安全日志）、`LangfuseObservabilityConfiguration`。
  - 更新 `backend/scripts/agent_config.py` 与 `backend/deploy/backend.env.example`。
- [ ] **Step 4: 运行测试验证通过**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=LangfuseTracingPropertiesTest,LangfuseOtlpExporterHttpTest && python3 -m unittest scripts/tests/test_agent_config.py`
  - Expected: PASS

---

### Task 2: 全量载荷序列化、凭据安全异常记录与互斥 Token 计算

**Files:**
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/observability/LangfusePayloadSerializer.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/observability/SafeErrorRecorder.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/observability/LangfuseUsageDetails.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/infrastructure/engine/observability/LangfusePayloadSerializerTest.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/infrastructure/engine/observability/SafeErrorRecorderTest.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/infrastructure/engine/observability/LangfuseUsageDetailsTest.java`

**Interfaces:**
- Produces:
  - `LangfusePayloadSerializer`:
    - `static String serializeModelInput(List<Msg> messages, List<ToolSchema> tools)`
    - `static String serializeModelOutput(String text, String thinking, List<ToolUseBlock> toolCalls, String finishReason)`
    - `static String serializeToolInput(Map<String, Object> input)`
    - `static String serializeJson(Object value)`
    - `static String dataBlockPlaceholder(String mediaType, String source, long omittedBytes)`
  - `SafeErrorRecorder`:
    - `static String scrubCredentialsOnly(String message)`
    - `static void recordError(Span span, Throwable failure)`
  - `LangfuseUsageDetails`:
    - `record TokenBreakdown(Integer totalInput, Integer totalOutput, Integer cachedInput, Integer reasoningOutput)`
    - `static LangfuseUsageDetails fromChatUsage(ChatUsage usage)`
    - `static LangfuseUsageDetails fromBreakdown(TokenBreakdown breakdown)`
    - `void applyTo(Span span)` (writes mutually exclusive `langfuse.observation.usage_details` JSON + `gen_ai.usage.input_tokens` / `gen_ai.usage.output_tokens`)

- [ ] **Step 1: 写失败测试覆盖三类纯逻辑**
  - `LangfusePayloadSerializerTest`: 完整保留系统/用户/助手/工具消息文本、思考文本与工具调用 JSON 不脱敏；`ImageBlock(Base64Source)` 与 `DataBlock` 转为结构化占位且不含原始 base64；有 `tools` 时输出 `{"messages":..., "tools":...}`，无 `tools` 时输出消息数组。
  - `SafeErrorRecorderTest`: 断言过滤 `sk-...`、`AIza...`、`pk-lf-...`、`sk-lf-...`、`tvly-...`、`e2b_...`、`Bearer ...`、`x-goog-api-key`、`x-api-key`、`X-Proxy-Authorization`、URL query key 与 userinfo，同时**完整保留**普通 400 参数错误正文、中英文业务内容及 `ErrorCode` / HTTP 状态码属性。
  - `LangfuseUsageDetailsTest`: 断言 Gemini（`totalInput=1000, cached=800, totalOutput=300, reasoning=120` → `input=200, input_cache_read=800, output=180, output_reasoning=120, total=1300`）与 OpenAI Responses（`ChatUsage` 含 `cachedTokens` 和 `reasoningTokens`）均不双计；缺省/0 细项不输出多余 0 桶；边界保护 `cached > totalInput` 或 `reasoning > totalOutput` 钳制到 0。
- [ ] **Step 2: 实现三个纯工具类**
  - 全程使用 `JsonUtils`、遵守 Checkstyle 约束。
- [ ] **Step 3: 运行测试验证通过**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=LangfusePayloadSerializerTest,SafeErrorRecorderTest,LangfuseUsageDetailsTest`
  - Expected: PASS

---

### Task 3: `AgentTracer`、`TracedModel` 与 `LangfuseAgentMiddleware`

**Files:**
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/observability/TraceRequest.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/observability/ModelCallTraceContext.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/observability/AgentTracer.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/observability/TracedModel.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/observability/LangfuseAgentMiddleware.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/infrastructure/engine/observability/AgentTracerModelStreamTest.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/infrastructure/engine/observability/LangfuseAgentMiddlewareTest.java`

**Interfaces:**
- Consumes: Task 1 (`LangfuseSdkHandle`), Task 2 (`LangfusePayloadSerializer`, `SafeErrorRecorder`, `LangfuseUsageDetails`)
- Produces:
  - `TraceRequest` (`@Builder` record): `spanName`, `traceName`, `observationType`, `sessionId`, `userId`, `input`, `metadata`
  - `ModelCallTraceContext` (`@Builder` record): `modelName`, `apiStyle`, `responseModelSupplier`, `usageSupplier`, `requestId`, `metadata`
  - `AgentTracer`:
    - `static AgentTracer noop()`
    - `static AgentTracer forTesting(OpenTelemetry openTelemetry, String environment)`
    - `boolean isEnabled()`
    - `Span startSpan(TraceRequest request, Context parentContext)` / `Span startSpan(TraceRequest request)`
    - `void finishSpan(Span span, Object output, String level, String statusMessage)` / `void failSpan(Span span, Throwable failure)`
    - `<T> Mono<T> traceMono(TraceRequest request, Function<Span, Mono<T>> body)`
    - `Flux<ChatResponse> traceModelStream(ModelCallTraceContext context, List<Msg> messages, List<ToolSchema> tools, GenerateOptions options, Flux<ChatResponse> stream)`
    - `Model wrapModel(Model delegate, ModelCallTraceContext context)`
    - `LangfuseAgentMiddleware middleware(String agentName)`
    - `Context resolveDelegatedToolParent(String toolCallId)` (from OTel `Context.current()` tool-span map)
  - `LangfuseAgentMiddleware implements MiddlewareBase`: `order() == 20000`, `onAgent`, `onActing` (per-tool spans + `ToolSpanMap` context propagation).

- [ ] **Step 1: 写失败测试 `AgentTracerModelStreamTest` 与 `LangfuseAgentMiddlewareTest`**
  - 使用 `SdkTracerProvider` + `SimpleSpanProcessor.create(InMemorySpanExporter.create())`（`opentelemetry-sdk-testing`）。
  - `AgentTracerModelStreamTest`:
    - 验证正常流式模型调用产出 `generation` Span：包含真实 `modelName`、`gen_ai.provider.name`、`langfuse.observation.completion_start_time`（TTFT 非空且在 start/end 之间）、完整输入 messages+tools、完整流式拼装的 text + thinking + tool_calls、互斥 `usage_details`（支持 `usageSupplier` 优先于 `ChatUsage`）。
    - 验证异常流记录 `SafeErrorRecorder`（不含密钥）且 Span 仅结束一次；取消流记 `WARNING` 且 Span 结束。
    - 验证 `wrapModel` 转发 `getModelName()` 和 `getContextWindowSize()`。
    - 验证 `AgentTracer.noop()` 零开销直通。
  - `LangfuseAgentMiddlewareTest`:
    - 验证 `order() == 20000`。
    - 验证单工具调用、并行多工具调用各自产出独立 `tool` Span，携带完整 `input`/`output`、`gen_ai.tool.name`、`gen_ai.tool.call.id`。
    - 验证 `ERROR` → `ERROR`、`DENIED`/`INTERRUPTED` → `WARNING`、`onError`/`onCancel` 不泄漏未关闭 Span。
    - 验证单工具 `delegate_tasks` 与并行多工具含 `delegate_tasks` 时，内部子 Span 都能经 `resolveDelegatedToolParent(callId)` 精准挂在 `delegate_tasks` 工具 Span 下。
- [ ] **Step 2: 实现 `TraceRequest`、`ModelCallTraceContext`、`AgentTracer`、`TracedModel`、`LangfuseAgentMiddleware`**
- [ ] **Step 3: 运行测试验证通过**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=AgentTracerModelStreamTest,LangfuseAgentMiddlewareTest`
  - Expected: PASS

---

### Task 4: 挂载主对话、L2 自动压缩、派生子 Agent 与固定文档工作流

**Files:**
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/ModelRequestObservation.java` (只读包/公开访问器返回原始 `modelName`、`responseModel`、`apiStyle` 与 `TokenBreakdown`，不改原脱敏日志)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/SelectedTaskModel.java` (注入可选 `AgentTracer`；在 `dispatch` 内 `instanceof GeminiChatModel`/`OpenAIResponsesChatModel` 之后包装 `provider` 流并透传 `binding` + `observation` + `delegated`/`compaction` 标签)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/HarnessFactory.java` (新增接收可选 `LangfuseAgentMiddleware` 重载，保留旧重载兼容单测)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/sandbox/SandboxExecution.java` (透传可选 `LangfuseAgentMiddleware` 给 `HarnessFactory.sandboxAgent`)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/LeaseStream.java` (将 `AgentTracer` 透传到 `HarnessFactory` / `SandboxExecution` / `ContextCompactionMiddleware` / `DelegateTasksTool`)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/AgentScopeEngine.java` (注入 `AgentTracer`，在 `executeLease` 建立主任务 `dontskb.agent.run` 根 Span 并在 `try-with-resources` Scope 内执行，补齐完整输出/状态/元数据)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/context/ContextCompactionMiddleware.java` (注入可选 `AgentTracer`，在 L2 自动摘要调用处建 `dontskb.context.compaction` 子 Span 包裹 `forCompaction()` 模型调用)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/delegation/DelegateTasksTool.java` (注入可选 `AgentTracer`，在 `run` / `driveStream` 解析父 `delegate_tasks` 工具 Span、建立 `dontskb.subagent.<role>` 子 `agent` Span、在 `.contextWrite(...)` 处注入子 OTel Context 避免被 `Context.empty()` 抹掉，并给子 `ReActAgent` 挂载 `LangfuseAgentMiddleware`)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/workflow/DocumentWorkflowExecutor.java` (注入可选 `AgentTracer`，建 `dontskb.workflow.<type>` 根 Span)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/workflow/WorkflowModel.java` (注入可选 `AgentTracer` 传给 `SelectedTaskModel`)
- Test: `backend/agent/src/test/java/com/donts/backend/agent/infrastructure/engine/observability/AgentExecutionTracingIntegrationTest.java`

**Interfaces:**
- Consumes: Task 3 (`AgentTracer`, `LangfuseAgentMiddleware`, `TraceRequest`, `ModelCallTraceContext`)
- Produces: 4 条核心执行链路全量 OTel Trace 树（主对话、L2 压缩、派生子 Agent、固定文档工作流），且全部既有构造器保留兼容重载避免破坏旧测试。

- [ ] **Step 1: 写失败测试 `AgentExecutionTracingIntegrationTest`**
  - 使用 `InMemorySpanExporter` 覆盖：
    1. `SelectedTaskModel.dispatch` 使用真实模型名（绝非 `"selected-task-model"`）、保留 Gemini/Responses 终态校验、上报精确互斥 Token。
    2. `DelegateTasksTool` 子 Agent 在 `.contextWrite` 隔离下仍正确继承父 `delegate_tasks` Span 的 `traceId` 与 `parentSpanId`，子工具与子生成挂在子 Agent Span 下。
    3. `ContextCompactionMiddleware` 产出嵌套在父 Span 下的 `dontskb.context.compaction` Span。
    4. `DocumentWorkflowExecutor` 产出 `dontskb.workflow.<type>` 根 Span 并绑定 `sessionId` / `userId`。
- [ ] **Step 2: 实施 10 个引擎文件的轻量挂载改造**
  - 确保 `ModelRequestObservation` 暴露真实 `rawModelName`/`rawResponseModel`/`rawApiStyle`/`usageBreakdown` 给观测器而不改变其日志打印的 SHA-256 指纹字段。
- [ ] **Step 3: 运行测试与既有引擎单测回归**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=AgentExecutionTracingIntegrationTest,SelectedTaskModelTest,DelegateTasksToolTest,ContextCompactionMiddlewareTest,DocumentWorkflowExecutorTest`
  - Expected: PASS

---

### Task 5: 挂载 4 处后台/辅助直调模型入口

**Files:**
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/dto/CompactionSummaryRequest.java` (新增可选 `conversationId` 字段并保留原 5 参数构造器)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationCompactionService.java` (构造 `CompactionSummaryRequest` 时传入 `conversationId`)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/context/AgentConversationCompactionSummarizer.java` (注入可选 `AgentTracer`，建 `dontskb.conversation.compaction` 根 Span 并在 `strictTerminal` 判定后包裹 `model.stream(...)`)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/memory/AgentPreferenceAnalyzer.java` (注入可选 `AgentTracer`，建 `dontskb.memory.preference_review` 根 Span 并包裹 `model.stream(...)`)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/capture/AgentCaptureAiEnricher.java` (注入可选 `AgentTracer` 传给 `CaptureModelRunner`)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/capture/CaptureModelRunner.java` (建 `dontskb.capture.enrich` 根 Span；无工具路径包裹 `model.stream(...)`；联网 `ReActAgent` 路径在 `instanceof GeminiChatModel` + `wrapGeminiCompletion` 之后调用 `tracer.wrapModel(...)` 并给 `ReActAgent` 挂 `LangfuseAgentMiddleware`)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/publishing/AgentPublishingMetadataSuggestions.java` (注入可选 `AgentTracer`，建 `dontskb.publishing.metadata_suggest` 根 Span 并包裹 `model.stream(...)`)
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/AgentModelFactory.java` (新增返回 `Model` + `ModelConfiguration` 的只读辅助或解析真实模型名/协议，供 3 个调用方传入 `ModelCallTraceContext` 而不改变原 `create(...)` 签名)
- Test: `backend/agent/src/test/java/com/donts/backend/agent/infrastructure/engine/observability/BackgroundModelTracingTest.java`

**Interfaces:**
- Consumes: Task 3 (`AgentTracer`, `LangfuseAgentMiddleware`)
- Produces: 其余 4 类独立 LLM 调用全量接入 Langfuse（合计 8/8 覆盖）。

- [ ] **Step 1: 写失败测试 `BackgroundModelTracingTest`**
  - 用 `InMemorySpanExporter` 分别验证手动会话压缩（带 `langfuse.session.id = conversationId`）、后台记忆归并（带 `conversationId` / `taskId` / `messageId`）、收集卡片理解（无工具与联网 `ReActAgent` 双路径，带 `captureId`）和博客发布建议（带 `ownerId`）各自产出正确的根 Span + 子 `generation` Span（及联网路径下的 `tool` Span）。
- [ ] **Step 2: 实施 4 处入口挂载改造**
- [ ] **Step 3: 运行测试与既有后台单测回归**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=BackgroundModelTracingTest,AgentConversationCompactionSummarizerTest,ConversationCompactionServiceTest,AgentPreferenceAnalyzerTest,AgentCaptureAiEnricherTest,AgentPublishingMetadataSuggestionsTest`
  - Expected: PASS

---

### Task 6: 文档同步、全量质量门禁与 Langfuse Cloud 连通实测

**Files:**
- Modify: `backend/docs/dependencies.md`
- Modify: `backend/docs/agent-runtime.md`
- Modify: `backend/docs/development.md`
- Modify: `backend/docs/production-deployment.md`

- [ ] **Step 1: 同步更新 4 份后端文档**
  - 登记新增 OpenTelemetry 依赖、Langfuse 环境变量说明（本地 `agent-model.env` 与生产 `shared/backend.env`）、观测 Span 层级与安全边界。
- [ ] **Step 2: 运行后端全量格式、Checkstyle、单测与 ArchUnit**
  - Run: `cd backend && ./mvnw spotless:apply && ./mvnw -pl agent,backend-app test`
  - Run: `python3 -m unittest backend/scripts/tests/test_agent_config.py`
  - Run: `git diff --check`
  - Expected: 全量 PASS，0 Checkstyle/Spotless/ArchUnit 违规。
- [ ] **Step 3: Langfuse Cloud 实测验收（不打印任何密钥）**
  - 临时使用仓库 `backend/agent-model.env` 中的真实 `LANGFUSE_*` 配置，执行一次确定性实测命令向 Langfuse Cloud 推送一条验证 Trace（含 `agent` + `generation` + `tool` Span），确认 OTLP HTTP 返回成功且零报错。
- [ ] **Step 4: 最终独立代码审阅**
  - 派发独立审阅子代理核查本次全部差异，修复发现的问题并重跑受影响验证。
