# Java 后端运行与客户端交付边界

## 生产构建与部署流水线

根 [deploy-backend.yml](../.github/workflows/deploy-backend.yml) 通过 SSH/scp 交付 `release.py` 并触发后端服务器部署，不在 Actions runner 编译或传输镜像归档；服务器 `/home/ubuntu/dontskb-java/source` 使用 GitHub 专用只读 deploy key 拉取完整 SHA，拒绝脏 checkout。根 [deploy-web.yml](../.github/workflows/deploy-web.yml) 在 Actions `ubuntu-latest` 上执行 Worker 单测与部署契约检查后编译 `@dontskb/web`，并通过 `wrangler deploy` 将前端部署到 Cloudflare Workers + Static Assets（Worker 名称 `dontskb-web`，路由 `kb.ddonts.com/*`，配置位于 [wrangler.jsonc](../apps/web/wrangler.jsonc)、[worker/index.ts](../apps/web/worker/index.ts) 与 [_headers](../apps/web/public/_headers)）。出站 HTTPS 代理 Worker 位于 [ops/cf-proxy](../ops/cf-proxy/wrangler.jsonc)（Worker 名称 `dontskb-proxy`，自定义域名 `proxy.ddonts.com`）。完整流程见[生产部署](../backend/docs/production-deployment.md)。

生产环境由 Cloudflare 边缘 Worker 直接托管静态 SPA 与 `/assets/*` 长期缓存资源（同时确保 `/html-runtime-host.html` 保持直出且不叠加外层 CSP），并将 `/api`、`/api/*`、`/health`、`/health/*`、`/blog*` 及 `/robots.txt` 通过同源流式透传至现有 Cloudflare Tunnel 回源（Java 后端）；公开博客代理路径剥离用户凭据、归一化内部 `3xx Location` 并保留上游状态语义。仓库同时保留 [apps/web/Dockerfile](../apps/web/Dockerfile)、[Caddyfile](../apps/web/Caddyfile)、[deploy/compose.yaml](../deploy/compose.yaml) 与独立客户端校验 [compose.yaml](../compose.yaml) 作为自托管前端镜像与回退方案。博客模板和浏览器资源仍来自同一提交；服务器通过 Docker 多阶段构建 Java 后端镜像（JDK25/Maven 与 Java25 JRE 在构建/运行容器内）。验证工作流与部署独立，缓存不代表实际验收。

