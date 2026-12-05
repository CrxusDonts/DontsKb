# Agent Langfuse Cloud 全链路可观测性设计

日期：2026-12-05
适用范围：`backend/agent`、`backend/backend-app`、`backend/scripts/agent_config.py`、`backend/deploy/backend.env.example` 与后端文档

## 1. 背景与目标

当前 DontsKb 的个人 Agent 执行记录以面向前端展示和预算对账为主：

- `agent_execution_items` 只存截断且脱敏后的工具参数（`4 KiB`）、返回值（`16 KiB`）与助手输出片段（`64 KiB`），不记录送入模型的完整 System Prompt、历史消息与工具定义。
- `ModelRequestObservation` 仅在应用日志输出 SHA-256 指纹与 Token/耗时计数；`application.yaml` 将 `io.agentscope` 日志固定为 `OFF`，`HarnessFactory` 关闭了 `enableAgentTracingLog(false)`。
- 派生子 Agent 的步骤与父任务未形成统一调用树；会话手动压缩、后台记忆归并、收集卡片理解、发布摘要与固定文档工作流等直接调用 `AgentModelFactory` 的路径完全不在任务时间线内。

本次引入 **Langfuse Cloud** 作为 Agent 全链路可观测性后端，使用户能在 Langfuse UI 中按会话（Session）、账号（User）、任务运行（Trace）完整回看每次推理的真实 Prompt、思考过程、模型输出、工具参数与返回值、首字延迟（TTFT）、耗时、Token 拆分与失败现场。

### 目标（Goals）

1. **全链路覆盖 8 类 LLM 调用**：
   - 主对话任务（`AgentScopeEngine` + `SelectedTaskModel` + 工具调用）
   - 任务内 L2 自动上下文压缩（`ContextCompactionMiddleware` + `SelectedTaskModel.forCompaction()`）
   - 派生子 Agent（`DelegateTasksTool` + `ReActAgent` + `SelectedTaskModel.forDelegation()`）
   - 固定文档工作流（`DocumentWorkflowExecutor` + `WorkflowModel`）
   - 手动会话压缩摘要（`AgentConversationCompactionSummarizer`）
   - 后台记忆偏好归并（`AgentPreferenceAnalyzer`）
   - 收集卡片 AI 理解（`CaptureModelRunner`，含单轮调用与 Tavily `ReActAgent`）
   - 博客发布元数据建议（`AgentPublishingMetadataSuggestions`）
2. **全量、不脱敏的业务内容上报**：上报完整 System Prompt、对话消息、工具定义、思考文本、助手回复、工具入参与返回值，不做文本截断或敏感词替换（仅对二进制图片/数据块做结构化占位，避免单条 OTLP 请求体超限）。
3. **准确的模型名、TTFT 与 Token 拆分**：上报真实模型名（`config.modelName()` 而非 `"selected-task-model"`）、流式首包时刻（`completion_start_time`）以及互斥分桶的 `usage_details`（避免缓存命中和思考 Token 被重复计费）。
4. **无缝承接现有环境变量**：直接兼容用户在 `backend/agent-model.env` 和服务器 `shared/backend.env` 中配置的 `LANGFUSE_BASE_URL`、`LANGFUSE_PUBLIC_KEY`、`LANGFUSE_SECRET_KEY`（以及可选 `BACKEND_AGENT_LANGFUSE_*` 覆写），直连 Langfuse Cloud，无需经过 `ops/cf-proxy`。

### 非目标（Non-Goals）

- 不改造 Web 或 Flutter 前端页面，不在「设置」页面新增账号级 Langfuse 配置。
- 不新增或修改 PostgreSQL 表结构（零 Flyway 迁移）。
- 不接入 `com.langfuse:langfuse-java` 管理 API（Prompt Hub / Dataset / Evaluation Score）。
- 不接入 `ops/cf-proxy` 代理转发（后端直连 Langfuse Cloud）。
- 不采集非 Agent 的 Spring Web HTTP 接口、Tomcat、Redis 或 JDBC/SQL 链路。
- 不跨人工审批暂停（不同 `runId`）拼接同一条 OpenTelemetry `traceId`；同一次会话的多次运行通过 `langfuse.session.id = conversationId` 在 Langfuse Session 视图中聚合。

