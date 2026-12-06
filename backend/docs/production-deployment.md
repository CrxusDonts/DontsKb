# Java 生产构建与部署

[首页](../../README.md) / [后端文档](README.md) / 构建、部署与运维

> [!NOTE]
> 本文负责生产构建与上线链路：涵盖 GitHub Actions 触发、服务器镜像缓存与激活、出站代理 Worker（`ops/cf-proxy`）及首次生产初始化。本地开发栈、V1 数据库基线、S3 直传 CORS 与备份恢复见 [本地操作与维护边界](operations.md)，全仓公网拓扑与认证周期见 [生产运维手册](../../docs/operations.md)。

## 生产拓扑与托管形态

- **Java 业务后端（`backend/`）**：部署至目标服务器 `<DEPLOYMENT_ROOT>`，通过 Docker Compose 运行 `donts-backend.jar` 与内置 Redis，监听宿主回环 `127.0.0.1:18080`；博客模板与 `backend/blog/frontend/` 资源在构建阶段打入 JAR。
- **Web 生产前端（`apps/web`）**：主生产托管在 Cloudflare Workers + Static Assets（Worker 名称 `dontskb-web`，路由配置于 [apps/web/wrangler.jsonc](../../apps/web/wrangler.jsonc)），通过 Cloudflare Tunnel 将 `/api`、`/api/*`、`/health`、`/health/*`、`/blog`、`/blog/*`、`/blog-preview`、`/blog-preview/*`、`/blog-assets/*` 与 `/robots.txt` 流式回源到 Java 后端。仓库同时保留 [apps/web/Dockerfile](../../apps/web/Dockerfile) 与 [Caddyfile](../../apps/web/Caddyfile) 供独立自托管回退使用。
- **受控出站代理（`ops/cf-proxy`）**：独立 Cloudflare Worker（名称 `dontskb-proxy`，配置位于 [ops/cf-proxy/wrangler.jsonc](../../ops/cf-proxy/wrangler.jsonc)），与 `dontskb-web` 隔离，为后端提供受鉴权和 SSRF 防护的公网 HTTPS 抓取与 API 中继能力。

## 业务后端环境变量

[环境示例](../deploy/backend.env.example) 列出常规生产配置，存放于目标服务器 `<DEPLOYMENT_ROOT>/shared/backend.env`（权限 `600`）：

- 数据库：`BACKEND_DATABASE_URL`、`BACKEND_DATABASE_USER`、`BACKEND_DATABASE_PASSWORD`。
- 来源与博客：`BACKEND_APP_ORIGIN`；同域博客直接沿用该值，独立博客域名再额外设置 `BACKEND_BLOG_PUBLIC_ORIGIN` 与 `BACKEND_BLOG_APP_ORIGINS`。
- 私有对象存储：`BACKEND_ASSET_ENABLED=true`、`BACKEND_ASSET_ENDPOINT`、`BACKEND_ASSET_REGION`、`BACKEND_ASSET_BUCKET`、`BACKEND_ASSET_ACCESS_KEY`、`BACKEND_ASSET_SECRET_KEY`；仅当浏览器直传端点与后端 S3 端点不同时设置 `BACKEND_ASSET_UPLOAD_ENDPOINT`。
- 基础设施主密钥：`BACKEND_AGENT_CREDENTIAL_MASTER_KEY`（Base64 32 字节随机密钥，用于加密账号模型与工具服务 Key，必须跨部署保留并独立备份）；启用 E2B 沙箱时额外配置独立的 `BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY`。
- Agent 可观测性（可选）：`LANGFUSE_BASE_URL`、`LANGFUSE_PUBLIC_KEY`、`LANGFUSE_SECRET_KEY` 与 `LANGFUSE_TRACING_ENVIRONMENT=production`（亦接受 `BACKEND_AGENT_LANGFUSE_*` 前缀）；由服务器 `shared/backend.env` 注入，不写入 GitHub Actions Secrets，后端直接通过 OTLP/HTTP 异步上报 Langfuse Cloud，未配置或配置异常时自动静默降级且不影响 `/health/ready`。

