# Agent 记忆混合检索（pgvector + Embedding）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 DontsKb 的 Agent 记忆冷层（跨会话 `memory(action="recall")` 与超额个人记忆 `memory(action="list")`）落地两层模型服务架构下的账号级 Embedding 配置（在「设置 → 模型服务 → 默认模型」引用既有服务商，无重复密钥表单）、`pgvector 0.8.2` 后台异步向量化与 `pg_trgm + pgvector + RRF + 时间衰减` 混合检索，同时将「设置 → Agent」重构为 3 标签页并补齐记忆搜索、OpenAPI、Web 与 Flutter 设置页及备份恢复兼容。

**Architecture:** 新增 `V4__memory_hybrid_embeddings.sql` 创建精简 7 列配置表（`agent_embedding_settings` / `agent_embedding_operations`）与解耦向量表（`agent_memory_embeddings` / `agent_episode_embeddings`，按 768/1024/1536/3072 维建部分 `halfvec` HNSW 表达式索引）。`EmbeddingConfigResolver` 统一从所引用的 `ModelProvider` 解析协议/地址/密钥/代理，经 `OutboundTargetPolicy` + OkHttp DNS 钉扎与出站代理调用 OpenAI 兼容或 Gemini 原生 Embedding API；`MemoryEmbeddingWorker` 在后台分批回填与按指纹重算；检索层在只读事务内设置 `hnsw.iterative_scan = 'relaxed_order'`，将稀疏路与稠密路通过 RRF（$k=60$）及情景 30 天时间衰减融合，异常或未启用时无缝回退 `pg_trgm`。

**Tech Stack:** Java 25, Spring Boot 4, MyBatis, PostgreSQL 16/17 + `pgvector 0.8.2` (`halfvec` HNSW), OkHttp, Guava Cache, OpenAPI 3 + `@dontskb/api-client`, React/TypeScript (`apps/web`), Flutter/Dart (`apps/flutter_client`).

**Spec:** `docs/superpowers/specs/2026-12-06-memory-hybrid-retrieval-design.md`

## Global Constraints

- 单生产源文件 <= 600 行（后端 Checkstyle `FileLength`，Web/Flutter `corepack pnpm check:file-length`），后端 Checkstyle `CyclomaticComplexity <= 20`、`code-quality` 与 `agent-conventions` 0 违规，Spotless 0 违规。
- 不修改已应用的 `V1`、`V2`、`V3` 迁移；仅新增 `V4__memory_hybrid_embeddings.sql`，不新增 Maven 向量客户端依赖（使用 `CAST(#{vector} AS vector)` / `halfvec`）。
- 通用工具复用 JDK 25 / Spring / `commons-lang3` / `guava` / `OutboundTargetPolicy` / `ModelCredentials` / `OutboundProxyResolver`，不新增泛型 `*Utils` 类；不在方法参数内嵌套 Builder 调用（`ProductionExpressionStyleTest`）。
- 严禁在 API 响应、日志、Langfuse 追踪或异常消息中输出明文 API Key；复用模型服务商时仅存 `provider_id`，不复制密文或明文。
- 热层前 100 条 / 12,000 字个人偏好保持全量直注；Embedding 未配置、关闭或超时（5s）时检索必须无缝降级为 `pg_trgm` + 时间衰减，不报错。
- 生产部署前须由 `admin` 在生产库 `dontskb` 预执行 `CREATE EXTENSION IF NOT EXISTS vector;`。

## Review Focus

1. **被复用的模型服务商在「设置 → 模型服务」中被尝试归档或修改 `baseUrl` / `apiStyle`**：若服务商正被当前账号启用的向量检索引用，归档请求必须被拦截并给出明确提示；若服务商 `baseUrl` / `apiStyle` 被修改，查询必须立即感知 `embedding_fingerprint` 变化，绝不混查旧向量或抛出 500，平滑降级并由后台 Worker 按新指纹自动重算。→ 覆盖于 Task 3、Task 4、Task 5。
2. **自定义服务商指向内网 IP（如 `172.21.16.16`、`127.0.0.1`、`169.254.169.254`）或 DNS Rebinding 域名并触发 `POST /api/v1/agent/embedding-settings/test`**：必须在连接前经 `OutboundTargetPolicy` 阻断，不能发生真实内网建连，且错误码不回显内网探测细节。→ 覆盖于 Task 2、Task 3。
3. **非主流原生维度模型（如 512 维或 2048 维，不在 768/1024/1536/3072 部分 HNSW 索引内）**：`dimensions` 留空时也能正常入库、记录实际维度与指纹，并走 B-Tree + 精确 `vector` 余弦检索而非报错。→ 覆盖于 Task 5。
4. **纯 1 字符英文噪音（`"How did I fix a bug in Redis?"`）与 2 字符技术专名（`"Go"` / `"AI"` / `"PR"`）在降级模式下的稀疏召回**：丢弃 1 字符 ASCII 词，2 字符 ASCII 词走词边界正则 `\m...\M`，防止 `LIKE '%a%'` 误命中且不丢短专名。→ 覆盖于 Task 5。
5. **生产非 superuser（`dontskb`）向已由 `admin` 预装 `vector` 扩展的空库执行 `maintenance.py restore`**：`MaintenanceDatabase` 空库检查必须放行 `vector`/`pg_trgm` 扩展自有对象且 `pg_restore` 不因 `COMMENT ON EXTENSION` 中止。→ 覆盖于 Task 1。

