# Java 生产构建与部署

[文档导航](README.md) · [运行与数据边界](operations.md)

完整产品位于 [CrxusDonts/DontsKb](https://github.com/CrxusDonts/DontsKb)，Java 工程在 backend/，博客模板与浏览器资源位于 backend/blog。Web 与后端从同一仓库、同一 SHA 独立构建镜像，部署目标为 `dontskb-prod` 上的 `/home/ubuntu/dontskb-java`，不认领旧 `/home/ubuntu/dontskb` 服务和数据。

2026-11-15 经用户明确确认，旧库业务表已清空，旧四个生产容器已删除，旧站当前停站。S3、宿主目录和 Docker 卷仍保留，详见[退役核验](verification/2026-11-15-old-production-retirement.md)。Java 与公网入口尚未重新部署。

## 业务后端环境变量

[环境示例](../deploy/backend.env.example)只列常规部署值：数据库三项 `BACKEND_DATABASE_URL/USER/PASSWORD`、`BACKEND_APP_ORIGIN`、启用附件所需的 S3 端点/region/bucket/access-key/secret-key，以及保存业务模型 Key 所需的 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`。Redis 的地址和端口由 Compose 注入。同域博客沿用 APP_ORIGIN；浏览器上传地址与后端 S3 端点相同时也无需重复配置。

模型地址、模型名称和 API Key 在系统设置中管理，不作为常规部署变量填写。部署默认模型分支及相关环境映射已删除。Tavily/E2B 同样在「连接与授权」配置，不再提供部署Key或模板变量。凭据主密钥是加密业务 Key 的独立32字节密钥，必须跨部署保存。由先前名称升级时，只将变量名改为 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`，保持原值；旧名称不再读取，无需重加密数据库。

Tavily 与 E2B 的启用、Key 与模板来自账号服务设置；MCP 的独立主密钥和端点/工具白名单使用结构化配置，见[运行说明](agent-runtime.md#mcp部署配置与密钥)。这些扩展未配置不应被描述成已可用。

## 触发与凭据

- main 推送构建。首次切换完成后，将本仓库变量 `AUTO_DEPLOY` 改为 `true`，后续 main 推送自动部署。
- 当前 `AUTO_DEPLOY=false`，只构建制品；手动 workflow_dispatch 的 `deploy=true` 可显式部署 main，默认 false。
- 两条工作流共用本仓库的 `production` 环境，秘密为 `PRODUCTION_SSH_KEY`、`PRODUCTION_KNOWN_HOSTS`；仓库变量为 `PRODUCTION_HOST`、`PRODUCTION_PORT`、`PRODUCTION_USER`、`PRODUCTION_ROOT`。
- 当前部署账号为 `root`，用于 Docker 操作、部署目录初始化及 UID10001 授权；激活脚本按这个账号配置运行。
- SSH 使用独立部署密钥并严格核验宿主密钥；私钥不写仓库、构建上下文或报告。业务数据库/S3/模型配置留在宿主 `shared/backend.env`，不放构建产物。

## 构建与缓存

根 [deploy-backend.yml](../../.github/workflows/deploy-backend.yml) 只检出本仓确定 SHA，以 Node 22.23.1 和固定 pnpm 构建 `backend/blog/frontend/` 浏览器资源，再由 backend/ 的 Java 25/Maven Wrapper 将同版本资源与模板打包到 JAR，并核验 `.vite/manifest.json`。根 [deploy-web.yml](../../.github/workflows/deploy-web.yml) 独立构建同 SHA 的 Web 镜像。文章发布不会触发软件构建。

本地等价命令（从产品根开始，选择全新的输出目录）：

```sh
BLOG_ASSETS="$(mktemp -d)"
corepack pnpm install --frozen-lockfile
BLOG_BUILD_OUTPUT="$BLOG_ASSETS" corepack pnpm --filter @dontskb/blog build
cd backend
test -s "$BLOG_ASSETS/.vite/manifest.json"
./mvnw -B -ntp -pl backend-app -am -Dmaven.test.skip=true -Dspotless.skip=true -Dcheckstyle.skip=true -Dblog.assets.directory="$BLOG_ASSETS" package
jar tf backend-app/target/donts-backend.jar | grep -F 'BOOT-INF/classes/static/blog-assets/.vite/manifest.json'
```

工作流只读取当前仓库，不需要跨仓库 checkout、BLOG_CLIENT_REPOSITORY、BLOG_CLIENT_REF 或跨仓库读取 secret；资源缺失必须阻断打包。

部署流水线不运行测试、测试编译、格式检查或集成验收，也不依赖 Verify 作业。原 Verify 保留 PR/手动触发。编译与打包失败仍阻断部署。

本地和 GitHub runner 统一使用仓库 `.mvn/settings.xml`：依赖及 Maven 插件均优先请求腾讯云 `https://mirrors.cloud.tencent.com/nexus/repository/maven-public/`，中央仓库 `https://repo.maven.apache.org/maven2` 作为后续仓库；不使用 `mirrorOf=*` 强制屏蔽回源，也不在 CI 覆盖本地配置。setup-java 缓存 Maven 依赖，以 POM、`.mvn/settings.xml` 和 Wrapper 配置为键；Wrapper 分发包另有缓存。Docker 使用 BuildKit `type=gha` 分层缓存，后端和 Web 分开 scope。缓存只影响下载和构建成本，不代替本次打包与健康校验。官方说明：[Java Maven 缓存](https://github.com/actions/setup-java#caching-packages-dependencies)、[Docker GitHub Actions 缓存](https://docs.docker.com/build/cache/backends/gha/)。

后端镜像固定使用 `eclipse-temurin:25-jre-noble`，博客页面和打包资源由 Java 提供。客户端单独构建 Web 镜像。

## 制品与激活

Actions 上传镜像归档、Compose、激活脚本和 SHA256SUMS。制品保留一天用于构建/部署作业交接。宿主不拉 Maven/npm、不保存 GitHub token、不从源码构建镜像。

激活脚本只接受完整 SHA 和显式 Java 部署根，校验制品及镜像 revision label，通过宿主 `.deploy.lock` 串行执行。后端部署 Java/Redis，客户端连接独立 `dontskb-java` 网络。健康由 Compose `--wait` 和容器真实 readiness 校验；成功后记录 `backend.deployed-sha` / `web.deployed-sha`，它们表示最后成功版本，失败不能当作当前服务健康证明。

旧博客构建材料和静态目录不会由本次部署清理，数据清理须按归属授权。

## 清理与失败

用户选择不保留本机历史版本，不做自动回退。部署前删除有本流水线 `.managed-release` 标识的旧制品和不再使用的旧组件镜像；成功后删除剩余历史目录及本次已经消费的传输归档。正在运行的当前镜像在替换完成前保留，成功后只留下当前运行所需内容。清理只针对本组件 SHA 镜像和受管目录；dangling 镜像清理使用本组件 label，禁止 system prune、卷清理或涉及数据库/附件的路径。

新版本健康失败时停止失败组件、使 Actions 失败，不写成功 SHA；不会恢复上一镜像或回滚 Flyway。排障后重新构建/部署所需提交即可。数据库备份和恢复仍按运维专题独立操作。

## 首次切换

本轮已授权首次切换、V1 初始化与 20 篇文章导入；以下是执行步骤，完成状态须由实际 Actions 与公网核验记录证明：

1. 使用全新 Java 空库，由当前 JAR 执行单个 [V1 初始 schema](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)，再创建新 owner；停写并核对真实 owner ID 后，按已准备的 `articles.sql` 映射导入文章。旧 Node 库或已应用旧 V1–V67 链的 Java 库都不能直接用于此 V1；不自动 repair、baselineOnMigrate、改写 Flyway history 或清库适配。后续 schema 变更从 V2 起增量追加。
2. 在新根目录创建 `shared/backend.env`（600），按 [示例](../deploy/backend.env.example) 配置 JDBC、S3、origin 与基础设施主密钥；模型、Tavily/E2B Key 在账号设置中管理。复用原私有桶时保留 `articles.sql` 的完整对象键、附件 ID 与正文资源引用映射，关联新 owner，不给 SDK 再追加旧前缀，不改原始字节或桶策略；核对长度/摘要及实际私有下载后再切换，详见[文章迁入边界](operations.md#新-v1-基线与文章迁入)。
3. 推送已审核源码后，在 main 手动部署后端、再部署前端。后端绑定宿主 `127.0.0.1:18080`；Web 默认绑定 `127.0.0.1:80`，可通过 `WEB_HTTP_PORT=18081` 覆盖。
4. 验证登录、文章、附件、博客发布与 Agent，复用现有远程配置 Cloudflare Tunnel 对宿主 `127.0.0.1:80` 的回源，无需宿主 nginx/Caddy；核对公网 readiness 和部署 SHA。公开博客入口为 `https://kb.ddonts.com/blog/{siteKey}`，站点配置需实际核验，不假定恢复旧博客站点数据。
5. 两个组件首次切换验证通过后再启用 `AUTO_DEPLOY=true`。旧库、旧容器、卷和备份的退役需独立确认。

本地脚本测试用替身 Docker 验证激活控制流；实际 Docker 构建、Compose 配置与镜像工具链检查单独记录。没有 GitHub Actions 运行和公网实际切换证据时，不宣称线上部署完成。
