# 测试与可测性

[文档导航](README.md)

## 现有客户端与真实Java联调

```bash
./mvnw verify
python3 scripts/test_client.py --client-root /absolute/path/to/DontsKb
```

客户端checkout需要已安装固定pnpm依赖与Playwright Chromium。脚本只继承操作系统启动变量，不读取任何仓库`.env`
，独立启动本次PostgreSQL17.6、Redis7.4.2、SeaweedFS4.52及随机回环端口，冻结本次JAR副本并初始化随机测试账号；启动现有Web；博客页面与资源由 Java JAR 提供。

浏览器运行现有登录、工作区、Tiptap、收集composer、发布向导和由 Java 渲染的博客，并加载构建后的CLI和真实MV3扩展，不拦截或伪造业务响应。检查标题Enter焦点、原生正文自动保存与刷新重开、真实CAS/检索/历史、收集持久化、冻结公开快照及opaque-origin预览确认。脚本不启用trace/HAR，不输出密码或令牌；私有日志和无凭据报告位于忽略的
`.local/client-tests/<run-id>/`。只停止自身进程，只有owner label仍匹配才删除本次容器；删除本次临时凭据和JAR副本，保留诊断报告，不触碰已有Compose或数据库。

本入口证明本地Chromium与实际Java的关键链路；不代表物理中文输入法、真机Android/折叠设备、macOS钥匙串或生产部署验收。更多功能按实际新增场景扩大，不能用内存fixture测试数替代真实联调结果。

## 博客专项验收

```bash
./mvnw -pl blog -am test
python3 scripts/test_blog.py --client-root /absolute/path/to/DontsKb --caddy
```

专项脚本使用本次专用 PostgreSQL/Redis/S3、独立端口和冻结 JAR；Chromium 验证真实预览、发布、页面和撤回。截图和报告保存在 `.local/blog-tests/<run-id>/`。浏览器移动视口不代表真机或物理输入法。

`--caddy` 停止本轮 Vite，并通过真实 Caddy 与 Java 验证公开路径；要求 Docker 能通过 `host.docker.internal` 访问宿主回环服务。`--jar <绝对路径>` 可指定本次隔离构建的 JAR。

## 验证入口

使用 Java 25 和仓库 Maven Wrapper。快速功能回归通过 Mockito 隔离外部依赖；真实验收使用 Testcontainers 创建专用
PostgreSQL / Redis / SeaweedFS，启动本次打包的 JAR 和正式 Dockerfile
构建的临时镜像。测试定义不等于本次执行成功，实际结果以当前命令输出及报告为准。异步状态使用Awaitility等待明确条件；启动等待复用HTTP
readiness，进程提前退出立即失败。慢速HTTP故障测试中的发送间隔是被测输入，不作为断言就绪的依据。

| 命令                                            | 范围                                          | 前提                                                          |
|-------------------------------------------------|-----------------------------------------------|---------------------------------------------------------------|
| `./mvnw test`                                   | 全模块编译、格式检查、业务功能与协议/架构测试 | JDK 25；首次下载依赖需要网络，无需 Docker                     |
| `./mvnw -pl knowledge -am test`                 | 知识模块及其上游快速测试                      | 同上                                                          |
| `./mvnw verify`                                 | 快速检查与可运行 JAR 打包                     | 同上，不执行 `*IT`                                            |
| `./mvnw verify -Pintegration`                   | 上述内容加真实 JAR HTTP 与正式镜像启动验收    | Docker 可用，可拉取 PostgreSQL、Redis、SeaweedFS 和 Java 镜像 |
| `python3 scripts/check_docs.py`                 | 本地 Markdown 链接目标存在性                  | Python 3.10+                                                  |
| `python3 -m unittest discover -s scripts/tests` | 文档检查与开发脚本测试                        | Python 3.10+                                                  |

Surefire 默认执行 `*Test`。`integration` profile 在 `backend-app` 通过 Failsafe 执行 `*IT`
，并要求发现用例。根和无测试模块允许空测试集，不应把它们的成功输出当作业务覆盖。集成环境缺少 Docker、迁移失败或应用无法启动均使检查失败，不静默跳过。

CI 的 [verify-backend.yml](../../.github/workflows/verify-backend.yml) 执行 Python 检查和 `./mvnw -B -ntp verify -Pintegration`
，并上传报告和应用日志。工作流定义存在不代表本次远程 CI 已运行，报告以实际 SHA 和 Actions 结果为准。

## 已有快速回归