### 反目标（Anti-Goals）

- **绝不阻断或拖慢业务**：Langfuse 不可达、超时、限流、队列满或配置错误时必须异步静默丢弃并限频记日志，不得影响 Agent 执行、审批提交或数据库事务。
- **绝不破坏模型协议分支**：不得破坏 `SelectedTaskModel`、`CaptureModelRunner`、`AgentConversationCompactionSummarizer`、`ContextCompactionMiddleware` 与 `TaskExecutionMiddleware` 中对 `instanceof GeminiChatModel` / `OpenAIResponsesChatModel` 的识别逻辑。
- **绝不泄露运行凭据**：模型 API Key、用户登录 Bearer Token、数据库/代理密钥、Langfuse Secret Key 禁止进入 Span 属性、事件或应用日志；真实密钥禁止提交进 Git。
- **绝不违反仓库架构守卫**：通过 `ArchitectureTest`、Checkstyle（`checkstyle.xml` 与 `checkstyle-agent.xml`，含禁止 `var`、字段/类型 Javadoc、圈复杂度 ≤ 20）与 Spotless。

## 2. 方案选型（Approaches）

| 方案 | 说明与取舍 | 结论 |
| --- | --- | --- |
| **方案 A（已选）**：独立 `OpenTelemetrySdk` Bean + 模型流统一埋点 + 轻量 Agent/Tool 中间件 | 在 `agent/infrastructure/engine/observability` 独立装配 `OpenTelemetrySdk`（`BatchSpanProcessor` + `OtlpHttpSpanExporter`），不注册全局 OTel 也不采集 Web/JDBC 噪声；在 `SelectedTaskModel` 与非托管直调入口统一包生成 Span，在 `HarnessFactory` / `DelegateTasksTool` / `CaptureModelRunner` 挂载自定义中间件拆出单工具 Span。代码集中、零无关 Span 额度浪费、8 类调用全覆盖。 | **采用** |
| **方案 B**：引入 `spring-boot-starter-opentelemetry` 自动装配 + 仅挂自定义 AgentScope 中间件 | 少写少量 SDK 装配代码，但 Spring Boot 自动装配默认采集全部 Web HTTP 与数据库 Span，需维护反向排重规则避免污染 Langfuse 额度；且只靠 `MiddlewareBase.onModelCall` 拿不到真实模型名（`SelectedTaskModel.getModelName()` 为常量）和 5 类非 Harness 后台调用。 | 弃用 |
| **方案 C**：裸挂 AgentScope 内置 `OtelTracingMiddleware` | `agentscope-core 2.0.5` 内置中间件只写消息条数和 Token，完全不记录 Prompt、模型输出与工具参数/返回值，且合并整批工具为单 Span、无 `session.id`/`user.id`、漏掉直调链路，与「全量上报」目标直接冲突。 | 弃用 |

## 3. 依赖与配置设计

### 3.1 Maven 依赖

Spring Boot `4.1.2` BOM 已内置 `<opentelemetry.version>1.62.0</opentelemetry.version>`，与 `agentscope-core:2.0.5` 传递的 `io.opentelemetry:opentelemetry-api:1.62.0` 完全一致。

在 `backend/agent/pom.xml` 新增（版本由父 Spring Boot BOM 统一管理，不重复写 `<version>`）：

- `io.opentelemetry:opentelemetry-sdk`（compile）
- `io.opentelemetry:opentelemetry-exporter-otlp`（compile，显式 `<exclusion>` 排除 `io.opentelemetry:opentelemetry-exporter-sender-okhttp`，避免与 `google-genai` / E2B 锁定的 OkHttp 版本冲突）
- `io.opentelemetry:opentelemetry-exporter-sender-jdk`（runtime，复用 Java 25 原生 `java.net.http.HttpClient`）
- `io.opentelemetry:opentelemetry-sdk-testing`（test，用于确定性 `InMemorySpanExporter` 单元测试）

