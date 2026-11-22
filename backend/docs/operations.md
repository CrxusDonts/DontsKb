# 本地操作与交付边界

[文档导航](README.md)

## 本地开发

```bash
python3 scripts/dev.py up
./mvnw verify
python3 scripts/dev.py init-user owner
python3 scripts/dev.py run
```

`up` 创建当前仓库专用 PostgreSQL、Redis 和 SeaweedFS S3 服务，只绑定宿主回环 15432 / 16379 / 19000。数据库与 Redis 配置保存在忽略的
`.local/development.env`；新增 S3 随机凭据单独保存在 `.local/assets.env`，两文件权限均为
600。已有配置原样保留，升级已有开发栈时补齐对象存储和私有桶，不重置数据库或重生成原凭据。

`init-user` 交互读取密码，只传入初始化子进程环境；已有账号不会覆盖。不要输出凭据文件、完整环境或带凭据的进程参数。`run`
使用本次配置启动已打包 JAR；两个 Java 入口均清除继承的 Spring/JVM 配置覆盖，固定读取 JAR
内配置，完整前提见[开发指南](development.md)。

停止应用后执行 `python3 scripts/dev.py down`，只停止配置所标识的本项目容器，保留全部卷和配置。不删除对象、卷或重建已有数据库来验证日常改动；不要停止归属不明的服务。

## 真实产物验收

```bash
./mvnw clean verify -Pintegration
```

本入口使用 Testcontainers 专用 PostgreSQL/Redis/SeaweedFS、独立 JVM 和正式
Dockerfile，验收认证、文档保存、并发与回滚、进程重启、回收站、标签、私有附件与文档附件列表。共享隔离设施在 BackendTestSupport；基础
HTTP 与生命周期场景分开组织，具体场景与报告见[测试说明](testing.md)。只清理测试自己的资源；缺少 Docker、镜像或应用未就绪均失败，不跳过。

应用产物是 `backend-app/target/donts-backend.jar`。单独使用 `python3 scripts/smoke_jar.py` 时，必须显式提供专用数据库/Redis，以及启用附件时的
S3 配置；脚本不会创建中间件，启动仍会运行正式迁移，不能指向日常或生产数据库。健康冒烟不代替完整业务验收。

## 本地镜像与健康

```bash
docker build -t donts-backend:local .
```

镜像消费本次已验证的 JAR，以 UID 10001 运行，容器内监听 `0.0.0.0:8080`。注入数据库/Redis 配置，启用附件时再注入 S3
endpoint、bucket、region 和独立静态凭据。地址必须从容器可达；容器的 `127.0.0.1` 不指向宿主机。HTTP 只映射到宿主回环；自动化启动示例以
ContainerStartupIT 为准。

`/health/ready` 检查数据库和 Redisson 连接；`/health/liveness` 检查进程活性，不检查 S3 可达、桶策略或对象完整性。健康响应不套业务
ApiResponse，UP 不能代替私有上传/下载验收。附件默认关闭；启用但 S3 不可用时可能出现 readiness UP、附件请求 503，两者并不矛盾。

## 对象存储与数据边界

本地固定 `chrislusf/seaweedfs:4.52`，开发入口初始化私有桶。手动配置的桶必须由运维预建，应用不会创建桶、改策略或使用默认凭据链。客户端只访问认证后的
API，不获得桶、对象键、签名 URL 或存储凭据。

上传先写新随机对象，再发布数据库元数据；条件新建不覆盖旧对象。数据库失败只尝试补偿本次确认新建且未发布的键，提交/PUT
结果不明可能留下孤立对象。本轮没有扫描、自动 GC、附件永久删除或生产数据清理命令，不能据失败响应擅自删桶、附件或历史。文档解绑只移除关系，软删除保留关系与字节。

当前新库按下节的 V1 初始化；此后只追加增量迁移，保留已有内容，不改写已应用文件。数据库与完整对象字节必须联合备份；连接凭据另行安全管理，不写入数据归档。下面的停写工具和隔离演练提供基本恢复入口，不代表已经部署生产备份或制定保留期。

## 新 V1 基线与文章迁入

2026-11-22 经用户明确授权，在 2026-11-15 V1–V67 归并基础上清理 10 张零调用历史表与废弃列/约束，并将 Flyway V1–V13 一次性归并为 [V1 初始 schema](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)，只支持全新空库；后续变更从 V2 起增量追加。已应用旧迁移链的库不能直接启动此版本。应用和部署流程不自动 repair、启用 baselineOnMigrate、改写 Flyway history 或清库；已有开发库、生产库和其备份均保留原样。旧链备份如需恢复，应先使用与其迁移历史相匹配的原版本，不能直接用当前 V1 接管。

