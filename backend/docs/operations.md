# 本地操作与维护边界

[首页](../../README.md) / [后端文档](README.md) / 构建、部署与运维

> [!NOTE]
> 本文说明后端的日常操作与数据维护边界：包括本地开发栈、镜像健康检查、V1 数据库基线、S3 直传 CORS、停写式联合备份恢复，以及主密钥与临时沙箱运维。生产流水线、Cloudflare Workers 部署与 `ops/cf-proxy` 见 [Java 生产构建与部署](production-deployment.md)，全仓运维总览见 [生产运维手册](../../docs/operations.md)。

## 本地开发栈操作

先按[构建步骤](development.md#环境与构建)在仓库根目录安装依赖并构建博客资源，再进入 `backend/` 运行以下命令。已有账号时跳过初始化。

```bash
python3 scripts/dev.py up
./mvnw verify
python3 scripts/dev.py init-user owner
python3 scripts/dev.py run
```

`up` 启动本仓库专用的 PostgreSQL `17.6`、Redis `7.4.2` 与 SeaweedFS `4.52`，仅绑定宿主回环 `15432` / `16379` / `19000`。数据库与 Redis 配置写入 `.local/development.env`，S3 凭据写入 `.local/assets.env`，权限均为 `600`；已有配置不会被覆盖。`init-user` 交互读取密码初始化账号，不覆盖已有账号；`run` 清除继承的 Spring/JVM 覆盖并固定加载 JAR 内 `classpath:/application.yaml`（完整前提见 [开发指南](development.md)）。

停止前台应用后执行 `python3 scripts/dev.py down`，会调用 Compose 的 `down`，移除本项目的开发容器和网络，保留命名卷和配置。若只需停掉 Java 和 Web，使用 Ctrl+C 即可。不得擅自移除已有容器或卷、重建日常库或停止归属不明的服务。

## 本地产物与镜像核验

```bash
./mvnw clean verify -Pintegration
# 在 backend/ 目录使用已打包 JAR 构建本地运行镜像（生产多阶段构建见 deploy/Dockerfile）
docker build -t donts-backend:local .
```

`./mvnw clean verify -Pintegration` 通过 Testcontainers 专用 PostgreSQL / Redis / SeaweedFS 验收 `backend-app/target/donts-backend.jar` 及正式容器镜像启动，详见 [测试与可测性](testing.md)。`python3 scripts/smoke_jar.py` 仅作专用环境下的健康冒烟，不能指向日常或生产库。

运行镜像默认以 `UID 10001` 启动并监听容器内 `0.0.0.0:8080`，外部仅映射到宿主回环地址。容器内的 `127.0.0.1` 不指向宿主机，注入的数据库、Redis 与 S3 地址必须从容器网络可达。

`/health/ready` 仅检查 PostgreSQL 与 Redisson 连接，`/health/liveness` 仅检查进程活性，两者均不探测 S3 可达性或对象完整性。启用附件但 S3 不可用时，可能出现 readiness 为 `UP` 而附件接口返回 `503`，验证对象存储须执行真实上传与下载。

## 对象存储与数据边界

本地开发固定 `chrislusf/seaweedfs:4.52`，生产侧通过 AWS SDK v2 对接预建的私有 S3 桶。应用不创建桶、不改写公共策略，也不使用默认凭据链；客户端不直接获取桶名、对象键或永久存储凭据。

上传采用随机新键与条件新建（`If-None-Match`），不覆盖既有对象。数据库元数据提交失败时仅补偿本次确认新建且未发布的对象；若 PUT 或提交结果不明，可能保留孤立对象。系统不提供已确认附件的永久删除或自动 GC；文档解绑仅移除关系，软删除保留关系与字节。

## V1 数据库基线

2026-12-06 归并后的 [V1](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 是空库起点。已使用这条基线的数据库由 Flyway 继续应用[后续迁移](../backend-app/src/main/resources/db/migration)。

| 迁移 | 对维护工作的影响 |
| --- | --- |
| [V2](../backend-app/src/main/resources/db/migration/V2__document_shares.sql) | 新增单篇分享记录，与公开博客分开管理 |
| [V3](../backend-app/src/main/resources/db/migration/V3__drop_db_business_logic_and_constraints.sql) | 移除外键、CHECK、业务视图、触发器和自定义业务函数。写入与关联清理由应用事务维护 |
| [V4](../backend-app/src/main/resources/db/migration/V4__agent_task_superseded_by.sql) | 记录被新一轮替换的 Agent 任务 |
| [V5](../backend-app/src/main/resources/db/migration/V5__add_asset_reference_indexes.sql) | 增加附件引用查询索引 |
| [V5.1](../backend-app/src/main/resources/db/migration/V5_1__index_pending_temporary_uploads.sql) | 将待处理上传索引扩展到运行文件和检查点，排除已结算历史 |
| [V6](../backend-app/src/main/resources/db/migration/V6__agent_delivery_revision_identity.sql) | 按任务、目标修订和交付项 ID 保存各轮状态，允许同一目标跨修订复用标识 |
| [V7](../backend-app/src/main/resources/db/migration/V7__agent_revision_scoped_evidence.sql) | Agent 的阅读记录和冻结材料按来源修订区分。同一目标可以引用同一文章的多个修订，已有记录保留。迁移会重建阅读记录主键与材料唯一索引 |

旧迁移链和当前基线可能出现相同版本号。判断是否兼容要核对实际迁移历史、文件名与校验和。不要改已应用文件、手工修改历史表、启用自动基线、执行 `repair` 或清库绕过错误。

[旧链切换记录](../scripts/prod_cutover_v4_schema_consolidation.sql)与[更早的 Harness 切换记录](../scripts/prod_cutover_v3_harness.sql)只对应当时的特定来源结构，日常升级不执行。旧链备份先使用匹配的应用版本恢复到空目标。任何另行切库都需先核实来源和授权，停写并联合备份数据库与对象存储。

首次部署时须先准备全新的专用 PostgreSQL 空库与私有 S3 桶，使用当前已验证 JAR 的一次性无 HTTP CLI 执行迁移并创建初始 owner，再按 [首次部署与初始化](production-deployment.md#首次部署与初始化) 核对健康、认证与私有附件读写。

## S3直传端点与CORS

私有附件上传由后端签发短时预签名票据，浏览器直接向私有 S3 发送原始 `PUT`，完成后由后端有界读取核验长度与 SHA-256 再原子发布：

- `BACKEND_ASSET_ENDPOINT` 供后端 S3 SDK 访问；当该地址为容器内网地址或不可直达浏览器时，单独配置浏览器可达的 HTTPS `BACKEND_ASSET_UPLOAD_ENDPOINT`（本机允许 `localhost` 或字面回环 HTTP）。签名生成后禁止前端改写 host 或路径。
- 私有桶须为实际 Web origin 配置 CORS，允许 `PUT` 方法以及 `Content-Type`、`If-None-Match` 请求头（`Host` 与 `Content-Length` 由浏览器自动生成）。配置模板见 [s3-upload-cors.example.json](../config/s3-upload-cors.example.json)，替换真实 origin 后通过对象存储服务商官方控制台或 CLI 应用；应用启动不自动修改远端桶 CORS。
- 本地 SeaweedFS 通过 `compose.dev.yaml` 的 `-s3.allowedOrigins` 放行默认本机端口，自定义 Web 端口须同步调整。
- 上传 URL 属于短时能力，禁止缓存、打印日志或写入检查点；业务 Bearer 与 Cookie 不得发往对象存储。后台仅认领过期超过 1 小时的未完成票据做有界清理，已完成附件不参与该清理。参考 [Amazon S3 CORS 文档](https://docs.aws.amazon.com/AmazonS3/latest/userguide/ManageCorsUsing.html) 与 [条件写入说明](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)。

## 停写式联合备份与空目标恢复

维护工具入口为 `scripts/ops/maintenance.py`，通过 `PropertiesLauncher` 直接运行 JAR 内的 `com.donts.backend.maintenance.MaintenanceMain`（不启动 Spring 上下文、不执行 Flyway、不读取默认凭据链）。数据库归档调用官方 `pg_dump --format=custom` 与 `pg_restore --single-transaction --exit-on-error`（见 [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html) 与 [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html)）。

### 前置与环境变量

操作前必须停止所有后端写进程（含 `SandboxRecoveryWorker` 等后台清理）与外部对象清理任务，同时保持 PostgreSQL 与 S3 运行（开发前台应用按 Ctrl+C 停止，不要先执行会停中间件的 `dev.py down`）。`--writers-stopped` 是操作者声明，工具会额外检查数据库是否存在其他客户端连接，但该快照不能替代真正的停写窗口。

工具仅读取子进程显式注入的 8 个环境变量，不自动加载 `.env`：

- PostgreSQL：`BACKEND_DATABASE_URL`（仅允许显式 `sslmode`，不夹带账号密码）、`BACKEND_DATABASE_USER`、`BACKEND_DATABASE_PASSWORD`。
- 对象存储：`BACKEND_ASSET_ENDPOINT`、`BACKEND_ASSET_REGION`、`BACKEND_ASSET_BUCKET`、`BACKEND_ASSET_ACCESS_KEY`、`BACKEND_ASSET_SECRET_KEY`。

需具备 Java `25`、Python `3.10+` 与匹配源库的 PostgreSQL 官方客户端（可用 `--pg-bin-dir` 指定）。归档目录权限 `700`，文件权限 `600`，单次维护阶段限时 1 小时，清单读取上限 `64 MiB`。

### 备份命令

目标备份目录必须尚不存在（父目录预先创建）：

```bash
python3 scripts/ops/maintenance.py backup \
  --jar backend-app/target/donts-backend.jar \
  --directory /private/backups/donts-backend-2026-11-07 \
  --pg-bin-dir /path/to/postgresql/bin \
  --writers-stopped
```

工具先核对表结构与停写状态，导出完整 `database.dump`，再分页流式保存私有桶内全部对象（含未发布或孤立对象，按编号写入 `objects/00000000.bin` 并将原始键保存在 `manifest.json`，避免把对象键当作磁盘路径）。所有 `assets` 元数据对应对象必须存在且长度与 SHA-256 一致，校验全部通过后才最后写入 `manifest.sha256` 并返回退出码 `0`。

### 空目标恢复命令

恢复前保持停写，并将 8 个环境变量指向已预建的**全新空数据库与全新空私有桶**（不要先启动应用，否则 Flyway 会写入表导致目标非空）：

```bash
python3 scripts/ops/maintenance.py restore \
  --jar backend-app/target/donts-backend.jar \
  --directory /private/backups/donts-backend-2026-11-07 \
  --pg-bin-dir /path/to/postgresql/bin \
  --writers-stopped
```

恢复流程先离线核验清单与全部文件摘要并拒绝路径穿越与符号链接，再检查目标库无任何用户对象且目标桶为空。PostgreSQL 以单事务恢复，S3 按原键 `If-None-Match` 条件写入并读回核验长度与 SHA-256。数据库与 S3 无跨服务原子事务：任意阶段失败都不得启动目标应用，应保留失败现场排查并另换全新空目标重做。

退出码为 `0` 后，先恢复对应的加密主密钥，再用同版本或兼容升级 JAR 启动以执行 Flyway 校验与迁移，最后核对登录、正文、历史与附件读写。Redis 会话与限流不进入归档，恢复后所有客户端重新登录。

隔离恢复演练入口为 `MaintenanceIT`：

```bash
./mvnw verify -Pintegration -Dit.test=MaintenanceIT -Dsurefire.failIfNoSpecifiedTests=false -Dfailsafe.failIfNoSpecifiedTests=false
python3 -m unittest discover -s scripts/tests
```

## 加密主密钥与 Agent 临时工作区备份

- **个人凭据主密钥**：账号保存的模型、工具服务与 MCP 密钥由 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`（及可选 `BACKEND_AGENT_MCP_MASTER_KEY_V1`）加密，密文与密钥版本存于 PostgreSQL，主密钥本身由部署环境保管。联合备份必须独立安全留存所有现役及历史主密钥版本；空目标恢复须先恢复主密钥再启动应用。密钥轮换通过 `backend.agent.model-settings.master-keys` 保留旧版本并更新 `key-version` 完成，详见 [个人模型服务设置](features/model-settings.md)。
- **E2B 沙箱状态与临时检查点**：`BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY` 同样须独立备份。已发布的正式作品源码、依赖清单与产物保存在不可变 `assets` 中，随常规联合备份完整保留；临时工作区运行与检查点记录属于独立 7 天账本，由 `SandboxRecoveryWorker` 通过持久 `expiring` 领取（30 秒后可重领）并在任务行锁复核后于事务外清理，不阻挡不可变 `assets` 备份门禁。备份停写时须同步停止应用进程。若恢复后临时检查点字节已过期或缺失，任务恢复会明确受阻，不会伪造状态或丢弃已发布正式资产，详见 [E2B 代码执行与可复用作品](features/agent-sandbox.md)。

## 生产发布形态与博客运行分工

- **生产部署职责**：后端经 `.github/workflows/deploy-backend.yml` 在服务器 Docker Compose 上独立构建与激活；生产 Web 前端经 `.github/workflows/deploy-web.yml` 部署至 Cloudflare Workers + Static Assets（`dontskb-web`），不再依赖宿主机长期运行 Web/Caddy 容器（`apps/web/Dockerfile` 与 `Caddyfile` 仅保留作独立自托管回退）。完整发布步骤、缓存、清理边界与 `ops/cf-proxy` 见 [Java 生产构建与部署](production-deployment.md)。
- **公开博客运行**：公开博客页面、预览与打包后的静态资源均由 Java 后端直接提供；在 Cloudflare Workers 主生产形态下，边缘 Worker 通过 Cloudflare Tunnel 转发 `/blog`、`/blog/*`、`/blog-preview`、`/blog-preview/*`、`/blog-assets/*` 并剥离用户凭据（自托管回退模式下由 Caddy 执行同等转发与剥离）。预览页 CSP 由 Java 生成，独立域名部署时设置 `BACKEND_BLOG_PUBLIC_ORIGIN` 与 `BACKEND_BLOG_APP_ORIGINS`。

## 故障排查要点

- **Maven 依赖缺失**：核对 `backend/pom.xml` 版本属性、`backend/.mvn/settings.xml` 与网络连通性，不随意降级组件或清空整份缓存。
- **Docker 或镜像异常**：报告具体缺项，不擅自重启 Docker Desktop。本地对象存储已固定使用 SeaweedFS `4.52`，不回退旧计划中的 MinIO。
- **Redis 与限流**：会话、限流（`RRateLimiter` OVERALL）与博客缓存共用单一 `RedissonClient`，错误响应与 `Retry-After` 约定见 [HTTP 与正文契约](contracts.md)。
- **日志脱敏**：统一通过 SLF4J/Logback 输出事件与关联 ID，禁止记录正文、密码、Bearer 凭据、签名 URL 或数据库连接串。