同时同步更新 `backend/docs/dependencies.md` 的依赖登记表。

### 3.2 配置属性与环境变量兼容

新增 `@ConfigurationProperties(prefix = "backend.agent.langfuse")` 配置类 `LangfuseTracingProperties`（位置：`com.donts.backend.agent.infrastructure.engine.observability`）：

| 属性 | `application.yaml` 绑定 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `enabled` | `${BACKEND_AGENT_LANGFUSE_ENABLED:}` | `null`（自动判断） | 为 `false` 时强制关闭；为 `true` 或 `null` 时，仅当 `baseUrl`、`publicKey`、`secretKey` 均非空才启用。测试环境若需强制隔离可置 `false`。 |
| `baseUrl` | `${BACKEND_AGENT_LANGFUSE_BASE_URL:${LANGFUSE_BASE_URL:}}` | `""` | 支持根地址（如 `https://cloud.langfuse.com` / `https://us.cloud.langfuse.com`）或完整 OTLP 路径；归一化去除末尾 `/`，若未以 `/api/public/otel/v1/traces` 结尾则追加 `/api/public/otel/v1/traces`（若以 `/api/public/otel` 结尾则追加 `/v1/traces`）。生产默认要求 `https://`，仅当 `backend.agent.allow-loopback-http=true` 时放行回环 `http://127.0.0.1` / `http://[::1]`（供本地 HTTP 契约测试使用）。 |
| `publicKey` | `${BACKEND_AGENT_LANGFUSE_PUBLIC_KEY:${LANGFUSE_PUBLIC_KEY:}}` | `""` | Langfuse Project Public Key（`pk-lf-...`）。 |
| `secretKey` | `${BACKEND_AGENT_LANGFUSE_SECRET_KEY:${LANGFUSE_SECRET_KEY:}}` | `""` | Langfuse Project Secret Key（`sk-lf-...`）；`toString()` 必须脱敏，禁止打印。 |
| `environment` | `${BACKEND_AGENT_LANGFUSE_ENVIRONMENT:${LANGFUSE_TRACING_ENVIRONMENT:}}` | `""` | 非空时写入资源与 Span 属性 `langfuse.environment`（例如 `local`、`production`）。 |
| `exportTimeout` | `${BACKEND_AGENT_LANGFUSE_EXPORT_TIMEOUT:10s}` | `10s` | 单次 OTLP HTTP 导出超时。 |
| `scheduleDelay` | `${BACKEND_AGENT_LANGFUSE_SCHEDULE_DELAY:2s}` | `2s` | `BatchSpanProcessor` 刷新周期。 |
| `maxQueueSize` | `${BACKEND_AGENT_LANGFUSE_MAX_QUEUE_SIZE:2048}` | `2048` | 有界内存队列上限，满时丢弃新 Span，绝不阻塞业务线程。 |
| `maxExportBatchSize` | `${BACKEND_AGENT_LANGFUSE_MAX_EXPORT_BATCH_SIZE:64}` | `64` | 单批导出最大 Span 数，控制单次 HTTP 请求体大小。 |

### 3.3 本地启动脚本与生产部署配置边界

- **本地开发 (`backend/scripts/agent_config.py`)**：将 `LANGFUSE_BASE_URL`、`LANGFUSE_PUBLIC_KEY`、`LANGFUSE_SECRET_KEY`、`LANGFUSE_TRACING_ENVIRONMENT` 加入 `read_agent_file` 与 `load_agent_config` 的白名单，确保用户写入 `backend/agent-model.env` 的标准 Langfuse 变量无需改名即可透传给 Java 进程；同步补充 `backend/scripts/tests/test_agent_config.py`。
- **生产部署模板 (`backend/deploy/backend.env.example`)**：追加带注释的可选 Langfuse Cloud 配置段落（`LANGFUSE_BASE_URL`、`LANGFUSE_PUBLIC_KEY`、`LANGFUSE_SECRET_KEY`、`LANGFUSE_TRACING_ENVIRONMENT=production`），同步更新 `backend/docs/production-deployment.md`、`backend/docs/development.md` 与 `backend/docs/agent-runtime.md`。
- **GitHub Actions 与生产服务器**：`.github/workflows/deploy-backend.yml` 仅持有 SSH 凭据，不托管业务应用环境变量；生产运行变量统一由服务器 `<DEPLOYMENT_ROOT>/shared/backend.env` 经 `backend/deploy/compose.yaml` 的 `env_file` 注入。真实密钥不得写入 Git 或 GitHub Actions YAML；代码上线阶段若用户授权操作生产服务器，再将对应 3 项变量写入服务器 `shared/backend.env`（权限 `600`）并确认不回显。

