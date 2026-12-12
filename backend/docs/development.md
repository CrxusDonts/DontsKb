# 开发指南

[首页](../../README.md) / [后端文档](README.md) / 入门与工程约定

> [!NOTE]
> 本文说明 `backend/` 下 Java 25 / Spring Boot `4.1.2` 后端的本地环境、常用命令、线程与连接上限、手工配置及对象存储约定。架构设计见 [架构现状](architecture.md)，全量验证入口见 [测试与可测性](testing.md)。

## 环境与构建

本地开发使用 JDK 25、Python 3.10+、Node.js ≥ 22.22 和 Corepack。仓库内置 Maven Wrapper，依赖镜像配置见 [settings.xml](../.mvn/settings.xml)。开发中间件和 Testcontainers 集成验收需要 Docker。快速单测可独立执行。

从仓库根目录运行以下命令。博客浏览器资源要先于 Maven 的 `prepare-package` 阶段生成。

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @dontskb/blog build
cd backend
./mvnw verify
```

[博客构建](../blog/frontend/README.md)默认将 `.vite/manifest.json` 和带哈希的静态资源放到 `blog/frontend/dist-assets/`。如使用自定义输出目录，需保持 `BLOG_BUILD_OUTPUT` 与 Maven 参数 `-Dblog.assets.directory` 指向同一绝对路径。开发 Web 与 Java 时可直接跟随[全栈启动指南](../../docs/development.md#本地全栈启动)。

后续示例均在 `backend/` 下执行。IDE 导入 [pom.xml](../pom.xml)，应用入口为 `com.donts.backend.DontsBackendApplication`。可执行包 `backend-app/target/donts-backend.jar` 内含公开阅读与预览资源，运行时无需 Node。服务器上的多阶段构建见[生产部署](production-deployment.md#服务器构建与缓存)。

## 执行线程与资源上限

`application.yaml` 默认启用 `spring.threads.virtual.enabled=true`，为嵌入 Tomcat 开启虚拟请求线程，单个 HTTP 请求内同步完成鉴权、业务逻辑与数据库事务。如需回退平台线程，可通过启动参数 `--spring.threads.virtual.enabled=false` 覆盖。

在虚拟线程模式下，常规线程池最大值不再限制并发请求，连接与数据库池由以下显式上限约束（详见 [application.yaml](../backend-app/src/main/resources/application.yaml)）：

- **Tomcat**：`server.tomcat.max-connections=200`、`server.tomcat.accept-count=100`（连接上限包含 keep-alive 空闲连接，不等同于接口限流）。
- **HikariCP**：`maximum-pool-size=24`、`minimum-idle=4`、`connection-timeout=5000`（毫秒），并启用 `reWriteBatchedInserts=true`、`preparedStatementCacheQueries=256`、`tcpKeepAlive=true`。
- **请求体上限**：JSON 请求体由 `RequestBodyLimit` 限制为 `8 MiB`，multipart 总请求限制为 `8 MiB`，私有附件单文件直传限制为 `6 MiB`。
- **后台虚拟线程**：收集模块的 `CaptureSnapshotRunner` 与 `CaptureEnrichmentRunner` 通过信号唤醒加 10 秒兜底轮询运行，网页抓取、S3 封面上传与 AI 理解均在数据库事务外执行（见 [收集模块并发与隔离边界](features/captures.md#后台任务并发与隔离边界)）；Agent 的后台执行、定时投递、记忆维护和沙箱回收由 `backend.agent.worker-enabled` 控制（见 [Agent 运行架构与实现](agent-runtime.md)）。

## 共用类型与 JSON 入口

共用响应统一从 `common.dto.ApiResponse` 导入，按页码分页的列表复用 `common.dto.PageResult`；业务特有 DTO 留在所属模块。`common.error` 保持纯业务错误定义，领域层仅可依赖该包。

业务与基础设施层统一通过 `common.json.JsonUtils.toJson(Object)` 与 `fromJson(String, Class<T>)` 完成序列化与反序列化，不自行注入或构造 `ObjectMapper`。`JsonConfiguration` 在应用启动时通过 `JsonUtils.sharedMapper()` 注册唯一的 HTTP Jackson 3 Bean，确保 HTTP 与 JSONB 持久化采用完全一致的严格类型、未知字段拒绝与 ISO 8601 UTC 时间格式（见 [ADR 0007](decisions/0007-common-json-and-dto.md)）。

## 本地开发栈

```bash
python3 scripts/dev.py up
python3 scripts/dev.py init-user owner
python3 scripts/dev.py run
```

- **`up`**：使用 [compose.dev.yaml](../compose.dev.yaml) 启动本仓库专用的 PostgreSQL `17.6`、Redis `7.4.2` 与 SeaweedFS `4.52`，仅绑定宿主回环端口 `15432` / `16379` / `19000`。数据库与 Redis 随机凭据写入 Git 忽略的 `.local/development.env`（权限 600），S3 凭据独立写入 `.local/assets.env`（权限 600）。已有文件不会被覆盖，严禁打印或提交。
- **`init-user`**：调用已构建 JAR 的无 HTTP 初始化入口，交互读取并确认密码（密码至少 12 个 Java 字符且 UTF-8 不超过 72 字节；用户名归一化后须匹配 `[a-z][a-z0-9_.@-]{2,63}`），执行正式 Flyway 迁移并创建账号，不会覆盖已有账号。
- **`run`**：清除宿主继承的 `SPRING_*`、`JAVA_TOOL_OPTIONS`、`JDK_JAVA_OPTIONS` 与 `_JAVA_OPTIONS`，固定读取 JAR 内 `classpath:/application.yaml` 并加载 `.local/` 下的隔离连接，默认监听 `127.0.0.1:8080`。`python3 scripts/dev.py down` 调用 Compose 的 `down`，移除本项目开发容器和网络，保留命名卷与配置。平时只需用 Ctrl+C 停止前台应用。
- **Agent 基础设施文件**：`run` 与 `workspace.py` 只读加载可选私有 `agent-model.env` 中仍有效的基础设施变量（如 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`、`BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY`、`BACKEND_AGENT_MCP_*` 以及可选 Langfuse Cloud 追踪变量 `LANGFUSE_BASE_URL`、`LANGFUSE_PUBLIC_KEY`、`LANGFUSE_SECRET_KEY`、`LANGFUSE_TRACING_ENVIRONMENT`），显式环境变量优先，且不覆盖数据库连接。模型、Tavily、E2B 与出站代理配置统一保存在账号加密设置中，不再读取旧 provider 环境变量；`TEST_*` 变量仅供隔离验收脚本读取。