在 GitHub Actions 的 `production` 环境 Secrets 中配置后端部署所需的 `PRODUCTION_SSH_KEY`、`PRODUCTION_KNOWN_HOSTS`、`PRODUCTION_HOST`、`PRODUCTION_PORT`、`PRODUCTION_USER`、`PRODUCTION_ROOT`，以及前端部署所需的 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`，使 GitHub 遮蔽步骤日志中的连接参数与凭据。`dontskb-proxy` 所需的 `PROXY_AUTH_TOKEN` 通过 `wrangler secret put PROXY_AUTH_TOKEN` 独立写入 Cloudflare Secret，不进入仓库或 CI 明文。后端绑定 `127.0.0.1:18080`；若运行自托管回退 Caddy Web 容器（[deploy/compose.yaml](../deploy/compose.yaml)），默认绑定 `127.0.0.1:80`，可用 `WEB_HTTP_PORT=18081` 覆盖。

后端与自托管镜像组件发布共用宿主锁，镜像 revision label 使用完整 SHA，Compose healthy 后才写成功 marker。不传 `image.tar.gz`，不保留旧版本，不自动回退；清理仅涉及本组件受管版本和闲置镜像，不涉及 volumes、S3、数据库或附件。生产 env 权限为 600，只承载基础设施配置；模型/Tavily/E2B 在账号页面管理。

monorepo main 完整历史已保留，首次服务器构建发布源码为 `6f8a013c`。前后端 Actions 均成功，V1、owner、20 篇文章及 6 个原 S3 附件已核验，公网恢复；单仓 AUTO_DEPLOY 已启用。初始化使用同源已验 JAR 的一次性无 HTTP CLI；命令、首次遗留函数拒绝与恢复见[生产核验](../backend/docs/verification/2026-11-15-java-production-cutover.md)。

[文档导航](README.md) · [客户端与后端边界](client-backend-boundary.md)

## 唯一后端与数据服务

唯一业务服务位于backend/。开发中间件由 `backend/scripts/dev.py up` 管理，Java 应用通过 backend/scripts/dev.py run 或 backend/scripts/workspace.py 启动。Java Dockerfile 从产品根上下文多阶段构建 backend/ 与博客资源；PostgreSQL、Redis、S3、Flyway 与会话配置均由服务端管理。

本仓库旧 Node API、迁移容器、运维镜像、备份/恢复/资源清理器及 SSH 自动部署已退役。不用旧 .env、旧库或附件目录启动新系统，也不自动迁移或删除它们。

## 自托管回退镜像与显式 Java 上游

生产流量已由 Cloudflare Workers（`dontskb-web`）直接承载。若在独立自托管环境或本地容器验证回退 Caddy Web 容器，先确保 Java API、数据库、Redis 和私有 S3 已按服务端规范运行，并配置实际网页 origin 与 S3 CORS；`JAVA_API_UPSTREAM` 必须为容器可达的 `host:port`（不含凭据，不要将容器内的 `localhost` 当作宿主机）：

- 生产回退定义位于 [deploy/compose.yaml](../deploy/compose.yaml)（项目名 `dontskb-java-web`），默认绑定宿主回环 `127.0.0.1:${WEB_HTTP_PORT:-80}:80`（可通过 `WEB_HTTP_PORT=18081` 覆盖）。
- 独立客户端容器构建定义位于根 [compose.yaml](../compose.yaml)（项目名 `dontskb-java-clients`），仅包含 Web 服务，本地验证默认绑定 `127.0.0.1:${WEB_PORT:-8081}:80`（可通过 `WEB_PORT` 覆盖），不复用旧生产栈。

```sh
JAVA_API_UPSTREAM=java-api.internal:8080 WEB_IMAGE=dontskb-web:example \
  docker compose -f deploy/compose.yaml --env-file /dev/null config --quiet