---

### Task 1: `V4` pgvector 迁移、备份恢复兼容与测试/开发镜像升级

**Files:**
- Create: `backend/backend-app/src/main/resources/db/migration/V4__memory_hybrid_embeddings.sql`
- Create: `backend/docker/postgres-pgvector.Dockerfile`
- Modify: `backend/compose.dev.yaml`
- Modify: `backend/backend-app/src/main/java/com/donts/backend/maintenance/MaintenanceDatabase.java:76-94`
- Modify: `backend/scripts/ops/maintenance.py:60-78`
- Modify: `backend/backend-app/src/test/java/com/donts/backend/bootstrap/MigrationBaselineContractTest.java`
- Modify: `backend/backend-app/src/test/java/com/donts/backend/integration/MaintenanceIT.java`
- Modify: 8 个 Testcontainers 集成测试（`BackendTestSupport.java`、`MaintenanceIT.java`、`ContainerStartupIT.java`、`AgentCapabilityStoreIT.java`、`AgentStreamingStoreIT.java`、`DocumentAuthoringAndSkillPersistenceIT.java`、`ConversationReasoningEffortAndCacheIT.java`、`ProdCutoverParityIT.java`）与 7 个 Python 验收脚本（`test_agent.py`、`test_agent_sandbox.py`、`test_blog.py`、`test_client.py`、`test_rich_content.py`、`test_tavily.py`、`agent_performance_acceptance.py`）

**Interfaces:**
- Produces: PostgreSQL 表 `agent_embedding_settings`、`agent_embedding_operations`、`agent_memory_embeddings`、`agent_episode_embeddings` 及 768/1024/1536/3072 维部分 `halfvec` HNSW 索引；全部隔离测试环境统一运行 `pgvector/pgvector:0.8.2-pg17`。

- [ ] **Step 1: 编写失败测试（`MigrationBaselineContractTest` 与 `MaintenanceIT` 非 superuser 预装 `vector` 恢复用例）**
  - 更新 `MigrationBaselineContractTest` 期望包含 `V4__memory_hybrid_embeddings.sql`。
  - 在 `MaintenanceIT` 新增测试 `restoreSucceedsIntoNonSuperuserDatabaseWithPreinstalledVectorExtension`：用超级用户向空目标库执行 `CREATE EXTENSION IF NOT EXISTS vector;` 后，以非 superuser 角色运行 `MaintenanceDatabase.inspect(..., true)` 断言通过，再验证 `pg_restore --no-comments` 恢复并可查询 `agent_embedding_settings` 与向量列。
- [ ] **Step 2: 运行测试确认失败**
  - Run: `cd backend && ./mvnw -pl backend-app test -Dtest=MigrationBaselineContractTest`
  - Expected: FAIL（缺少 `V4__memory_hybrid_embeddings.sql`）。
- [ ] **Step 3: 新增 `V4__memory_hybrid_embeddings.sql`**
  - 按 Spec §3 与 §4 创建条件 `CREATE EXTENSION vector` 块、`agent_embedding_settings`、`agent_embedding_operations`、`agent_memory_embeddings`（含 B-Tree + 768/1024/1536/3072 部分 `halfvec` HNSW 索引）、`agent_episode_embeddings`（含 B-Tree + 768/1024/1536/3072 部分 `halfvec` HNSW 索引）。
- [ ] **Step 4: 修复 `MaintenanceDatabase` 与 `maintenance.py` 的非 superuser `vector` 恢复兼容**
  - 在 `MaintenanceDatabase.inspect(..., empty=true)` 的 `pg_class`、`pg_proc`、`pg_type` 子查询中均追加 `AND NOT EXISTS (SELECT 1 FROM pg_depend d JOIN pg_extension e ON e.oid = d.refobjid WHERE d.objid = <alias>.oid AND d.deptype = 'e' AND e.extname IN ('vector', 'pg_trgm'))`。
  - 在 `backend/scripts/ops/maintenance.py` 的 `pg_restore` 命令参数加入 `--no-comments`。