## 手工环境变量配置

不使用 `dev.py` 启动时，需安全注入以下环境变量后再运行 `java -jar backend-app/target/donts-backend.jar`：

| 变量 | 用途 | 要求 |
| --- | --- | --- |
| `BACKEND_DATABASE_URL` | PostgreSQL JDBC 地址 | 必填，不含用户名或密码 |
| `BACKEND_DATABASE_USER` | 数据库账号 | 必填 |
| `BACKEND_DATABASE_PASSWORD` | 数据库密码 | 必填，不写入命令行参数或日志 |
| `BACKEND_REDIS_HOST` / `BACKEND_REDIS_PORT` | Redis 地址与端口 | 默认 `127.0.0.1` / `6379` |
| `BACKEND_REDIS_PASSWORD` | Redis 密码 | 默认为空；本地助手自动生成 |
| `BACKEND_APP_ORIGIN` | 主 Web 应用来源 | 默认 `http://localhost:5173` |
| `BACKEND_ASSET_ENABLED` | 是否启用私有附件 | 默认 `false`；开发助手置 `true` |
| `BACKEND_ASSET_ENDPOINT` | 后端访问的 S3 origin | 启用附件时必填，不含凭据或业务路径 |
| `BACKEND_ASSET_UPLOAD_ENDPOINT` | 浏览器直传 S3 origin | 可选，容器内 S3 地址不可直达浏览器时必填 |
| `BACKEND_ASSET_REGION` / `BUCKET` | S3 签名区域与预建私有桶 | `REGION` 默认 `us-east-1`；启用时 `BUCKET` 必填 |
| `BACKEND_ASSET_ACCESS_KEY` / `SECRET_KEY` | S3 静态访问凭据 | 启用时必填，敏感，不使用默认凭据链 |
| `BACKEND_AGENT_CREDENTIAL_MASTER_KEY` | 个人模型与工具服务加密主密钥 | Base64 编码 32 字节随机密钥，须跨部署保留 |
| `BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY` | E2B 沙箱运行状态加密主密钥 | 独立 32 字节密钥，启用 E2B 时配置 |
| `LANGFUSE_BASE_URL` / `PUBLIC_KEY` / `SECRET_KEY` | Langfuse Cloud OTLP 追踪配置 | 可选；三项齐全时自动开启异步直连追踪（可用 `BACKEND_AGENT_LANGFUSE_ENABLED=false` 强制关闭），可选 `LANGFUSE_TRACING_ENVIRONMENT` |
| `SERVER_ADDRESS` / `SERVER_PORT` | HTTP 监听地址与端口 | 默认 `127.0.0.1:8080`；容器默认 `0.0.0.0:8080` |

