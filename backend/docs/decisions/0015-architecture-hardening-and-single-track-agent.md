# ADR 0015：跨模块隔离硬化、单轨 Agent 收敛与检索索引化

- 状态：accepted
- 日期：2026-11-18
- 关联：[架构现状](../architecture.md)、[Agent 运行](../agent-runtime.md)、[搜索](../features/search.md)、[ADR 0013](0013-consolidate-business-modules.md)

## 背景与约束

随着知识库、收集、发布、资产与通用个人 Agent 并入同一模块化单体，代码库中仍残留若干隐性跨模块耦合与历史双轨包袱：

1. **跨模块物理表耦合与行锁阻塞**：`knowledge`（6 处）、`agent`（`MybatisPersonalMemoryStore`、`MybatisMcpConnectionStore`）以及 `asset`/`blog`/`capture`/`identity.device` 通过 `SELECT id FROM identity_accounts ... FOR [NO KEY] UPDATE` 串行化账号写操作，既违反表归属隔离，又可能与并发外键 `INSERT` 竞争；`AgentMapper.TASK` 直接 `JOIN asset_ephemeral_objects` 判定 `sandbox.resumable`。
2. **分层越界与双轨结构**：部分模块存在 `infrastructure -> application` 服务反向依赖、`backend-app` 导入业务内部类、`AgentEventsController -> EventSignal` 越界依赖基础设施，以及 `knowledge` 内 `importexport` 与 `exchange` 双包并存；`agent` 仍残留旧 `TaskKind`（`answer`/`research`/`edit`/`collect`/`action`）、`CompletionReviewer`、`EditTools` 与 V1/V2 并存工具，以及 `AgentScopeEngine` 可变 `@Autowired` setter。
3. **全文检索与架构测试盲区**：`SearchMapper` 与 `CaptureSearchMapper` 使用 `strpos(lower(...), lower(...)) > 0` 导致无法利用索引；`ArchitectureTest` 未将 `backend-app` 全部组装层纳入公开契约检查，也缺乏对跨模块 SQL 物理表引用的静态守卫。

## 候选方案

- **方案 A：仅靠代码评审与局部测试白名单**：在 `ArchitectureTest` 中对历史越界保留白名单。代价是跨模块 SQL 与分层倒挂会持续回潮，不采用。
- **方案 B：一次性清理跨模块 SQL、收敛单轨契约并硬化零豁免架构测试**：补齐 `identity.api.OwnerLockApi`、`asset.api.AssetMaintenanceApi.filterStoredTemporaryIds` 等公开边界，合并 `knowledge.exchange`、收敛单轨 `TaskKind.AGENT`、增量迁移 `V4__architecture_evolution.sql` 并建立无白名单的 ArchUnit 硬约束。

## 决定与理由

采用方案 B：

1. **事务级咨询锁解耦 `identity_accounts`**：`identity` 新增 `OwnerLockApi`，基于 PostgreSQL `pg_advisory_xact_lock(hashtext(scope), hashtext(ownerId))` 与只读 `EXISTS` 核验账号存在性（不加行锁）；`identity.device`、`asset.direct-upload`、`blog`、`capture`、`knowledge`（`knowledge` 作用域，6 个持久化适配器）与 `agent`（`agent.memory`、`agent.mcp`）全部委托 `OwnerLockApi`，删除全部跨模块 `identity_accounts` 查询。
2. **临时对象批量筛选与自动清理**：`AssetMaintenanceApi` 新增 `filterStoredTemporaryIds(owner, temporaryIds)`，由 `TemporaryAssetCleanup` 周期性清理过期临时对象（保留不可变 `assets`）。`AgentMapper.TASK` 移除 `asset_ephemeral_objects` `JOIN`，仅从 `agent_workspace_checkpoints` 读取最新有效检查点 `temporary_object_id`；`MybatisTaskStore` 与 `ConversationEvents` 通过可选注入 `ObjectProvider<AssetMaintenanceApi>` 批量判定 `sandbox.resumable`（缺省 Bean 时明确判定为 `false`）。
3. **补齐公开契约与消除分层倒挂**：`blog.api.PublicBlogPaths` 与 `identity.api.ApplicationMetadataApi` 替换 `backend-app` 对业务内部类的导入；各业务模块将基础设施所需应用契约上移至 `.port.` 与 `.dto.`；`agent` 新增 `ConversationEventObserver` 端口解耦 `AgentEventsController` 与 `EventSignal`；`AgentScopeEngine` 改为纯构造注入。
4. **`knowledge.exchange` 统一与单轨 `TaskKind.AGENT`**：将 `importexport` 并入统一 `exchange` 包树（`WorkspaceExchangeController` 维持 `/api/v1/exchange/**` HTTP 契约）；`TaskKind` 收敛为唯一 `AGENT("agent", "个人助手")`，移除 `CompletionReviewer`、旧阶段提示词、双轨 `CandidateToolsV2`/`ArtifactToolsV2`/`EditTools` 与 `ResearchPlanMode`/`PlanFilesystem`/`TrustedSkills`，拆出 `DocumentReadTools` 与 `BlockSourceTool`；同步收敛 `openapi.yaml`、`packages/api-client` 与 `OpenApiContractTest`。
5. **`V4__architecture_evolution.sql` 增量迁移**把旧校验表改名为 `agent_completion_checks_history`，保留历史记录。迁移将 `agent_tasks` 的类型、默认值与约束统一为 `'agent'`，并给知识库与收集箱的子串检索建立 `pg_trgm` 索引。
6. **零豁免架构守卫**：`ArchitectureTest` 强制执行：
   - `businessModulesUsePublicContracts` 覆盖 `configuration`、`http`、`application` 全量组装层；
   - `persistenceMustNotDependOnApplicationServices` 禁止全仓 `..infrastructure..persistence..` 及 `identity`/`asset`/`knowledge`/`capture`/`blog` 整个基础设施层依赖 `.port.`/`.dto.` 之外的应用类；
   - `interfacesMustNotDependOnInfrastructure` 禁止全仓 `..interfaces..` 依赖 `..infrastructure..`；
   - `sqlMappersMustOnlyReferenceOwnModuleTables` 扫描全业务模块 MyBatis 注解及接口静态 SQL 常量，按表前缀归属断言零跨模块 SQL 表引用。

## 后果与验证

- **迁移与兼容性**。旧校验记录随归档表保留。任务类型归一化为 `'agent'`。GIN 索引为子串检索提供索引路径，有额外的写入维护开销。
- **验证要求**：通过 `MigrationBaselineContractTest`、`DtoBuilderContractTest`、`OpenApiContractTest`、`ArchitectureTest`、各模块单元与持久化锁/批量过滤测试、`./mvnw verify`、`python3 scripts/check_docs.py` 及前端工作区 `test`/`check`/`build`/`test:artifact:built` 验证；真实 PostgreSQL `V4` 执行与运行期行为另行在 `-Pintegration` / `agent-integration` 隔离库环境验证。

## 替代关系

本 ADR 补充并硬化 [ADR 0013](0013-consolidate-business-modules.md) 的模块边界守卫；不改变 `common.error` 纯度、原生正文 v4 契约与不可变 `assets` 语义。