- [ ] **Step 5: 升级 15 个临时测试容器为 `pgvector/pgvector:0.8.2-pg17` 并为 `compose.dev.yaml` 提供 Alpine 兼容 Dockerfile**
  - 新增 `backend/docker/postgres-pgvector.Dockerfile`（`FROM postgres:17.6-alpine`，编译安装固定 tag `v0.8.2` 的 `pgvector` 并清理构建依赖），将 `backend/compose.dev.yaml` 的 `postgres` 服务切换为使用该 `build` 配置（保持 `postgres-data` 卷名与 Alpine musl ABI 不变）。
  - 将上述 8 个 Java IT 与 7 个 Python 脚本中的临时测试 Postgres 镜像统一替换为 `pgvector/pgvector:0.8.2-pg17`。
- [ ] **Step 6: 运行验证**
  - Run: `cd backend && ./mvnw spotless:apply -pl backend-app test -Dtest=MigrationBaselineContractTest` 及 `./mvnw -pl backend-app -Pintegration failsafe:integration-test failsafe:verify -Dit.test=MaintenanceIT`
  - Expected: 全部 PASS，Checkstyle 0 违规。
- [ ] **Step 7: Commit**
  - `git commit -m "feat(agent): 新增 V4 pgvector 记忆向量迁移并兼容非超管恢复与测试镜像"`

---

### Task 2: Embedding 配置存储、解析器与安全 HTTP 客户端（OpenAI 兼容 + Gemini 原生）

**Files:**
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/dto/EmbeddingApiStyle.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/dto/EmbeddingSettingsRecord.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/dto/EmbeddingSettingsCommand.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/dto/ResolvedEmbeddingConfig.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/dto/EmbeddingTaskType.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/dto/EmbeddingBatchResult.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/port/EmbeddingSettingsStore.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/port/EmbeddingClient.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/EmbeddingConfigResolver.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/embedding/EmbeddingSettingsMapper.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/embedding/MybatisEmbeddingSettingsStore.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/embedding/EmbeddingProperties.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/embedding/EmbeddingVectors.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/embedding/HttpEmbeddingClient.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/application/embedding/EmbeddingConfigResolverTest.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/infrastructure/engine/embedding/HttpEmbeddingClientTest.java`

**Interfaces:**
- Consumes: `ModelProfileStore.provider(owner, id)`、`ModelCredentials`、`OwnerLockApi`、`OutboundProxyResolver`、`OutboundTargetPolicy`。
- Produces:
  - `EmbeddingSettingsStore`（读取/保存精简 7 列 `EmbeddingSettingsRecord` 与幂等操作回执，以及检查某 `providerId` 是否正被启用中）
  - `EmbeddingConfigResolver.resolveActive(String ownerId) -> Optional<ResolvedEmbeddingConfig>`
  - `EmbeddingConfigResolver.resolveProvider(String ownerId, String providerId, String modelName, Integer dimensions) -> ResolvedEmbeddingConfig`
  - `ResolvedEmbeddingConfig.fingerprintForDimension(int actualDim) -> String`
  - `EmbeddingClient.embed(ResolvedEmbeddingConfig, List<String>, EmbeddingTaskType, Duration) -> EmbeddingBatchResult`
  - `EmbeddingClient.embedQueriesCached(String ownerId, ResolvedEmbeddingConfig, List<String>) -> Optional<EmbeddingBatchResult>`（5 秒超时、Guava 512 项 / 10m 缓存、失败返回 `Optional.empty()`）
  - `EmbeddingVectors.toPgLiteral(float[] vector) -> String` 与 `normalizeL2(float[] raw) -> float[]`

- [ ] **Step 1: 编写失败测试 `EmbeddingConfigResolverTest` 与 `HttpEmbeddingClientTest`**
  - `EmbeddingConfigResolverTest` 断言：
    - 服务商协议自动映射 `responses -> OPENAI`、`gemini -> GEMINI` 并继承 `useProxy`；
    - 服务商归档或不存在时 `resolveActive` 返回 `Optional.empty()`；
    - 服务商 `baseUrl` 修改后 `fingerprintForDimension(1536)` 立即变化；
    - `allowLoopbackHttp=false` 时拒绝 `https://172.21.16.16/v1`、`https://127.0.0.1/v1`、`https://embed.internal/v1`。
  - `HttpEmbeddingClientTest`（本地 `HttpServer` + `allowLoopbackHttp=true`）断言：
    - OpenAI 协议向 `/v1/embeddings` 发送 `Authorization: Bearer ...`、`encoding_format: "float"`，按 `data[].index` 乱序重排并完成 L2 归一化；仅当 `dimensions != null` 时携带 `dimensions`；
    - Gemini 协议单条走 `/v1beta/models/{model}:embedContent`、多条走 `:batchEmbedContents`，携带 `x-goog-api-key`、`taskType`（`RETRIEVAL_DOCUMENT` / `RETRIEVAL_QUERY`）及 `outputDimensionality`，并在 `useProxy=true` 时经出站代理 URL 与 `X-DontsKb-Proxy-Auth` 转发；
    - 响应含 `NaN` / 维度 `<64` / 数量不匹配 / 500 / 超时时抛安全分类异常且异常消息不含 API Key；
    - `embedQueriesCached` 命中缓存时不重复发 HTTP 请求，超时返回 `Optional.empty()`。
