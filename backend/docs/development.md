# 开发指南

[文档导航](README.md)

## 环境与构建

博客公开页面和预览由 Java 使用已保存的 HTML 投影与模板渲染，资源在打包时构建并纳入 JAR；发布时不运行 Node 或 Python。 资源构建及 Maven 打包命令见[生产构建](production-deployment.md#构建与缓存)。工作区启动器直接启动 Java 与 Vite。配置 `BACKEND_BLOG_PUBLIC_ORIGIN` 和可信预览父页面 `BACKEND_BLOG_APP_ORIGINS`。

- JDK 25、仓库 `./mvnw`（Maven 3.9.16）、Python 3.10+。
- Docker 用于真实 Testcontainers 验收和开发中间件，快速测试不需要 Docker。不自动启动或重启 Docker Desktop。
- 从产品仓库的 `backend/` 目录执行 Maven。腾讯云为首选依赖和插件源，Central 补充；不修改全局 Maven 配置，Wrapper 分发包固定校验摘要。

```bash
./mvnw test
./mvnw verify
./mvnw spotless:apply
./mvnw dependency:tree
```

父 POM 聚合八个实际模块：common、identity、asset、knowledge、capture、blog、agent、backend-app。实际启动类为
`com.donts.backend.DontsBackendApplication`，产物在 `backend-app/target/donts-backend.jar`。IDE 导入根 POM，使用 JDK
25；单独调试 backend-app 时使用与命令行相同的环境变量。

## 执行线程与资源上限

默认配置 `spring.threads.virtual.enabled=true`，由Spring
Boot为嵌入Tomcat启用虚拟请求线程；同一个请求内继续同步执行鉴权、业务逻辑及数据库事务。需要回退HTTP线程模式时，可通过应用命令行
`--spring.threads.virtual.enabled=false` 覆盖；该属性不替换手动创建的执行器或网页预览线程。

虚拟线程模式下，Tomcat工作线程池的max设置不再限制请求执行。当前显式配置 `server.tomcat.max-connections=200`、
`server.tomcat.accept-count=100`，Hikari连接池仍为10、连接等待上限5秒。连接额度包含keep-alive空闲连接，accept-count是连接接入排队预算，两者不等同于业务任务信号量或接口限流。

收集引擎的网页快照与 AI 理解后台任务分别使用独立虚拟线程（`CaptureSnapshotRunner` 与 `CaptureEnrichmentRunner`），通过信号唤醒并配合 10 秒兜底轮询，服务停止时请求中断并在观察到停止状态后退出循环，已进入执行边界的任务按租约校验收尾；DNS/IP 校验与安全抓取、S3 封面上传及外部模型请求均位于数据库事务之外，详见[收集引擎并发与隔离边界](features/captures.md#后台任务并发与隔离边界)
。Web进程由嵌入Tomcat维持生命周期；账号初始化仍在完成后关闭应用并退出，没有为本次调整打开全局keep-alive。

配置依据见[Spring Boot虚拟线程说明](https://docs.spring.io/spring-boot/reference/features/spring-application.html#features.spring-application.virtual-threads)
与已核对的本地4.1.2源码。线程模型变化不代表吞吐或延迟已经经过负载测试，当前验收验证实际线程、生命周期及业务正确性。

## 共用类型与 JSON 入口

共用响应从 `common.dto.ApiResponse` 导入；账号、文档、历史和页面树等业务特有 DTO 保留在所属模块。`common.error`
保存纯业务错误约定，架构测试禁止依赖 JSON、协议 DTO 或框架；领域只能使用该纯错误包。

业务与基础设施使用 `common.json.JsonUtils.toJson(Object)`、`fromJson(String, Class<T>)`，不注入 ObjectMapper、不临时创建
JsonMapper，也不单独配置 JSON 行为。该工具持有单一不可变 mapper，统一严格类型、未知字段拒绝、NON_NULL 和 ISO 时刻；暂不为未使用的泛型场景增加
TypeReference API。

HTTP 的 mapper Bean 由 app 的 JsonConfiguration 从 `JsonUtils.sharedMapper()` 组装；此入口仅供启动配置。不要增加静态注入或可变全局
setter，domain 不依赖 JSON 工具。模块职责见[架构现状](architecture.md)
，选择依据见[ADR 0007](decisions/0007-common-json-and-dto.md)。

## 本地开发

```bash
python3 scripts/dev.py up
python3 scripts/dev.py init-user owner
python3 scripts/dev.py run
```

`up` 使用 [compose.dev.yaml](../compose.dev.yaml)，创建当前仓库专用 Compose 项目、PostgreSQL 17.6、Redis 7.4.2 和 SeaweedFS
4.52 S3 兼容服务。项目标识和随机密码只保存到忽略的 `.local/development.env`，权限
600；已有文件保持原样。不要打印或提交该文件。凭据必须与数据卷一起保留，不能每次重启重生成数据库密码。对象存储配置单独写入权限为
600 的 `.local/assets.env`，不向已有 development.env 混写或覆盖凭据。对已有开发栈再次执行 up 会补齐对象存储服务与私有桶，保留数据库、Redis
及数据卷。

`run` / `workspace.py` 只读加载可选私有 `agent-model.env` 中仍适用的 `BACKEND_AGENT_*` 基础设施配置，显式部署变量优先，不接受该文件覆盖数据库配置，也不执行 shell 插值。Tavily / E2B 的启用状态、Key 和模板只从当前账号保存的服务设置读取；启动器不接收旧 provider 部署变量或别名，也不读取 `.local/e2b-sandbox.json` / `.local/e2b-renderer.json` 的模板选择。独立的沙箱状态主密钥 `BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY`（或只读 `.local/e2b-sandbox-state.key`）、模型与 MCP 主密钥仍属于基础设施配置，只进入 Java，不传 Web。`TEST_E2B_API_KEY`、`TEST_E2B_TEMPLATE_ID`、`TEST_TAVILY_API_KEY` 及其他 `TEST_*` 仅供显式隔离验收读取，不进入普通 Java 启动环境。模板构建器的私有文件使用 `TEST_E2B_API_KEY`；构建元数据保留供人工选择页面模板，不自动授权服务。启动器不改写原环境文件。模板构建见[作品准备](features/agent-rich-content.md#通用沙箱执行模板)。

`init-user` 需要已构建的 JAR，交互读取并确认密码；用户名为 3–64 个小写字母、数字、下划线、点或短横线，首位为字母，输入大小写会归一化。密码至少
12 个字符且 UTF-8 不超过 72 字节。账号初始化运行真实迁移和账号业务，不启动 Web 服务；已有账号拒绝创建，不重置摘要。

`run` 使用本地隔离配置启动真实 JAR。`run` 和 `init-user` 清除继承的 `SPRING_*`、`JAVA_TOOL_OPTIONS`、`JDK_JAVA_OPTIONS` 和
`_JAVA_OPTIONS`，固定读取 JAR 内的 `classpath:/application.yaml`，防止宿主覆盖专用连接；保留 `JAVA_HOME`、`SERVER_PORT`
等运行配置。默认 `127.0.0.1:8080`，Ctrl+C 停止。`python3 scripts/dev.py down`
仅停止配置文件标识的开发项目，不删除数据卷。三个服务只绑定宿主回环地址：PostgreSQL 15432、Redis 16379、S3 19000。端口冲突时调整本地配置和
Compose 映射，不停止归属不明服务。

此开发栈持久保存手工开发数据，与 Testcontainers 临时验收分开管理。Java 工程位于产品仓库的 `backend/`，开发数据仍与临时验收资源隔离。

## 手工配置

不使用开发助手时，将以下配置安全注入进程，再运行 JAR：

| 变量                                                    | 用途                 | 要求                                                                |
|---------------------------------------------------------|----------------------|---------------------------------------------------------------------|
| `BACKEND_DATABASE_URL`                                  | PostgreSQL JDBC 地址 | 必填，地址不包含用户名或密码                                        |
| `BACKEND_DATABASE_USER`                                 | 数据库账号           | 必填                                                                |
| `BACKEND_DATABASE_PASSWORD`                             | 数据库密码           | 必填，不写入命令参数、日志或仓库                                    |
| `BACKEND_REDIS_HOST`                                    | Redis 地址           | 默认 127.0.0.1                                                      |
| `BACKEND_REDIS_PORT`                                    | Redis 端口           | 默认 6379                                                           |
| `BACKEND_REDIS_PASSWORD`                                | Redis 密码           | 本地助手生成；测试容器按其隔离配置注入                              |
| `BACKEND_ASSET_ENABLED`                                 | 是否启用私有附件     | 默认 false；开发助手设置 true                                       |
| `BACKEND_ASSET_ENDPOINT`                                | S3 HTTP(S) origin    | 启用时必填，不含凭据、查询或业务路径；本地为 http://127.0.0.1:19000 |
| `BACKEND_ASSET_REGION`                                  | S3 签名区域          | 默认 us-east-1                                                      |
| `BACKEND_ASSET_BUCKET`                                  | 预先创建的私有桶     | 启用时必填；开发助手初始化桶                                        |
| `BACKEND_ASSET_ACCESS_KEY` / `BACKEND_ASSET_SECRET_KEY` | S3 静态访问凭据      | 启用时必填，敏感；独立存储于 assets.env，不使用默认凭据链           |
| `SERVER_ADDRESS` / `SERVER_PORT`                        | HTTP 监听地址与端口  | 默认 127.0.0.1:8080；容器默认 0.0.0.0:8080                          |

生产或共享环境使用独立凭据和 HTTPS，不能复用开发文件。应用会执行 `backend-app/src/main/resources/db/migration` 中的 Flyway
迁移；当前唯一基线是 [V1 初始 schema](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)，仅支持全新空库。2026-11-15 经用户明确授权将旧 V1–V67 的 64 份迁移一次性归并，后续数据库变更从 V2 起只增加增量迁移，不修改已应用文件。旧链数据库不能直接启动当前版本；不要通过 repair、baselineOnMigrate、改写 Flyway history 或重建日常库消除不一致。新库初始化与已准备文章 SQL 的导入边界见[运维说明](operations.md#新-v1-基线与文章迁入)。

`BACKEND_INITIAL_PASSWORD` 只供账号初始化进程使用；初始化完毕后撤除。不设置默认账号、不开放公共注册。会话采用 Sa-Token 官方
Redisson DAO 与 Jackson3 插件，应用 JVM 重启不清空 Redis 会话；Redis 自身的数据持久化与备份仍由部署负责。连接由单一
RedissonClient 管理，RRateLimiter 提供共享限流；保留 spring.data.redis 配置键，但不再使用 Lettuce 或 RedisTemplate。

## 对象存储与健康

本地使用 `chrislusf/seaweedfs:4.52` 的 S3 接口，固定版本与持久卷，端口 19000。最初候选 MinIO 官方镜像在本次环境不可拉取，实际开发与验收采用
SeaweedFS；不要把旧计划的 MinIO 名称当作当前运行依赖。应用只使用 AWS SDK v2 的 S3 协议，不绑定本地服务商。

应用不会创建桶或改写公共访问策略；手动启用时由运维预建私有桶。上传单文件最大 6 MiB、multipart 总请求最大 8 MiB；JSON 请求仍限
1 MiB。默认不启用附件时不需要存储凭据。`/health/ready` 只探测 PostgreSQL 与 Redis，启用附件也不代表已经验证 S3
可达；使用实际上传/下载检查对象存储。

正常附件走JSON票据→浏览器S3 PUT→后端确认。可选 `BACKEND_ASSET_UPLOAD_ENDPOINT` 是浏览器可达的HTTPS origin（本机可回环HTTP），默认现有endpoint；容器内S3地址不能直接给浏览器。开发Compose为localhost:5173及对应本机/壳origin配置S3 CORS；自定义Web端口需同步origin。应用不自动修改远端桶CORS，也不改写既有.local/assets.env；按[运维说明](operations.md#s3直传端点与cors)显式配置。

## 测试

```bash
./mvnw test
./mvnw verify -Pintegration
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
```

第一条是 Mockito 功能回归与架构、协议检查。第二条创建隔离 PostgreSQL、Redis、SeaweedFS 和应用，验证真实 JAR、HTTP
行为、数据库事务与正式镜像。无需提前运行 `dev.py up`；也不会使用该开发栈。报告与隔离细节见[测试说明](testing.md)。

`python3 scripts/smoke_jar.py` 仍可用于已有专用 PostgreSQL/Redis 配置下的 JAR 健康检查；必须显式提供环境，不能据此代替真实业务链路验收。优先使用
integration 统一入口。

## Agent阶段1

模型环境与边界见[Agent运行](agent-runtime.md)。Web使用当前一级入口，可直接访问
`/agent`。隔离验收使用 `python3 scripts/test_agent.py --client-root <客户端绝对路径>`，自建本次数据库并显式注入
`TEST_DATABASE_URL`，不读取日常/生产连接。合成provider不代表真实模型兼容性。

本地个人模型设置启用后，`.local/agent-model-secrets/master-v1.key`是凭据恢复所需的持久私有数据（0600），不能作为`.local`测试产物清理；先按模型设置/运维说明独立安全备份。模型Key和主密钥不得进入Git或构建日志。
