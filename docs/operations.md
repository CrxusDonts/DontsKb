# 生产运维手册

[首页](../README.md) / [文档中心](README.md) / 开发、测试与运维

## 从故障现象查起

服务的 `/health/ready` 已经恢复，编辑器还是传不上截图。先确认失败发生在申请票据、上传文件，还是确认附件。

| 现象 | 先核对 | 继续看 |
| --- | --- | --- |
| 进程存活，但 `/health/ready` 不通过 | 应用启动情况、数据库和 Redis 连通性 | [生产构建与启动](../backend/docs/production-deployment.md) |
| 申请上传票据成功，浏览器直传失败 | 浏览器能否访问签名时使用的地址，桶的 CORS 是否允许当前 Web 来源和上传头 | [上传时序](assets-api.md) · [端点与 CORS](../backend/docs/operations.md#s3直传端点与cors) |
| 页面可读，某台设备一直返回 401 | 这台设备的会话是否过期或已被撤销 | [会话生命周期](#authentication-lifecycle) |
| 工作区已经改稿，博客仍是旧文 | 先核对上次发布的源修订，再排查公开缓存 | [三个入口各读哪一版](personal-blog.md#同一篇笔记三个人看到哪一版) |
| 迁移后文章都在，图片却读不了 | 核对数据库和私有桶是否来自同一次停写备份，应用是否指向正确的桶 | [联合备份与空目标恢复](#联合备份与空目标恢复) |

排查时只记录请求阶段、状态码和必要的脱敏标识。不要把签名地址、分享令牌或认证头贴进排查记录。

## 生产拓扑与部署流水线

生产环境采用前后端分离交付：

- **前端边缘托管（Cloudflare Workers + Static Assets）**：[.github/workflows/deploy-web.yml](../.github/workflows/deploy-web.yml) 在 GitHub Actions（`ubuntu-latest`）编译 `@dontskb/web`，并通过固定版本 `wrangler deploy` 部署至 Cloudflare Workers（Worker 名称 `dontskb-web`，路由在 [wrangler.jsonc](../apps/web/wrangler.jsonc) 配置，边缘逻辑与响应头见 [worker/index.ts](../apps/web/worker/index.ts) 与 [_headers](../apps/web/public/_headers)）。边缘直接托管静态 SPA 与 `/assets/*` 长期缓存资源（`/html-runtime-host.html` 保持直出且不叠加外层 CSP），并将 `/api`、`/api/*`、`/health`、`/health/*`、`/blog*`、`/s`、`/s/*` 及 `/robots.txt` 通过 Cloudflare Tunnel 流式回源至 Java 后端；公开博客与单篇分享路径自动剥离用户凭据并归一化 `3xx Location`（`/s/*` 额外附加 `X-Robots-Tag: noindex, nofollow` 与 `Referrer-Policy: no-referrer`）。
- **Java 后端部署**：[.github/workflows/deploy-backend.yml](../.github/workflows/deploy-backend.yml) 通过 SSH/scp 将 `deploy/release.py` 交由目标服务器触发部署，不在 Actions runner 编译或传输镜像归档。服务器 `<DEPLOYMENT_ROOT>/source` 使用专用只读 GitHub deploy key 检出指定完整 SHA（拒绝脏工作树），在 Docker 内完成多阶段构建（博客前端资源、JDK 25/Maven 与 Java 25 JRE 均在构建/运行容器内），默认绑定宿主回环 `127.0.0.1:18080`。
- **出站 HTTPS 代理 Worker**：[ops/cf-proxy](../ops/cf-proxy/wrangler.jsonc) 独立部署为 `dontskb-proxy`，按账号配置为非模型外部请求、可选 Gemini 服务商及官方 OpenAI（`api.openai.com`）提供受控转发；官方 OpenAI 出口可通过可选 Secret `OPENAI_UPSTREAM_ORIGIN` 转发至部署在美西 Cloud Run 的 [ops/gcp-openai-proxy](../ops/gcp-openai-proxy/README.md)。

### Secrets 与发布纪律

在 GitHub Actions 的 `production` 环境 Secrets 中配置后端所需的 `PRODUCTION_SSH_KEY`、`PRODUCTION_KNOWN_HOSTS`、`PRODUCTION_HOST`、`PRODUCTION_PORT`、`PRODUCTION_USER`、`PRODUCTION_ROOT`，以及前端 Cloudflare 部署所需的 `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。`dontskb-proxy` 鉴权密钥通过 `wrangler secret put PROXY_AUTH_TOKEN` 写入 Cloudflare Secret，不进入仓库或 CI 明文。

- 宿主机 `shared/backend.env` 权限保持 `0600`，只承载数据库、S3、origin、加密主密钥与可选 Langfuse Cloud 追踪（`LANGFUSE_*` / `BACKEND_AGENT_LANGFUSE_*`）等基础设施配置；模型、Tavily、E2B 与出站代理凭据在账号设置页面管理。
- 镜像 revision label 写入完整 SHA，Compose 确认健康后才写成功 marker；不传 `image.tar.gz`，不自动回退或回滚 Flyway，清理仅针对本组件不再使用的受管镜像，绝不触碰数据库、卷或 S3 附件。
- 生产交付必须以指定 SHA、容器健康状态与公网 readiness 共同确认；不以缓存或历史验证冒充本次验收。

## 自托管回退镜像（Caddy）

除 Cloudflare Workers 主方案外，仓库保留 [apps/web/Dockerfile](../apps/web/Dockerfile)、[Caddyfile](../apps/web/Caddyfile)、[deploy/compose.yaml](../deploy/compose.yaml)（项目名 `dontskb-java-web`，默认绑定 `127.0.0.1:${WEB_HTTP_PORT:-80}:80`）与本地校验 [compose.yaml](../compose.yaml)（项目名 `dontskb-java-clients`，默认绑定 `127.0.0.1:${WEB_PORT:-8081}:80`）。

运行自托管 Caddy 前端前，确保 Java API、PostgreSQL、Redis 与私有 S3 已就绪，并显式传入容器可达的 `JAVA_API_UPSTREAM`（不含凭据，勿将容器内 `localhost` 当作宿主机）：

```sh
JAVA_API_UPSTREAM=java-api.internal:8080 WEB_IMAGE=dontskb-web:example \
  docker compose -f deploy/compose.yaml --env-file /dev/null config --quiet
```

Caddy 将 `/api/*`、`/health/*`、博客页面、单篇分享页（`/s`、`/s/*`）、预览、资源与 `/robots.txt` 转发至 `JAVA_API_UPSTREAM`，对公开博客与单篇分享剥离 `Authorization`/`Cookie` 与下游 `Set-Cookie`，对 SSE 启用即时刷新。

## Cloudflare 出站代理（`dontskb-proxy`）

[ops/cf-proxy/src/index.ts](../ops/cf-proxy/src/index.ts) 提供与 `dontskb-web` 隔离的出站 HTTPS 代理 Worker（配置见 [ops/cf-proxy/wrangler.jsonc](../ops/cf-proxy/wrangler.jsonc)）：

- **路由与发布**：Worker 名称为 `dontskb-proxy`，关闭 `workers.dev`，绑定自定义域名并开启全量结构化日志。发布前先执行 `node --test tests/tooling/cf-proxy.test.mjs`，获得授权后在 `ops/cf-proxy` 执行 `wrangler secret put PROXY_AUTH_TOKEN`（如需为官方 OpenAI 接入美西 Cloud Run 出口，额外执行 `wrangler secret put OPENAI_UPSTREAM_ORIGIN`，不写入仓库）与 `npx --yes wrangler@4.166.0 deploy`。
- **接口与安全契约**：
  - `GET`/`HEAD /health`：返回 `200 {"status":"UP"}` 与 `Cache-Control: no-store`（其余方法返回 `405`）。
  - `GET`/`HEAD /fetch?url=<https-url>`：通过 `Authorization: Bearer <PROXY_AUTH_TOKEN>`（SHA-256 + `crypto.subtle.timingSafeEqual` 常量时间校验）鉴权，服务于技能 URL/归档抓取与收集网页快照/封面图抓取；手动跟随最多 3 跳 `https:` 重定向，剥离 `Authorization`/`Cookie`/`CF-*`，强制 `32 MiB` 流式响应限额。
  - `GET`/`HEAD`/`POST`/`PUT`/`PATCH`/`DELETE /proxy?url=<https-url>`：通过独立请求头 `X-Proxy-Authorization: Bearer <PROXY_AUTH_TOKEN>` 鉴权，避免与上游 `Authorization` 冲突，服务于 E2B 控制面/运行面、Tavily、非回环 `https://` MCP、显式开启代理的 Gemini 服务商及官方 OpenAI Embedding；转发前剥离代理鉴权头与 `Cookie`/`CF-*`/`X-Forwarded-*`，保留上游 API 请求头，采用 `redirect: 'manual'` 禁止自动重定向，对请求体与响应体均实施 `32 MiB` 上限并屏蔽 `Set-Cookie`/`Server`/`CF-Ray`。当且仅当目标主机精确为 `api.openai.com`（HTTPS 默认端口）且配置了 `OPENAI_UPSTREAM_ORIGIN` 时，自动改道 Cloud Run 美西出口（[ops/gcp-openai-proxy](../ops/gcp-openai-proxy/README.md)）并复用 `X-Proxy-Authorization` 鉴权。
  - `GET`/`HEAD`/`POST`/`PUT`/`PATCH`/`DELETE /openai/*`：专供官方 OpenAI SDK（如 `OpenAIResponsesChatModel`）路径中继；与 `/proxy` 共享相同的 `X-Proxy-Authorization` 常量时间校验、来源头剥离、32 MiB 限额与 SSE 零缓冲透传，目标固定约束在官方 `api.openai.com`（配置 `OPENAI_UPSTREAM_ORIGIN` 时改道美西 Cloud Run，未配置时回退直连 `https://api.openai.com`）。
- **SSRF 与适用边界**：`/fetch` 与 `/proxy` 均仅允许 `https:` 协议，拒绝含 userinfo 的 URL、回环/私网/链路本地/CGNAT/组播/ULA/IPv6 过渡前缀地址、`localhost`/`*.local`/`*.internal`/`*.invalid`、单标签主机名与自有站点域名。非官方 `api.openai.com` 的其他 Responses 兼容服务商、R2/S3 存储及本地 `http://` 测试回环地址不经该代理。

<a id="authentication-lifecycle"></a>
## 认证生命周期

Java 认证采用用户名密码与不透明 Bearer 会话，不提供公开注册、JWT、独立刷新接口或 Cookie 授权：

- **有效期与滑动续期**：默认有效期 30 天（`2,592,000` 秒），持久化于 Redis。活跃会话剩余有效期低于 15 天时，服务端对当前不透明令牌自动向后滑动续期 30 天，并通过 `X-Session-Expires-At` 响应头同步客户端本地过期时间。
- **多端隔离存储**：Web 使用 origin 绑定的本地会话存储；Flutter macOS/Android 使用系统钥匙串 / `flutter_secure_storage` 独立命名空间；CLI 与浏览器扩展各自保留独立的 `java-v1` 安全配置与设备授权。设备授权 URL 仅传递短期确认码，长凭据绝不进入 URL、对象存储请求或日志。
- **撤销与过期**：账号可在「设置 → 设备与会话」随时撤销单个设备会话；过期或撤销后重新登录或重新授权。

## 健康检查与真实验证

`/health/ready` 检查 Java 应用、PostgreSQL 与 Redis 连通性，不探测 S3、大模型或 Langfuse 可用性；`/health/liveness` 仅反映进程活性。上线核验应同时覆盖真实登录、正文保存 CAS 与历史、私有附件直传与下载，以及博客预览与 Agent 基础任务。

## 联合备份与空目标恢复

权威维护工具位于 `backend/scripts/ops/maintenance.py`，详细命令与恢复演练流程见[后端运维说明](../backend/docs/operations.md#停写式联合备份与空目标恢复)：

- **停写联合备份**：备份前先停掉全部应用写进程和后台对象清理，只保留 PostgreSQL 与 S3 运行，避免备份窗口内数据库记录和对象文件对不上。工具通过显式注入的 `BACKEND_*` 环境变量联合导出 `pg_dump` 自定义归档与完整私有桶对象字节，并生成 SHA-256 清单。模型与服务凭据的加密主密钥（`BACKEND_AGENT_CREDENTIAL_MASTER_KEY`、`BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY` 等）须另行保管，不写入数据归档。
- **空目标恢复**：恢复只接受全新的空 PostgreSQL 数据库和空私有桶，绝不清库或覆盖已有对象，避免误操作破坏现存数据。若目标库运行角色为非 superuser（如生产 `dontskb`），先由 `admin` 在空目标库预执行 `CREATE EXTENSION IF NOT EXISTS vector;`（及按需 `pg_trgm`）：[MaintenanceDatabase.java](../backend/backend-app/src/main/java/com/donts/backend/maintenance/MaintenanceDatabase.java) 在空库检查中自动排除隶属于 `vector`/`pg_trgm` 扩展的自有对象（`pg_depend.deptype = 'e'`），且 [maintenance.py](../backend/scripts/ops/maintenance.py) 调用 `pg_restore` 时附带 `--no-comments`，避免非 superuser 恢复因 `COMMENT ON EXTENSION` 失败。恢复并校验通过后，先放回对应加密主密钥，再启动同版本或兼容升级的正式 JAR 执行 Flyway 校验与迁移；Redis 会话不随归档恢复，恢复后各端重新登录即可。

<a id="external-postgresql"></a>
## 外部 PostgreSQL 与数据库基线

部署方需先准备 PostgreSQL、SSL 配置、数据库角色和私有对象存储桶。全新数据库从 [V1](../backend/backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 起依次执行[增量迁移](../backend/backend-app/src/main/resources/db/migration)。旧迁移链和新基线存在同号迁移，升级前先核对历史和校验和。不可直接对旧库执行历史切换脚本。详见[基线与增量说明](../backend/docs/operations.md#v1-数据库基线)。

- **生产 `pgvector` 扩展前置条件**：[V1__initial_schema.sql](../backend/backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 依赖 `pgvector`（生产库为 `vector 0.8.2`，元数据为 `superuser = t, trusted = f`）。由于应用运行角色 `dontskb` 为非 superuser，全新建库部署前须由 `admin`（或云数据库控制台）在目标库预先执行一次：
  ```sql
  CREATE EXTENSION IF NOT EXISTS vector;
  ```
  `V1__initial_schema.sql` 内置 `IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector')` 条件守卫，在预装后的生产库自动跳过建扩展步骤，在 superuser 隔离测试库中自动启用；无损切库脚本 [prod_cutover_v4_schema_consolidation.sql](../backend/scripts/prod_cutover_v4_schema_consolidation.sql) 不含任何 `CREATE EXTENSION`、`COMMENT ON EXTENSION` 或 `OWNER TO` 语句，可直接以非 superuser `dontskb` 原子执行。
- **本地开发与测试镜像**：本地开发编排 [backend/compose.dev.yaml](../backend/compose.dev.yaml) 通过 [backend/docker/postgres-pgvector.Dockerfile](../backend/docker/postgres-pgvector.Dockerfile)（基于 `postgres:17.6-alpine` 编译安装 `pgvector v0.8.2`）保持 Alpine（musl）ABI 与既有持久化卷 `postgres-data` 平滑兼容，不清理本地开发库数据；隔离集成测试与验收脚本统一使用 `pgvector/pgvector:0.8.2-pg17`。

博客后台预览的可信父页面来源通过 `BACKEND_BLOG_APP_ORIGINS` 显式列出，不使用通配符。
