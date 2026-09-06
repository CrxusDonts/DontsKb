# DontsKb

DontsKb 是一个支持自托管的单用户知识工作区，将编辑器与持久化页面树、标签、内部链接、反向链接、PostgreSQL 搜索、需身份验证的资源访问，以及可恢复的文档历史整合在一起。内容以带版本的 Tiptap JSON 作为权威数据源，Web 端通过生成的 HTTP/OpenAPI 客户端访问。

## 管理知识工作区

- 在 `/` 点击 **Create new page（创建新页面）**，即可创建根页面。打开某个页面后，同一按钮会为当前页面创建子页面。在标题栏修改名称，并在编辑器中编写内容；等待出现 **已保存** 后，再刷新检查。通过左侧页面树打开页面，点击父页面旁的箭头可折叠其子页面。
- 使用页面树行右侧的六点拖拽手柄移动页面。拖到其他行可调整顺序，水平移动可改变嵌套层级；向左拖动可将子页面提升为根页面。移动失败时，页面树会恢复原状并显示错误提示。
- 打开 **Page context → Properties（页面上下文 → 属性）** 添加标签。输入名称后按 Enter 或逗号，也可以使用方向键选择建议项并按 Enter 确认。点击标签上的 × 按钮可移除标签。每个页面最多支持 20 个标签，每个标签最多 64 个字符；规范化后重复的标签会合并。标签与编辑器内容分别保存，请等待 **正在保存标签…** 提示消失。
- 在编辑器中输入 `[[`，继续输入已有页面的标题，然后按 Enter 插入选中的内部链接。使用方向键切换选项，按 Escape 关闭菜单，无需输入结尾的 `]]`。点击链接即可打开目标页面。
- 在目标页面打开 **Page context → Backlinks（页面上下文 → 反向链接）**。选择来源页面，即可返回包含该引用的内容块。
- 点击 **Search（搜索）** 或按 Cmd/Ctrl+K，可搜索标题、标签或正文，支持中文。使用方向键和 Enter 选择结果，也可以直接点击；按 Escape 关闭搜索面板。若结果关联了来源内容块，会打开该内容块、滚动到对应位置并短暂高亮；否则会打开页面。搜索词通过 URL 中的 `q` 参数保存，内容块定位使用 `block` 参数。

在较窄的屏幕上，点击 **Expand page context（展开页面上下文）** 可打开右侧面板。屏幕宽度小于 720 px 时，还可通过 **Expand pages（展开页面列表）** 显示左侧面板；同一时间只显示一个侧边面板。

## 环境要求

- Node.js 22.22 或更新版本
- Corepack
- 本机开发需安装 PostgreSQL 17，或使用支持 Compose 的 Docker

## 安装依赖

```bash
corepack pnpm install
```

## 本地开发

开发环境有意使用覆盖配置：只有这份 Compose 配置会将 PostgreSQL 暴露到宿主机的 `54329` 端口。

```bash
docker compose --env-file .env.test.example -f compose.yaml -f compose.dev.yaml up -d postgres
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api db:migrate
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb APP_ORIGIN=http://localhost:5173 BETTER_AUTH_SECRET=dontskb-local-development-only-secret-2026 JWT_SECRET=dontskb-local-jwt-development-secret-2026 corepack pnpm dev
```

常规的用户初始化命令会交互式提示输入密码，且不会回显。两个开发服务都启动后，打开 `http://localhost:5173`。`APP_ORIGIN` 必须与浏览器访问地址的源一致；Vite 会将 `/api` 代理到本机 3000 端口的 API。每个需要访问数据库的命令和 API 进程都必须设置 `DATABASE_URL`。

迁移 `0000`–`0009` 均为增量迁移，涵盖页面树、链接、标签、搜索投影、资源引用、文档历史和可撤销认证会话。迁移 `0005` 会启用 `pg_trgm`，因此数据库角色必须有权创建该扩展。它会为已有文本回填页面级搜索数据；已有页面在编辑器下次保存后，才会获得精确的内容块定位信息。重复运行迁移命令只会执行尚未应用的迁移。升级时不要重置数据卷。