文章迁入采用已准备的 `articles.sql`，不将旧 Node 库或旧 Java 迁移历史作为新库 schema。实施时先明确新的专用 Java 空库，使用当前 JAR 执行 V1 并创建新 owner，再停写核实目标 owner 的真实 ID，将转换 SQL 的 owner 映射绑定到该账号后导入。导入是独立的数据操作，不属于 Flyway，也不复制旧账号、会话或 Agent 凭据。初始化、20 篇文章导入和部署已获本轮授权；仍须核对空目标、真实 owner、制品 SHA 与公网行为，实际结果另行记录。

复用原私有桶时，保留 `articles.sql` 中已转换的完整对象键及附件 ID/文档资源引用映射，由新 owner 持有相应元数据；不要按新 owner 重新拼接旧前缀，也不给 SDK 再追加旧目录。桶继续私有，不覆盖、移动或删除原始对象。开放入口前须核对文章数、当前正文与历史、附件归属、对象长度/摘要和实际认证下载；缺少对象或归属不一致时停止导入后的切换，不通过公开桶或放宽 owner 校验绕过。生产首次切换另见[部署说明](production-deployment.md#首次切换)。

## S3直传端点与CORS

正常附件以JSON准备短时上传票据，浏览器直接PUT到私有S3，再由后端有界读取核验并确认。`BACKEND_ASSET_ENDPOINT`供后端SDK访问；`BACKEND_ASSET_UPLOAD_ENDPOINT`可单独设置浏览器可达的HTTPS origin（本机允许localhost或字面回环HTTP），默认前者。容器内地址、bucket业务路径或带凭据/query的URL不能作为浏览器端点；签名生成后不能通过前端替换host或路径。

桶保持私有，访问仍由短时签名和后端owner控制。为实际Web origin配置CORS，允许PUT及Content-Type/If-None-Match；Host和Content-Length由浏览器自动生成，无需手工设置，客户端也不依赖ETag。可参考[示例JSON](../config/s3-upload-cors.example.json)，替换示例origin并按服务商官方工具配置；示例不包含任何真实凭据，本轮不会自动应用到远端桶。CORS是浏览器访问策略，不代替S3签名或对象归属。

本地SeaweedFS的mini参数 `-s3.allowedOrigins` 限定开发Web/壳origin；`compose.dev.yaml`包含默认本机5173配置，自定义端口同步调整。测试脚本使用本次随机Web origin，不使用通配符，且只启动/回收本次专用容器。应用启动不会自行改写远端桶CORS或公开访问策略，不重写已有开发配置与凭据。

上传URL是临时能力，必须不缓存、不记录或写入checkpoint；SigV4按协议包含访问标识和派生签名，S3 secret-key始终只在后端。应用Bearer/Cookie不能发送到存储服务。已确认附件原始字节不可覆盖，私有读取仍经后端授权。后台只认领过期超过1小时的未完成票据做有界清理；备份前停止应用，也就停止了这项写入/清理。完成态不参与此清理。

配置前对照[官方CORS说明](https://docs.aws.amazon.com/AmazonS3/latest/userguide/ManageCorsUsing.html)与[条件写入](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)；实际客户端/存储兼容性通过本次真实浏览器与S3验收确认。

## 停写式联合备份与空目标恢复

入口是 `scripts/ops/maintenance.py`，使用正式 JAR 内的 `com.donts.backend.maintenance.MaintenanceMain`
。PropertiesLauncher直接启动纯工具Main，不创建Spring上下文、不初始化账号、不执行Flyway，也不加载默认连接或AWS凭据链。PostgreSQL归档使用成熟的
`pg_dump --format=custom` 与 `pg_restore --single-transaction --exit-on-error`
。官方行为见[pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html)
和[pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html)。

先停止全部后端写进程和任何外部对象清理，保留PostgreSQL与S3服务运行。开发前台应用可用Ctrl+C停止；此时不能先执行会停止中间件的
`dev.py down`。`--writers-stopped`只是操作者明确的停写声明，不会替你停服务。工具额外检查当前数据库没有其他client连接，但连接快照不能证明整个备份窗口无人写入，不能当作在线一致性锁。

工具只使用当前子进程显式注入的八个环境变量，不自动读取 `.env` 或开发配置：

- 数据库：`BACKEND_DATABASE_URL`（`jdbc:postgresql://host:port/database`）、`BACKEND_DATABASE_USER`、
  `BACKEND_DATABASE_PASSWORD`。
- 对象存储：`BACKEND_ASSET_ENDPOINT`、`BACKEND_ASSET_REGION`、`BACKEND_ASSET_BUCKET`、`BACKEND_ASSET_ACCESS_KEY`、
  `BACKEND_ASSET_SECRET_KEY`。

URL不能夹带用户名、密码或任意连接参数；允许显式sslmode。凭据只经环境传给子进程，不放进命令、归档或日志；继承的Spring/JVM覆盖、PGSERVICE等不会进入工具。归档与dump文件权限600、目录700，内容包含全部账号数据和原始私有字节，应保存在所属用户控制的目录。需要Java25、Python3.10+，以及匹配源PostgreSQL版本的官方客户端；
`--pg-bin-dir`可指定客户端目录，缺少工具直接失败。

完成打包、停写和显式环境注入后，从仓库根运行：

```bash
python3 scripts/ops/maintenance.py backup \
  --jar backend-app/target/donts-backend.jar \
  --directory /private/backups/donts-backend-2026-11-07 \
  --pg-bin-dir /path/to/postgresql/bin \
  --writers-stopped
```

备份目录必须不存在，父目录由操作者预先建立。过程先核对新后端表与停写连接状态，生成整个数据库自定义归档，再通过AWS
SDK分页列举指定完整桶、流式保存所有对象。未发布或孤立对象也包含在内，不按当前页面筛选，因而保留不可变历史所需资源。所有assets元数据中的对象必须存在且长度/SHA256一致，否则不发布完成清单。原始对象键只写入私有manifest，本地采用编号文件，避免把对象键当作磁盘路径。

成功归档包含 `database.dump`、`objects/00000000.bin` 等原始字节、`manifest.json` 和最后写入的 `manifest.sha256`
。清单记录dump及每个对象的长度、SHA256和媒体类型。恢复要求完整清单和全部字节校验通过；只有退出码0表示本次备份成功。失败目录保留现场，没有完成标记不能恢复，工具不清理已有备份。SHA用于损坏校验而非来源认证，只恢复可信归档；当前manifest读取上限64MiB，单个维护阶段最多一小时，不是无界归档服务。

恢复前停写，并将上述环境改为已预建的**全新空数据库与全新私有桶**
。不先启动正常应用，否则Flyway会使目标库不再为空。数据库角色与桶由所属运维预建，工具不创建或删除它们。然后运行：

```bash
python3 scripts/ops/maintenance.py restore \
  --jar backend-app/target/donts-backend.jar \
  --directory /private/backups/donts-backend-2026-11-07 \
  --pg-bin-dir /path/to/postgresql/bin \
  --writers-stopped
```

恢复先离线核验清单和全部文件，拒绝路径逃逸/外部符号链接。之后确认目标数据库无用户表、类型、函数、额外schema或large
object，同时没有其他客户端，目标桶没有对象；任意不符都在恢复写入前失败。PG恢复单事务，不使用clean/create，不覆盖既有库。S3按原键If-None-Match条件新建，再读回核对长度和SHA256，不删除旧对象或盲目重试结果不明的PUT。整个桶的当前对象被保存；工具不备份S3版本历史、桶策略或服务端配置。

数据库与S3之间没有跨服务原子事务。任何阶段失败都不能启动目标应用；保留失败目标用于核查，另准备全新空目标再恢复，不通过此工具清库、清桶或覆盖续传。来源数据和归档不会因恢复失败被删除。

全部恢复返回0后，才用同版本或兼容升级的正常JAR启动，让正式Flyway先校验/迁移再开放HTTP。复核账号登录、正文、不可变历史、附件绑定及私有字节。Redis会话与限流不在归档内，恢复到新Redis后全部客户端重新登录，不还原旧Bearer。

独立真实验收为 `MaintenanceIT`
：只使用本次Testcontainers的源PG/SeaweedFS及新目标PG/Redis和独立桶；在真实JAR中生成正文、历史图片与附件，停止JAR后调用同一个Python入口，使用专用PG容器内的官方dump/restore工具演练，再启动恢复JAR验证业务。还验证源额外连接、非空目标和归档损坏被拒绝。执行由本次集成构建统一安排：

```bash
./mvnw verify -Pintegration -Dit.test=MaintenanceIT -Dsurefire.failIfNoSpecifiedTests=false -Dfailsafe.failIfNoSpecifiedTests=false
python3 -m unittest discover -s scripts/tests
```

这些是本地隔离验收入口，结果以本次运行报告为准；不连接开发Compose、旧库或生产，不代表生产备份已部署。

## 资源与故障诊断

- Maven 缺依赖时先确认准确版本、仓库配置和网络；腾讯云缺产物时由 Central 补充，不随意降级组件或清空整个缓存。
- Docker 或镜像不可用时报告具体缺项，不重启 Docker Desktop。最初候选 MinIO 镜像在本次环境拉取失败，当前已选择
  SeaweedFS，旧计划不代表仍使用 MinIO。
- Redis 会话、共享限流和 readiness 共用 Redisson；限流为 RRateLimiter OVERALL，不按旧 Lua 固定窗口推断配额。账号、直接来源地址和
  Retry-After 语义见[公开契约](contracts.md)。
- 日志统一 SLF4J/Logback，不输出正文、密码、令牌、存储键/凭据或数据库连接。排查优先检查退出码、异常类别、HTTP
  状态和本次测试日志，不打印完整进程命令或环境。
- 对象存储故障先核对配置是否启用、容器可达地址、桶存在性与鉴权，再用本次拥有的测试对象核验字节；不能用公开健康页面推断私有读写已通过。

## 生产构建与交付

Actions 只通过 SSH/scp 触发服务器检出完整 SHA，在 Docker 内独立构建 Web 与 Java 镜像，见[生产部署](production-deployment.md)。服务器使用专用只读 deploy key、拒绝脏 checkout，共用发布锁，并在 Compose healthy 后写 marker。部署作业不运行测试；完整历史 main 已保留，首次服务器构建 `6f8a013c` 的双组件发布及公网/文章/附件验收通过，AUTO_DEPLOY 已开启，见[核验](verification/2026-11-15-java-production-cutover.md)。备份调度和数据清理不随应用部署自动执行；本机不保留历史版本，也不自动回退或回滚数据库。提交、推送与实际生产切换仍分别按当前授权执行。

## 个人模型凭据主密钥

模型设置中的个人Key使用`BACKEND_AGENT_CREDENTIAL_MASTER_KEY`（默认v1，Base64编码32随机字节）独立加密，密文及版本在PostgreSQL，主密钥由部署安全配置提供。备份除数据库和附件外，必须独立安全保存所有主密钥版本和对应关系；不要把密钥提交Git、写入镜像或日志。恢复空目标时先恢复对应主密钥，再迁移/启动。缺失密钥不能恢复旧Key或在途模型任务，重新填写Key只产生新版本。轮换通过`backend.agent.model-settings.master-keys`保留旧版本并调整`key-version`；详见[模型设置](features/model-settings.md)。

## Agent 临时沙箱与作品备份

通用 E2B 的状态密钥与固定渲染模板分别配置，见[代码沙箱](features/agent-sandbox.md#本地配置与模板)。备份停写时同时停止 Java 应用与 SandboxRecoveryWorker；先确认本次运行和回收状态，再按现有联合备份操作。正式作品的 source/environment/resources/outputs 与输入存证进入不可变 assets，正常备份覆盖其 PG 记录与 S3 字节。runs/snapshots 是独立七天临时账本，过期只删除该功能明确拥有的临时字节并保留审计，不能给整个 agent 前缀设置生命周期。主密钥属于部署秘密，独立安全备份，不进入作品或普通数据库报告。恢复后若临时工作区不可用，明确失败并从已发布固定版本开始新任务，不能把临时恢复失败当作正式源码丢失。

临时对象不会阻挡不可变 assets 的备份完整性门禁。恢复后检查点引用仍可能存在，但已过期或丢失的临时字节必须明确阻塞恢复；不能因此伪造 stored、重新装载旧 reuse 或把临时对象提升为长期资产。检查点清理使用持久 expiring 领取（30 秒后可重领），在任务行锁下重验运行态和活跃引用，S3 删除在事务外；一般 asset sweep 只清理 RUNS。每行失败延后重试，正常历史不进入 pending 扫描。见[评审修复报告](verification/2026-11-14-agent-sandbox-review.md)。


## 博客页面运行

Java 提供公开博客页面、预览和构建时打包的资源；Caddy 转发这些路径并剔除应用凭据。设置 `BACKEND_BLOG_PUBLIC_ORIGIN` 和可信的 `BACKEND_BLOG_APP_ORIGINS`；预览的 CSP 由 Java 生成。发布、更新与撤回不运行外部构建器。原有静态目录和诊断文件不会自动删除，清理需按归属另行授权。
