# AGENTS.md

适用于 backend/ 子树，并遵守根 [AGENTS.md](../AGENTS.md)。默认中文。项目定位为个人应用后端，知识库是首个业务应用；当前已实现知识库、收集、发布与交换的非Agent基本链路，其他业务按实际需求演进。

## 开始与查阅

- 先检查 `git status --short` 和相关差异，保留无关修改与本地产物。
- 先读 [README](README.md) 与[文档导航](docs/README.md)，再按任务读专题。不要每次加载全部文档。
- 当前已实现行为通过代码、公开契约和可执行测试核实。accepted ADR 记录约束；proposed ADR 和历史计划不代表已实现能力，也不继承旧授权。
- 新增依赖、调用不熟悉的 API 前，按[依赖指南](docs/dependencies.md)确认实际版本，查官方版本文档、Javadoc、源码和仓库示例，再做必要的最小验证。

## 开发边界

- 只实现当前请求。已确认按业务领域拆 Maven 模块、模块内按需 DDD
  分层、层内按功能分包，统一为一个应用部署；具体模块清单与业务方案仍见[架构议题](docs/architecture.md)，不要把草案自动当成定案。当前八模块为
  common、identity、asset、knowledge、capture、blog、agent、backend-app；知识导入导出归 knowledge，账号偏好归 identity，全局搜索归
  app 应用编排。新 Maven
  工程需说明独立业务边界和编译期隔离收益，有表、有状态或一套分层目录本身不足以拆模块，见 [ADR 0013](docs/decisions/0013-consolidate-business-modules.md)
  。共享能力不承接知识库专属规则，不为假设中的应用创建空模块。
- Agent 已按确认方案接入同一应用，当前入口不保留阶段门禁，实际能力与真实模型/外部服务验收边界见[运行说明](docs/agent-runtime.md)
  。按新系统设计，不要求旧数据迁移、旧 schema 或旧 API
  兼容；旧仓库只提供业务参考，不能重新引入已取消的兼容负担。见 [ADR 0005](docs/decisions/0005-knowledge-first-fresh-start.md)。
  AgentScope及模型SDK使用官方发布依赖，不重打包、覆盖第三方类或新增本地补丁/兼容产物；真实兼容问题如实报告，不以本地兜底改变上游行为。
- 遵循[编码规范](docs/coding-conventions.md)。功能包内按真实职责划分 model/repository/service 或 dto，HTTP
  与持久化按功能分包，不全平铺、不建空目录。单个生产 Java 源文件上限 600 行（Checkstyle `FileLength` 硬门禁，跨端 Web/Flutter 由根 `scripts/check-file-length.mjs` 守卫），超限须按内聚职责拆分。通用能力优先复用 JDK 25、Spring、`commons-lang3`、`commons-io`、`guava` 或已选组件，ArchUnit 禁止在生产代码重定义 `StringUtils`/`CollectionUtils`/`DateUtils`/`FileUtils`/`IoUtils`/`NumberUtils`/`ArrayUtils`/`ObjectUtils` 等通用工具类；项目工具只承载实际业务语义。
- Controller、Service、Compiler 不收纳公开 DTO 或跨类协作结果，放入所属功能的 dto/model 包；独立协议和算法职责有自己的对象。局部遍历帧等辅助类型可保持
  private 嵌套；接口契约族、sealed 变体和紧密组成项按实际归属保留，不能机械拆出大量零碎类型。
- 前后端数据语义按[公开契约](docs/contracts.md)显式定义类型、单位、精度、编码与空值，不暴露数据库或框架内部对象；简单不可变
  record 已明确公开 schema 时可作为响应 data，无需机械复制 DTO。变更接口时同步 schema、序列化和实际 JSON 测试。