### 使用本机 PostgreSQL

也可以使用本机已安装的 PostgreSQL 17。创建一个专用空数据库，然后在启动 API 的 shell 中设置数据库连接 URL 和浏览器访问源：

```bash
export DATABASE_URL=postgres://dontskb:dontskb@127.0.0.1:5432/dontskb
export APP_ORIGIN=http://localhost:5173
export BETTER_AUTH_SECRET=dontskb-local-development-only-secret-2026
export JWT_SECRET=dontskb-local-jwt-development-secret-2026
corepack pnpm --filter @dontskb/api db:migrate
corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
corepack pnpm dev
```

验收时，请使用独立的一次性数据库，以及下文介绍的测试专用用户初始化方式。针对该数据库运行 `test:integration`；使用本机 API 和 Vite 入口运行浏览器测试时，设置 `E2E_BASE_URL=http://localhost:5173`。本机验收验证的是应用和 PostgreSQL，Compose 启动与 Caddy 仍需单独进行部署冒烟检查。

## 检查与测试

```bash
corepack pnpm check
corepack pnpm test
corepack pnpm build
```

发布前检查时，强制执行所有任务，不使用缓存：

```bash
CI=true TURBO_FORCE=true corepack pnpm exec turbo run check --force
CI=true TURBO_FORCE=true corepack pnpm exec turbo run test --force
CI=true TURBO_FORCE=true corepack pnpm exec turbo run build --force
```

请在空的一次性数据库上运行 PostgreSQL 集成测试。它们覆盖数据仓储与页面树行为、增量迁移、并发写入、链接、标签、搜索、历史恢复和认证会话。测试会插入测试数据，因此不得使用日常数据库。例如，可在未占用的端口上启动独立的 PostgreSQL 17 实例：

```bash
validation_db="dontskb-validation-$(date +%Y%m%d%H%M%S)"
docker run -d --name "$validation_db" --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=dontskb -e POSTGRES_PASSWORD=dontskb -e POSTGRES_DB=dontskb -p 127.0.0.1:54330:5432 postgres:17-alpine
docker exec "$validation_db" pg_isready -U dontskb -d dontskb
DATABASE_URL=postgres://dontskb:dontskb@localhost:54330/dontskb corepack pnpm --filter @dontskb/api db:migrate
TEST_DATABASE_URL=postgres://dontskb:dontskb@localhost:54330/dontskb corepack pnpm test:integration
```

等待 `pg_isready` 报告数据库已接受连接后，再执行迁移。该实例仅在内存中存储一次性测试数据，停止后数据即丢失，不会影响现有的 Compose 数据卷。

## 接近生产环境的本地部署

测试和生产共用 `compose.yaml`，均运行生产构建产物。默认仅通过 Caddy 在 `http://localhost:8080` 提供入口，PostgreSQL、API 和 Web 不直接暴露宿主机端口。Compose 等待 PostgreSQL 健康且迁移成功后再启动 API。项目只提供 HTTP，不维护证书，外部 HTTPS 交给 Cloudflare；通过环境文件区分项目名、端口、公开访问地址和凭据。详见[测试与环境说明](docs/testing-and-environments.md)。

```bash
docker compose --env-file .env.test.example up -d --build
bash scripts/smoke.sh
docker compose --env-file .env.test.example run --rm migrate corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
```

测试模板中的密钥仅供本地使用。将此配置用于共享环境或面向互联网的环境前，请先替换密钥。

## 真实服务环境下的浏览器验收

浏览器验收需使用全新的一次性 Compose 项目，并确保 8080 端口可用。完整套件会创建业务页面和资源；失败后重新完整运行时，请使用新的项目名、数据库与资源卷。Chromium 与 WebKit 应分别连接独立环境，不能让两个引擎共用同一业务夹具。Playwright 不会启动服务。下方的测试专用密码仅用于此隔离环境中的本地所有者账号。

