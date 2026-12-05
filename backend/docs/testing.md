# 测试与可测性

[首页](../../README.md) / [后端文档](README.md) / 入门与工程约定

> [!NOTE]
> 本文汇总 `backend/` 的分层测试矩阵、Maven 验证配置、隔离验收脚本及环境隔离纪律。实际交付结果以当次命令输出与报告为准，测试定义和历史报告不能替代当前重跑。

## 测试分层与命令速查

| 测试层级 | 命令（在 `backend/` 执行） | 覆盖范围 | 环境前提 |
| --- | --- | --- | --- |
| 快速单测与架构守卫 | `./mvnw test` | 编译、Spotless、Checkstyle、全模块 Mockito 业务回归、协议与 ArchUnit 守卫 | JDK `25`，无需 Docker |
| 单模块快速测试 | `./mvnw -pl <module> -am test` | 指定模块及上游依赖的快速测试（如 `knowledge`、`blog`、`agent`） | JDK `25`，无需 Docker |
| 快速检查与打包 | `./mvnw verify` | 上述全部检查并构建 `backend-app/target/donts-backend.jar`（不跑 `*IT`） | JDK `25`，已构建 `@dontskb/blog` 资产 |
| 标准真实集成 | `./mvnw verify -Pintegration` | Testcontainers 专用 PG/Redis/SeaweedFS + 真实 JAR HTTP + 正式 Docker 镜像启动 | Docker 可用 |
| 客户端全栈联调 | `python3 scripts/test_client.py --client-root /abs/path/DontsKb` | 隔离 PG/Redis/S3 + 冻结 JAR + Web + CLI + MV3 扩展 + Java 博客（Chromium） | Docker、Node/pnpm、Playwright |
| Agent 隔离验收 | `python3 scripts/test_agent.py --client-root /abs/path/DontsKb` | `agent-integration` 真实持久层 + 合成模型 HTTP/SSE + Web 浏览器场景 | Docker、Playwright |
| 博客与缓存专项 | `python3 scripts/test_blog.py --client-root /abs/path/DontsKb --caddy` | 博客预览/发布/撤回、Caddy 公开路径、PG 停机缓存 HIT 与 Redis 故障降级 | Docker、Playwright |
| 代码沙箱专项 | `python3 scripts/test_agent_sandbox.py --client-root /abs/path/DontsKb` | 沙箱业务归档/拒绝边界；加 `--real-e2b` / `--real-model` 启用真实远端验收 | Docker（真实模式需显式私有环境文件） |
| 富文本与迁移专项 | `python3 scripts/test_rich_content.py [--test-class <类名>]` | 独立空库运行 `SchemaBaselineAcceptanceIT`、`AgentUxMigrationIT`、`ModelProfilesPersistenceTest` 等 | Docker |
| Tavily 联网专项 | `python3 scripts/test_tavily.py` | 独立 PG 验收 Tavily 持久化；加 `--live --agent-env <文件>` 实测四类接口 | Docker |
| 文档与脚本检查 | `python3 scripts/check_docs.py` 与 `python3 -m unittest discover -s scripts/tests` | 后端 Markdown 相对链接检查与运维/开发脚本单测 | Python `3.10+` |

## 快速回归与架构守卫

