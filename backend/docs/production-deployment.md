# Java 生产构建与部署

[文档导航](README.md) · [运行与数据边界](operations.md)

完整产品位于 [CrxusDonts/DontsKb](https://github.com/CrxusDonts/DontsKb)，Java 工程在 backend/，博客模板与浏览器资源位于 backend/blog。Web 与后端从同一仓库、同一 SHA 独立构建镜像，部署目标为 `dontskb-prod` 上的 `/home/ubuntu/dontskb-java`，不认领旧 `/home/ubuntu/dontskb` 服务和数据。

2026-11-15 经用户明确确认，旧库业务表已清空，旧四个生产容器已删除，旧站当前停站。S3、宿主目录和 Docker 卷仍保留，详见[退役核验](verification/2026-11-15-old-production-retirement.md)。Java 与公网入口尚未重新部署。

## 业务后端环境变量

[环境示例](../deploy/backend.env.example)只列常规部署值：数据库三项 `BACKEND_DATABASE_URL/USER/PASSWORD`、`BACKEND_APP_ORIGIN`、启用附件所需的 S3 端点/region/bucket/access-key/secret-key，以及保存业务模型 Key 所需的 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`。Redis 的地址和端口由 Compose 注入。同域博客沿用 APP_ORIGIN；浏览器上传地址与后端 S3 端点相同时也无需重复配置。

模型地址、模型名称和 API Key 在系统设置中管理，不作为常规部署变量填写。部署默认模型分支及相关环境映射已删除。Tavily/E2B 同样在「连接与授权」配置，不再提供部署Key或模板变量。凭据主密钥是加密业务 Key 的独立32字节密钥，必须跨部署保存。由先前名称升级时，只将变量名改为 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`，保持原值；旧名称不再读取，无需重加密数据库。

Tavily 与 E2B 的启用、Key 与模板来自账号服务设置；MCP 的独立主密钥和端点/工具白名单使用结构化配置，见[运行说明](agent-runtime.md#mcp部署配置与密钥)。这些扩展未配置不应被描述成已可用。

## 触发与凭据

根 [deploy-backend.yml](../../.github/workflows/deploy-backend.yml) 与 [deploy-web.yml](../../.github/workflows/deploy-web.yml) 分别触发后端和 Web 发布。Actions 只通过 SSH/scp 将 `release.py` 交给服务器并触发指定完整 SHA 的部署，不在 runner 编译，不传镜像归档。验证工作流独立运行，部署不以缓存或历史测试结果冒充本次验收。

本仓库 `production` 环境使用 `PRODUCTION_SSH_KEY`、`PRODUCTION_KNOWN_HOSTS`，宿主参数由 `PRODUCTION_HOST`、`PRODUCTION_PORT`、`PRODUCTION_USER`、`PRODUCTION_ROOT` 指定。部署账号为 `root`。SSH 严格核验宿主密钥，私钥不进入 Git、构建上下文或报告。

服务器使用独立的 GitHub 只读 deploy key 拉取本仓，不使用跨仓库 token。业务配置留在宿主 `shared/backend.env`，权限为 600，只包含数据库、S3、origin 与基础设施主密钥；模型、Tavily/E2B 在账号页面管理。

## 服务器构建与缓存

服务器在 `/home/ubuntu/dontskb-java/source` 拉取并检出指定完整 SHA。发布入口拒绝脏 checkout，不覆盖本地修改。产品主线保留两仓完整历史；博客模板与 `backend/blog/frontend/` 浏览器资源来自同一提交。

Docker 多阶段构建提供 Node/pnpm 博客与 Web 构建、JDK25/Maven 编译及 Java25 JRE 运行阶段。宿主只需 Git、Python、Docker/Compose 与 SSH，不安装 Node、pnpm 或 JDK。后端最终镜像只运行 Java，并包含模板、博客资源及 `.vite/manifest.json`；文章发布不触发软件构建。

BuildKit 在服务器持久复用 Maven 依赖、Maven Wrapper 和 pnpm 下载缓存。缓存只减少下载与编译成本，不能代替源码 SHA、资源完整性、镜像 label 和实际健康校验。Maven 仓库配置来自 `backend/.mvn/settings.xml`，不修改宿主全局配置。

## 激活、清理与失败

Web 与后端独立构建镜像，使用完整 SHA 标记 revision label，并通过同一宿主锁串行发布。Compose 确认组件 healthy 后才写入 `backend.deployed-sha` 或 `web.deployed-sha`；marker 表示最后一次成功发布，不能独立证明当前健康。

不传输 `image.tar.gz`，不保留历史版本，不自动回退。替换成功后只清理本组件不再使用的受管版本与镜像；失败使部署失败，不写成功 marker，不回滚 Flyway。不得清理 volumes、S3、数据库、附件或其他用户数据，也不得使用 system prune。正在运行的镜像在替换成功前保留。

## 当前执行状态

完整历史的 monorepo main 已推送至 `3f1eea`。原 Actions 路径首轮 Web 构建成功，但后端 Maven 尚未完成，未实际部署；该旧任务将取消并改用服务器构建链路。新链路尚无成功部署与公网验收证据。

首次 V1 初始化使用与 `3f1eea` 后端干净源码和 V1 字节一致的本地已验 JAR，一次性执行 CLI，不开放 HTTP。首次失败来自旧 schema 遗留的废弃 trigger function；已通过旧 Node 迁移 0015 核实 signature，仅按已授权范围定点清理后重试，不 baseline、不 repair、不删除新数据。执行结果另行记录。

## 首次切换

本轮已授权首次切换、V1 初始化与 20 篇文章导入；以下是执行步骤，完成状态须由实际 Actions 与公网核验记录证明：

1. 确认目标满足空 schema 前提后，由上述已核对 JAR 的一次性 CLI 执行单个 [V1 初始 schema](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)，再创建新 owner；停写并核对真实 owner ID 后，按已准备的 `articles.sql` 映射导入文章。旧 Node 库或已应用旧 V1–V67 链的 Java 库都不能直接用于此 V1；不自动 repair、baselineOnMigrate、改写 Flyway history 或清库适配。后续 schema 变更从 V2 起增量追加。
2. 在新根目录创建 `shared/backend.env`（600），按 [示例](../deploy/backend.env.example) 配置 JDBC、S3、origin 与基础设施主密钥；模型、Tavily/E2B Key 在账号设置中管理。复用原私有桶时保留 `articles.sql` 的完整对象键、附件 ID 与正文资源引用映射，关联新 owner，不给 SDK 再追加旧前缀，不改原始字节或桶策略；核对长度/摘要及实际私有下载后再切换，详见[文章迁入边界](operations.md#新-v1-基线与文章迁入)。
3. 推送已审核源码后，在 main 手动部署后端、再部署前端。后端绑定宿主 `127.0.0.1:18080`；Web 默认绑定 `127.0.0.1:80`，可通过 `WEB_HTTP_PORT=18081` 覆盖。
4. 验证登录、文章、附件、博客发布与 Agent，复用现有远程配置 Cloudflare Tunnel 对宿主 `127.0.0.1:80` 的回源，无需宿主 nginx/Caddy；核对公网 readiness 和部署 SHA。公开博客入口为 `https://kb.ddonts.com/blog/{siteKey}`，站点配置需实际核验，不假定恢复旧博客站点数据。
5. 两个组件首次切换验证通过后再启用 `AUTO_DEPLOY=true`。旧库、旧容器、卷和备份的退役需独立确认。

本地脚本测试与实际服务器构建、Compose 健康和镜像工具链检查分别记录。没有 GitHub Actions 运行和公网实际切换证据时，不宣称线上部署完成。