## 4. 架构与核心组件设计

全部新增类统一归属 `com.donts.backend.agent.infrastructure.engine.observability`（位于 `infrastructure.engine..` 内，满足 `ArchitectureTest.agentScopeSdkMustStayInExplicitAdapters`、`agentTypesUseFeaturePackages` 与 `agentApplicationMustNotDependOnInfrastructureOrAgentScope`；所有 JSON 序列化统一使用 `com.donts.backend.common.json.JsonUtils`，不引入 `tools.jackson.*`）。

### 4.1 组件职责

1. **`LangfuseObservabilityConfiguration`**（Spring `@Configuration`）
   - 根据 `LangfuseTracingProperties`（及 `backend.agent.allow-loopback-http`）构建受管 `LangfuseSdkHandle`（`AutoCloseable`，Spring `destroyMethod = "close"`）。
   - **配置校验与降级策略**：未启用、凭据不完整，或 `baseUrl` 格式非法 / 非 `https://`（且未开启 `allow-loopback-http`）时，绝不阻断 Spring Boot 启动或 `/health/ready` 上线健康检查；统一打印一条不含密钥的 `WARN`（未配置则 `INFO`）日志并降级为 `OpenTelemetry.noop()`，不启动导出线程、不触发任何网络访问。URL 与启用判定逻辑保持纯函数，便于单测确定性覆盖。
   - 启用时构造独立 `OpenTelemetrySdk`（**不调用** `buildAndRegisterGlobal()`）：
     - `OtlpHttpSpanExporter`：`endpoint = normalizedTracesUrl`，`compression = "gzip"`，`timeout = exportTimeout`，请求头固定携带 `Authorization: Basic <Base64(publicKey + ":" + secretKey)>` 与 `x-langfuse-ingestion-version: 4`。
     - `BatchSpanProcessor`：配置 `scheduleDelay`、`maxQueueSize`、`maxExportBatchSize`、`exporterTimeout`。
     - `SdkTracerProvider`：配置 `Resource`（`service.name = "donts-backend"`，非空时加 `deployment.environment.name`），`SpanLimits` 将 `maxAttributeValueLength` 设为宽松值（如 `2_097_152` 字符）以免正常长 Prompt / 长代码工具结果被 OTel SDK 默认截断。
     - 优雅停机 `close()`：调用 `forceFlush()`（超时 `5s`）后 `shutdown()`。
   - 启用时幂等注册一次 `ContextPropagationOperator.builder().build().registerOnEachOperator()`（仅在当前 JVM 尚未注册时执行，随 `agentscope-core` 已有依赖 `opentelemetry-reactor-3.1` 提供），保证 Reactor 异步链与虚拟线程切换时父子 Span 上下文不丢失。