- [ ] **Step 2: 运行测试确认失败**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=EmbeddingConfigResolverTest,HttpEmbeddingClientTest`
  - Expected: FAIL。
- [ ] **Step 3: 实现配置存储、`EmbeddingConfigResolver`、`EmbeddingVectors` 与 `HttpEmbeddingClient`**
  - OkHttp 直连配置 `Proxy.NO_PROXY`、`followRedirects(false)`、`followSslRedirects(false)` 与自定义 `Dns`（调用 `OutboundTargetPolicy.resolveEndpointAddresses(url, allowLoopbackHttp)` 钉扎已核验 IP）。
  - `EmbeddingProperties` 绑定 `backend.agent.embedding`（`allow-loopback-http: false`，仅测试配置可覆写）。
- [ ] **Step 4: 运行测试确认通过**
  - Run: `cd backend && ./mvnw spotless:apply -pl agent test -Dtest=EmbeddingConfigResolverTest,HttpEmbeddingClientTest`
  - Expected: PASS，Checkstyle 0 违规。
- [ ] **Step 5: Commit**
  - `git commit -m "feat(agent): 实现安全 SSRF 护栏的 Embedding 配置解析与 OpenAI/Gemini 客户端"`

---

### Task 3: 账号级 Embedding 配置服务、状态注册表与 HTTP API

**Files:**
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/dto/EmbeddingIndexStatus.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/dto/EmbeddingSettingsView.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/dto/EmbeddingTestResult.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/EmbeddingStatusRegistry.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/EmbeddingSettingsService.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/interfaces/http/embedding/EmbeddingSettingsController.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/interfaces/http/embedding/dto/SaveEmbeddingSettingsRequest.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/interfaces/http/embedding/dto/TestEmbeddingSettingsRequest.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/model/ModelProviders.java`（归档服务商时拦截正被启用的向量检索引用）
- Test: `backend/agent/src/test/java/com/donts/backend/agent/application/embedding/EmbeddingSettingsServiceTest.java`

**Interfaces:**
- Consumes: Task 2 的 `EmbeddingSettingsStore`、`EmbeddingConfigResolver`、`EmbeddingClient`；既有 `ModelProfileStore`、`OwnerLockApi`、`ExecutionIdentity`。
- Produces:
  - `EmbeddingSettingsService.read(SessionReference) -> EmbeddingSettingsView`
  - `EmbeddingSettingsService.save(SessionReference, EmbeddingSettingsCommand) -> EmbeddingSettingsView`
  - `EmbeddingSettingsService.test(SessionReference, String providerId, String modelName, Integer dimensions) -> EmbeddingTestResult`
  - `EmbeddingStatusRegistry`（进程内维护每账号最近活跃维度/指纹、安全错误码与指数退避截止时间；供 Task 4 读写）
  - HTTP: `GET/PUT /api/v1/agent/embedding-settings`、`POST /api/v1/agent/embedding-settings/test`。

- [ ] **Step 1: 编写失败的单元测试 `EmbeddingSettingsServiceTest`**
  - 断言：
    1. 未初始化账号读取返回默认 `enabled=false, revision=1`。
    2. 绑定非归档服务商并保存成功，返回服务商展示名称与协议风格；绑定归档或他人的 `providerId` 抛 `INVALID_INPUT` / `NOT_FOUND`；启用时未提供 `providerId` 或 `modelName` 抛 `INVALID_INPUT`。
    3. 服务商指向内网 IP（`https://172.21.16.16/v1`）时 `save`（启用）与 `test` 均被 `OutboundTargetPolicy` 拒绝。
    4. `dimensions` 仅允许 `null` 或 `64..4000`；非法值抛 `INVALID_INPUT`。
    5. 同一 `operationId` 同指纹重放返回原回执；不同指纹抛 `OPERATION_CONFLICT`；过期 `baseRevision` 抛 `REVISION_CONFLICT`。
    6. `test(...)` 经 `EmbeddingConfigResolver.resolveProvider` + `EmbeddingClient` 发送 `List.of("ping")` 返回 `{ok=true, dimensions=1536, latencyMs>=0}`，并重置该账号退避状态；失败时仅返回安全错误码不泄露密钥。
    7. 尝试归档当前正被启用向量检索绑定的服务商时被拦截（`INVALID_INPUT` / 冲突提示）。