快速测试由 Surefire 执行（匹配 `*Test`），默认不访问外网、不连接数据库或 Redis、不需要模型密钥。外部依赖在 Repository、Mapper、存储或网络端口处用 Mockito 或本机确定性 `HttpServer` 隔离，核心业务规则和对象协作保持真实执行（详见 [开发规范](coding-conventions.md#91-按功能组织回归测试并完成真实集成验收)）。

核心快速回归与守卫分布如下：

- **架构与代码质量守卫（`backend-app/src/test/java/com/donts/backend/bootstrap/`）**：
  - `ArchitectureTest`、`ModuleTopologyTest`、`ModuleComponentTest`：零豁免约束八模块无环、跨模块只走 `*.api.*`、领域纯度、`interfaces` 不依赖 `infrastructure`、逐表验证 MyBatis SQL 仅访问本模块表。
  - `SandboxRuntimeArchitectureTest`：约束 E2B 统一入口并禁止业务进程启动宿主浏览器或子进程渲染器。
  - `DtoBuilderContractTest`、`DtoConstructionArchitectureTest`、`ProductionExpressionStyleTest`、`AgentStoreNamingTest`、`TaskCapabilityArchitectureTest`、`MigrationBaselineContractTest`：校验长参数 DTO Builder、表达式风格、命名规范与迁移基线约定。
- **公共与运行基建**：`JsonUtilsTest`、`JsonConfigurationTest`、`ProtocolErrorsTest`、`VirtualThreadsConfigurationTest`、`TestProcessEnvironmentTest`、`OutboundProxyConfigTest`、`PostgresOwnerLocksTest`。
- **业务核心流**：
  - 身份与 Redis：`IdentityFlowTest`、`RedisInfrastructureTest`。
  - 知识与正文：`DocumentFlowTest`、`SearchFlowTest`、`HistoryFlowTest`、`NavigationFlowTest`、`TrashFlowTest`、`TagFlowTest`、`DocumentAttachmentFlowTest`、`MarkdownCodecFlowTest`、`MarkdownExchangeFlowTest`、`ContentAssetFlowTest`、`NativeContentContractTest`、`SemanticOperationsTest`、`TableSemanticTest`。
  - 附件、收集与博客：`AssetFlowTest`、`AssetProtocolTest`、`S3StorageTest`、`CaptureWorkerAndMapperSqlTest`、`WebMetadataAndSnapshotFlowTest`（其余收集单测见 [收集模块](features/captures.md)）、`RedisBlogPageCacheTest`。
  - Agent 引擎与工具：`UnifiedHarnessTest`、`AgentToolPolicyTest`、`UserInputHitlTest`、`BypassApprovalTest`、`ContextCompactionMiddlewareTest`、`DelegateTasksToolTest`、`BoundedToolOutputTest`、`DocumentAuthoringServiceTest`、`AgentModelFactoryTest`、`ModelSettingsTest`、`ModelCredentialsTest`、`ModelNetworkBoundaryTest`、`McpTransportTest`、`McpActionHarnessTest`、`DemandSandboxTest`、`E2bArtifactRendererTest`、`OpenApiContractTest`。

## 真实 JAR 与容器集成验收

`backend-app/pom.xml` 定义两个互斥的 Failsafe profile（不要同时启用），缺少 Docker 或中间件启动失败时必须失败，禁止跳过冒充通过：

### 标准集成（`-Pintegration`）

由 [BackendTestSupport](../backend-app/src/test/java/com/donts/backend/integration/BackendTestSupport.java) 统一拉起专用 `postgres:17.6-alpine`、`redis:7.4.2-alpine`、`chrislusf/seaweedfs:4.52`，加载 `backend-app/target/donts-backend.jar` 并等待 `/health/ready` 就绪后发起真实 HTTP 请求：

| 集成测试类 | 验收核心链路 |
| --- | --- |
| `BackendHttpIT` | 登录与跨 JVM 重启会话保持、账号隔离 404、并发保存 CAS、历史失败事务回滚、未知字段与 `8 MiB` 请求体拒绝、注销、登录限流 429、搜索、历史恢复、页面树防环与并发移动咨询锁 |
| `KnowledgeLifecycleIT` | 标签唯一性与整集合替换、回收站分页/恢复与回滚、私有附件直传与对象损坏校验、文档附件列表、Redis 暂停 503 与恢复就绪 |
| `DirectAssetUploadIT` | 预签名并发幂等、条件写 412、20 张 pending 配额、未完成上传过期清理、微秒级时间戳一致性 |
| `RichContentIT` / `DocumentMediaIT` / `NativeEditorIT` | 原生 `schemaVersion=4` 正文与 Markdown 预览/导出往返、正文媒体归属与历史引用保护、拒绝旧原型版本与 `root` 字段 |
| `ContentOperationsIT` / `DocumentCreationIT` / `NavigationPreferencesIT` / `KnowledgeWorkflowIT` | 对外内容有界读取与语义编辑提交、幂等创建与父位置、收藏/最近访问与账号偏好 |
| `ProdCutoverParityIT` / `DocumentAuthoringAndSkillPersistenceIT` | 全新 `V1` 与生产切库脚本 `prod_cutover_v3_harness.sql` 结构等价校验；`write_doc`/`edit_doc` Bypass 原子提交、Default 单跳审批暂停与 `agent_tasks.activated_skills` 持久化 |
| `CaptureIT` / `CaptureSearchIT` / `CaptureSnapshotIT` | 收集卡片、追记、标签、快照抓取、转正与跨模块搜索 |
| `PublishingIT` / `PublishingTagsIT` | 站点/草稿/冻结预览/不可变快照发布、独立媒体授权、撤回与批量标签 CAS |
| `WorkspaceExchangeIT` / `WorkspaceActivityIT` / `DeviceAuthorizationIT` | 多文件/ZIP 导入导出、V23 工作区首页活动汇总与按日分页、设备授权挑战/轮询/撤销 |
| `UnifiedAgentIT` / `AgentSkillsIT` / `AgentApprovalModeIT` / `AgentCapabilityStoreIT` | 统一 `agent` 入口与 `ask_user`、技能导入管理、V26 默认/Bypass 审批模式与自动入队 |
| `MaintenanceIT` | 停写式联合备份（`pg_dump` + S3 全量对象）与空目标恢复、损坏归档和非空目标拒绝 |
| `ContainerStartupIT` | 使用本地运行时 [Dockerfile](../Dockerfile) 与本次 JAR 构建临时镜像，验收迁移、readiness、登录拒绝及 UID `10001` |

普通 `-Pintegration` 显式排除以下两类需专用脚本注入环境的用例：`Agent*AcceptanceIT`（由 `agent-integration` profile 运行），以及 `SchemaBaselineAcceptanceIT`、`EmailUsernameMigrationIT`、`AgentUxMigrationIT`（由 `scripts/test_rich_content.py --test-class <类名>` 独立运行）。

### Agent 持久层集成（`-Pagent-integration`）

由 `scripts/test_agent.py` 自动创建独立 PostgreSQL / Redis 并显式注入 `TEST_DATABASE_URL`、`TEST_DATABASE_USER`、`TEST_DATABASE_PASSWORD`、`TEST_REDIS_PORT` 后执行，覆盖 `AgentPersistenceAcceptanceIT`、`AgentEpisodeMemoryAcceptanceIT`、`AgentMemoryReviewQueueAcceptanceIT`、`AgentReferenceAcceptanceIT`、`AgentExecutionPolicyAcceptanceIT`、`AgentModelSwitchingAcceptanceIT`、`AgentModelHttpAcceptanceIT`、`AgentExecutionResultsAcceptanceIT`、`AgentQueueSignalIT`、`AgentScheduleAcceptanceIT`、`AgentMcpAcceptanceIT`、`AgentMcpBusinessAccessAcceptanceIT`、`AgentExternalActionAcceptanceIT`、`AgentMaterialStorageAcceptanceIT` 等全部持久层、租约围栏、审批恢复、记忆归并、定时任务与 MCP 验收。

## 端到端与专项隔离脚本

所有 Python 验收入口位于 `backend/scripts/`（完整脚本目录见 [脚本导航](../scripts/README.md)），均自建独立容器与随机端口，不读取仓库 `.env` 或连接本机日常 `8080`：

### 客户端全栈联调（`test_client.py`）

```bash
./mvnw verify
python3 scripts/test_client.py --client-root /absolute/path/to/DontsKb
```

脚本拉起本轮专用的 PostgreSQL / Redis / SeaweedFS 与冻结 JAR，启动真实 Web、Java 博客、构建后 CLI 和 MV3 浏览器扩展。Chromium 随后走一遍核心读写链路：登录、Tiptap 正文自动保存与刷新重开、修订冲突保护、预签名直传与 CDP 故障重试、搜索与历史恢复、收集卡片与博客预览发布，以及 CLI 语义编辑提交。证据输出到 `.local/client-tests/<run-id>/`，全程禁用 trace/HAR 且不记录密码或令牌。

### 博客与 HTML 缓存专项（`test_blog.py`）

```bash
./mvnw -pl blog -am test
python3 scripts/test_blog.py --client-root /absolute/path/to/DontsKb --caddy
```

验证博客预览隔离、发布、公开页面与撤回；加 `--caddy` 时经 Caddy 校验公开路径与页面缓存 `MISS`/`HIT`、更新/撤回失效、专用 PG 暂停时命中缓存仍返回 200，以及专用 Redis 暂停时优雅降级 `BYPASS`。若单独验证真实 Redis 博客缓存集成类，针对本轮专用 Redis 端口运行：

```bash
./mvnw -pl blog -am -Dtest=RedisBlogPageCacheTest,RedisBlogPageCacheIntegrationTest \
  -Dsurefire.failIfNoSpecifiedTests=false -Dblog.cache.test.redis.port=<本轮专用端口> test
```

### Agent 端到端与专项场景（`test_agent.py`）

```bash
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario all --skip-browser
```

- `--api-style` 仅保留 `responses`（默认值，已移除历史 `chat` 协议）。
- `--scenario` 可选：`all`、`agent`、`conversation`、`queue`、`gemini-stream`、`delegation`、`github-mcp`、`memory`、`memory-consolidation`、`history`、`rich-content`、`artifacts`、`model-settings`、`service-settings`、`performance`、`experience`（其中 `experience` 串联 `all`、`history`、`model-settings` 并复用同一冻结 JAR）。
- 常用标志：`--skip-browser`（仅跑后端 HTTP/SSE）、`--skip-jdbc`（仅在复用已验证构建重跑 HTTP/浏览器时使用，不能与 `performance` 同用）、`--skip-format-check`（工作树存在无关 Spotless 差异时仅跳过格式检查，不跳过单测与 JDBC）。
- 合成模型与回环 MCP 服务验证真实 Java / JDBC / SSE / 审批 / 队列 / 浏览器交互，不替代真实第三方模型或外部 MCP 服务实测。证据输出至 `.local/agent-tests/<run-id>/`。

### 沙箱、迁移、联网与性能专项

- **代码沙箱（`test_agent_sandbox.py`）**：默认无 Key 模式验证业务归档、回执与按需拒绝边界；加 `--real-e2b` 或 `--real-e2b --real-model --model-supports-vision --env-file <私有文件>` 执行真实远端 E2B 与图文回归（详见 [E2B 代码执行与可复用作品](features/agent-sandbox.md)）；`--database-only --test-class <类名>` 可针对 `AssetSafetyPersistenceTest`、`SandboxSafetyPersistenceTest` 运行专用数据库分片。
- **单 V1 基线与迁移回归（`test_rich_content.py`）**：
  - `python3 scripts/test_rich_content.py --test-class SchemaBaselineAcceptanceIT` 验证空库 V1 幂等、增量迁移与非空未管理 schema 拒绝。
  - `python3 scripts/test_rich_content.py --test-class AgentUxMigrationIT` 验证消息引用、阅读证据与定时任务迁移幂等。
  - `python3 scripts/test_rich_content.py --test-class ModelProfilesPersistenceTest` 验证模型配置版本隔离与密文存储。
- **Tavily 联网（`test_tavily.py`）**：默认无密钥运行独立 PG 持久层验收；加 `--live --agent-env <私有文件>` 实测真实 Tavily 四类 API（详见 [Tavily 联网工具](features/tavily.md)）。
- **流式微批负载（`agent_performance_acceptance.py`）**：在独立新库对比 `--mode legacy` 与 `--mode batched` 的 SQL、WAL 与首提交表现，单次样本仅作回归参考。
- **手动产物冒烟（`smoke_jar.py`）**：在显式提供专用 PostgreSQL / Redis（及可选 S3）环境后校验打包 JAR 的 `/health/ready`、`/health/liveness` 与 `/env` 隐藏，不可指向日常或生产库，不能替代业务验收。

## 隔离纪律与报告边界

1. **零日常库回退**：所有真实数据库测试均从空 PostgreSQL 执行正式 `V1__initial_schema.sql` 基线及后续增量迁移，不使用 H2，不读取日常 `.env` 或开发 Compose 连接；子进程仅继承 OS 环境白名单并强制加载 `classpath:/application.yaml`。
2. **仅清理自有资源**：测试与脚本按本次专属标签回收自己创建的进程、容器、网络与临时凭据，不删除已有数据库/卷，不停止归属不明的容器，不重启 Docker Desktop。
3. **测试临时目录隔离**：直接创建的 AgentScope Harness 测试使用 JUnit `@TempDir`，仓库下忽略的 `.agentscope/` 与 `.local/` 互不混删。
4. **真实报告与未覆盖边界**：Maven 报告位于各模块 `target/surefire-reports` 与 `backend-app/target/failsafe-reports`；运行日志位于 `backend-app/target/backend-http.log` 等文件。报告交付须如实区分快速单测、合成模型联调、真实第三方服务（模型/E2B/Tavily/MCP）实测与未覆盖项；本地 Chromium 结果不能冒充物理中文输入法、原生 macOS/Android 真机或生产公网部署验收。