# 实际构建和启动只在单独获得目标环境交付授权后执行。
```

Caddy 将 `/api/*`、`/health/*` 和博客页面、预览、资源及 `/robots.txt` 转发至 `JAVA_API_UPSTREAM`；公开博客请求去除 `Authorization`/`Cookie` 与下游 `Set-Cookie`。SSE 使用即时刷新代理与 authenticated fetch，应用凭据不进入 URL。域名、TLS、回源及 Java 容器网络按目标环境配置。

## Cloudflare 出站代理（dontskb-proxy）

[ops/cf-proxy](../ops/cf-proxy/src/index.ts) 为受控服务端提供独立 Cloudflare Worker 出站 HTTPS 代理（配置见 [ops/cf-proxy/wrangler.jsonc](../ops/cf-proxy/wrangler.jsonc)）：

- **路由与可观测性**：Worker 名为 `dontskb-proxy`，禁用 `workers.dev`，绑定自定义域名 `proxy.ddonts.com`（`custom_domain: true`），开启全量结构化日志（`observability.enabled = true`, `head_sampling_rate = 1`）。
- **Secret 与发布流程**：部署前先在本地通过 `node --test tests/tooling/cf-proxy.test.mjs`，获得授权后在 `ops/cf-proxy` 目录执行 `wrangler secret put PROXY_AUTH_TOKEN` 写入强随机共享密钥，再执行 `npx --yes wrangler@4.166.0 deploy` 发布（禁止在未授权工作树直接运行 `wrangler deploy`）。
- **请求契约与安全护栏**：
  - 仅支持 `GET` 与 `HEAD`（其余返回 `405` + `Allow: GET, HEAD`）。
  - `GET /health` 返回 `200 {"status":"UP"}` 与 `Cache-Control: no-store`。
  - `GET /fetch?url=<https-url>` 校验 `Authorization: Bearer <PROXY_AUTH_TOKEN>`（使用 SHA-256 摘要 + `crypto.subtle.timingSafeEqual` 常量时间比对；未配置密钥返回 `503` JSON，鉴权缺失或失败返回 `401` JSON）。
  - **SSRF 与防环回**：仅允许 `https:` 协议；拒绝携带用户名/密码的 URL；拒绝回环、私网、链路本地、CGNAT、组播、未指定、ULA、IPv6 过渡前缀（如 `64:ff9b::/96`、`2002::/16`、`2001::/32`、`::ffff:0:0/96`）的 IPv4/IPv6 字面量，以及 `localhost`、`*.localhost`、`*.local`、`*.internal`、`*.invalid`、单标签主机名、`ddonts.com` 与 `*.ddonts.com`；手动跟随最多 3 跳 `https:` 重定向（`redirect: 'manual'`），每跳对 `Location` 执行完整重校验。
  - **头剥离与 32 MiB 流式限流**：向上游剥离 `Authorization`、`Cookie`、`CF-*` 等请求头，仅转发清洗后的 `Accept` 与固定 `User-Agent: DontsKb-Outbound-Proxy/1.0`；响应通过 `Content-Length` 预检（超限返回 `413` JSON）与流式 `TransformStream` 字节计数器强制执行 `32 MiB`（`33554432` 字节）硬上限并在超限时取消上游流，仅透传安全内容头（`Content-Type`、`Content-Length`、`ETag`）并强制 `Cache-Control: no-store`，`HEAD`/`204`/`205`/`304` 响应不附带消息体。

<a id="authentication-lifecycle"></a>
## 认证生命周期

Java 认证为用户名与有限期 opaque Bearer，默认 30 天有效期、设备可撤销，没有 JWT refresh 或 Cookie 授权；当活跃会话剩余有效期低于 15 天时，服务端对当前不透明令牌执行透明滑动续期（设备会话同步延展 `expires_at`），并通过 `X-Session-Expires-At` 响应头同步更新客户端本地过期时间。Web 使用现有 origin 绑定的 localStorage opaque 会话，原生壳使用其安全存储，CLI 和扩展保留各自存储及 java-v1 命名空间，不认领旧凭据。设备授权只在 URL 传短期确认码，不传长凭据。过期或撤销后重新登录/授权，不能回退旧服务。

## 健康与真实验证

/health/ready 检查 Java/数据库/Redis，不证明 S3 或模型可用；/health/liveness 只看进程活性。验证还需实际登录、正文 CAS/历史、私有上传下载及对应业务流程。客户端默认 verify workflow 不自动部署；tag 发行也不能替代服务器部署与公网核验。

## 联合备份与空目标恢复

权威工具位于服务端 scripts/ops/maintenance.py，规则见该仓库 docs/operations.md：停止全部写入与对象清理、联合保存 PostgreSQL 与完整 S3 字节；恢复只接受全新空数据库和空私有桶，成功后再启动正式 JAR 做 Flyway 校验/迁移。工具只消费显式 BACKEND_* 环境，不自动读取客户端 .env，不清库、不覆盖已有对象，也不会替操作者停止写进程。

不要使用本仓库已退役的 backup.mjs/restore.mjs 或清理器处理 Java 数据。Redis 会话不随归档恢复；恢复后重新登录。失败目标留待核查，不擅自清理或覆盖重试。没有获得数据操作授权时，只查看文档和验证脚本，不能执行备份停写、恢复或删除。

<a id="external-postgresql"></a>
## 外部 PostgreSQL

连接与 SSL 配置以 Java 服务端文档为准，数据库角色、迁移权限与对象桶由目标环境管理员预先配置。没有自动将旧 Node DATABASE_URL 或旧卷交给 Java 的兼容模式。

预览可信父页面 origin 由 Java 的 BACKEND_BLOG_APP_ORIGINS 配置；使用明确的可信来源，不使用通配符。