2. **`AgentTracer`**（Spring `@Component`，提供 `AgentTracer.noop()` 静态工厂供脱离 Spring 容器的单测默认使用）
   - 持有 `Tracer`、是否启用开关及 `environment` 标签；关闭时所有追踪方法直接透传执行，零 Span 分配。
   - 提供四类受控包装能力：
     - **任务/工作流/后台同步根 Span**：`traceCallable(TraceRequest, Callable<T>)` / `startTrace(TraceRequest)`，建立顶层或嵌套 Span，自动设置 `langfuse.observation.type`、`langfuse.session.id`、`langfuse.user.id`、`langfuse.environment`、`langfuse.trace.name`、`langfuse.observation.input` 及 `langfuse.observation.metadata.*`，并在退出时写入 `output`、状态码与异常。
     - **异步 `CompletableFuture` / `Mono` 根 Span**：用于 `AgentConversationCompactionSummarizer` 等返回反应式/Future 的入口，将 Span 生命周期绑定到 `Mono` 完成/错误/取消信号并用 `ContextPropagationOperator.runWithContext(...)` 注入下游。
     - **模型生成流追踪**：`traceModelStream(ModelCallTraceContext, List<Msg>, List<ToolSchema>, GenerateOptions, Flux<ChatResponse>)`，直接包装底层 `Flux<ChatResponse>`，**不改变原始 `Model` 实例类型**，彻底规避 `instanceof GeminiChatModel` / `OpenAIResponsesChatModel` 失效问题。
     - **托管 `Model` 装饰器**：`wrapModel(Model delegate, ModelCallTraceContext)`，仅供 `CaptureModelRunner` 传入 `ReActAgent` 时在 `instanceof GeminiChatModel` 与 `wrapGeminiCompletion` 之后包装（内部转发 `getModelName()`、`getContextWindowSize()` 并委托 `traceModelStream`）。
     - **失败诊断与凭据保护（工程裁定）**：Span 报错时不直接调用裸 `span.recordException(e)` 暴露原始上游异常正文/堆栈，而通过专用 `SafeErrorRecorder` 记录异常类名、HTTP 状态码 / `ErrorCode` / `IncompleteModelOutputException.Reason` 与经凭据过滤后的异常消息（在 `TraceText.scrub` 基础上补充过滤 Gemini `AIza...`、Langfuse `pk-lf-`/`sk-lf-`、`x-goog-api-key`、`x-api-key`、`X-Proxy-Authorization` 等凭据片段，同时**不删改**正常业务文本和 HTTP 400/429/500 参数错误说明），既保留排障现场又严守不泄露运行凭据的反目标。

3. **`LangfuseAgentMiddleware`**（`implements MiddlewareBase`，`order() = 20000`）
   - 在 AgentScope `2.0.5` 中，`MiddlewareBase.order()` 数值越大越靠洋葱最外层（先执行）；设 `order() = 20000` 可确保位于 `TaskExecutionMiddleware`（`10000`）与 `ContextCompactionMiddleware`（`5000`）之外，从而同时捕获 ACL 拒绝、预算耗尽、主动取消与防空转中止。
   - 挂载于主任务 `HarnessFactory`（普通与沙箱）、派生子 Agent（`DelegateTasksTool`）以及联网收集理解 `ReActAgent`（`CaptureModelRunner`）。
   - **`onAgent`**：读取当前线程或 Reactor `ContextView` 中的父 OTel Context（若外层已建根 Span 则以其为父，否则建独立 `agent` Span），并通过 `ContextPropagationOperator.runWithContext` 透传到整个 AgentScope 事件流。
   - **`onActing`（工具拆分与耗时边界，工程裁定）**：遍历 `input.toolCalls()`，为**每一个 `ToolUseBlock`** 单独创建一个 `tool` Span（`langfuse.observation.type = "tool"`、`gen_ai.operation.name = "execute_tool"`、`gen_ai.tool.name`、`gen_ai.tool.call.id`、`langfuse.observation.input` = 完整参数 JSON）：
     - 若批次内仅 1 个工具调用，将 `next.apply(input)` 放在该工具 Span 的 OTel Context 下执行（例如 `delegate_tasks` 单独调用时，其内部派生的子 Agent Span 自动挂在 `delegate_tasks` 工具 Span 之下）；若同一批次并行调用多个工具，各工具 Span 并列挂在当前 Agent Span 下，并通过 `Context` 传递 `Map<toolCallId, Span>` 供 `DelegateTasksTool` 按当前 `toolCallId` 精准挂接子 Agent Span（找不到时退回当前 Agent Span）。
     - 监听 `ToolResultTextDeltaEvent` 累积完整返回值文本，遇到 `ToolResultDataDeltaEvent` 写入结构化二进制占位说明，在 `ToolResultEndEvent` 时写入 `langfuse.observation.output`、结束状态（`SUCCESS` → `DEFAULT`，`ERROR` → `ERROR`，`DENIED`/`INTERRUPTED` → `WARNING`）并结束该工具 Span。
     - **并行工具耗时说明**：AgentScope `2.0.5` 的 `ReActAgent.runToolBatch` 会等待同一批次全部并行工具完成后再顺序派发 `ToolResultEndEvent`，因此多工具并行批次内各 `tool` Span 共享批次结束时刻；为避免侵入 `HarnessFactory`、`SandboxToolBindings` 与各 `Toolkit` 装配链路，本次不额外逐个包装 `AgentTool.callAsync`（单工具调用保持精确耗时；`delegate_tasks` 内部并行子 Agent 由各自独立的子 `agent` Span 精确记录独立起止耗时）。
     - 在 `doOnComplete` / `doOnError` / `doOnCancel` 兜底关闭尚未结束的工具 Span，杜绝 Span 泄漏。