- `/api/**` 业务 JSON Controller 显式返回 `ApiResponse<T>`，统一 `{code, desc, data}`：成功 `success`/`成功`
  ，失败沿用业务码，空数据显式为 null；保留真实 HTTP 状态，禁止 `ResponseEntity`、裸实体/集合和全局盲目包装。附件原始下载明确为
  void HttpServletResponse 二进制例外，不用 ResponseEntity/base64 包装，仍校验归属与安全下载头；健康/Actuator、静态 OpenAPI
  不包装。当前列表直接放入 data；后续确需分页时统一 `PageResult`（items/total/page/pageSize），不预建空壳。
- 共用 DTO 放 `common`，业务特有 DTO 留所属模块；统一响应为 `common.dto.ApiResponse`。JSON 统一用 `common.json.JsonUtils`
  的不可变共享配置，业务/infra 不声明或注入 ObjectMapper；sharedMapper 仅供 app 启动注册 HTTP Bean，禁止静态注入/可变
  setter；domain 只能依赖 common.error，不依赖 common.json/common.dto；common.error 只允许 JDK、Lombok 及本包类型。
- 常规依赖注入使用 `final` 字段与 Lombok `@RequiredArgsConstructor`，简单访问器用 `@Getter`/`@Setter`，日志用 `@Slf4j`
  ；不手写纯赋值构造或简单访问器，不默认用 `@Data`；含校验/派生/父类初始化的业务构造保留。record 不额外套访问器等 Lombok；6个及以上参数的DTO/快照/持久化投影使用 `@Builder` 与命名赋值，仍调用原构造校验并保留空值/默认值/复制语义；敏感 Builder 也须脱敏，详见[编码规范](docs/coding-conventions.md#5-命名对象与注释)。
- `dependencyManagement` 只是版本登记，不代表依赖已接入或组合兼容。引入实际依赖时同步文档、测试和必要 ADR。
- 请求/查询等参数对象先单独用具名局部变量构建，再执行调用和处理结果；不在业务、存储、SDK或另一个构造的入参里嵌完整Builder。拆分保留副作用/校验次序、短路和回调惰性，不机械拆简单getter/纯映射，不新增碎片转发方法，见[表达式规范](docs/coding-conventions.md#3-排版表达式与控制流)。
- 并发按[开发规范](docs/coding-conventions.md#84-并发与虚拟线程)
  执行：独立阻塞I/O优先评估JDK虚拟线程，保留并发/队列上限、完整超时及真实取消；不可中断依赖继续有界隔离。数据库事务不跨线程拆分，外部准备完成后再原子提交；显式传递可信身份和任务上下文，后台任务受生命周期及持久化租约约束。
- Redis 统一使用 Redisson 与官方 Sa-Token Redisson/Jackson3 适配，限流复用 RRateLimiter 等成熟能力；不恢复手写 Lua 限流或
  RedisTemplate 双客户端。
-
跨业务通过公开API关联页面或读取快照；版本化正文的content.model与content.editor.model纯值（DocumentContent、节点、marks、资源引用与用途）为明确公开契约，可供收集、发布和交换复用。跨业务禁止依赖content.editor.service或知识仓储/文档聚合/应用实现，不复制同构编辑器树；ArchUnit约束此边界。
-
原生正文采用具体节点和类型化属性，节点type返回EditorNodeType枚举（code/desc），领域使用枚举比较，协议仅输出稳定code；节点负责自身规则/文本/资源声明，整篇预算与身份由EditorContent检查；动态type/attrs转换只放TiptapNodes和JSON适配边界，不能在领域恢复通用属性Map。JSON适配器可实现官方Jackson模块，但不得自行创建mapper；见[ADR 0011](docs/decisions/0011-content-node-objects.md)。
- 正文当前只接受schemaVersion=
  4的editor原生树，原型版本、root字段和LegacyContent已删除，不恢复兼容分支。历史快照保留当前格式；未来真实版本演进需另行设计。Markdown只作为交换格式，通过CommonMark适配，不手写解析/转义器。预览不落库、不访问远程资源，损失必须可检查；确认复用已有创建/保存和事务历史，规则见[富文本](docs/features/rich-content.md)
  与[Markdown](docs/features/markdown.md)。
-
正文资源只持有私有assetId和说明；确认写入时按可信owner一次批量校验，当前及不可变历史资源引用与正文/搜索同事务提交，CAS失败不改引用。手工附件列表独立，移除正文引用不能删除历史或字节；详情见[正文资源](docs/features/content-assets.md)。
- 不打印、提交或覆盖真实凭据与 `.env`；不复制旧仓库数据库、附件或生产配置。
- 不删除或重建已有数据库、容器、卷，不重启 Docker Desktop。测试只能清理自己创建的临时资源。
- 2026-12-06 经用户明确授权完成 119 → 81 表结构整合与单文件基线归并：将 `V1`–`V10` 合并为唯一文件 [V1 初始 schema](backend-app/src/main/resources/db/migration/V1__initial_schema.sql)（精确 81 张表；内置 `pg_trgm` 与非 superuser 兼容的条件 `vector` 扩展守卫）。2026-12-07 经用户明确授权通过 [V3 迁移](backend-app/src/main/resources/db/migration/V3__drop_db_business_logic_and_constraints.sql) 完成数据库去业务逻辑化：PostgreSQL 仅保留表结构、主键、查询索引、唯一键/幂等键与列级 `NOT NULL`，**长期禁止新增外键、CHECK 约束、触发器、PL/pgSQL 存储过程/函数及业务视图**；枚举校验、状态机不变量、引用索引与级联删除统一收口在 Java 应用层与 `@Transactional` 仓储事务中维护。模块内受控收口表（`agent_idempotency_operations`、`agent_account_settings`、`agent_model_calls`、`agent_task_revisions`、`agent_tool_calls`、`knowledge_operations` 及 `identity_accounts.preferences` / `agent_conversations.attributes` / `agent_tasks.attributes` / `agent_delegated_tasks.steps` 等 JSONB 列）均须在 Java 持久层使用强类型 record/DTO 编解码、配合部分唯一索引与模块内定时清理，禁止演变为无约束泛化 EAV 或跨模块读写。日常与新环境仅支持全新空库，后续变更在已应用基线上只加增量迁移，不再改写已应用基线。旧迁移链数据库不能直接启动当前 `V1`，禁止自动 repair、baselineOnMigrate 或运行期改写 Flyway history；历史切库脚本（[prod_cutover_v4_schema_consolidation.sql](scripts/prod_cutover_v4_schema_consolidation.sql)、[prod_cutover_v3_harness.sql](scripts/prod_cutover_v3_harness.sql)）仅作归档留存，切库规则与运维边界见[运维边界](docs/operations.md#v1-数据库基线)。
- 新认证契约可重新设计；凭据不进入 URL、对象存储或日志，服务端使用可信身份，私有资源检查实际业务归属。不得仅凭模型或客户端自报的身份授权。

## 验证与交付

- 使用 Java 25 和仓库 `./mvnw`。执行入口和环境前提见[开发指南](docs/development.md)与[测试矩阵](docs/testing.md)。
- 小改动先跑受影响测试；涉及测试基建、公共配置或依赖时扩大范围。纯文档运行本地链接及格式检查。
- 默认快速测试不依赖 Docker、数据库或模型密钥。`-Pintegration` 需要 Docker，缺少环境必须失败，不能以跳过冒充通过。
- 本地真实验收使用 Docker/Testcontainers 启动本次专用 PostgreSQL、按需 Redis 等中间件。涉及持久化、会话或中间件协作的功能交付前，执行对应真实适配与
  HTTP 关键链路，不能仅凭 Mockito
  结果声明完成。测试只清理自身进程、容器和数据；详细隔离与证据要求见[测试说明](docs/testing.md)。
- 新增外部调用应具备确定性测试入口；模型实测单独启用，禁止把真实密钥写入夹具。
- 同步受影响文档；检查 `git diff --check`，报告本次实际命令、结果与未验证边界。
- 提交、推送、远程仓库创建、部署分别按当前授权执行。提交用中文 Conventional Commits，仅暂存本次文件或差异。