- [ ] **Step 2: 运行测试确认失败**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=EmbeddingSettingsServiceTest`
  - Expected: FAIL。
- [ ] **Step 3: 实现 `EmbeddingStatusRegistry`、`EmbeddingSettingsService`、`EmbeddingSettingsController` 与 `ModelProviders` 归档保护**
  - 账号级串行锁使用 `ownerLocks.lockOwner("agent.embedding", owner)`；所有响应头设置 `Cache-Control: no-store`。
- [ ] **Step 4: 运行测试确认通过**
  - Run: `cd backend && ./mvnw spotless:apply -pl agent test -Dtest=EmbeddingSettingsServiceTest`
  - Expected: PASS，Checkstyle 0 违规。
- [ ] **Step 5: Commit**
  - `git commit -m "feat(agent): 新增账号级语义检索 Embedding 配置服务与 HTTP 接口"`

---

### Task 4: 后台异步向量化与回填 Worker（`MemoryEmbeddingWorker`）

**Files:**
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/embedding/MemoryEmbeddingMapper.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/embedding/EmbeddingWorkItem.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/execution/embedding/MemoryEmbeddingIndexer.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/execution/embedding/MemoryEmbeddingWorker.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/embedding/EmbeddingSettingsService.java`（注入 `MemoryEmbeddingMapper` 读取实时索引进度）
- Test: `backend/agent/src/test/java/com/donts/backend/agent/infrastructure/execution/embedding/MemoryEmbeddingIndexerTest.java`

**Interfaces:**
- Consumes: Task 2 的 `EmbeddingConfigResolver`、`EmbeddingClient`、`EmbeddingVectors`；Task 3 的 `EmbeddingStatusRegistry`。
- Produces:
  - `MemoryEmbeddingIndexer.processOwner(String ownerId) -> int`（单轮最多处理 16 条记忆 + 16 条历史任务，返回处理总数，不长持 DB 事务）
  - `EmbeddingStatusRegistry`（维护每账号进程内活跃维度/指纹提示、最近安全错误码与退避截止时间；保存或测试成功时清零退避）
  - `MemoryEmbeddingMapper`（批量筛选缺失/过期/指纹不匹配的记忆与任务、批量 upsert 向量、统计索引进度、清理已撤销记忆向量）。

- [ ] **Step 1: 编写失败测试 `MemoryEmbeddingIndexerTest`**
  - 断言：
    1. 首次启用时，将未索引的个人记忆（格式 `主题/场景/内容`）与历史任务（格式 `标题/目标/交付/结论`，最多 2,000 条）按每批 16 条以 `RETRIEVAL_DOCUMENT` 向量化并 upsert。
    2. 记忆内容修改导致 `content_hash` 变化，或服务商切换导致 `embedding_fingerprint` 变化时，自动重新向量化覆盖旧行。
    3. 上游调用失败时记录安全错误码并进入指数退避（30s → 2m → 10m），退避期内跳过该账号；调用 `statusRegistry.resetBackoff(ownerId)` 后立即恢复。
    4. 服务商已被归档时跳过调用并标记 `provider_unavailable`。
- [ ] **Step 2: 运行测试确认失败**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=MemoryEmbeddingIndexerTest`
  - Expected: FAIL。
- [ ] **Step 3: 实现 `MemoryEmbeddingMapper`、`MemoryEmbeddingIndexer`、`MemoryEmbeddingWorker` 并接入 `EmbeddingSettingsService` 状态进度读取**
  - `MemoryEmbeddingWorker` 实现 `SmartLifecycle`，受 `@ConditionalOnWebApplication` 与 `@ConditionalOnProperty(name = "backend.agent.worker-enabled", matchIfMissing = true)` 控制，使用单虚拟线程每 5 秒轮询，每分钟执行一次已撤销记忆向量清理。
  - `EmbeddingSettingsService.read` 通过 `MemoryEmbeddingMapper` 读取实时 `indexedMemories / totalMemories`、`indexedEpisodes / totalEpisodes`、`currentDimension` 以及 `EmbeddingStatusRegistry.lastErrorCode(ownerId)`。
- [ ] **Step 4: 运行测试确认通过**
  - Run: `cd backend && ./mvnw spotless:apply -pl agent test -Dtest=MemoryEmbeddingIndexerTest,EmbeddingSettingsServiceTest`
  - Expected: PASS，Checkstyle 0 违规。
- [ ] **Step 5: Commit**
  - `git commit -m "feat(agent): 新增个人记忆与历史任务后台异步向量化 Worker"`

---

### Task 5: 混合检索（`pg_trgm` + `pgvector` HNSW + RRF + 时间衰减）与 `memory` 工具升级

**Files:**
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/memory/EpisodeMemorySearch.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/application/memory/port/EpisodeMemoryStore.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/EpisodeMemoryMapper.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/MybatisEpisodeMemoryStore.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/MybatisPersonalMemoryStore.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/PreferenceRecallProjector.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/memory/HybridMemorySearchMapper.java`
- Create: `backend/agent/src/main/java/com/donts/backend/agent/domain/memory/service/HybridRankFusion.java`
- Modify: `backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/memory/MemoryToolHandler.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/domain/memory/service/HybridRankFusionTest.java`
- Test: `backend/agent/src/test/java/com/donts/backend/agent/LayeredMemoryHarnessTest.java`
- Create: `backend/backend-app/src/test/java/com/donts/backend/integration/AgentHybridMemoryAcceptanceIT.java`