```bash
acceptance_project="dontskb-acceptance-$(date +%Y%m%d%H%M%S)"
docker compose --env-file .env.test.example -p "$acceptance_project" up -d --build
bash scripts/smoke.sh
docker compose --env-file .env.test.example -p "$acceptance_project" run --rm -e NODE_ENV=test -e E2E_PASSWORD=dontskb-local-test migrate corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local --password-env E2E_PASSWORD
E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test corepack pnpm --filter @dontskb/web test:e2e
```

通过环境变量传入密码时，必须设置 `NODE_ENV=test`；常规初始化应使用交互式命令。对于相同的邮箱和工作区，用户初始化操作是幂等的，但不会修改已有密码。初始化完成后，该命令会拒绝设置其他所有者。使用已有测试所有者账号时，请提供其原始密码。

编辑器测试覆盖代码块编辑、已保存内容的重新加载、从页面树重新打开页面，以及响应式控件互不重叠。知识组织测试使用真实的 `/api/v1/auth/login` 界面登录，并完全通过界面完成页面创建、嵌套、指针拖拽、标签管理、`[[` 链接插入、反向链接，以及标题、标签和中文正文搜索。它会检查内容块 ID 的持久化、HTTP 保存与移动请求成功、浏览器 Back/Forward 离开检查点、重新加载后的页面树缩进与顺序、内容块滚动与高亮，以及平板和手机端控件。资源与历史测试还验证实际浏览器下载、受保护图片的 Authorization 请求及原始字节。持久登录用例只把轮换刷新凭据放入 localStorage，关闭旧 context 后以零 Cookie 恢复，随后验证退出立即撤销旧 JWT 且再次重开仍为退出状态。

E2E 辅助只在登录真实返回 429 时按 `Retry-After` 有界等待；不会重试 401、5xx 或业务写入。需要直接调用 API 的测试从同源受保护业务请求临时取得内存访问 JWT，并显式发送 Bearer，不把访问 JWT 写入 storage、产品全局变量或报告。

仅运行第二阶段的契约测试：

```bash
E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/knowledge-organization.spec.ts
```

可通过 `E2E_BASE_URL` 覆盖默认入口 `http://localhost:8080`。[JWT 认证发布报告](docs/superpowers/reports/2026-09-06-jwt-authentication.md) 汇总当前包级、真实 PostgreSQL、浏览器、备份与部署边界；早期知识组织证据仍保留在[第二阶段检查点报告](docs/superpowers/reports/2026-09-05-phase-2-knowledge-organization.md)中。

## 生产部署与恢复

生产和测试使用相同的 `compose.yaml`，分别参考 `.env.production.example` 和 `.env.test.example`。生产必须替换数据库凭据、相互独立且至少 32 字节的 `BETTER_AUTH_SECRET`/`JWT_SECRET`、备份目录，并将 `APP_ORIGIN` 配为浏览器实际访问地址。访问 JWT 仅在浏览器内存保留 15 分钟；localStorage 只保存最长 30 天、使用即轮换且可撤销的刷新凭据。仅暴露 Caddy 的 HTTP 端口，持久化保存 PostgreSQL 数据和上传资源。Cloudflare 回源链路的安全由部署侧负责。

备份使用同一套 Node 脚本，可在本机直接运行，也可通过 Compose 的 `operations` 配置组运行：

```bash
node scripts/backup.mjs --output /new/backup/directory
node scripts/restore.mjs --input /existing/backup/directory
corepack pnpm test:backup
```

备份需要设置 `DATABASE_URL` 和 `ASSET_STORAGE_PATH`。恢复需要设置 `RESTORE_DATABASE_URL` 和 `RESTORE_ASSET_STORAGE_PATH`；仅允许恢复到空目标，不会删除或覆盖用户数据。可通过 `PG_BIN_DIR` 指定兼容的 PostgreSQL 17 客户端工具目录。关于部署、协调维护窗口、容器命令、空目标恢复，以及可执行的真实 PostgreSQL 恢复冒烟测试，请参阅[生产运维文档](docs/operations.md)。

## 项目文档

| 文档 | 内容 |
| --- | --- |
| [编码代理协作指南](AGENTS.md) | 项目职责、实现边界、验证命令、数据保护与交付约定 |