| 位置                                                                                                                                                                                                                                                               | 当前场景                                                                                                                              | 证明的边界                                                                     |
|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------|
| [IdentityFlowTest](../identity/src/test/java/com/donts/backend/identity/auth/IdentityFlowTest.java)                                                                                                                                                                | 用户名归一化并签发会话、密码错误、未知账号统一错误、初始化拒绝覆盖已有账号                                                            | 真实身份应用流程，Mockito 替换账号存储、会话、限流等外部边界                   |
| [DocumentFlowTest](../knowledge/src/test/java/com/donts/backend/knowledge/document/DocumentFlowTest.java)                                                                                                                                                          | 创建与初始历史、保存递增修订、过期修订、存储边界竞态、归属、历史失败传播、正文版本/节点校验、块 ID/标题级别、Unicode 和空段落投影校验 | 真实知识应用与领域逻辑，Mockito 替换文档仓储                                   |
| [SearchFlowTest](../knowledge/src/test/java/com/donts/backend/knowledge/search/SearchFlowTest.java)                                                                                                                                                                | 查询归一化、可信归属、摘要映射、空结果、码点/字面字符和输入边界、存储失败传播                                                         | 真实 Controller 与应用流程，Mockito 只替换搜索 Mapper                          |
| [HistoryFlowTest](../knowledge/src/test/java/com/donts/backend/knowledge/history/HistoryFlowTest.java)                                                                                                                                                             | 历史归属与参数、JSONB 快照映射、恢复新修订、CAS 拒绝、历史失败传播                                                                    | 真实历史适配与应用、文档保存流程，Mockito 替换外部存储                         |
| [HistoryHttpTest](../knowledge/src/test/java/com/donts/backend/knowledge/history/HistoryHttpTest.java)                                                                                                                                                             | 列表默认上限、历史载荷、恢复响应、必填 baseRevision                                                                                   | standalone MockMvc 路由与包装；业务服务使用 Mockito                            |
| [NavigationFlowTest](../knowledge/src/test/java/com/donts/backend/knowledge/navigation/NavigationFlowTest.java)                                                                                                                                                    | 默认根与稳定位置、跨父/根移动、同级重排、后代跟随、归属、防环、上限与锁后读、失败传播                                                 | 真实页面树领域与应用流程，Mockito 替换导航仓储                                 |
| [TrashFlowTest](../knowledge/src/test/java/com/donts/backend/knowledge/trash/TrashFlowTest.java)、[TrashHttpTest](../knowledge/src/test/java/com/donts/backend/knowledge/trash/TrashHttpTest.java)                                                                 | 状态/归属、revision CAS、锁顺序、导航清除、历史失败与 HTTP 载荷                                                                       | 外部仓储使用 Mockito，MVC 适配真实执行；实际 SQL 在 integration 验收           |
| [TagFlowTest](../knowledge/src/test/java/com/donts/backend/knowledge/tag/TagFlowTest.java)                                                                                                                                                                         | 名称归一化、唯一冲突映射、归属、20项边界、完整替换与失败传播                                                                          | 真实领域/适配/标签与文档应用流程，只 Mock Mapper/文档仓储                      |
| [DocumentAttachmentFlowTest](../knowledge/src/test/java/com/donts/backend/knowledge/attachment/DocumentAttachmentFlowTest.java)                                                                                                                                    | 账号锁、owner/active、100项与幂等、批量元数据、解绑与失败传播                                                                         | 真实关系应用与文档规则，替换数据库/附件公开边界                                |
| [AssetFlowTest](../asset/src/test/java/com/donts/backend/asset/AssetFlowTest.java)、[AssetProtocolTest](../asset/src/test/java/com/donts/backend/asset/AssetProtocolTest.java)、[S3StorageTest](../asset/src/test/java/com/donts/backend/asset/S3StorageTest.java) | 不可变字节、归属、大小/名称、补偿、提交结果不明、摘要、multipart/UTF-8下载头和SDK条件写/有界读取                                      | 真实应用/领域/协议/S3适配，外部仓储/SDK客户端使用Mockito，无外网与真实凭据     |
| [RedisInfrastructureTest](../identity/src/test/java/com/donts/backend/identity/infrastructure/redis/RedisInfrastructureTest.java)                                                                                                                                  | OVERALL配额、地址先拒绝、空闲TTL配置、有限连接配置与官方会话DAO                                                                       | Mock Redisson外部边界，验证实际配置与调用；真实Redis在integration              |
| [TestProcessEnvironmentTest](../backend-app/src/test/java/com/donts/backend/integration/TestProcessEnvironmentTest.java)                                                                                                                                           | 过滤宿主应用连接、Spring配置源和Java覆盖环境                                                                                          | 实际测试进程环境白名单，防止集成子进程继承非测试配置                           |
| [MarkdownCodecFlowTest](../knowledge/src/test/java/com/donts/backend/knowledge/markdown/MarkdownCodecFlowTest.java)                                                                                                                                                | 支持节点往返、字面转义/围栏、降级告警与输入预算                                                                                       | 实际CommonMark库，无网络或自写语法解析                                         |
| [MarkdownExchangeFlowTest](../knowledge/src/test/java/com/donts/backend/knowledge/exchange/MarkdownExchangeFlowTest.java)                                                                                                                                          | 预览无持久化、可信身份、严格JSON、导出编排与404                                                                                       | 真实MVC/应用服务，共用JsonUtils，Mockito只替换外部边界                         |
| [ContentAssetFlowTest](../knowledge/src/test/java/com/donts/backend/knowledge/contentasset/ContentAssetFlowTest.java)                                                                                                                                              | 批量可信归属、图片MIME、附件关闭、CAS和当前/历史引用编排                                                                              | 真实validator、DocumentService与MyBatis适配，Mockito只替换公开附件与数据库边界 |
| [ProtocolErrorsTest](../backend-app/src/test/java/com/donts/backend/http/ProtocolErrorsTest.java)                                                                                                                                                                  | 405、415、非法 JSON 400                                                                                                               | standalone MockMvc 及实际异常边界；不是完整 Boot/JAR 验收                      |
| [ArchitectureTest](../backend-app/src/test/java/com/donts/backend/bootstrap/ArchitectureTest.java)                                                                                                                                                                 | 生产不依赖测试库、领域不依赖框架、知识只用身份公开 API、模块无环                                                                      | 对实际运行类执行 ArchUnit                                                      |
| [JsonUtilsTest](../common/src/test/java/com/donts/backend/common/json/JsonUtilsTest.java)                                                                                                                                                                          | JSON 往返、严格类型、未知字段、ISO 时刻与 null 输出规则                                                                               | 共用 JSON 工具的真实 mapper，不连接中间件                                      |
| [JsonConfigurationTest](../backend-app/src/test/java/com/donts/backend/configuration/JsonConfigurationTest.java)                                                                                                                                                   | Boot 自动配置下 HTTP 仅注册同一个共享 mapper                                                                                          | app 实际 JSON Bean 组装，复用 JsonUtils，不连接中间件                          |
| [VirtualThreadsConfigurationTest](../backend-app/src/test/java/com/donts/backend/configuration/VirtualThreadsConfigurationTest.java)                                                                                                                               | 读取实际application.yaml、验证Tomcat连接/接入队列上限，以真实HTTP请求证明处理线程为虚拟线程                                           | 真实临时Tomcat及仅测试可用servlet，无Docker/数据库，不向生产添加探测入口       |
| [CaptureWorkerAndMapperSqlTest](../capture/src/test/java/com/donts/backend/capture/infrastructure/CaptureWorkerAndMapperSqlTest.java)                                                                                                                                      | 快照/AI 理解虚拟线程 Runner 唤醒、异常恢复、停止生命周期及全部动态 MyBatis SQL OGNL 绑定校验                                           | 真实虚拟线程与同步信号，验证 `CaptureMapper` / `CaptureSnapshotMapper` / `CaptureEnrichmentMapper` 动态 SQL 无语法错误 |
| [WebMetadataAndSnapshotFlowTest](../capture/src/test/java/com/donts/backend/capture/infrastructure/web/WebMetadataAndSnapshotFlowTest.java)                                                                                                                               | `PublicWebTarget` SSRF 防护、混合 DNS/私网重定向/5 跳限制、`ApachePinnedTransport` 回环传输与私有封面转存                            | 确定性 DNS/传输端口与真实回环传输测试，无公网依赖；完整 `CaptureCommandAndQueryFlowTest`、`CaptureEnrichmentFlowTest`、`CaptureHttpTest`、`CaptureSearchFlowTest`、`CaptureAgentApiTest`、`JsoupReadableExtractorTest`、`ImageInspectorTest` 见[收集专题](features/captures.md#测试与验证入口) |

长参数DTO与快照的 [DtoBuilderContractTest](../backend-app/src/test/java/com/donts/backend/bootstrap/DtoBuilderContractTest.java)
比较39种record的命名Builder与原构造入口，验证JSON形状、缺省/显式空值、校验、集合复制与敏感Builder脱敏；
[DtoConstructionArchitectureTest](../backend-app/src/test/java/com/donts/backend/bootstrap/DtoConstructionArchitectureTest.java)
检查生产侧长参数数据对象构造规则。二者随默认快速测试执行，不需要数据库或模型密钥；真实MyBatis映射仍由下述JAR/Agent隔离验收覆盖。

功能测试按稳定业务入口组织，同一功能的成功、拒绝和失败场景集中管理。Mock
放在存储、会话、外部接口等依赖边界，不替换被测核心规则。断言结果、状态及关键副作用；不逐个锁死内部方法调用次数。更多约定见[开发规范](coding-conventions.md)。

JSON 规则集中在 common 的 JsonUtilsTest；规则由 JsonConfiguration 注册到 HTTP；不额外维护另一套 app 严格输入配置。HTTP
与持久化共用同一不可变 mapper，YAML 不再维护第二套 spring.jackson 配置；既有真实 HTTP 严格输入场景继续回归公开行为。

业务 HTTP 验收同步核对 `/api/**` 的统一 `{code, desc, data}`、成功和错误状态码、登录/文档的 `data` 载荷与 ISO 时刻；健康和静态
OpenAPI 保持原格式。失败响应必须显式包含 `data: null`，不能通过全局序列化的非空过滤将其省略。

Mock 功能测试只证明业务规则和写入意图，不能证明真实 SQL、Redis 协议或事务回滚。原 `HealthEndpointTest` 和
`PostgresHarnessIT` 已删除；当前使用正式迁移和业务 HTTP 验收，不再通过测试夹具建表来代替生产 schema。

## 真实 JAR HTTP 验收

[BackendTestSupport](../backend-app/src/test/java/com/donts/backend/integration/BackendTestSupport.java)
为 [BackendHttpIT](../backend-app/src/test/java/com/donts/backend/integration/BackendHttpIT.java)
与 [KnowledgeLifecycleIT](../backend-app/src/test/java/com/donts/backend/integration/KnowledgeLifecycleIT.java) 提供专用
`postgres:17.6-alpine`、`redis:7.4.2-alpine` 和 `chrislusf/seaweedfs:4.52`，运行本次打包的
`backend-app/target/donts-backend.jar`。S3桶与凭据仅供测试，真实应用启用附件。账号初始化也使用同一 JAR 的维护入口，HTTP
监听随机本机端口，等待实际 `/health/ready` 成功后发起请求。

BackendHttpIT 保留以下基础场景：

1. 登录、创建、保存、真实 JVM 停止和重启，再用原会话读取正文和历史数量；验证 PostgreSQL 持久化与 Redis 会话跨应用重启。
2. 未认证拒绝访问；另一账号读取和修改均为 404，不增加历史。
3. 同一 `baseRevision` 并发保存，两次真实 HTTP 请求恰有一个 200、一个 409，仅增加一个修订。
4. 在本次测试数据库临时增加历史写入拒绝触发器；保存失败后，实际主文档标题、修订和历史均保持原状态，随后删除本次触发器和函数。
5. 拒绝未知字段、未知正文版本、超过 1 MiB 请求和非法列表大小。
6. 注销返回 HTTP 200 与 `data: null`，随后同一凭据不能读取私有文档或当前用户。
7. 账号连续登录失败触发 429；没有公开注册入口。
8. 真实依赖就绪与存活接口可用，敏感运维入口保持隐藏。
9. 拒绝 JSON 类型强制转换与非法 Unicode，失败保存不推进修订。
10. 中文标题/正文投影命中、英文忽略大小写、通配字符按字面匹配、跨账号隔离，以及缺失查询词/非法上限。
11. 历史倒序摘要、快照读取、恢复新增修订且原快照不变、冲突与归属拒绝。
12. 页面树移动、同级重排、根 parentId 显式 null、防环/外归属/非法位置拒绝，正文修订与历史不变。
13. 真实并发相向移动通过数据库锁串行执行，恰有一个成功、另一个因成环拒绝。

KnowledgeLifecycleIT 增加当前批次的跨功能场景：

- 标签忽略大小写唯一、完整替换/清空、非法或外归属集合不部分保存、删除级联清关联。
- 回收站隐藏正常各入口、直接孩子提升根、标签关系保留、恢复为新修订与根；历史拒绝触发器使状态与导航一起回滚；并发保存/软删除对同一baseRevision不能都成功。
- 实际JSON准备、原始字节直传S3和确认发布，核对元数据、私有字节和SHA-256、他人访问404、桶匿名访问403、条件覆盖412；本次自有对象损坏后下载拒绝。
- 超限/未知准备字段拒绝、旧HTTP字节上传入口404；本次临时元数据触发器失败后不发布附件，已上传对象由过期会话清理处理。
- 文档附件本人归属、重复绑定、回收站隐藏/恢复关系、解绑不删除原文件且不增加正文历史。
- RRateLimiter状态TTL、暂停本次Redis后API与readiness返回503，恢复容器后等待就绪回归；不暂停用户服务。

这些是当前可执行场景定义，不能据此预写本次通过数量。测试通过真实 HTTP 客户端、实际 SQL 计数和独立应用进程验证关键协作，不是
`@SpringBootTest` 内存实例。数据库和 Redis 在该类内保留，应用重启不替换中间件；每个业务场景使用新文档。当前没有通过停止
PostgreSQL 验收恢复，也没有穷举全部正文边界或代理部署行为；Redis故障场景仅作用于本次容器。

## 预签名直传真实验收

[DirectAssetUploadIT](../backend-app/src/test/java/com/donts/backend/integration/DirectAssetUploadIT.java)
通过本次专用PostgreSQL/Redis/SeaweedFS和真实JAR检查并发幂等准备、账号隔离、固定过期时间、长度/摘要确认、条件签名与真实412、防止未确认附件被读取、20个待完成配额，以及定时清理只删除未发布对象。纳秒时钟生成的权威元数据必须与PostgreSQL微秒精度往返一致。

`test_client.py` 还检查真实文件选择后的跨域原始PUT、实际CORS、无应用Authorization/Cookie/Referer，以及确认POST网络失败后原位置重试、恢复同一附件并经过真实412。故障由CDP仅中断确认POST注入，不伪造业务响应；报告只保留存储来源和请求方法，不记录签名URL。普通编辑器保留现有内存File与离页取消边界；HTML草稿和CLI保留各自持久化恢复信息。

本次执行结果及限制见[直传验收记录](verification/2026-11-08-presigned-asset-upload.md)。

## 富文本与交换真实验收

[RichContentIT](../backend-app/src/test/java/com/donts/backend/integration/RichContentIT.java)
使用自建PostgreSQL/Redis/S3与真实JAR。验证Markdown预览无数据库写入，确认创建v2并读取JSONB，嵌套/链接label/代码搜索、URL不进搜索文本、保存v1后恢复v2历史至新修订，以及导出再预览。非法正文/超限原文/未知字段拒绝且无写入；HTML和图片保留文字并告警；匿名401、跨账号和回收站导出404，v1仍可导出。没有浏览器编辑或磁盘ZIP验收。

## 正式镜像启动验收

[DocumentMediaIT](../backend-app/src/test/java/com/donts/backend/integration/DocumentMediaIT.java)
额外使用实际PNG/文本上传和真实JAR验证v3正文资源：首现去重元数据、caption搜索、Markdown资源URI往返、移除当前引用仍保留历史、恢复与软删保护；他人/缺失资源404、SVG图片用途400但普通文件可保存；历史引用插入触发故障时正文/搜索/当前引用/版本整体回滚。下载字节逐一比对，但不冒充图像解码或前端渲染验收。

[ContainerStartupIT](../backend-app/src/test/java/com/donts/backend/integration/ContainerStartupIT.java)
覆盖正式镜像启动。它使用仓库正式 [Dockerfile](../Dockerfile) 和本次 JAR 构建带随机标签的临时镜像，创建独立容器网络，并连接自己创建的
PostgreSQL / Redis。

验收包括正式迁移、HTTP readiness、未知账号登录拒绝，以及容器内 UID 为
10001。该测试不重复完整文档业务链路，也不证明生产部署或目标服务器状态；它验证当前镜像能以正式运行方式启动。结束后停止本次容器、关闭网络，临时应用镜像由
Testcontainers 回收。

## 迁移与隔离

真实测试从空的专用 PostgreSQL 运行正式 [V1 初始 schema](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)，使用实际 Flyway、JDBC、Mapper 与 JSONB，不使用 H2 或单独的测试 schema。2026-11-15 经用户明确授权，旧 V1–V67 的 64 份迁移已归并为这个新库基线，覆盖账号、知识、附件、收集、发布和 Agent 的当前结构；后续新增功能从 V2 起只追加增量迁移。旧链数据库不作为当前 V1 的升级测试目标，不运行 repair、baselineOnMigrate、改写 Flyway history 或清库来适配。

历史验收报告中的 Vxx 保留当时背景、命令和结果，不能视为当前基线的重跑；当前结果以本次实际执行记录为准。

- 测试不读取 `DATABASE_URL`、`TEST_DATABASE_URL` 或开发 Compose 配置，不连接已有用户数据库。子进程仅继承必要 OS
  环境白名单，再注入本次容器连接，并固定加载 classpath:/application.yaml；宿主 BACKEND/Spring/Java 覆盖不能带入测试。开发脚本的
  run/init-user 也清除继承的 Spring/JVM 覆盖并固定 classpath 配置，独立的脚本回归检查此边界。
- 不使用共享端口、已有卷、跨运行容器复用或外部服务网络。初始化密码仅为隔离测试夹具，不是部署默认密码。
- 仅回收本次创建的进程、容器、网络和测试临时资源，不删除或重建已有数据库，不停止其他容器，不重启 Docker Desktop。
- 中间件固定具体版本，不用 `latest`；基线变化时同步 Compose、测试与文档。容器内应用使用 Dockerfile 的 Java 25 JRE 基线。
- 等待使用 readiness 与明确超时。客户端和进程退出也有超时，失败时保留日志便于定位。

可在一个测试类内共享必要中间件以降低启动成本；场景不能依赖执行顺序，清理只能作用于本次拥有的数据和资源。

## 手动产物冒烟

`python3 scripts/smoke_jar.py` 可对已打包 JAR 做健康检查。需要显式提供专用 PostgreSQL / Redis 的 `BACKEND_*`
配置，以及启用附件时的S3配置；它不会创建或销毁中间件，启动时会运行正式迁移，不能指向日常或生产数据库。推荐使用
`./mvnw verify -Pintegration` 完成隔离验收。

脚本启动随机本机端口，验证 readiness、liveness 与 `/env` 未暴露，结束时停止自己的 Java 子进程；日志在
`backend-app/target/smoke-jar.log`。它不验证登录、保存或并发，因此不能单独替代业务验收。

## 报告与后续边界

报告位于各模块 `target/surefire-reports`；集成报告位于 `backend-app/target/failsafe-reports`。运行进程日志在
`backend-app/target/backend-http.log`、`initialize-*.log`、`container-startup.log`；共享支撑启动新进程时会重写
`backend-http.log`，跨测试类或进程重启后可能只保留最后一次启动日志。报告或日志来自历史运行时，不能当成本次重跑。

单一业务规则变更先运行对应快速测试；涉及数据库、会话、缓存、迁移、适配器或关键链路时运行真实集成。公共配置、依赖和跨模块修改按影响扩大范围。纯文档只需本地链接与格式检查。

交付分别说明快速回归、真实 JAR HTTP
与镜像验收的命令、结果和限制。现有客户端真实浏览器验收入口见本页开头，覆盖保存与失败草稿、私有图片、隔离HTML、收集整理、知识管理、导入导出、发布、CLI和MV3扩展；本轮实际结果见[验收记录](verification/2026-11-07-java-migration.md)
。Agent和真实模型未验收，物理输入法与原生真机边界也不能由Chromium结果替代。真实模型和远程 SaaS 调用需独立启用，默认测试不访问外网或使用真实业务凭据。

正文原型移除后的契约与真实集成覆盖：NativeContentContractTest拒绝旧版本和root字段；NativeEditorIT验证HTTP拒绝、当前/历史表约束、带原型数据的迁移失败且不改数据。完整实际结果见[本次清理验收](verification/2026-11-07-native-content-only.md)。

## 对外内容操作回归

内容编辑与读取按功能组织测试，包含跨marks文字、身份/布局约束、有界游标、确定性Markdown、无写预览及持久幂等。入口与真实ContentOperationsIT见[对外内容操作](features/content-operations.md#验证)
。客户端构建后CLI的prepare/preview/commit/replay和媒体替换纳入scripts/test_client.py实际联调。

## 统一 Agent 端到端场景

`scripts/test_agent.py` 默认在全部 HTTP 场景中运行 `agent` 场景，也可独立执行：

```bash
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario agent --skip-browser
```

入口在随机端口启动本次专用 PostgreSQL、Redis、S3、真实 JAR 和脚本模型，不连接本机 8080、不读取模型密钥。
默认先执行 `agent-integration` 构建与真实持久层验收；仅对已验证构建重复 HTTP 场景时才使用 `--skip-jdbc`。
当前合成模型使用无状态 Responses 协议。`--scenario agent` 只执行后端 HTTP/SSE 场景；
完整后端回归使用默认 `--scenario all --skip-browser`，浏览器验收另需当前客户端。

`python3 scripts/test_agent.py --scenario conversation --skip-browser` 运行统一审批流程和会话 HTTP 回归，覆盖普通回答、自然进度追问、并发重放、同时查询和开工、执行器承接首轮计划、文件交付及选择文章旧版本。自由文本通过脚本模型返回结构化结果，断言使用实际消息、任务、材料及交付记录。省略 `--skip-browser` 会继续用 Chromium 从输入框发送追问，并检查刷新后仍能看到独立答复。

模型按请求工具名识别统一入口，依次调用 `search_knowledge`、`prepare_document_create`，确认恢复后检查正式回执再返回文本。
断言确认前搜索不到新页面，确认后标题、段落、段内换行和纯文本格式符与输入一致；检查实际 SSE 中思考增量与回答隔离。
证据保存在本次 `.local/agent-tests/<run-id>/agent-report.json` 和 `report.json`。

原有 HTTP 业务场景改用统一 `agent` 类型提交，保留检索/分页、文章审批/冲突/拒绝、多文章续跑、收集授权、记忆、MCP、
取消、引导和重启恢复等覆盖；原分类与类型自检断言改为旧类型返回 400、无分类事件、统一任务不触发旧自检。
历史类型的模型脚本及 Java 测试继续保留。合成模型通过不代表真实模型、外部 MCP 或前端通过。实际命令与结果见[本次验收](verification/2026-11-11-unified-agent-e2e.md)。

## Agent阶段1专用验收

Tavily联网工具另有不需要密钥的`Tavily*Test`，覆盖实际回环HTTP、ACL/预算、Harness执行和研究状态机。`python3 scripts/test_tavily.py`创建本轮专用PostgreSQL，显式注入`TEST_DATABASE_URL`，验证V36及真实MyBatis存储；`--live --agent-env agent-model.env`显式运行真实四类Tavily API，不使用日常数据库。真实模型选择工具与真实外部服务响应是两项独立验收，详见[Tavily工具](features/tavily.md)。

同一入口支持 `--api-style chat|responses`，默认 chat。两种协议共用业务脚本与真实中间件；Responses 使用无状态函数工具流。
模型协议快速测试 `AgentModelFactoryTest` 使用本地 HttpServer，覆盖流式文本、分片参数、分类选择、完整历史、错误、超时、真实连接取消及订阅隔离。
`OPENAI_LOG=debug` 下也可运行这些测试，SDK 客户端固定关闭日志。真实模型与外部 MCP 不属于合成协议通过的证明。


快速测试 `./mvnw -pl agent -am test` 不需要模型密钥。`python3 scripts/test_agent.py --client-root <DontsKb绝对路径>`
自建随机专用PG/Redis，显式设置 `TEST_DATABASE_URL` / `TEST_DATABASE_USER` / `TEST_DATABASE_PASSWORD` / `TEST_REDIS_PORT`
，调用 `agent-integration` profile；此profile未设置专用配置必须失败，不回退日常连接。专用 `Agent*AcceptanceIT` 不进入默认快速测试，普通 `integration` 也显式排除；仅由 `agent-integration` 选择，不同时启用两个集成profile。

AgentPersistenceAcceptanceIT验证真实迁移、并发幂等、owner隔离、预算预留、fenced框架写入、取消、顺序上下文冻结、结果事务回滚与事件过期。随后真实JAR+当前Web验证authenticated
SSE、设备会话撤销、停止/排队、JVM重启、桌面/窄屏与浅深色。provider是合成HTTP/SSE协议服务，不冒充真实模型或MCP。证据与限制见[本次验证](verification/2026-11-07-agent-stage-one.md)。

## Agent 收集、记忆与 MCP 切片

`python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb` 继续使用本次独占 PostgreSQL/Redis/S3、合成模型
HTTP/SSE 和回环 MCP JSON-RPC 服务。`AgentPersistenceAcceptanceIT`、`AgentMcpAcceptanceIT` 与 `AgentMaterialStorageAcceptanceIT`
只接受显式 `TEST_DATABASE_URL`。覆盖收集原子回执、设备授权、记忆删除脱敏、初始化期间撤销、目录 schema、授权续期及 MCP 同 call
输入/证据一致性。`McpTransportTest` 验证原始字节预算、跨源拒绝与流式 headers 后 close 真正取消 socket；不读取模型密钥。

真实 Web/Java 的移动视口设置、跨登录会话、审批调整、记忆与 MCP
流程由同入口驱动。实际结果及真实外部模型/MCP、原生真机限制见[切片报告](verification/2026-11-07-agent-stage-four.md)
。不将本次合成协议服务称为真实外部 MCP 验收。

## Agent 受控远程写入

同一 `scripts/test_agent.py` 入口还运行 `AgentExternalActionAcceptanceIT` 7项真实PG验收，覆盖审批/幂等、核实、取消、真实锁等待下租约失效、迟到回执和独立核实预算。
`McpActionHarnessTest` 核对正式2.0.4原生ASK边界，`McpActionPolicyTest` 校验受保护参数及回执身份；`McpTransportTest`
在请求体准备后即时撤销，确认网络派发前重新授权。合成MCP写端故意声明readOnlyHint=true，服务端仍要求独立写入审批。

HTTP/浏览器实际跑真实后台、持久层和官方MCP客户端，覆盖远端已提交但丢失响应、刷新后按原操作只读核实、停止后既成回执不消失；不重复发送写命令。报告与限制见[受控写入验证](verification/2026-11-07-agent-mcp-writes.md)
。数据库测试仍只接受显式专用 `TEST_DATABASE_URL`。

## Agent 语义操作与实际作品

`SemanticOperationsTest`、`TableSemanticTest`覆盖原生无损语义编译；`ArtifactSourceTest`检查XML/压缩/资源/完整HTML，`ArtifactPreparationTest`与`ArtifactRecoveryTest`检查持久预算、稳定上传键、版本/停止恢复及私有资源关闭启动。`ArtifactToolRecoveryTest`覆盖可纠正参数与鉴权异常分离，`E2bArtifactRendererTest`、`E2bCreatePolicyTest`、`SandboxTemplateTransportTest`、`E2bControlClientTest`在无Key下检查有界数据、单次禁网创建、原ID回收与清理错误。显式 `E2B_RENDERER_TEST=true` 的 `ArtifactRuntimeTest` 和 `E2bRemoteLifecycleTest` 才调用真实E2B，检查中文PNG、多页、错误、正在执行命令的取消与控制面404；跳过不等于真实验证通过。业务JAR不含浏览器驱动，架构测试禁止Agent启动宿主进程。

```sh
./mvnw -q -pl backend-app -am -DskipTests -Dspotless.check.skip=true package
# 按作品专题构建并选定远端私有模板
python3 scripts/test_rich_content.py
# 显式私有测试文件提供TEST_E2B_API_KEY与TEST_E2B_TEMPLATE_ID；通过公开设置API为隔离账号保存
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario artifacts
```

隔离入口创建自己拥有的PG/Redis/S3，真实E2B/JDBC/HTTP/SSE与Web，无日常库回退。作品场景缺远端Key/模板必须失败，不接受旧Docker镜像作为回退；Key只进入Java/JDBC测试环境，不进入Web或博客。作品场景验证三种坏源→同身份修正→全部页与私有源→单次确认/幂等回执/BOUND，再读取实际旧源并整体替换三类作品。浏览器检查默认HTML暂停与显式隔离执行、完整长源、桌面/窄屏浅深、刷新和确认。模型提供方明确为合成协议，不能由这些测试推断真实模型质量或真实外部MCP、物理输入法、真机原生壳及屏幕阅读器已验收。

## 模型服务设置与Responses单协议

`ModelSettingsTest`和`ModelCredentialsTest`先红后绿验证CAS、精确操作回放、旧版本/owner隔离及独立GCM。`PersonalModelFactoryTest`实际HTTP检查旧任务原model/Key及根地址；`ModelNetworkBoundaryTest`在派发前拒绝字面私网。`OpenApiContractTest`限定公开元数据与writeOnly Key，拒绝chat协议。

`python3 scripts/test_rich_content.py --test-class ModelProfilesPersistenceTest`只在新建专用显式TEST_DATABASE_URL中检查当前V1、版本隔离、幂等及密文。`python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario model-settings`运行真实JAR/HTTP/PG/Redis、配置轮换后JVM重启及旧审批恢复，再经统一设置浏览器保存/冲突重载和新Responses任务；提供方明确合成。主密钥仅对测试专用进程注入，不改用户环境文件。

## 通用代码沙箱

[代码沙箱专题](features/agent-sandbox.md#验证入口)列出无 Key、真实 E2B、真实模型和专用数据库入口。`test_agent_sandbox.py` 只创建本次 PG / Redis / S3 与本次标识的远端实例；数据库分片仅用显式 TEST_DATABASE_URL。无 Key 模式验证正式业务归档/回执和代码受理拒绝，不声称远端隔离已验。真实模式必须有 Key、模板和独立状态密钥；真实模型另行启用，不能由脚本参数直接标成已验证。新测试覆盖 owner、精确幂等、版本冲突、跨 run 预算、取消、创建/命令未知、租约清理、临时字节过期及源码预览隔离。完整命令、当前失败与证据见[本轮报告](verification/2026-11-14-agent-sandbox.md)。

本次 E2B 用户评审修复还增加 `AssetSafetyPersistenceTest`（真实 PG/S3 冲突/恢复及 1 万条历史的 EXPLAIN）与 `SandboxSafetyPersistenceTest`（领取竞态、预算指标、200 字符 ID）。沿 `test_agent_sandbox.py --database-only --test-class <类名>` 启动本次专用资源，不能手填日常连接。真实 E2B 浏览器增加同名技能升级/重新启用与超长 starter 消费，HTTP 增加 JVM 中断后检查点恢复。运行结果见[评审修复报告](verification/2026-11-14-agent-sandbox-review.md)。

统一运行栈由 `SandboxRuntimeArchitectureTest`、`SharedSandboxExecutionTest`、`SandboxRuntimeLifecycleTest` 验证唯一SDK/传输入口、预置模板、大字节、敏感Builder及失败收尾。`test_e2b_unified_build.py` 在无Key下核对构建上下文与公开依赖；真实同环境图表/代码、HTTP回执与浏览器见[统一执行报告](verification/2026-11-14-unified-sandbox-runtime.md)。

## 按需执行环境回归

DemandSandboxTest覆盖普通构建/状态/关闭零实例、单次初始化与重用、启动失败锁存、取消后不创建、慢初始化期间心跳立即可读。SandboxEngineAdmissionTest运行真实2.0.4 Harness，验证普通回答不触碰远程会话、执行请求才失败，并检查模型获得用户选中的固定执行材料。CodeSkillHarnessTest覆盖延迟启动前变更修订不能换成新版；SandboxHttpContractTest严格拒绝旧sandbox开关。SandboxPersistenceTest验证初始12/32预算用尽后，在同任务激活仅增加至总30/80，跨owner不能激活。

沿代码沙箱专题的真实隔离入口运行无Key及real-e2b两套流程；无Key只验普通问答和按需拒绝，不计作真实远端执行。真实E2B流程不再发送授权布尔值，保留代码/版本/S3回执/恢复/停止/设备撤销和认证SSE的断言，浏览器验证没有模式开关、材料菜单选择代码和v2草稿。新迁移V48不改旧基线，数据库仅使用脚本显式创建的TEST_DATABASE_URL。


### 会话历史事项定位

`python3 scripts/test_agent.py --client-root .. --scenario history` 使用本轮专用 PostgreSQL/Redis/S3、确定性 Responses 模型传输和真实 Java/API/SSE/浏览器。它生成真实的两项收集提案，覆盖跨会话/多项选择、焦点交接、旧链接、实际确认回执、桌面及窄屏浅深色。JDBC 测试仅使用入口显式提供的 `TEST_DATABASE_URL`，不回退日常库。证据位于本轮 `.local/agent-tests/<runId>/`；不启用 trace/HAR，不把确定性模型当成真实推理验收。

### 联合功能、微批与真实图文任务

`python3 scripts/test_agent.py --client-root .. --scenario experience` 依次运行 all、history、model-settings。第一场执行质量/JDBC并冻结产物，后两场复用同一JAR；汇总入口拒绝 skip-jdbc/skip-browser，部分复跑使用单场入口并明确原构建证据。`experience-report.json` 不把合成提供方标成真实模型。

流式负载另在两个独立新库执行 `python3 scripts/agent_performance_acceptance.py --mode legacy --output <新目录>` 和对应 `--mode batched`。负载固定为两任务各2000个16字节片段、5ms节奏；微批实际走生产 StreamDeltaBuffer 与原子appendDeltas。报告 SQL、WAL、批次、首提交和负载结束后的一次取消；单次结果不是p95，整库WAL包括后台写入。并行工作树可显式设置 AGENT_MAVEN_LOCK_WRAPPER，不能绕过会话约定的构建锁。

真实模式命令为 `python3 scripts/test_agent_sandbox.py --client-root .. --real-e2b --real-model --model-supports-vision --env-file agent-model.env --scenario mysql --runs 3`。只对已核实支持图片的模型声明该选项。密钥仅从显式私有文件读取，本次独立账号通过公开API创建模型配置和会话选择；没有Key或真实服务不得回退。每次使用原始中文MySQL目标，等待真实图像检查、审批、正文保存与回执；失败不补人工ID或手动继续。mysql-report将业务成功与清理后的最终成功分开，截图不把加载态或导航SVG当成工具结果/文章图表。


## 博客 HTML 缓存验证

`./mvnw -pl blog -am test` 包含页面过滤、提交后失效、超大HTML及缓存未命中测试。真实 Redis 测试 `RedisBlogPageCacheIntegrationTest` 默认由系统属性门控；仅针对本轮新建的专用 Redis 运行 `./mvnw -pl blog -am -Dtest=RedisBlogPageCacheTest,RedisBlogPageCacheIntegrationTest -Dsurefire.failIfNoSpecifiedTests=false -Dblog.cache.test.redis.port=<本轮专用端口> test`，不得指向日常 Redis。

`python3 scripts/test_blog.py --client-root /absolute/path/to/DontsKb --jar <本轮JAR> --caddy` 验证完整页面MISS/HIT、更新/撤回失效、真实预览隔离与分页；暂停本轮专用PostgreSQL时，已缓存页面仍须返回200/HIT，以证明命中不查数据库。脚本在完成认证浏览器验收后，仅暂停自己启动的Redis容器，验证匿名页面返回200/BYPASS；finally恢复并确认HIT，再清理本轮资源。报告增加 `cache-outage-report.json` 与 `cache-sample.json`，后者是首次/重复请求的本地样本，不是生产压测。

## 验收脚本与临时产物

Python入口及分类见[脚本导航](../scripts/README.md)。`scripts/test_agent.py`等原命令不变，11个内部场景集中到`scripts/acceptance/agent/`，通过包导入共享，不能把它们直接当CLI执行。命令从仓库外按绝对路径启动同样可定位仓库；验证器不依赖日常PYTHONPATH或数据库环境。

`StructuredToolHarnessTest`直接创建的Harness显式使用JUnit `@TempDir`，实际会话日志留在测试临时目录并自动清理；不关闭框架行为来规避落盘，也不在仓库复用会话。源码树`.agentscope/`作为生成产物忽略，不纳入Git。隔离验收的`.local/`证据仍按原流程保留，不能与临时框架工作区混删。

单V1基线专项使用`python3 scripts/test_rich_content.py --test-class SchemaBaselineAcceptanceIT`：已有入口创建一次性PG并显式注入TEST_DATABASE_URL，验证V1幂等、后续V2及非空未管理schema拒绝。CI在普通integration之后显式运行；不把此类加入未提供专用库的通用Failsafe扫描，也不以未运行冒充通过。