4. **`LangfusePayloadSerializer`**（包内工具类，纯静态方法，使用 `JsonUtils`）
   - **消息序列序列化**：将 `List<Msg>` 转为 Langfuse Chat UI 原生可渲染的消息数组（`role`、`content`、助手 `tool_calls`、工具返回 `tool_call_id` + `name` + `content`）；若有 `ToolSchema` 列表，将输入包装为 `{"messages": [...], "tools": [...]}`（无工具时直接输出 `messages` 数组），让 Langfuse 聊天面板直接可读。
   - **流式响应拼装**：逐包累积 `TextBlock`、`ThinkingBlock` 与 `ToolUseBlock`（复用 AgentScope `ToolCallsAccumulator` 拼接流式工具参数 JSON），输出统一结构（含 `role: "assistant"`、`content`、`thinking`、`tool_calls`、`finish_reason`）。
   - **二进制块占位**：遇到 `ImageBlock` 或 `DataBlock`（包含 `Base64Source` 或大字节流）时，不序列化原始 Base64 字节，替换为 `{"type": "image", "media_type": ..., "source": "base64", "omitted_bytes": ...}` 或对应 URL 引用，确保文本内容 100% 完整且 OTLP 载荷可控。

### 4.2 Span 层级与属性规范

#### 主任务 Trace 树示意

```text
dontskb.agent.run [agent]  (session.id = conversationId, user.id = ownerId)
├── chat <real-model-name> [generation]  (第 1 轮推理，含完整 messages + tools + thinking + tool_calls + TTFT + usage)
├── execute_tool search_knowledge [tool] (完整参数 + 完整返回)
├── execute_tool delegate_tasks [tool]
│   ├── dontskb.subagent.<role> [agent]
│   │   ├── chat <real-model-name> [generation]
│   │   └── execute_tool read_document [tool]
│   └── dontskb.subagent.<role> [agent]
│       └── chat <real-model-name> [generation]
├── dontskb.context.compaction [span]    (任务内 L2 自动压缩)
│   └── chat <real-model-name> [generation]
└── chat <real-model-name> [generation]  (最终答复)
```

#### 核心属性映射

