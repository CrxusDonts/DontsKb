# 架构现状

数据库编号说明：本文旧 Vxx 是历史切片编号，现已并入 [V1 初始 schema](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。当前 V1 只用于全新空库，后续从 V2 起增量追加；历史编号和验收引用不表示当前基线已重跑。

[文档导航](README.md)

## 定位与约束

个人应用后端，知识库为首个业务。采用 Maven 多模块、单 Spring Boot 应用部署；外层按业务划分，内部按需务实 DDD
分层，层内按功能分包。不兼容旧协议；已授权的文章迁入按运维流程独立执行。通用个人 Agent 已按确认方案 A 接入同一 Java
应用，可用性由实际模型与服务设置决定；当前能力与验收边界见 [Agent 运行](agent-runtime.md)。

相关决定：[多模块部署](decisions/0003-maven-modular-monolith.md)、[业务组织](decisions/0004-business-modules-pragmatic-ddd.md)、[新系统与优先级](decisions/0005-knowledge-first-fresh-start.md)、[首条链路技术选择](decisions/0006-first-knowledge-slice.md)、[共用 DTO 与 JSON](decisions/0007-common-json-and-dto.md)、[知识库补全与基础设施](decisions/0008-knowledge-lifecycle-and-infrastructure.md)。

## 已实现模块

| Maven 模块    | 当前职责与项目依赖                                                                         |
|---------------|--------------------------------------------------------------------------------------------|
| `common`      | common.error纯错误约定、共用DTO与统一JSON；不依赖业务或Spring                              |
| `identity`    | 账号、登录与设备会话、可信身份、主题/字体/正文宽度偏好                                     |
| `asset`       | 私有不可变资源、归属、元数据、S3适配与下载；供多个业务复用                                 |
| `knowledge`   | 正文与历史、页面树、导航、标签、附件关系、导入导出                                         |
| `capture`     | 原始材料、备注、独立整理/归档/回收状态、预览确认与页面关联                                 |
| `blog`        | 博客站点、公开快照、媒体授权、标签、撤回、Java 页面渲染与公开访问                                         |
| `agent`       | 用户任务、审批与回执、授权执行、AgentScope Harness 编排；只通过其他业务公开 API 读取与写入 |
| `backend-app` | 启动组装、迁移、HTTP认证/错误边界、全局搜索编排、产物与集成验收                            |

当前八个Maven子模块，只有 backend-app 生成可执行 JAR，其他为普通 JAR。目录位于产品仓库 backend/，Java包为
`com.donts.backend`。agent 是已实现的业务模块，拥有独立任务完成判定与业务审批边界，不是独立平台。

Maven按实际业务边界划分，模块内按职责分层、层内按功能分包。表、状态或Controller/Service本身不构成拆工程理由，还需说明编译期隔离的实际收益。asset的私有资源被多个业务复用；capture的材料可长期不转成文档；blog的公开快照与私有文档生命周期分开。知识导入导出目前属于knowledge；账号偏好属于identity；全局搜索只做跨业务查询编排，放app。完整取舍见[ADR0013](decisions/0013-consolidate-business-modules.md)。

## 功能与职责分包

模块内先按application/domain/infrastructure/interfaces等职责分层，层内再按功能和真实职责分组。例如 knowledge 的
`domain.document.model` / `repository`、`domain.history.model` / `repository`、`domain.tree.model` / `service` /
`repository`；版本化正文外壳和历史格式位于 `domain.content.model`，原生编辑器值与校验分别位于
`domain.content.editor.model` / `service`。identity 的账号状态与存储端口分别位于 `domain.model`、`domain.repository`
。独立领域算法才进入 service，接口 DTO 按 dto 等实际职责归组；不把模型、仓储和服务全平铺，也不预建无职责空目录。

HTTP 和持久化同样按功能分包：文档 Controller 位于 `interfaces.http.document`，Mapper/Row/适配器位于
`infrastructure.persistence.document`。跨模块只导入公开 API；知识附件绑定使用 asset.api，不导入 S3 客户端、对象键或附件
Mapper。

## 共用 DTO 与 JSON

共用响应位于 `com.donts.backend.common.dto.ApiResponse`；真正按页码分页的接口复用 `PageResult(items,total,page,pageSize)`
，历史和全局搜索分别使用明确的游标页。普通有界列表仍直接作为 data 数组。业务特有的请求、摘要和状态留在所属业务模块，不把所有
DTO 汇总进 common。common.error保持纯错误约定，领域仅可依赖该包；架构测试禁止它依赖JSON、协议DTO或框架。

`common.json.JsonUtils` 维护单一、不可变的 Jackson 3 JsonMapper，静态 `toJson(Object)` / `fromJson(String, Class<T>)`
是业务与基础设施的 JSON 入口。未知字段、隐式标量转换与基础整数 null 拒绝，普通 null 字段省略，时刻为 ISO 8601 UTC
字符串；公开契约要求的 data、根 parentId 与分页结束 nextCursor 显式 null 通过字段注解保留。原生正文属性中的显式
null/default 作为正文内容完整保留。

app 的 `JsonConfiguration` 在启动时用 `JsonUtils.sharedMapper()` 注册 HTTP Bean，HTTP 与 JSONB 持久化采用同一实例。sharedMapper
仅供启动组装，不作为业务调用入口；没有静态注入或可变全局 setter。业务与基础设施不再注入 ObjectMapper，也不创建自己的
mapper；domain 不依赖 common.json 或 Jackson。

## 写入与依赖边界

HTTP 入口使用 identity 的 `CurrentActor` 获取可信账号，不接受请求自报 ownerId。文档归账号所有，第一版没有多人空间/成员体系；跨归属查询和写入返回
404。

知识应用服务协调真实领域对象与存储接口。正文结构和修订规则不依赖 Spring、数据库或 AgentScope。MyBatis-Plus 在身份模块复用普通
CRUD；知识 JSONB 与 revision CAS 使用明确 SQL。数据库 `UPDATE` 同时匹配 ownerId 和
revision；应用事务包含文档更新及历史写入，历史失败会回滚文档。搜索文本随正文保存和历史恢复同步更新；基础搜索直接使用带归属过滤的
MyBatis 只读查询，不为简单投影增加仓储转发层。历史通过快照仓储按真实修订倒序游标分页，恢复复用真实 DocumentService
保存流程，原快照不变；手工检查点在独立表标记已有快照，不产生正文修订。

数据库事务放在 application 的完整用例边界，应用层允许依赖 Spring 并使用 `@Transactional`；纯领域规则仍不依赖框架。Repository/Mapper
加入调用方事务，不能通过各自 `REQUIRES_NEW` 拆开文档、投影和历史的一致提交。远程调用与长时间模型执行不放在数据库事务内。

当前权威正文 v4 使用 `{schemaVersion:4,editor}`，直接保存现有 Tiptap 原生树、marks 对象及完整白名单属性，不把前端正文转换为简化
root。领域独立校验结构、全局块身份、资源角色和预算（深度 64、50000 节点、1048576 UTF-16 单元、100 个唯一资源、表格最多
100×100）；JSON 请求上限为 8 MiB。原型 v1–v3 和 root
字段已删除，V19收紧当前文档与历史快照约束；[ADR0009](decisions/0009-rich-content-and-markdown.md) 中旧版 root
与前端契约的差异属于历史背景，不是当前 v4 接入限制。

正文的Java模型按具体节点封装语义：`EditorNode`/`BlockNode`/`InlineNode`表达公共角色，节点type返回含code/desc的
`EditorNodeType`枚举；text/list/table/layout/media子包持有节点及类型化属性。节点保证自身规则、文本投影与资源声明，
`EditorContent`管理全篇预算、身份和祖先上下文；`DocumentContent`仅校验当前版本并承载原生正文行为，不再保留旧类型和版本分派。原生JSON转换由公开
`TiptapNodes`及基础设施`ContentJsonModule`
处理；统一mapper在构造时发现模块，领域无Jackson依赖，不因多态另造mapper。详见[正文对象设计](superpowers/specs/2026-11-07-content-node-objects.md)。

MarkdownCodec 是 knowledge 应用边界，CommonMark 及官方扩展适配位于 infrastructure/content/markdown，不进入 domain。预览生成原生
v4 与固定告警；资源 URI 由应用按可信 owner 一次批量查询元数据后补齐真实声明，不写库、不读对象字节或请求远程链接。确认复用普通创建/保存并重新校验。导出通过既有
DocumentService 读取可信归属和活动状态，仅处理当前原生正文；Markdown 无法无损表达的原生结构明确告警，精确交换使用包含原生
JSON 的 ZIP manifest。

业务 JSON HTTP 入口显式返回 `ApiResponse<T>`，统一 `code / desc / data`，保留真实 HTTP 状态；当前文档数据使用明确 JSON
schema 的不可变 Document 状态。KnowledgeFacade 实现实际跨业务所需的公开 KnowledgeApi，负责可信快照、创建/保存、批量导入导出与
Markdown 交换，不暴露知识仓储。私有附件、公开快照媒体及工作区 ZIP 显式以 void HttpServletResponse 输出二进制，公开
feed/sitemap 可输出 XML，均为 JSON 包装的明确例外；不用 ResponseEntity 或 base64 JSON。健康和静态资源也不套业务响应。跨模块只使用明确公开
API，架构测试约束知识不能依赖身份私有实现、领域不能依赖框架、模块不能循环。

页面树由纯领域 `DocumentTree` 负责环检测、归属与同级顺序，导航元数据通过独立表存储。未组织文档通过左连接作为默认根；每账号读取完整活动文档的有界快照（上限
10,000）。同账号移动先在事务内通过 `identity.api.OwnerLockApi` 获取 `"knowledge"` 作用域事务级咨询锁并核验账号存在，再规范化并保存完整导航；不改变正文修订、修改时间或历史。查询输出广度优先的平铺数组；树不使用正文
CAS，也没有单独的客户端版本。创建用例与树移动共享事务级咨询锁，不加 `identity_accounts` 行锁从而避免阻塞跨模块并发外键 `INSERT`。创建在同一事务校验 10000 篇上限和可选 parentId/position，保存正文、历史、全部投影、导航及可选 operationId
回执。同账号相同标识/归一化输入重试返回首次不可变创建快照，不同输入复用标识为 409；省略标识不去重。

## 文档生命周期与附件

文档活动条件为 `trashed_at IS NULL`
。正常读取、保存、搜索、历史、树和文档标签/附件入口都限定活动状态。回收站只软删除单篇，正文与关联保留；直接孩子提升为根、更深后代跟随。恢复目标成为根，不重挂旧孩子。删除/恢复均
revision CAS、更新时间与新历史同事务提交。

文档创建、页面树、回收站、标签、附件关系和导入回执修改通过 `OwnerLockApi` 的 `"knowledge"` 事务级咨询锁串行协调，身份设备授权（`"identity.device"`）、附件直传（`"asset.direct-upload"`）、博客发布（`"blog"`）、收集（`"capture"`）、Agent 记忆（`"agent.memory"`）与 MCP 连接（`"agent.mcp"`）同样统一委托 `OwnerLockApi`，全仓业务 SQL 禁止查询 `identity_accounts`；普通正文保存继续使用文档 CAS。标签名由
`(owner_id, lower(name))` 唯一索引保护，每文档最多 20 个标签，整集合替换；标签删除只级联清关联。导航、标签与附件关系不是正文历史的一部分。

asset 把原始字节放入私有 S3 兼容桶，PostgreSQL 只保存归属与摘要元数据。每次上传使用新随机键和条件新建，单次上传最多 6 MiB；远程 PUT
在数据库事务外完成，元数据失败时先核对提交结果再补偿本次对象。私有下载先验证归属、字节长度与 SHA-256，再以附件头输出；未提供永久删除、GC
或按私有 assetId 公开访问。发布媒体另以当前不可变快照的独立清单 key 授权。文档手工附件列表与正文引用分开维护；原生 v4
的图片、附件、HTML 和图表资源节点已实际接入现有编辑器，工作区交换同时保留正文资源与手工附件关系。`AssetMaintenanceApi.filterStoredTemporaryIds` 提供按 `owner` 与未过期 `'stored'` 状态的批量临时对象筛选，并由 `TemporaryAssetCleanup` 周期清理过期临时对象（不删除正式 `assets`）。

附件持久化在 `infrastructure.persistence` 下按 `metadata`、`directupload`、`uploadrequest` 和 `ephemeral` 分组。每组集中维护对应 Mapper、Row 和适配器，MyBatis 扫描仍覆盖整个业务模块；跨业务调用只使用 `asset.api`。blog 公开路径与站点元数据分别通过 `blog.api.PublicBlogPaths` 与 `identity.api.ApplicationMetadataApi` 暴露，不再向 `backend-app` 泄露内部实现。

Redis 统一使用单一 RedissonClient，官方 Sa-Token Redisson DAO/Jackson3 插件保存会话，RRateLimiter OVERALL
管理账号与地址额度。这里不使用手写 Lua 计数器或 RedisTemplate；文档写入仍使用数据库事务与行锁。readiness 探测数据库及
Redisson 连接，不探测 S3。

历史 v3 引入 assetImage/assetFile；当前 v4 直接保留编辑器的 assetImage、attachment、htmlEmbed、diagram
及其原生属性。DocumentAssetValidator 在创建、保存和历史恢复时一次批量校验可信归属，并逐角色校验 filename/MIME/size 声明、HTML
大小和图表源/预览媒体类型；不访问 S3。MybatisDocuments 在同一事务维护当前引用、不可变版本引用及块/链接投影；复合外键保护
owner 与确切修订。无引用正文不解析可选附件 API。GET content-assets
读取同一正文快照的资源元数据，手工附件列表继续独立。见[ADR0010](decisions/0010-inline-assets-and-history.md)、[正文资源](features/content-assets.md)
及[原生正文](features/rich-content.md)。

## 已实现链路与后续范围

已实现：账号和独立设备会话、文档幂等创建与原子父位置、原生Tiptap正文v4直接保存与资源/块/链接投影、全局知识与收集检索、不可变历史与独立检查点、页面树与导航、回收恢复、标签与偏好、私有附件、收集引擎 v2（幂等收藏、网页快照与私有封面转存、AI 理解 SPI、追记时间线与一步转正）、快照发布及多文件/ZIP交换。当前已实际接入现有Web，并逐项完成真实Java联调；完整覆盖以[迁移矩阵](plans/2026-11-07-non-agent-migration.md)
与本次执行报告为准。

延后：独立Agent、多人协作、附件自动GC与保留策略，以及旧CLI的细粒度compile/changes/blocks协议。原生正文覆盖当前编辑器已声明的节点与marks，有明确属性、结构和预算约束；不是接受任意Tiptap
schema或任意Markdown扩展。

长期方向仍见[知识设计草案](designs/knowledge-module.md)和[后端模块建议](designs/backend-modules.md)
。这些草案中的未来对象与功能不代表已经实现。

功能边界与接口分别见[基础搜索](features/search.md)、[文档历史与恢复](features/document-history.md)、[页面树](features/document-tree.md)、[回收站](features/trash.md)、[标签](features/tags.md)
与[附件](features/assets.md)。这些能力的自动化测试定义与执行入口见[测试说明](testing.md)，不以架构描述代替当前运行结果。

账号偏好独立于知识库，位于identity各层preferences功能包；capture
维护不可变原文/来源、图片宽高解码、幂等回执、双源标签（`user`/`ai`）、追记时间线、归档回收与一步转正（`CaptureDocumentPromoter`）。网页正文快照与封面转存支持浏览器扩展直传或服务端后台抓取，后台每跳执行全部
DNS/IP 校验并钉住公共地址，禁止代理绕过、私网与凭据转发，封面图转存至私有 S3（`AssetApi`），失败保存真实状态且不改卡片正文修订；AI 理解通过可选 `CaptureAiEnricher` SPI 解耦到下游 `agent` 实现。backend-app的application.search/http.search组合
KnowledgeSearchApi/CaptureSearchApi，不直接读其他模块表。只有 backend-app 组装运行。

blog通过 KnowledgeApi 读取完整可信快照，站点/文章草稿和可检查预览在明确确认后生成独立不可变版本；私人原文后续变化不自动改公开内容。HTML
仅为安全只读投影，版本化 JSON 仍是权威正文。匿名 GET/HEAD 只放行 `/api/v1/public/blog/**`，媒体必须命中站点与文章当前公开版本的独立清单
key；私有 assetId、旧版本、撤回文章或关闭站点不能旁路读取。公开标签/归档/搜索/feed/sitemap 只读当前公开快照；私有发布标签目录和批量
CAS 变更只改草稿，不改已发布版本。见[发布](features/publishing.md)。

knowledge各层 `exchange` 功能（含 `application.exchange.{batch,markdown,workspace,dto,port}`、`domain.exchange`、`infrastructure.exchange.{archive,persistence}` 与 `interfaces.http.exchange.WorkspaceExchangeController`）通过 KnowledgeApi 的有界 REPEATABLE_READ 快照与原子批量入口协作。多 Markdown/HTML 或 ZIP
先无写入预检，确认绑定文件摘要和 operationId；对象上传在数据库事务外，随后页面、历史、投影、树、标签、手工附件和完成回执一次事务提交。失败可能保留已上传私有对象，不能自动删除或重试。ZIP
v2 manifest 保存完整原生正文与手工附件，导入新建文档/块/资源标识并重映射内部链接，不覆盖已有页面；CommonMark、jsoup、Commons
Compress 分别承担语法解析与归档读取，不执行输入 HTML 或访问导入链接。见[工作区交换](features/exchange.md)。

公开KnowledgeApi提供批量页面关联与完整文档快照、幂等创建、CAS保存和原子导入。跨模块不得导入其他业务应用、仓储或基础设施。app内`configuration`、`http`与`application`层全量受相同公开契约约束，不能直接访问业务内部类或Mapper。content.model与content.editor.model中的DocumentContent、节点、marks及其资源引用/用途是明确公开的版本化纯值契约，收集、发布和交换可复用；不机械复制同构编辑器树。ArchUnit在零豁免前提下明确禁止跨业务依赖内部实现、禁止持久化与基础业务基础设施层反向依赖应用服务（`.port.`/`.dto.` 除外）、禁止 `..interfaces..` 依赖 `..infrastructure..`，并逐表校验业务模块 MyBatis SQL 仅访问本模块物理表（见[ADR 0015](decisions/0015-architecture-hardening-and-single-track-agent.md)）。

当前正文协议收敛见 [ADR 0012](decisions/0012-native-content-only.md)，原型历史不会通过运行时适配继续解释。

全工程封装与抽象检查见[本轮记录](verification/2026-11-07-encapsulation-audit.md)
。标题、设备兑换和导入状态转换的不变量由对应领域对象保证，JSON边界显式转换稳定编码。架构测试约束所有当前业务模块只能使用其他模块的公开契约，以及公共基础不能反向依赖业务或Spring；增加业务模块时同步维护架构测试的模块清单。

## 博客应用用例

博客的站点配置、文章草稿、冻结预览、发布/撤回和公开读取分别由 `SiteService`、`DraftService`、`PreviewService`、`PublicationService` 和 `PublicBlogService` 负责，控制器直接依赖对应服务。`PublicationMedia` 集中维护媒体清单、授权与完整性校验；`PublishingAccess` 复用站点、文章和预览的归属与状态检查。

写用例的事务声明保留在服务公开方法，覆盖所有者锁、修订校验、快照写入与操作回执。共享读取协作者参与调用方事务，不以新事务拆开一次发布，也不依靠同类自调用触发事务。

## Agent 阶段1

新增 `agent` 为独立业务边界，拥有用户会话、任务受理/取消、完成检查、结果与事件；与身份的编译期依赖只通过公开
`ExecutionIdentity`，不借用知识模块仓储。领域不依赖 AgentScope/Reactor/Spring，基础设施适配 Harness/JDBC，HTTP 提供 REST 与认证
SSE。知识读取/语义修改、收集文字条目及附件材料均通过所属模块公开 API；新增只读 MCP 与确认记忆的边界见后文。

产品权威数据与 AgentScope 状态分表，框架提交不是业务事务；框架结束必须经过应用检查后才能完成。新模块纳入 ArchUnit
依赖方向、领域纯度与无环检查。实际实现、配置、预算与恢复限制见[Agent运行](agent-runtime.md)。

### Agent存储与网络内部协作

存储适配统一为MybatisApprovalStore、MybatisExternalActionStore、MybatisCaptureGrantStore、MybatisMcpConnectionStore、MybatisPersonalMemoryStore和MybatisTaskStore。任务存储按会话、任务命令、执行租约与预算、材料、执行历史和围栏拆成能力端口；调用者依赖所需能力或明确的能力组合，TaskStore只作为适配器的组合入口。执行记录方法必须显式实现，不提供空默认实现。MybatisTaskStore保留原事务，TaskLifecycle协调状态/完成/fencing，BudgetReservations协调模型与工具预算SQL；两者仍是同包内部协作者。 执行策略与修正进展使用独立的 `application.task.policy.port`，由专属适配器实现，不属于任务运行门面的能力集合。

McpGateway仍是公开门面；CatalogProbes负责目录和部署契约，ActionExecutor负责只读/写入/核实调用，CredentialCodec保留HTTP请求构造回调中的延迟解密。McpEndpointPolicy、PinnedMcpHttpClient、BoundedMcpHttpClient位于infrastructure/mcp/transport，应用端口包只留能力接口；当前不需要额外的空McpTransport接口。

审批等决策完整上移与既有端口/测试装配约束冲突，本轮按停止条件保留，不把改名宣称为纯CRUD分层完成。词汇见[编码规范](coding-conventions.md#agent-模块命名词汇表)，本轮证据见[结构清理报告](verification/2026-11-08-agent-structure-cleanup.md)。

## Agent收集、连接与记忆边界

Agent通过`capture.api.CaptureAgentApi`新建未发布文字条目及读取卡片，通过`knowledge.api.KnowledgeEditApi`
正式提交语义修改；不能调用业务模块Mapper。业务写入、正式回执与产品审批同事务，原生HITL/checkpoint独立提交。Memory在provider边界通过当前Harness
Memory
API临时读取产品确认内容，删除不依赖清理一个可能迟到提交的框架副本。MCP连接、授权、任务工具快照和证据重放由产品数据库控制；远程只读提示不替代ACL，远程写入仍禁止。详见[Agent运行](agent-runtime.md)。

## Agent 原生作品边界

Agent的语义适配只生成知识模块公开`ContentEditOperation`，正式确认消费已冻结预览，不在确认时重算模型意图。`DocumentArtifacts`维护V38版本/预算/提案绑定，外部渲染和`AssetUploadApi.uploadOnce`在fenced事务之外；PREPARING记录先行，READY和用户确认分别重验可信身份与租约。未知上传保留原版本、稳定操作键及保守字节预留，不将临时环境故障当作内容错误反复修复。

`ContainerArtifactRenderer`仅执行固定sha256镜像，无请求时安装、宿主挂载、凭据或网络；`RenderWorker`不是业务服务，唯一stdout用途为有界JSON/PNG IPC，架构测试只为该精确类名豁免日志禁令。实际Mermaid/draw.io运行包解析与渲染，HTML仅结构检查。知识正文/历史/资源引用与作品BOUND在正式审批事务中一起提交。详细协议和预算见[Agent原生语义与作品](features/agent-rich-content.md)。

## 个人模型设置与任务版本

Responses使用固定AgentScope2.0.5官方模型与公开Builder；`SelectedTaskModel`通过公开Model接口按请求绑定选择、预留额度和投影出站上下文，框架原历史保留。模型协议和用量解析均使用官方依赖，不重打包或覆盖SDK类。业务ACL、授权、预算和正式写入仍在产品边界检查；任务完成处拒绝最终元数据中明确非completed的结果。`preparing:<tool>` 是展示进度，不预留执行预算、不代表调用已经执行。推理摘要由所选个人模型版本的`reasoningSummary`明确选择；不支持时返回真实失败，不隐式降级重发。

恢复按真实框架断点区分未派发 PENDING、权限确认和带 external request 标记的外部执行；后者只有匹配的正式业务回执才能续接。受控 MCP 使用原生客户端握手和显式有界分页；沙箱在命令前后保存工作区，成功结果必须匹配执行后快照，未知命令不得自动重派。验证范围见[接入修复报告](verification/2026-11-14-agentscope-audit-fixes.md)。

`application/model/ModelSettings`负责owner隔离、CAS及操作回执；V39维护配置头、不可变版本和原操作结果。个人版本先注册现有模型外键，任务受理按owner选当前版本，后台工厂仅按可信lease的owner/modelId/modelVersion读取原版本。地址、模型或Key更新不改变已受理的Responses任务，个人停用不自动回退部署默认。

Key只经统一Bearer写入，使用独立部署主密钥和owner/model版本AAD的AES-256-GCM保存。网页只读`hasApiKey`和非秘密元数据，空Key保持个人旧凭据，不能复用部署Key。模型保存时保留地址策略校验；执行直接使用官方Responses公开Builder，DNS、重定向、代理与取消沿官方SDK，不再维护模型HTTP注入。MCP保持自身网络策略，详见[模型服务设置](features/model-settings.md)。

Agent 的所有 E2B 执行经 `infrastructure.sandbox.e2b.E2bRuntime` 与同包的 `E2bExecutionSession` 创建/连接/收尾，`E2bFiles` 统一文件协议。`sandbox.shared` 保存配置、路径、会话规格及固定执行模板；`sandbox.workspace` 负责归档、输入材料与技能投影。按需会话、围栏、会话桥接和状态加密留在 `sandbox`，不让 SDK 适配反向依赖业务装配。图表组件只做业务编码/校验，不依赖 E2B SDK 或 OkHttp，通用任务桥接也不自行构建 SDK/HTTP；`SandboxRuntimeArchitectureTest` 固定此边界。单一环境包含图表和 Python/Node，详见[代码沙箱](features/agent-sandbox.md)。

### Agent 按需执行环境

通用Agent固定工具目录包含受限远端文件/执行工具，是否实际启动由工具使用决定，不由客户端模式位决定。DemandSandbox在逻辑会话构建时只冻结材料/技能元数据，首次I/O才经SandboxExecution创建、恢复和投影；心跳读取不等待初始化锁。任务受理的executionInputs仅为材料，V48按真实使用激活预算且累计旧用量。正式文章/MCP审批和源码产品回执继续独立提交。框架内部收件箱/async登记使用每Harness独立内存Filesystem，不访问E2B，不承接产品权威状态；本轮不启用后台异步工具或子Agent。