应用启动时按顺序执行 [Flyway 迁移](../backend-app/src/main/resources/db/migration/)。新库从 V1 建立基线，已使用该基线的库只应用缺少的增量迁移。旧链数据库需要单独识别和迁移，禁止修改已应用文件、重建日常库或通过 `repair` 跳过不匹配。参见 [V1 数据库基线](operations.md#v1-数据库基线)。

`BACKEND_INITIAL_PASSWORD` 仅用于一次性账号初始化进程，完成后即移除。Redis 会话与共享限流统一走单一 `RedissonClient`（官方 Sa-Token Redisson DAO + Jackson 3 与 `RRateLimiter`），不使用 Lettuce 或 `RedisTemplate`。

## 对象存储与健康检查

本地开发栈固定使用 `chrislusf/seaweedfs:4.52` 提供 S3 兼容接口（端口 `19000`），生产侧通过 AWS SDK v2 对接任意标准私有 S3 服务，应用不自动创建桶或改写远端桶策略/CORS。

- 附件上传走「JSON 准备短时票据 -> 浏览器条件 `PUT` 直传 S3 -> 后端核验长度与摘要后原子发布」，详见 [S3直传端点与CORS](operations.md#s3直传端点与cors)。
- JSON 请求体上限 `8 MiB`，multipart 总请求上限 `8 MiB`，单文件直传上限 `6 MiB`。
- `/health/ready` 探测 PostgreSQL 与 Redisson 连接，不探测 S3 或外部模型；验证对象存储须执行实际上传/下载或集成测试。

## 个人 Agent 本地联调

启用模型前，通过进程环境或私有的 `backend/agent-model.env` 提供 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`。值为 32 字节随机密钥的 Base64 编码。它用于解密账号保存的凭据，与服务商的 API Key 分开保管。[配置加载器](../scripts/agent_config.py)优先使用显式环境变量。

已有数据库必须沿用原密钥。首次配置请使用受限权限保存并单独备份，勿在终端、日志、截图中展示或提交。重启工作区后，在「设置 → 模型服务」保存服务商、模型档案和默认对话模型。Tavily、E2B 和出站代理在「连接与授权」维护。详见[模型设置](features/model-settings.md)与[工具服务](features/tool-service-settings.md)。

要使用合成模型验证执行链，可在隔离环境中运行以下命令。

```bash
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb
```

该脚本自动拉起本次专用的 PostgreSQL / Redis / S3 并显式注入 `TEST_DATABASE_URL`，不触碰日常开发库或 `.env`；完整场景与参数见 [测试与可测性](testing.md)。

## 常用验证命令

```bash
./mvnw test
./mvnw verify -Pintegration
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
```

`./mvnw test` 执行全模块编译、Spotless、Checkstyle、Mockito 业务回归与 ArchUnit 架构守卫；`./mvnw verify -Pintegration` 启动隔离的 Testcontainers 中间件验证真实 JAR HTTP、数据库事务与正式 Docker 镜像启动，无需提前运行 `dev.py up`。如需对已有专用数据库/Redis 的打包产物做最小健康冒烟，可使用 `python3 scripts/smoke_jar.py`（须显式传入专用 `BACKEND_*` 环境，不能指向日常或生产库）。