Redis 地址与端口由 [backend/deploy/compose.yaml](../deploy/compose.yaml) 注入。模型端点/名称/Key，以及 Tavily、E2B（含模板 ID）与出站代理（`outbound_proxy`）均在系统设置中按账号管理，不作为部署环境变量填写。MCP 独立主密钥与 OAuth/白名单配置见 [MCP部署配置与密钥](agent-runtime.md#mcp部署配置与密钥)。

## 触发与凭据

- **后端部署（[deploy-backend.yml](../../.github/workflows/deploy-backend.yml)）**：通过 SSH/scp 将 `deploy/release.py` 交付到服务器并触发指定完整 SHA 的构建与发布，不在 Actions runner 上编译 Java 或传输镜像归档。
- **前端部署（[deploy-web.yml](../../.github/workflows/deploy-web.yml)）**：在 Actions `ubuntu-latest` 上执行 Worker 单测与部署契约检查，编译 `@dontskb/web`，并通过固定版本 `wrangler` 将静态资产与边缘代理 Worker（[worker/index.ts](../../apps/web/worker/index.ts)、[_headers](../../apps/web/public/_headers)）部署到 Cloudflare Workers。
- **出站代理部署（`ops/cf-proxy`）**：独立于前后端主工作流，在获授权后直接从 `ops/cf-proxy` 部署与轮换密钥。

GitHub Actions `production` 环境 Secrets 清单：

- 后端部署：`PRODUCTION_SSH_KEY`、`PRODUCTION_KNOWN_HOSTS`、`PRODUCTION_HOST`、`PRODUCTION_PORT`、`PRODUCTION_USER`、`PRODUCTION_ROOT`。
- Cloudflare 前端部署：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。
- 出站代理密钥：`PROXY_AUTH_TOKEN` 通过 `wrangler secret put PROXY_AUTH_TOKEN` 写入 Cloudflare Worker Secret。

SSH 严格核验宿主密钥，服务器使用独立只读 GitHub deploy key 拉取仓库；所有私钥与云凭据禁止进入 Git、构建上下文或运行日志。验证工作流独立执行，部署流水线不以缓存或历史报告替代当前验收。

## 服务器构建与缓存

服务器在 `<DEPLOYMENT_ROOT>/source` 拉取并检出指定完整 SHA，发布入口拒绝脏工作树，不覆盖本地未提交改动。博客模板与 `backend/blog/frontend/` 浏览器资源始终来自同一提交。

[backend/deploy/Dockerfile](../deploy/Dockerfile) 采用三阶段构建：

1. `blog-build`（`node:22.23.1-bookworm-slim`）：通过 BuildKit 缓存挂载复用 pnpm store，构建 `@dontskb/blog` 并校验 `dist-assets/.vite/manifest.json` 非空。
2. `java-build`（`eclipse-temurin:25-jdk-noble`）：通过 BuildKit 缓存挂载复用 `/root/.m2`，按 `backend/.mvn/settings.xml` 打包可执行 JAR 并校验 JAR 内包含 `BOOT-INF/classes/static/blog-assets/.vite/manifest.json`。
3. `runtime`（`eclipse-temurin:25-jre-noble`）：以非 root 用户 `UID 10001` 运行 `/app/server.jar`，监听 `0.0.0.0:8080`。

宿主机仅需 Git、Python、Docker/Compose 与 SSH，无需安装 Node、pnpm 或 JDK；文章发布与撤回不触发任何软件构建。BuildKit 缓存仅加速下载与编译，不能替代完整 SHA、资源清单、镜像 revision label 与运行后健康核验。

## 激活、清理与失败处理

后端镜像构建时写入完整 SHA 的 revision label，通过同一宿主发布锁执行替换。Compose 确认 `api` 容器通过 `/health/ready` 健康检查后，才写入 `backend.deployed-sha`（仅当独立运行自托管回退 Web 容器时才写入 `web.deployed-sha`）。marker 文件只记录最近一次成功发布，不代表当前时刻在线健康。

生产前端由 Cloudflare Workers 直接承载，通过 Cloudflare Tunnel 将动态与博客路径回源至后端；边缘 Worker 在公开博客路径上自动剥离用户凭据、归一化内部 `3xx Location`，并将 Tunnel 断连错误转换为清晰提示页。

失败与清理边界：

- 不传输 `image.tar.gz`，不保留历史容器版本，不自动回退代码或回滚 Flyway 迁移。
- 替换成功后仅清理本组件不再使用的受管镜像，正在运行的镜像在替换完成前保持保留。
- 禁止执行 `docker system prune`，严禁清理 volumes、PostgreSQL、S3 对象、附件或任意用户数据。

## 出站代理 Worker（ops/cf-proxy）

[ops/cf-proxy/src/index.ts](../../ops/cf-proxy/src/index.ts) 提供独立的受控出站 HTTPS 代理 Worker（`dontskb-proxy`，`workers_dev: false`，在 [ops/cf-proxy/wrangler.jsonc](../../ops/cf-proxy/wrangler.jsonc) 绑定自定义域名并开启全量结构化日志）：

### 端点与鉴权协议

| 端点 | 允许方法 | 鉴权方式 | 典型调用方与传输语义 |
| --- | --- | --- | --- |
| `/health` | `GET`、`HEAD` | 无需鉴权 | 返回 `200 {"status":"UP"}`，用于上线核验 |
| `/fetch?url=<https-url>` | `GET`、`HEAD` | `Authorization: Bearer <PROXY_AUTH_TOKEN>` | 收集模块安全抓取（`SafeWebFetcher`）与技能 URL 导入；手动追踪最多 `3` 跳已校验 `https:` 重定向；固定 `User-Agent: DontsKb-Outbound-Proxy/1.0`；响应体上限 `32 MiB` |
| `/proxy?url=<https-url>` | `GET`、`HEAD`、`POST`、`PUT`、`PATCH`、`DELETE` | `X-Proxy-Authorization: Bearer <PROXY_AUTH_TOKEN>` | Gemini（按服务商启用）、官方 OpenAI Embedding、Tavily、远程 MCP 与 E2B 中继；使用独立代理头避免与上游 `Authorization` / `x-goog-api-key` 冲突；仅目标精确为 `api.openai.com` 且配置 `OPENAI_UPSTREAM_ORIGIN` 时改道美西 Cloud Run；不自动跟随重定向（透传安全 `Location`）；请求体与响应体均限制 `32 MiB`（超限返回 `413 payload_too_large`）；仅放行安全响应头（`content-type`、`etag`、`mcp-session-id`、`connect-content-encoding`、`connect-accept-encoding`、`retry-after`、`x-request-id`、`openai-processing-ms`、`openai-version`、`x-accel-buffering`） |
| `/openai/*` | `GET`、`HEAD`、`POST`、`PUT`、`PATCH`、`DELETE` | `X-Proxy-Authorization: Bearer <PROXY_AUTH_TOKEN>` | 官方 OpenAI SDK（Responses）路径中继；固定映射至 `api.openai.com`（配置 Secret `OPENAI_UPSTREAM_ORIGIN` 时经 [ops/gcp-openai-proxy](../../ops/gcp-openai-proxy/README.md) 美西 Cloud Run 出站），零缓冲透传 SSE |

### 安全防线与发布命令

- **常量时间鉴权**：未配置或空的 `PROXY_AUTH_TOKEN` 直接返回 `503 proxy_not_configured`；校验采用 SHA-256 摘要加 `crypto.subtle.timingSafeEqual`。若配置了非法的 `OPENAI_UPSTREAM_ORIGIN` 同样 fail-closed 返回 `503 proxy_not_configured`。
- **SSRF 与防回环**：强制且仅允许单个 `url` 查询参数（上限 `4,096` 字符，拒绝空白、控制字符与 userinfo）、仅限 `https:`；阻断所有内网/回环/链路本地/保留 IPv4 与 IPv6 字面量，阻断 `localhost`、`.localhost`/`.local`/`.internal`/`.invalid`、自有主域及其子域名，以及与代理自身相同的宿主名；`/openai/*` 拒绝协议相对路径走私（`//`）。
- **敏感头剥离**：`/proxy` 与 `/openai/*` 转发前强制剥离 `X-Proxy-Authorization`、`Cookie`、逐跳连接头以及所有 `CF-*`、`X-Forwarded-*`、`X-Amzn-*` 前缀头（仅在改道受控 `OPENAI_UPSTREAM_ORIGIN` 时重新附带服务端代理鉴权头）；所有响应统一附带 `Cache-Control: no-store` 与 `X-Content-Type-Options: nosniff`，错误日志绝不输出 `OPENAI_UPSTREAM_ORIGIN` 或密钥。
- **测试与上线**：

```bash
# 在仓库根目录验证鉴权、SSRF、多方法中继与 32 MiB 限流
node --test tests/tooling/cf-proxy.test.mjs

# 获授权后在 ops/cf-proxy 目录配置密钥并发布（OPENAI_UPSTREAM_ORIGIN 为可选美西 Cloud Run 出口）
wrangler secret put PROXY_AUTH_TOKEN
wrangler secret put OPENAI_UPSTREAM_ORIGIN
npx --yes wrangler@4.166.0 deploy
```

上线后通过 `GET https://<proxy-domain>/health` 核验 `200 {"status":"UP"}`，再在应用「设置 -> 连接与授权」填写出站代理地址与密钥。

## 首次部署与初始化

1. 确认目标 PostgreSQL schema 为空，使用同源已验证 JAR 的一次性无 HTTP CLI 执行 [V1 初始 schema](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)（及后续增量迁移）并创建初始 owner，详见 [V1 数据库基线](operations.md#v1-数据库基线)。
2. 在 `<DEPLOYMENT_ROOT>/shared/backend.env`（权限 `600`）按 [环境示例](../deploy/backend.env.example) 填写数据库、S3、origin 与基础设施主密钥。
3. 推送审核通过的提交后，按授权触发 `deploy-backend.yml` 与 `deploy-web.yml`。后端绑定 `127.0.0.1:18080`；若额外启用自托管回退 Web 容器，默认绑定 `127.0.0.1:80`（可通过 `WEB_HTTP_PORT` 调整）。
4. 核验公网 `/health/ready`、部署 SHA、边缘响应头与 CSP（含 `/html-runtime-host.html` 直出不叠外层 CSP），并实测登录、文章保存、私有附件直传、公开博客 `https://<app-domain>/blog/{siteKey}` 及个人 Agent 链路。
5. 首次端到端验证通过后再开启 `AUTO_DEPLOY=true`。

没有实际 GitHub Actions 运行记录与公网就绪核验证据时，不宣称生产部署完成。