**Interfaces:**
- Consumes: `EmbeddingConfigResolver`、`EmbeddingClient`、`EmbeddingVectors`。
- Produces:
  - `EpisodeMemorySearch.search(UUID ownerId, UUID conversationId, List<String> queries, Integer recentDays) -> List<EpisodeMemoryHit>`（保留 3 参数重载兼容旧测试）
  - `HybridRankFusion.fuse(List<String> sparseIds, List<List<String>> denseRankLists, Map<String, Instant> updatedAtById, Instant now, boolean applyRecencyDecay, int limit) -> List<String>`
  - `MemoryToolHandler`：`action="recall"` 支持 `query` / `queries[]`（1–4 条）/ `recentDays`（1–365，三者至少其一）；`action="list"` 带 `query` 时自动走混合检索。

- [ ] **Step 1: 编写失败测试 `HybridRankFusionTest`、更新 `LayeredMemoryHarnessTest` 与编写 `AgentHybridMemoryAcceptanceIT`**
  - `HybridRankFusionTest` 断言：
    - $k=60$ RRF 融合双路命中排在单路之前；
    - 情景记忆 30 天时间衰减 `0.75 + 0.25 * exp(-age_days / 30.0)` 在同相关度下优先近期任务，但不压过明显更相关的旧任务；
    - 个人记忆模式（`applyRecencyDecay=false`）不衰减旧习惯。
  - `LayeredMemoryHarnessTest` 断言 `memory` 工具 Schema 暴露 `queries` 与 `recentDays`，支持纯 `recentDays=7` 时间浏览与多查询 `queries`。
  - `AgentHybridMemoryAcceptanceIT`（运行在 `pgvector/pgvector:0.8.2-pg17`）：
    - 验证 0 关键词重合的语义召回（历史任务写「MySQL 死锁排查」，查询「上次数据库锁表」通过向量命中）；
    - 验证 1536 维 `halfvec` HNSW + `hnsw.iterative_scan = 'relaxed_order'` 与非标准维度（如 512 维）`vector` 均正常工作；
    - 验证切换模型指纹后旧向量不被混查、多账号严格隔离；
    - 验证纯 `recentDays=7` 时间窗口浏览与 30 天时间衰减；
    - 验证降级模式（Embedding 关闭或超时）下 `"How did I fix a bug in Redis?"` 不因 `a`/`i` 误匹配无关任务，且 2 字符 `"Go"` / `"AI"` 词边界精准命中；
    - 验证超额个人记忆 `listActive(lease, query, ...)` 在有向量时走语义+子串 RRF 混合排序。
- [ ] **Step 2: 运行单元测试确认失败**
  - Run: `cd backend && ./mvnw -pl agent test -Dtest=HybridRankFusionTest,LayeredMemoryHarnessTest`
  - Expected: FAIL。
- [ ] **Step 3: 实现 `HybridRankFusion`、重构 `EpisodeMemorySearch`（去 `STOP_WORDS` + 纯结构 1/2/3+ 字符规则）、新增 `HybridMemorySearchMapper` 并接入 `MybatisEpisodeMemoryStore`、`MybatisPersonalMemoryStore` 与 `MemoryToolHandler`**
  - 在只读事务查询向量 Top 30 前先执行 `SET LOCAL hnsw.iterative_scan = 'relaxed_order'`（针对 `768`/`1024`/`1536`/`3072` 走 `(embedding::halfvec(N)) <=> CAST(#{vec} AS halfvec(N))` 命中部分 HNSW 索引；其余维度走 `embedding <=> CAST(#{vec} AS vector)`），过滤余弦距离 `<= 0.78`。
  - 稀疏路按词项分类：丢弃 1 字符 ASCII 词，2 字符 ASCII 词走 `~ ('\m' || term || '\M')`，其余走 `LIKE '%' || term || '%'`；`recentDays != null` 时限定 `t.updated_at >= clock_timestamp() - make_interval(days => #{recentDays})`。
  - `EpisodeMemoryMapper` 同步支持纯时间窗口浏览（无查询词按 `t.updated_at DESC LIMIT 8`）与按融合后有序 `taskIds` 加载最终 `EpisodeMemoryHit` 详情（最多 8 条）。
