# 架构现状

[首页](../../README.md) / [后端文档](README.md) / 架构与决策

> [!NOTE]
> 本文描述 `backend/` 下 Java 25 / Spring Boot 4.1.2 模块化单体的现行结构与硬边界。数据库于 2026-12-06 完成单文件基线归并，以 [V1 初始 schema](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 初始化全新空库（后续变更从 `V2` 起增量追加）。历史取舍见 [ADR 索引](decisions/README.md)。

## 模块拓扑与职责

后端采用 Maven 八模块、单 Spring Boot 应用部署：外层按业务域拆模块，内部按需采用 DDD 分层并在层内按功能分包。只有 `backend-app` 打包可执行 JAR（`donts-backend.jar`），其余七个模块均为普通 JAR。

以下编译依赖图反映各模块 `pom.xml` 的实际声明，跨模块调用仅限公开 `*.api.*` 契约与纯值对象，模块间无环：

```mermaid
flowchart LR
    App["backend-app"] --> Agent["agent"]
    App --> Blog["blog"]
    App --> Capture["capture"]
    Agent --> Blog
    Agent --> Capture
    Agent --> Knowledge["knowledge"]
    Blog --> Knowledge
    Capture --> Knowledge
    Knowledge --> Asset["asset"]
    Asset --> Identity["identity"]
    Identity --> Common["common"]
```

| Maven 模块 | 当前职责 |
| --- | --- |
| `common` | 纯业务错误包（`common.error`）、共用 DTO（`ApiResponse`、`PageResult`）、统一 `JsonUtils` 与出站代理策略（`common.net`）；不依赖业务模块或 Spring |
| `identity` | 账号、登录与不透明 Bearer 会话（Sa-Token + Redisson）、设备授权、可信身份（`CurrentActor`、`ExecutionIdentity`）、账号通用偏好及跨模块咨询锁 `OwnerLockApi` |
| `asset` | 私有不可变附件元数据、归属校验、S3 预签名直传与流式下载、临时对象登记及过期清理（`AssetMaintenanceApi`） |
| `knowledge` | 原生 Tiptap v4 正文、不可变历史与检查点、页面树、收藏/最近访问、标签、双向链接、正文资源与手工附件、Markdown 交换、语义编辑（`KnowledgeEditApi`）及工作区导入导出（`exchange`） |
| `capture` | 收集模块：幂等收集卡片、扩展 DOM 快照直传或服务端 SSRF 防护抓取、私有 S3 封面转存、可选 AI 理解 SPI（`CaptureAiEnricher`）、`user`/`ai` 双源标签、轻追记时间线、回收恢复与一步转正页面 |
| `blog` | 博客站点配置、文章草稿、AI 发布资料建议、冻结预览、不可变公开快照、独立媒体清单授权、公开只读 API（含 RSS/sitemap）及 Java Thymeleaf 渲染与有界 HTML 缓存 |
| `agent` | 基于 AgentScope Java `2.0.5` 的个人写作与研究助手：会话与任务编排、默认审批/Bypass 免审批与改前修订恢复、派生只读子 Agent、分层记忆与后台归并、工具输出限长与上下文摘要、远程 MCP 连接与受控写入、原会话定时任务、分支对话（Fork）、个人技能（`SKILL.md`）及按需 E2B 沙箱执行与作品渲染 |
| `backend-app` | 启动组装、Flyway 迁移、HTTP 鉴权/异常/8 MiB 请求体上限、跨模块全局搜索（`GlobalSearchService`）、工作区首页活动汇总（`WorkspaceActivityService`）、离线维护 CLI（`MaintenanceMain`）及架构与集成测试 |

模块划分遵循 [ADR 0013](decisions/0013-consolidate-business-modules.md)：只有具备清晰业务边界与编译期隔离收益的领域才独立成 Maven 工程；知识导入导出归 `knowledge`，账号偏好归 `identity`，全局搜索与工作区活动聚合归 `backend-app`。

## 模块内分层与架构守卫

每个业务模块按 `interfaces` / `application` / `domain` / `infrastructure` 分层，层内按具体功能分包（例如 `knowledge` 中的 `document`、`history`、`tree`、`tag`、`attachment`、`content`、`exchange`）。仅在职责真实存在时建目录，不预建空包。

[ADR 0015](decisions/0015-architecture-hardening-and-single-track-agent.md) 确立了零豁免的 ArchUnit 守卫（位于 `backend-app/src/test/java/com/donts/backend/bootstrap/`）：

- **跨模块公开契约**：跨业务模块与 `backend-app` 只能访问对方公开 `*.api.*` 接口及 `knowledge.domain.content.{model,editor.model}` 纯值类型，禁止导入内部实现、仓储或 Mapper。
- **层间依赖单向性**：`domain` 不依赖 Spring、Jackson、AgentScope 或 Reactor；`interfaces` 不依赖 `infrastructure`；持久化与基础设施层不反向依赖应用服务（仅允许依赖 `.port.` 与 `.dto.`）。
- **单模块 SQL 归属**：逐表校验业务模块 MyBatis SQL 仅访问本模块物理表，全仓业务 SQL 禁止跨模块查询 `identity_accounts` 或直接 `JOIN` 其他模块表。
- **Agent 单轨与沙箱边界**：`agent` 统一执行 `TaskKind.AGENT`，禁止启动宿主浏览器或本机容器渲染子进程（`SandboxRuntimeArchitectureTest`）。

## 共用协议、JSON 与事务边界

### 统一响应与序列化

`/api/**` 业务 JSON 接口统一由 Controller 显式返回 `common.dto.ApiResponse<T>`（固定 `{code, desc, data}`，保留真实 HTTP 状态码，无数据或失败时 `data` 显式为 `null`），不使用 `ResponseEntity` 或全局盲目包装。按页码分页的接口复用 `PageResult(items, total, page, pageSize)`，历史与全局搜索使用独立游标分页。私有附件下载、公开快照媒体、工作区 ZIP 导出通过 `void HttpServletResponse` 输出二进制，公开 RSS/sitemap 输出 XML，Agent 实时事件使用认证 SSE，健康检查与静态 `/openapi.yaml` 保持原生格式。

`common.json.JsonUtils` 维护单一不可变 Jackson 3 `JsonMapper`：拒绝未知字段、隐式标量转换与基础类型 `null`，默认省略普通 `null`（协议要求显式 `null` 的字段由字段注解保留），时间统一为 ISO 8601 UTC 字符串。`backend-app` 的 `JsonConfiguration` 在启动时用 `JsonUtils.sharedMapper()` 注册 HTTP Bean，使 HTTP 与 JSONB 持久化保持同一套规则。AgentScope、OpenAI 与 MCP SDK 使用的 Jackson 2 隔离在 `agent` 基础设施层内，跨边界仅传递公开值或 JSON 文本。

### 事务边界与咨询锁

数据库事务声明在 `application` 层的完整用例入口（`@Transactional`），Repository/Mapper 参与调用方事务，不用 `REQUIRES_NEW` 拆散原子写入。对象存储上传、网页抓取、MCP 通信与模型调用全部放在数据库事务之外。

#### 删除一个标签，谁负责清理关联

[迁移 V3](../backend-app/src/main/resources/db/migration/V3__drop_db_business_logic_and_constraints.sql) 移除了业务外键、CHECK、触发器、函数和视图。判断现行行为时要同时读[基线后的迁移](operations.md#v1-数据库基线)和应用事务。数据库仍负责主键、唯一性、非空与并发控制。

比如[删除标签](features/tags.md)，应用先按账号清掉文档与标签的关联，再删除标签本身。任一步失败，事务一起回滚。只找数据库级联规则会漏掉这段逻辑。[永久删除收集卡片](features/captures.md)和[记录产物版本](features/agent-sandbox.md)也能在各自的仓储里看到写入顺序。

#### 哪些写入会互相等待

跨模块需要按账号串行化的操作通过 `identity.api.OwnerLockApi` 获取 PostgreSQL 事务级咨询锁（`pg_advisory_xact_lock(scope, ownerId)`）并核验账号存在。锁按业务作用域与账号划分。

| 锁作用域 `scope` | 负责模块与协调场景 |
| --- | --- |
| `"knowledge"` | 文档创建、页面树移动、回收恢复、局部编辑计划提交、标签替换、文档附件绑定、导入回执 |
| `"identity.device"` | 设备授权挑战与决策 |
| `"asset.direct-upload"` | 附件直传票据配额与幂等准备 |
| `"blog"` | 站点配置、草稿、预览、发布与撤回 |
| `"capture"` | 收集卡片创建与状态流转 |
| `"agent.memory"` | 个人记忆偏好更新与归并 |
| `"agent.mcp"` | MCP 连接登记、探测与授权变更 |

普通文档正文保存继续使用文档级 `baseRevision` CAS（`UPDATE` 同时匹配 `owner_id`、`id` 与 `revision`）。

## 正文模型、生命周期与基础设施

### 原生 Tiptap v4 正文与交换

权威正文格式为 `{ "schemaVersion": 4, "editor": ... }`（见 [ADR 0011](decisions/0011-content-node-objects.md) 与 [ADR 0012](decisions/0012-native-content-only.md)），直接保存 Tiptap 原生节点树、对象形式 `marks` 和白名单属性，避免前后端之间来回转译失真。`EditorNode` / `BlockNode` / `InlineNode` 搭配含 `code`/`desc` 的 `EditorNodeType`，在领域层直接检查每个节点的合法性并生成纯文本投影；`EditorContent` 负责全篇预算校验（深度 64、50,000 节点、1,048,576 UTF-16 单元、100 个唯一资源，表格上限 100x100）；HTTP 层再由 `RequestBodyLimit` 统一拦截超过 `8 MiB` 的 JSON 请求。

Markdown 仅作导入导出交换格式，在 `knowledge` 基础设施层通过 CommonMark 及官方删除线、GFM 表格和任务列表扩展适配，预览时明确返回结构降级告警。需要无损往返时走 `knowledge.exchange` 的 ZIP 原生导出包：导出包通过 manifest 同时保存原生 JSON、页面层级、标签、手工附件与资源引用，导入时新建内部标识并自动重映射站内链接，防止覆盖现有页面。详见 [原生富文本正文](features/rich-content.md)、[Markdown 交换](features/markdown.md) 与 [工作区交换](features/exchange.md)。

### 文档生命周期与私有附件

文档活动条件为 `trashed_at IS NULL`。创建、保存、历史恢复与软删/恢复均在单一 PostgreSQL 事务内同步写入正文、不可变历史快照（`knowledge_document_versions`）、搜索文本投影及当前/历史资源引用与块链接投影。页面树由纯领域 `DocumentTree` 维护，每账号上限 10,000 篇活动文档；软删除单篇时将其直接子节点提升为根，更深后代跟随。标签每文档上限 20 个，手工附件列表每文档上限 100 个，均不纳入正文修订与历史。

`asset` 将原始字节存入私有 S3 兼容桶，PostgreSQL 仅存归属、长度与 SHA-256 元数据。正常上传走「准备短时预签名票据 -> 浏览器条件 `PUT` 直传 S3 -> 后端核验实际长度与摘要后原子发布」三步，单文件上限 `6 MiB`。未发布临时对象由 `AssetMaintenanceApi` 与 `TemporaryAssetCleanup` 周期回收；已确认的正式 `assets` 原始字节不可变，不提供自动 GC 或永久删除。详见 [私有附件](features/assets.md) 与 [正文资源](features/content-assets.md)。

### Redis 与统一连接

Redis 统一使用单一 `RedissonClient`：承载 Sa-Token 官方 Redisson/Jackson 3 会话 DAO（30 天有效期，剩余不足 15 天自动滑动续期）、登录共享限流（`RRateLimiter` OVERALL 模式：每账号 10 次/60 秒、每直接来源地址 60 次/60 秒）与博客公开页面有界 HTML 缓存。`/health/ready` 探测 PostgreSQL 与 Redisson 连接，不探测 S3 或模型服务。详见 [Redis、会话与登录限流](features/redis.md)。

## 收集箱、个人博客与工作区聚合

- **收集箱（`capture`）**：负责管理不可变原始来源与图片尺寸，支持幂等创建卡片、`user`/`ai` 双源标签和 flomo 式轻追记，并可随时通过 `CaptureDocumentPromoter` 一步转正为知识库页面。网页快照支持扩展直传 `clientSnapshot`，也支持服务端虚拟线程（`CaptureSnapshotRunner`）后台抓取；抓取时每跳校验 DNS 并钉住公网 IP（支持可选出站代理），封面转存私有 S3 以防原站外链失效。AI 理解由 `CaptureEnrichmentRunner` 通过可选 `CaptureAiEnricher` SPI 委托下游 `agent` 执行，避免收集模块反向耦合模型运行时。详见 [收集模块](features/captures.md)。
- **个人博客（`blog`）**：按 `SiteService`、`DraftService`、`PreviewService`、`PublicationService`、`PublicBlogService` 分工，通过 `KnowledgeApi` 读取可信快照。预览冻结内容与媒体清单，确认发布生成独立不可变公开版本；源文档后续修改或删除不自动覆盖线上文章。匿名 `GET`/`HEAD` 仅开放 `/api/v1/public/blog/**` 与 `/blog/{siteKey}`，媒体按当前公开版本清单的独立 key 授权，不暴露私有 `assetId`。详见 [独立博客发布](features/publishing.md)。
- **工作区跨模块聚合（`backend-app`）** 使用 `GlobalSearchService` 组合知识与收集搜索。[WorkspaceActivityService](../backend-app/src/main/java/com/donts/backend/application/activity/WorkspaceActivityService.java) 在只读的一致性快照中通过 `WorkspaceActivityMapper` 汇总写作、收集和模型用量，按设备时区切分日期。会话活跃度和用量共用模型请求筛选条件。按日查看时，先按类型和对象 ID 去重，页内条目和总数复用这次聚合。即使请求页越界，响应仍携带当天总数，条目为空。

## Agent 架构与执行边界

`agent` 模块在当前 Java 应用内直接运行，基于 AgentScope Java `2.0.5`，无额外启用门禁或独立服务进程，可用性由账号级模型与连接配置决定：

- **业务权威与框架状态分离**：会话、任务、租约、预算与提案回执全部由产品 PostgreSQL 表保存；AgentScope 框架检查点则独立落在 `JdbcAgentStateStore` 中并受 `FencedAgentStateStore` 围栏约束。框架结束事件只算候选结果，必须经过应用层核验交付与回执后，任务才进入终态。
- **核心编排链路**：`POST /api/v1/agent/conversations/{id}/messages` 为唯一对话与任务入口；`AgentWorker` 在进程内至多 2 个并发槽位（每会话至多 1 个活动任务）上通过虚拟线程调度 `TaskRunner` 与 `AgentScopeEngine`；`AgentLeaseKeeper` 在独立守护线程上持续核验设备会话撤销与预算并续期 30 秒租约。
- **工具与审批体系**：任务受理时按账号配置冻结可用工具。模型通过 [`tool_search` 按需加载管理工具](features/agent-prompts.md#管理工具怎样按需加载)的参数定义。业务操作仍由 `ToolDispatcher` 派发、计入预算并限制输出大小。支持无状态单跳文档新建/重写与局部编辑（`write_doc` / `edit_doc` + `DocumentAuthoringService`）、收集创建、`ask_user` 交互确认、`web_search` / `web_fetch`、远程 MCP 连接（`tool_search` / `mcp_call`）、`load_skill` 按需技能激活（持久化至 `agent_tasks.activated_skills`）与分层记忆工具（`memory`）。支持会话级默认审批与 Bypass 免审批模式：Bypass 下文档与收集写入在租约内自动生效并保留 `baseRevision` CAS 校验与历史快照供随时恢复，已授权 MCP 写操作自动执行，`ask_user` 与 `mcp_call` 未授权写请求始终保持人工暂停（统一走 `ToolSuspendException`）。
- **派生子 Agent 与上下文治理**：`DelegateTasksTool`（`delegate_tasks`）直接驱动内存态 `ReActAgent.streamEvents(...)` 执行只读子任务，支持按步骤增量查看与单子任务取消，不共享写权限。上下文治理禁用框架内置宿主落盘压缩，采用自研 `BoundedToolOutput`（UTF-8 字节硬上限分页与图片缩放）+ `ContextCompactionMiddleware` + 手动会话压缩（`/compact`）与内嵌 `context-windows.json` 目录。
- **统一 E2B 沙箱与作品渲染**：所有 Mermaid / draw.io / HTML 视觉作品渲染与通用代码执行均通过 `E2bRuntime` / `E2bExecutionSession` / `E2bFiles` 在远端 E2B 私有模板内按需运行（`DemandSandbox` 首次 I/O 才建实例，同任务会话内复用热沙箱与预安装 Playwright），Java 业务进程不包含浏览器驱动或宿主渲染器。
- **分层记忆、定时与分支**：个人偏好与情景记忆以 PostgreSQL 为权威源，后台 `MemoryReviewWorker` 按静默窗口归并；原会话定时任务由 `AgentSchedulePoller` 通过数据库锁幂等触发；分支对话冻结截止位置的可见对话文字并隔离源会话权限与提案。

详细的引擎生命周期、超时分层、配置项与表结构见 [Agent 运行架构与实现](agent-runtime.md)，跨端产品交互协议见 [跨端 Agent 运行协议](../../docs/agent-runtime.md)。

## 当前边界与非目标

- **单用户自托管**：不提供多租户协作空间、公开注册或细粒度成员角色体系，跨账号访问一律返回 404。
- **无历史系统兼容负担**：按 [ADR 0005](decisions/0005-knowledge-first-fresh-start.md) 与 [ADR 0012](decisions/0012-native-content-only.md) 设计，不兼容历史 Nest/Pi 协议或早期原型正文格式。
- **资产保守策略**：已确认私有附件与文档历史快照不可变，当前不提供自动永久 GC；备份与恢复必须联合保存 PostgreSQL、S3 对象与加密主密钥。
