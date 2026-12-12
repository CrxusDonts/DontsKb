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
| 模型配置与迁移专项 | `python3 scripts/test_rich_content.py --test-class <类名>` | 独立空库运行 `SchemaBaselineAcceptanceIT`、`AgentUxMigrationIT`、`ModelProfilesPersistenceTest` 等 | Docker |
| Tavily 联网专项 | `python3 scripts/test_tavily.py` | 独立 PG 验收 Tavily 持久化；加 `--live --agent-env <文件>` 实测四类接口 | Docker |
| 文档与脚本检查 | `python3 scripts/check_docs.py` 与 `PYTHONPATH=.. python3 -m unittest discover -s scripts/tests` | 后端 Markdown 相对链接检查与运维、开发脚本单测 | Python 3 |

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

以下测试需要专用环境，普通 `-Pintegration` 不收集它们。请在 `backend/` 按表运行。缺少隔离库时直接执行 Agent 集成类会失败。

| 测试 | 运行入口 |
| --- | --- |
| `Agent*AcceptanceIT`、`AgentQueueSignalIT` | `python3 scripts/test_agent.py` 创建隔离库、Redis 和本地协议服务后运行 `-Pagent-integration` |
| `AgentStreamPerformanceIT` | `python3 scripts/test_agent.py --scenario performance` 单独创建测量库并采集流式写入指标 |
| `SchemaBaselineAcceptanceIT`、`EmailUsernameMigrationIT`、`AgentUxMigrationIT` | `python3 scripts/test_rich_content.py --test-class <类名>` 每次创建独立空库 |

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

改动工具发现时，用 `ToolSearchTest` 检查名称、中文用途和可见范围，用 `AgentHybridMemoryAcceptanceIT` 验证真实 pgvector 计算与候选隔离。后者使用本地可控的 Embedding 响应。

改动[沙箱的工具参数和输入材料](features/agent-prompts.md#在同一轮任务中使用工具和代码)时，用 `PromptSnapshotHarnessTest` 检查模型看到的命令参数和清单提示，用 `SandboxWorkspaceEvolutionTest` 核对初始附件与增量材料在清单中的路径和实际文件。

要对比 Prompt、模型或工具变化，运行 `python3 scripts/test_agent.py --scenario behavior`。参见[行为评测场景、基线与真实模型选项](features/agent-behavior.md)。

改提示词、工具参数或审批恢复时，先运行 `AgentBehaviorTest`、`DocumentToolContractTest` 和 `SystemToolsAndProposalsTest`，再从 `backend/` 执行下面的命令。

```bash
python3 scripts/test_agent.py --client-root "$(cd .. && pwd)" --scenario delivery
```

| 场景 | 核对的行为 |
| --- | --- |
| 讨论 README.md、Node.js 或翻译一条保存指令 | 一次回答，不产生写入或下载任务 |
| 指定了编辑目标，模型声称已保存但缺少回执 | 补核一次，仍缺证据时阻塞任务，丢弃未经核实的答复 |
| 只读任务和中途收紧权限 | 查询参数不包含写动作和专属字段，越权调用被拒，旧提案无法生效 |
| 修改两篇笔记，中途补充要求 | 第一篇沿用已核验回执，第二篇需重新提案，两篇各只增加一个版本 |
| 改标题并发布报告 | 普通对话和显式清单各跑一次，核对文章版本、报告正文、下载摘要和调用次数 |
| 仅改文章标题 | 错误参数先被拒绝。同一提案重复确认只产生一个新版本，正文不变，恢复后的[编辑摘要](features/agent-prompts.md#怎么知道编辑有没有改对)不重复发送正文。先收到 `approval`，再收到完成任务的 `result` |
| 免审批删除指定文字 | 缺少 `newText` 不落库，显式传空字符串才删除。保留原段落 ID，同时核对模型实际收到的修改前后文本 |

该场景使用真实 HTTP、数据库与 SSE。模型响应由脚本提供，沙箱使用本地测试实现。文件经过发布和鉴权下载，校验实际内容与 SHA-256。`report.json` 除任务状态、模型请求次数、工具次数和事件顺序外，还按普通、只读、只读加载收集箱后、沙箱四种状态记录模型输入。

| 字段 | 如何解读 |
| --- | --- |
| `toolDefinitionBytes` | 首个带工具请求中每个 `function` 对象的 UTF-8 紧凑 JSON 字节数及总和，不含外层封装 |
| `toolDefinitionSha256` | 首个带工具请求的整个 `tools` 数组按原字段顺序重新编码为紧凑 JSON 后计算的指纹。相同配置、相同构建分两次启动，比较同一权限和加载状态下的指纹可发现顺序漂移 |
| `messageContentBytes` | 首个带工具请求中各条消息的角色和正文 UTF-8 字节数，按消息顺序记录 |

脚本要求权限和加载状态不变时各次请求的工具指纹相同，覆盖读取、编辑、审批恢复和发布。只读任务加载收集箱后，`readonly+capture` 比 `readonly` 多出一份查询定义。脚本会尝试创建卡片，检查服务端拒绝写入。这些指标不保留请求正文。字节数和指纹无法说明模型是否选对工具或命中缓存，实际 token 用量见[行为评测](features/agent-behavior.md)。

`--scenario memory` 验证跨会话保存、修正、撤回和召回。账号关闭个人记忆后，模型看不到 `memory`，读写请求均不应触发工具调用。`--scenario memory-consolidation` 另外检查后台任务。用户原话和回复摘录分开传入，只有原话可作为偏好证据。前台工具已成功修改记忆时，后台领取任务后直接结束，不再发起模型分析。

默认场景 `experience` 依次运行 `delivery`、`queue`、`conversation` 和 `model-settings`。只在第一项执行 JDBC 测试，四项使用同一份 JAR，分别创建隔离环境。查看本次证据目录中的 `experience-report.json`，可以核对每项结果和 JAR 摘要。综合验收需要完整运行，局部重跑请显式指定单个场景。

例如，排查“点击停止后还能看到回答吗”，可运行 `python3 scripts/test_agent.py --scenario conversation`。脚本在工具参数尚未接收完整时检查桌面和窄屏页面。然后在两条独立会话中分别停止正在输出的回答和只发出工具参数的请求。后者上游仍在等待，页面应能结束停止流程。刷新后核对保留的文字、空回答提示和执行详情中的模型。脚本也验证执行记录、状态查询、取消和进程重启后的恢复。若只想验证停止后的下一条排队消息能否编辑或撤回，选择 `queue`。

- `--api-style` 仅保留 `responses`（默认值，已移除历史 `chat` 协议）。
- 用 `python3 scripts/test_agent.py --help` 查看当前的场景列表。真实模型和外部 MCP 写入均需单独选择和配置。
- 单场景可用 `--skip-browser` 只跑后端，或在已验证构建上加 `--skip-jdbc` 重跑 HTTP 和浏览器检查。`performance` 必须运行 JDBC。`--skip-format-check` 仅跳过 Spotless。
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
