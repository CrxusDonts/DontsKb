# Java 生产构建与部署

[文档导航](README.md) · [运行与数据边界](operations.md)

完整产品位于 [CrxusDonts/DontsKb](https://github.com/CrxusDonts/DontsKb)，Java 工程在 backend/，博客模板与浏览器资源位于 backend/blog。后端部署目标为 `dontskb-prod` 上的 `/home/ubuntu/dontskb-java`，不认领旧 `/home/ubuntu/dontskb` 服务和数据；前端生产托管使用 Cloudflare Workers + Static Assets（`dontskb-web`，路由 `kb.ddonts.com/*`），出站 HTTPS 代理使用独立 Cloudflare Worker（`dontskb-proxy`，位于 [ops/cf-proxy](../../ops/cf-proxy/wrangler.jsonc)，自定义域名 `proxy.ddonts.com`），同时保留 [apps/web/Dockerfile](../../apps/web/Dockerfile) 与 [Caddyfile](../../apps/web/Caddyfile) 供独立自托管部署。

2026-11-15 经用户明确确认，旧库业务表已清空，旧四个生产容器已删除，旧站当时停站，现由 Java/Web 新链路恢复。S3、宿主目录和 Docker 卷仍保留，详见[退役核验](verification/2026-11-15-old-production-retirement.md)。Java 与 Web 已在 2026-11-15 完成首次切换；V1、20 篇文章及原 S3 读回核验见[切换记录](verification/2026-11-15-java-production-cutover.md)。

## 业务后端环境变量

[环境示例](../deploy/backend.env.example)只列常规部署值：数据库三项 `BACKEND_DATABASE_URL/USER/PASSWORD`、`BACKEND_APP_ORIGIN`、启用附件所需的 S3 端点/region/bucket/access-key/secret-key，以及保存业务模型 Key 所需的 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`。Redis 的地址和端口由 Compose 注入。同域博客沿用 APP_ORIGIN；浏览器上传地址与后端 S3 端点相同时也无需重复配置。

模型地址、模型名称和 API Key 在系统设置中管理，不作为常规部署变量填写。部署默认模型分支及相关环境映射已删除。Tavily/E2B 同样在「连接与授权」配置，不再提供部署Key或模板变量。凭据主密钥是加密业务 Key 的独立32字节密钥，必须跨部署保存。由先前名称升级时，只将变量名改为 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`，保持原值；旧名称不再读取，无需重加密数据库。

Tavily 与 E2B 的启用、Key 与模板来自账号服务设置；MCP 的独立主密钥和端点/工具白名单使用结构化配置，见[运行说明](agent-runtime.md#mcp部署配置与密钥)。这些扩展未配置不应被描述成已可用。

## 触发与凭据

根 [deploy-backend.yml](../../.github/workflows/deploy-backend.yml) 通过 SSH/scp 将 `release.py` 交给服务器并触发指定完整 SHA 的后端部署，不在 runner 编译，不传镜像归档；根 [deploy-web.yml](../../.github/workflows/deploy-web.yml) 在 Actions `ubuntu-latest` 上先执行 Worker 单测与部署契约检查，再编译 `@dontskb/web` 并使用固定版本 `wrangler` 将静态资产与边缘代理 Worker（[wrangler.jsonc](../../apps/web/wrangler.jsonc)、[worker/index.ts](../../apps/web/worker/index.ts)、[_headers](../../apps/web/public/_headers)）部署到 Cloudflare Workers。出站代理 `dontskb-proxy` 单独从 [ops/cf-proxy](../../ops/cf-proxy/wrangler.jsonc) 部署与轮换密钥。验证工作流独立运行，部署不以缓存或历史测试结果冒充本次验收。

在 GitHub Actions 的 `production` 环境 Secrets 中配置后端所需的 `PRODUCTION_SSH_KEY`、`PRODUCTION_KNOWN_HOSTS`、`PRODUCTION_HOST`、`PRODUCTION_PORT`、`PRODUCTION_USER`、`PRODUCTION_ROOT`，以及前端 Cloudflare 部署所需的 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`。`dontskb-proxy` 的鉴权密钥 `PROXY_AUTH_TOKEN` 通过 `wrangler secret put PROXY_AUTH_TOKEN` 单独写入 Cloudflare Worker Secret。从 Variables 迁移时，先配置 Secrets，再发布工作流，最后清理同名 Variables。SSH 严格核验宿主密钥，私钥与 Cloudflare 凭据不进入 Git、构建上下文或报告。

服务器使用独立的 GitHub 只读 deploy key 拉取本仓，不使用跨仓库 token。业务配置留在宿主 `shared/backend.env`，权限为 600，只包含数据库、S3、origin 与基础设施主密钥；模型、Tavily/E2B 在账号页面管理。

## 服务器构建与缓存

服务器在 `/home/ubuntu/dontskb-java/source` 拉取并检出指定完整 SHA。发布入口拒绝脏 checkout，不覆盖本地修改。产品主线保留两仓完整历史；博客模板与 `backend/blog/frontend/` 浏览器资源来自同一提交。

Docker 多阶段构建提供 Node/pnpm 博客与 Web 构建、JDK25/Maven 编译及 Java25 JRE 运行阶段。宿主只需 Git、Python、Docker/Compose 与 SSH，不安装 Node、pnpm 或 JDK。后端最终镜像只运行 Java，并包含模板、博客资源及 `.vite/manifest.json`；文章发布不触发软件构建。

BuildKit 在服务器持久复用 Maven 依赖、Maven Wrapper 和 pnpm 下载缓存。缓存只减少下载与编译成本，不能代替源码 SHA、资源完整性、镜像 label 和实际健康校验。Maven 仓库配置来自 `backend/.mvn/settings.xml`，不修改宿主全局配置。

## 激活、清理与失败

后端独立构建镜像，使用完整 SHA 标记 revision label，并通过同一宿主锁发布；Compose 确认组件 healthy 后才写入 `backend.deployed-sha`（若独立运行自托管回退 Web 容器，还会写入 `web.deployed-sha`）；marker 表示最后一次成功发布，不能独立证明当前健康。生产前端由 Cloudflare Workers Static Assets（`dontskb-web`）直接承载，不再要求宿主机长期运行 Web 容器，仅通过现有 Cloudflare Tunnel 将 `/api`、`/api/*`、`/health`、`/health/*`、`/blog*` 及 `/robots.txt` 流式透传回后端（公开博客入口自动剥离用户凭据、归一化内部 `3xx Location` 并转换 Tunnel 断连网关页）。

不传输 `image.tar.gz`，不保留历史版本，不自动回退。替换成功后只清理本组件不再使用的受管版本与镜像；失败使部署失败，不写成功 marker，不回滚 Flyway。不得清理 volumes、S3、数据库、附件或其他用户数据，也不得使用 system prune。正在运行的镜像在替换成功前保留。

## 出站代理 Worker（ops/cf-proxy）

[ops/cf-proxy](../../ops/cf-proxy/src/index.ts) 提供与 `dontskb-web` 隔离的出站 HTTPS 代理 Worker（配置位于 [ops/cf-proxy/wrangler.jsonc](../../ops/cf-proxy/wrangler.jsonc)）：

1. **配置与密钥**：Worker 名称为 `dontskb-proxy`，`workers_dev: false`，绑定自定义域名 `proxy.ddonts.com`（`custom_domain: true`）并启用全量结构化日志。上线或轮换密钥前，获得授权后在 `ops/cf-proxy` 目录执行 `wrangler secret put PROXY_AUTH_TOKEN` 设置共享 Bearer 密钥，未设置或为空时 `/fetch` 拒绝服务并返回 `503` JSON。
2. **发布与验证**：先运行 `node --test tests/tooling/cf-proxy.test.mjs` 验证鉴权、SSRF 与 32 MiB 限流；获得生产交付授权后在 `ops/cf-proxy` 执行 `npx --yes wrangler@4.166.0 deploy`，并通过 `GET https://proxy.ddonts.com/health` 核验 `200 {"status":"UP"}`。
3. **安全与传输边界**：仅允许 `GET`/`HEAD`；`/fetch?url=<https-url>` 校验 `Authorization: Bearer <PROXY_AUTH_TOKEN>`（SHA-256 + `crypto.subtle.timingSafeEqual`）；严格限制 `https:`、拒绝凭据与内网/回环/保留/IPv6 过渡地址及 `ddonts.com` / `*.ddonts.com`；手动追踪最多 3 跳已验证 `https:` 重定向；剥离 `Authorization`/`Cookie`/`CF-*` 等敏感请求头并固定 `User-Agent: DontsKb-Outbound-Proxy/1.0`；强制 `32 MiB`（`33554432` 字节）响应上限与 `Cache-Control: no-store`。

## 当前执行状态

首次服务器发布源码 `6f8a013c` 的后端和 Web Actions 均成功，公网 readiness、登录、20 篇正文和 6 个私有附件读回通过；后续前端已迁移至 Cloudflare Workers + Static Assets（`dontskb-web`，路由 `kb.ddonts.com/*`），并补充独立出站代理 Worker（`dontskb-proxy`，域名 `proxy.ddonts.com`），当前单仓 `AUTO_DEPLOY=true`。宿主长期运行 Java API 与 Redis 容器（由 `backend.deployed-sha` 与镜像 revision 确认），边缘入口由 Cloudflare Workers 与相应 Actions 部署共同确认。

V1 和新 owner 已通过同源已验 JAR 的一次性无 HTTP CLI 初始化，20 篇文章已导入并逐字段核对。旧触发器函数造成的首次拒绝已定点处理，无 baseline/repair/新数据删除；过程与限制见[切换记录](verification/2026-11-15-java-production-cutover.md)。

## 首次切换

本轮已授权首次切换、V1 初始化与 20 篇文章导入；以下是执行步骤，完成状态须由实际 Actions 与公网核验记录证明：

1. 确认目标满足空 schema 前提后，由上述已核对 JAR 的一次性 CLI 执行单个 [V1 初始 schema](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)，再创建新 owner；停写并核对真实 owner ID 后，按已准备的 `articles.sql` 映射导入文章。旧 Node 库或已应用旧 V1–V67 链的 Java 库都不能直接用于此 V1；不自动 repair、baselineOnMigrate、改写 Flyway history 或清库适配。后续 schema 变更从 V2 起增量追加。
2. 在新根目录创建 `shared/backend.env`（600），按 [示例](../deploy/backend.env.example) 配置 JDBC、S3、origin 与基础设施主密钥；模型、Tavily/E2B Key 在账号设置中管理。复用原私有桶时保留 `articles.sql` 的完整对象键、附件 ID 与正文资源引用映射，关联新 owner，不给 SDK 再追加旧前缀，不改原始字节或桶策略；核对长度/摘要及实际私有下载后再切换，详见[文章迁入边界](operations.md#新-v1-基线与文章迁入)。
3. 推送已审核源码后，在 main 触发或自动执行后端部署与 Cloudflare 前端部署。后端绑定宿主 `127.0.0.1:18080`；若自托管运行 Origin Web 容器，默认绑定 `127.0.0.1:80`，可通过 `WEB_HTTP_PORT=18081` 覆盖。
4. 验证登录、文章、附件、博客发布与 Agent：Cloudflare Workers 边缘拦截 `kb.ddonts.com/*` 提供 SPA 与静态资源服务，并通过现有 Cloudflare Tunnel 将 `/api`、`/api/*`、`/health`、`/health/*`、`/blog*` 及 `/robots.txt` 回源至后端；核对公网 readiness、边缘缓存/CSP 响应头（含 `/html-runtime-host.html` 直出不叠外层 CSP）与部署 SHA。公开博客入口为 `https://kb.ddonts.com/blog/{siteKey}`，站点配置需实际核验，不假定恢复旧博客站点数据。
5. 两个组件首次切换验证通过后再启用 `AUTO_DEPLOY=true`。旧库、旧容器、卷和备份的退役需独立确认。

本地脚本测试与实际服务器构建、Compose 健康和镜像工具链检查分别记录。没有 GitHub Actions 运行和公网实际切换证据时，不宣称线上部署完成。

## 首次切换已验收

2026-11-15 首次切换时已正常应用 V1、创建新 owner、导入 20 篇文章并复用 6 个原 S3 对象，首次源码 `6f8a013c` 的两个部署工作流及公网 readiness 均通过。现行生产架构由宿主机 Java/Redis 容器与 Cloudflare Workers（`dontskb-web`、`dontskb-proxy`）共同承载，单仓 AUTO_DEPLOY 已开启，以宿主 `backend.deployed-sha`、镜像 revision 与对应 Actions / Cloudflare 部署记录为后续版本证据。模型与工具服务业务 Key 仍需本人在设置页配置，不从本地环境自动搬入。完整命令与边界见[切换记录](verification/2026-11-15-java-production-cutover.md)。