| 类别 | 属性键 | 来源与格式 |
| --- | --- | --- |
| Trace 维度（根 Span 设置） | `langfuse.session.id`、`langfuse.user.id`、`langfuse.trace.name`、`langfuse.environment` | `conversationId`（收集卡片用 `captureId`，发布建议可空）、`ownerId`、固定场景名、配置环境名 |
| 通用 Observation | `langfuse.observation.type`、`langfuse.observation.input`、`langfuse.observation.output`、`langfuse.observation.level`、`langfuse.observation.status_message` | `agent` / `generation` / `tool` / `span`；完整 JSON 字符串；`DEFAULT` / `WARNING` / `ERROR` |
| 模型生成（Generation） | `gen_ai.operation.name = "chat"`、`gen_ai.provider.name`、`gen_ai.request.model`、`gen_ai.response.model`、`langfuse.observation.model.name`、`langfuse.observation.model.parameters` | 真实模型名（`config.modelName()`）与提供商响应版本（若有）、协议映射 `"google"` / `"openai"`、请求参数 JSON（`max_tokens`、`temperature`、`reasoning_effort`、`top_p`、`api_style`） |
| 首字延迟（TTFT） | `langfuse.observation.completion_start_time` | 收到首个非空 `TextBlock` / `ThinkingBlock` / `ToolUseBlock` 增量时的 UTC ISO-8601 时间戳 |
| Token 互斥用量 | `langfuse.observation.usage_details`（JSON）+ `gen_ai.usage.input_tokens` / `gen_ai.usage.output_tokens` | 优先取 `ModelRequestObservation` 的真实 wire 细项（Gemini `promptTokenCount + toolUsePromptTokenCount`、`cachedContentTokenCount`、`candidatesTokenCount`、`thoughtsTokenCount`），否则取 `ChatUsage`。按互斥分桶输出：`input = max(0, totalInput - cached)`、`input_cache_read = cached`（大于 0 时写入）、`output = max(0, totalOutput - reasoning)`、`output_reasoning = reasoning`（大于 0 时写入）、`total = totalInput + totalOutput`，避免 Langfuse 费用计算重复累计。 |
| 业务元数据 | `langfuse.observation.metadata.<key>` | `task_id`、`run_id`、`request_id`、`goal_revision`、`approval_mode`、`sandbox_enabled`、`delegated`、`compaction`、`finish_reason`、`outcome` 等，严禁放入任何密钥或令牌。 |

### 4.3 八类调用点挂载清单

| 调用场景 | 入口类 | 根/父 Span | Generation 与 Tool 挂载方式 |
| --- | --- | --- | --- |
| 1. 主对话任务 | `AgentScopeEngine.executeLease` | `dontskb.agent.run`（`agent`），`sessionId = lease.conversationId()` | `HarnessFactory` 挂载 `LangfuseAgentMiddleware`；`SelectedTaskModel.dispatch` 内部用 `AgentTracer.traceModelStream` 包装 `provider` 并传递真实 `ModelRequestBinding` + `ModelRequestObservation` |
| 2. L2 自动压缩 | `ContextCompactionMiddleware` | `dontskb.context.compaction`（`span`，嵌套在主任务下） | 复用 `SelectedTaskModel.forCompaction()`，标记 `metadata.compaction = true` |
| 3. 派生子 Agent | `DelegateTasksTool` | `dontskb.subagent.<role>`（`agent`，嵌套在 `delegate_tasks` 工具 Span 下） | 子 `ReActAgent` 挂载 `LangfuseAgentMiddleware`；复用 `SelectedTaskModel.forDelegation(...)` |
| 4. 固定文档工作流 | `DocumentWorkflowExecutor.run` | `dontskb.workflow.<type>`（`agent`），`sessionId = lease.conversationId()` | `WorkflowModel` 复用 `SelectedTaskModel` |
| 5. 手动会话压缩 | `AgentConversationCompactionSummarizer.summarize` | `dontskb.conversation.compaction`（`span`），`CompactionSummaryRequest` 新增可选 `conversationId` 绑定 `sessionId` | 在 `invokeModel` 中 `strictTerminal` 判定之后，用 `AgentTracer.traceModelStream` 包装 `model.stream(...)` |
| 6. 后台记忆归并 | `AgentPreferenceAnalyzer.analyze` | `dontskb.memory.preference_review`（`span`），`sessionId = source.conversationId()` | 在 `analyze` 中用 `AgentTracer.traceModelStream` 包装 `model.stream(...)` |
| 7. 收集卡片 AI 理解 | `CaptureModelRunner` | `dontskb.capture.enrich`（`agent`），`sessionId = request.captureId()` | 无工具路径包装 `model.stream(...)`；联网 `ReActAgent` 路径在 `instanceof GeminiChatModel` 与 `wrapGeminiCompletion` 之后用 `AgentTracer.wrapModel(...)` 包装并给 `ReActAgent` 挂载 `LangfuseAgentMiddleware` |
| 8. 发布元数据建议 | `AgentPublishingMetadataSuggestions.suggest` | `dontskb.publishing.metadata_suggest`（`span`），`userId = owner` | 用 `AgentTracer.traceModelStream` 包装 `model.stream(...)` |