- [ ] **Step 4: 运行单元测试与真实 `pgvector/pgvector:0.8.2-pg17` 隔离集成测试**
  - Run: `cd backend && ./mvnw spotless:apply -pl agent,backend-app -am install -DskipITs`
  - Run: 用临时 `pgvector/pgvector:0.8.2-pg17` + `redis:7.4.2-alpine` 容器运行 `AgentHybridMemoryAcceptanceIT,AgentEpisodeMemoryAcceptanceIT,AgentPersistenceAcceptanceIT,AgentMemoryReviewQueueAcceptanceIT`
  - Expected: 全部 PASS，0 失败。
- [ ] **Step 5: Commit**
  - `git commit -m "feat(agent): 实现 pg_trgm 与 pgvector RRF 混合检索并升级 memory 工具"`

---

### Task 6: 同步服务端 OpenAPI 契约与 `@dontskb/api-client` 生成类型

**Files:**
- Modify: `backend/backend-app/src/main/resources/static/openapi.yaml`
- Regenerate: `packages/api-client/src/generated/**`（通过脚本生成，不手改）

**Interfaces:**
- Produces: OpenAPI paths `/api/v1/agent/embedding-settings`（`GET`/`PUT`）与 `/api/v1/agent/embedding-settings/test`（`POST`），以及 `@dontskb/api-client` 强类型定义 `AgentEmbeddingSettingsView`、`AgentEmbeddingSettingsMutation`、`AgentEmbeddingTestRequest`、`AgentEmbeddingTestResponse`。

- [ ] **Step 1: 在 `openapi.yaml` 中补全 3 个端点与对应 Schema，运行 `OpenApiContractTest` 确认契约匹配**
  - Run: `cd backend && ./mvnw -pl backend-app test -Dtest=OpenApiContractTest`
  - Expected: PASS。
- [ ] **Step 2: 生成 `@dontskb/api-client` 镜像与 TypeScript 类型**
  - Run: `corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"`
  - Run: `corepack pnpm --filter @dontskb/api-client typecheck`（或对应 `package.json` 校验脚本）
  - Expected: 生成无报错且类型检查通过。
- [ ] **Step 3: Commit**
  - `git commit -m "chore(api-client): 同步语义检索 Embedding 配置 OpenAPI 契约与类型"`

---

### Task 7: Web 设置页 UI（模型服务两层重构 + Agent 三标签页与记忆搜索）

**Files:**
- Modify: `apps/web/src/features/personal-agent/personal-agent-api.ts`（新增 `embeddingSettings`、`updateEmbeddingSettings`、`testEmbeddingSettings`）
- Create: `apps/web/src/features/settings/model-embedding-row.tsx`（模型服务顶部「默认模型」卡中的向量模型配置行）
- Modify: `apps/web/src/features/settings/model-profiles.tsx`（顶部卡扩展为「默认模型：对话模型 + 向量模型」，向下方服务商卡片透传 `embeddingProviderId` 展示使用状态徽章）
- Modify: `apps/web/src/features/settings/model-provider-group.tsx`（若当前服务商被向量检索启用则展示轻量提示标签）
- Modify: `apps/web/src/features/settings/settings-page.tsx`（向 `ModelProfilesPanel` 传入 `personalAgentApi`，向 `AgentSettingsPage` 传入 `onNavigateCategory` 以便跳转 `models`）
- Modify: `apps/web/src/features/personal-agent/settings/agent-settings-page.tsx`（重构为 3 个真实切换标签页：`长期记忆` / `技能` / `执行与安全`）
- Modify: `apps/web/src/features/personal-agent/settings/memory-settings.tsx`（加入只读「语义检索状态条 + 前往模型服务按钮」与即时本地搜索栏 + `X / 500 条` 统计）
- Test: `apps/web/src/features/settings/model-embedding-row.test.tsx`
- Test: `apps/web/src/features/personal-agent/settings/agent-settings-page.test.tsx`（更新/新增 3-Tab 与记忆搜索用例）