说明：`AgentModelFactory` 与 `ModelRequestObservation` 只需提供包级/只读访问器暴露原始 `modelName`、`apiStyle` 与精确 Token 细项供 `SelectedTaskModel` / `AgentTracer` 使用（不改变 `ModelRequestObservation` 原有的脱敏应用日志行为）。原有构造器保留兼容性重载（默认 `AgentTracer.noop()`），以免破坏既有大量单元测试。

## 5. 测试与验收边界

1. **后端确定性单测（无外网、无 Docker）**：
   - `LangfuseTracingPropertiesTest`：验证 `LANGFUSE_*` 与 `BACKEND_AGENT_LANGFUSE_*` 优先级、URL 归一化、HTTPS 校验、禁用覆盖与 `secretKey` 脱敏 `toString()`。
   - `LangfusePayloadSerializerTest`：验证完整文本/思考/工具调用不脱敏保留、`ImageBlock`/`DataBlock` 占位替换、工具 schema 序列化；以及 `SafeErrorRecorder` 对常见密钥片段（`sk-`、`AIza...`、`pk-lf-`/`sk-lf-`、`Bearer`、`x-goog-api-key`）的过滤与普通错误详情保留。
   - `AgentTracerModelStreamTest`（基于 `InMemorySpanExporter`）：验证 `generation` Span 含真实模型名、TTFT、完整输入输出、互斥 `usage_details`（Gemini 含 thinking+cached、Responses 含 cached+reasoning 均无双计）、异常与取消态处理。
   - `LangfuseAgentMiddlewareTest`（基于 `InMemorySpanExporter`）：验证单工具独立 Span、并行多工具 Span、工具报错/取消时无泄漏、子 Agent 父子层级关系。
   - `LangfuseOtlpExporterHttpTest`（基于 JDK `com.sun.net.httpserver.HttpServer` + `allowLoopbackHttp=true`）：验证真实 `OtlpHttpSpanExporter` 发送 `POST /api/public/otel/v1/traces`、`Authorization: Basic ...`、`x-langfuse-ingestion-version: 4` 与 gzip/protobuf 载荷，以及目标不可达/返回 `500` 时业务流完全不受影响。
   - 回归验证：运行 `./mvnw -pl agent,backend-app test`（覆盖既有 `SelectedTaskModel`、压缩、子 Agent、收集、工作流单测与 `ArchitectureTest`）、Checkstyle、Spotless，以及 `python3 -m unittest backend/scripts/tests/test_agent_config.py`。
2. **Langfuse Cloud 实测验收**：
   - 借助用户已写入 `backend/agent-model.env` 的真实凭据，在隔离单次验证中向 Langfuse Cloud 发送一条测试 Trace 或执行一次真实对话（绝不打印任何密钥），验证 Langfuse Cloud 返回 HTTP 200 且 Trace 在项目后台可见。

## 6. 留给实现阶段决定的细节

以下实现细节由后续计划与实现阶段自行敲定，不改变对外契约：

- `AgentTracer` 与内部 Span 状态辅助记录的具体拆分粒度和包内类名（保持 Checkstyle 圈复杂度 ≤ 20 与完整 Javadoc）。
- 导出失败日志的简单节流策略（如依赖 OTel SDK 自身限流或包内轻量日志级别控制，避免 Langfuse 短时故障刷爆日志）。
- `CompactionSummaryRequest` 新增 `conversationId` 时同步补齐旧 5 参数便捷构造以减少测试改动面。