**Interfaces:**
- Consumes: `PersonalAgentApi.embeddingSettings / updateEmbeddingSettings / testEmbeddingSettings`、`ModelProviderSummary[]`。
- Produces: 「设置 → 模型服务」顶部「默认模型（对话 + 向量）」配置界面，以及「设置 → Agent」三标签页与长期记忆搜索栏。

- [ ] **Step 1: 编写失败的 Vitest 组件测试 `model-embedding-row.test.tsx` 与 3-Tab/记忆搜索测试**
  - 断言：
    1. `ModelEmbeddingRow` 展示非归档服务商列表（OpenRouter / Gemini），无需填 API Key 即可发起测试连接、展示维度与耗时并保存；409 冲突保留草稿并提示重新加载。
    2. `AgentSettingsPage` 渲染 `长期记忆 / 技能 / 执行与安全` 三个切换标签，切换标签只显示对应面板；长期记忆页显示只读语义检索状态并可点击跳转到 `models`，输入关键词即时过滤记忆条目。
- [ ] **Step 2: 运行测试确认失败**
  - Run: `corepack pnpm --filter @dontskb/web test -- model-embedding-row`
  - Expected: FAIL。
- [ ] **Step 3: 实现 API 客户端方法、`ModelEmbeddingRow`、`ModelProfilesPanel` 整合、`AgentSettingsPage` 3-Tab 与 `MemorySettings` 搜索/状态条**
  - 所有单文件严格控制在 600 行以内；遵循 Stitch 设计稿的留白、细分割线与单色克制层级。
- [ ] **Step 4: 运行 Web 测试、类型检查与行数守卫**
  - Run: `corepack pnpm --filter @dontskb/web test -- model-embedding-row agent-settings`
  - Run: `corepack pnpm --filter @dontskb/web typecheck && corepack pnpm check:file-length`
  - Expected: PASS，0 违规。
- [ ] **Step 5: Commit**
  - `git commit -m "feat(web): 在模型服务页接入默认向量模型并将 Agent 设置重构为三标签页"`

---

### Task 8: Flutter 设置页 UI、文档同步与全量验收

**Files:**
- Create: `apps/flutter_client/lib/features/agent/agent_model_embedding_section.dart`
- Modify: `apps/flutter_client/lib/features/agent/agent_model_settings.dart`（顶部接入默认向量模型配置）
- Modify: `apps/flutter_client/lib/features/agent/agent_memory_settings.dart`（顶部增加只读语义检索状态条与记忆本地搜索框）
- Test: `apps/flutter_client/test/agent_model_embedding_section_test.dart`
- Modify: `docs/agent-runtime.md`
- Modify: `docs/designs/agent-layered-memory.md`
- Modify: `docs/operations.md`（补充生产库预启用 `pgvector` 扩展及非超管恢复说明）

**Interfaces:**
- Consumes: `/api/v1/agent/embedding-settings`、`/api/v1/agent/embedding-settings/test`、`/api/v1/agent/model-providers`。
- Produces: Flutter 桌面/移动端对等的「模型服务 → 向量模型」配置与「长期记忆」状态条/搜索栏及最新同步文档。

- [ ] **Step 1: 编写失败的 Flutter Widget 测试 `agent_model_embedding_section_test.dart`**
  - 断言加载服务商列表、启用开关、选择服务商/模型名/维度、测试连接展示维度与保存调用正确请求体。
- [ ] **Step 2: 实现 `agent_model_embedding_section.dart` 并接入 `agent_model_settings.dart` 与 `agent_memory_settings.dart`**
  - 严控所有文件 <= 600 行，复用既有 `SettingsGroup`、`SettingsRow`、`ShadSwitch`、`ShadSelect` 与 `KbBanner`。
- [ ] **Step 3: 同步更新 `docs/agent-runtime.md`、`docs/designs/agent-layered-memory.md` 与 `docs/operations.md`**
- [ ] **Step 4: 执行全量交叉验证**
  - Run: `cd backend && ./mvnw spotless:apply test`
  - Run: 隔离 `pgvector/pgvector:0.8.2-pg17` + `redis:7.4.2-alpine` 跑 `AgentHybridMemoryAcceptanceIT,AgentEpisodeMemoryAcceptanceIT,AgentPersistenceAcceptanceIT,AgentMemoryReviewQueueAcceptanceIT,MaintenanceIT`
  - Run: `corepack pnpm --filter @dontskb/web test && corepack pnpm --filter @dontskb/web typecheck && corepack pnpm check:file-length`
  - Run: `cd apps/flutter_client && flutter analyze && flutter test test/agent_model_embedding_section_test.dart`
  - Run: `git diff --check`
  - Expected: 全部绿灯，0 违规。
- [ ] **Step 5: Commit**
  - `git commit -m "feat(flutter): 补齐模型服务向量配置与记忆搜索并同步文档"`
