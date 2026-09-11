# AGENTS.md

本文件用于指导编码代理在 DontsKb 仓库中工作，适用于整个仓库。用户当前任务中的明确要求优先；修改子目录前检查是否存在更具体的 `AGENTS.md`。

## 开始工作

- 默认使用中文沟通。任务范围明确时直接推进，遇到必须由用户决定的产品取舍或影响现有数据的操作时再澄清。
- 先检查 `git status --short` 和相关差异，保留已有未提交修改、工作树及本地工具产物。不要通过覆盖、重置或清理来消除不属于本次任务的变更。
- 本文件是工作入口，不是完整项目手册。从[产品与工程共识](docs/product.md)了解稳定取舍，从[文档导航](docs/README.md)按任务定位当前专题；执行测试查阅[测试与环境说明](docs/testing-and-environments.md)，部署和数据操作查阅[运维手册](docs/operations.md)。
- 具体脚本、依赖、表结构和功能状态以当前代码与配置核实。[架构设计](docs/superpowers/specs/2026-09-05-dontskb-product-architecture-design.md) 包含长期目标，历史计划与验收报告可能使用旧路径或旧认证方案；不要把它们视为自动执行任务的授权或当前功能清单。
- 搜索优先使用 `rg` / `rg --files`，限定相关目录，避免扫描 `node_modules`、构建目录、缓存及无关工作树。

## 项目与职责

DontsKb 是自托管、单用户、单工作区的 Web 知识库。当前采用 TypeScript 模块化单体：React / Vite / Tiptap 前端，NestJS / Express API，PostgreSQL / Drizzle 存储。保持已有安静写作工作区的产品方向。

| 位置 | 职责 |
| --- | --- |
| `apps/web/src/features/` | 登录与会话、编辑器、页面、工作区、搜索、附件交互 |
| `apps/api/src/modules/` | `identity`、`knowledge`、`search`、`assets` 业务模块 |
| `apps/api/src/db/` | Drizzle 表定义、数据库连接与迁移 |
| `packages/editor/` | 共享内容格式、版本迁移、编辑器扩展和内容投影 |
| `packages/api-client/` | OpenAPI 契约、生成的接口类型与 HTTP 客户端 |
| `packages/shared/` | 文档、用户、工作区标识与当前用户上下文类型 |
| `apps/*/tests/`、`packages/*/tests/` | 对应应用或包的测试、辅助代码和样本 |
| `tests/`、`scripts/`、`ops/` | 根级工具/运维测试、可执行脚本、容器和代理配置 |

## 实现约定

- 遵循现有模块和命名，控制改动范围；不要顺带重构无关代码或批量格式化。沿用严格 TypeScript 配置和工作区包名导入，不用关闭类型检查来掩盖问题。
- 后端分离 `domain`、`application`、`infrastructure`、`interfaces/http`：领域层保持纯 TypeScript，不引入 NestJS、Drizzle、HTTP、环境变量或具体存储依赖；应用层协调用例与端口；基础设施实现数据库和文件访问；HTTP 层处理协议映射。
- 按聚合和实际用例组织仓储与应用服务，复用现有写入端口；避免通用 BaseRepository、只有转发作用的分层，以及任务未要求的服务拆分。
- Web 通过公开 API 访问正式内容，不直接连接数据库或导入后端内部服务。复用 `packages/api-client` 和统一鉴权请求，不手写重复的接口契约。
- 修改 HTTP DTO 或公开接口后运行 `corepack pnpm --filter @dontskb/api openapi:generate`，检查并纳入必要的 `openapi.json` 和 `schema.d.ts` 差异，不直接手改生成类型。
- 当前数据库基线为 `0000_init.sql`。后续结构变更同步 Drizzle schema 并新增增量迁移，保留已应用迁移的升级路径，不重写基线或通过重建日常数据库验证改动。历史开发库重置是一次性授权，不是日常升级方式。

## 内容与编辑器边界

- PostgreSQL 中带版本的 Tiptap / ProseMirror JSON 是正文的权威数据源；Markdown 属于交换格式。新增内容类型需同时检查校验、版本兼容、纯文本/搜索/链接/资源投影和相关测试。正文投影由唯一持久化边界从最终 snapshot 生成，写入调用者不另传独立投影。
- 内容校验使用 `createContentExtensions`；编辑器行为由 `createEditorExtensions` 组装，格式版本统一维护在 `content-schema-version.ts`。保留 blockId 等持久化属性及旧版本契约，不能把浏览器行为扩展重新混入校验入口。
- 标题归一化使用领域函数 `normalizeDocumentTitle`。编辑会话的正文/标题、恢复与保存协调由 `useDocumentEditingSession` 拥有；页面组件负责布局和导航，不再复制恢复或保存策略。
- 保留稳定的 `blockId`、页面层级和排序、`baseRevision` 并发检查。文档写入、关联投影与按策略生成的历史版本必须保持事务一致，不能静默覆盖修订冲突。
- 保持“本地草稿先持久化，再提交服务器”的保存顺序；服务器确认后只能清理对应草稿，不能删除后续编辑。无法识别的未来版本草稿必须原样保留，禁止以空内容覆盖。
- 历史快照不可原地改写；恢复应保留恢复前内容，并保留当前页面位置与标签。内容升级不得无故批量重写旧正文或历史。
- 编辑器改动要关注中文组合输入、undo/redo、焦点与选区、页面切换、浏览器前进/后退和上传未完成时的离开保护。涉及交互顺序的问题需要实际浏览器证据，不能只用模拟事件判定完成。

## 认证与资源

- 当前公开认证为 `/api/v1/auth/*`：业务请求使用访问 JWT，刷新和退出使用 opaque 刷新凭据，均通过 Bearer 请求头传递。不要恢复 Cookie 授权路径；Better Auth 只保留所有者初始化与密码兼容职责。
- 访问 JWT 仅驻留内存；localStorage 仅持久化刷新凭据及到期时间。保留固定会话期限、刷新轮换、重放撤销、每次业务访问的会话及成员关系检查，以及跨标签页的 Web Locks 协调。
- 业务请求、附件授权申请和 local 内容读取复用统一 authenticated fetch；应用 JWT/刷新凭据禁止放进 URL。S3 字节请求使用后端批准的限时预签名对象授权：跨源图片通过 `crossOrigin="anonymous"`、`referrerPolicy="no-referrer"` 原生加载，local 图片与同源授权地址保留受控 fetch/Blob，上传与附件下载使用独立 fetch，不携带应用 Authorization/Cookie。签名不得持久化或写入日志；图片加载失败最多自动刷新一次授权。保留退出时的请求取消、私有图片清理和 Blob URL 释放；网络失败时区分本机退出与远端撤销。
- 保留资源类型、大小、内容签名、文件路径和工作区访问校验。附件原始文件保持不可变，引用及历史恢复不得绕过资源归属检查。
- 不打印或提交真实密码、签名密钥、JWT、刷新凭据、完整 Authorization 头或浏览器存储原值。认证 E2E 保持 trace/HAR 关闭，复用 `apps/web/tests/e2e/support/` 中的凭据安全断言与原生 HTTP 测试客户端；不要用可能回显凭据的 Playwright 请求诊断替代它们。

## 开发与验证

使用 Node.js 22.22 或更新版本、Corepack 和仓库 `package.json` 固定的 pnpm。使用 `corepack pnpm`，不要切换包管理器、引入额外锁文件或修改全局配置来绕过依赖问题。首次开发按 README 创建私有根 `.env`、填写两个独立认证密钥及独立的 MinIO 密码，并执行迁移和所有者初始化；不要覆盖已有 `.env`。完成初始化后的日常入口：

```bash
corepack pnpm install
corepack pnpm dev:infra
corepack pnpm dev
```

`dev:infra` 使用独立的 `compose.dev.yaml`，在固定 `dontskb-dev` Compose 项目中运行 PostgreSQL 和 MinIO，等待健康检查后幂等初始化本地私有 Bucket；`dev:db` 保留为只启动 PostgreSQL 的兼容入口。基础设施配置读取根 `.env`，不再与部署用 `compose.yaml` 合并。`dev` 自动读取根 `.env`，在本机启动 Web/API 热更新；此自动读取不适用于单独的迁移和所有者初始化命令。开发模板默认使用本机 MinIO 的 S3 存储，`S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` 需填写与 MinIO 一致的实际凭据，Node 环境文件不会展开变量引用。显式选择 local 时附件位于忽略提交的 `.data/assets`（配置路径相对于 `apps/api`），不得当成构建缓存清理。开发环境无需常驻 migrate/API/Web 容器。

测试放在拥有该功能的应用或包的 `tests/` 下，测试辅助和 fixtures 同样不进入 `src/`。API 区分 `unit`、`http`、`integration`、`artifact` 和 `support`；Web 区分 `unit`、`e2e` 和 `support`。复用已有测试入口与辅助。

| 命令 | 验证范围与前提 |
| --- | --- |
| `corepack pnpm test:unit` | 快速包级测试，包含组件和进程内 HTTP，无需数据库 |
| `corepack pnpm check` / `corepack pnpm build` | 类型检查 / 构建 |
| `corepack pnpm lint` | Biome 静态检查：领域层依赖边界、未使用导入与变量；秒级，无需数据库 |
| `corepack pnpm format` / `corepack pnpm format:check` | 按根 `biome.json` 重写格式 / 只报告漂移 |
| `corepack pnpm test:artifact` | 构建并实际启动 Node API 产物 |
| `corepack pnpm test:backup` | 备份格式和恢复保护逻辑，无需 Docker |
| `corepack pnpm test:tooling` | 测试入口、目录及 Compose 配置；需要 Docker CLI/Compose，无需引擎运行 |
| `corepack pnpm test:docker` | 需要 Docker 引擎及已构建的迁移镜像，通过 `MIGRATION_TEST_IMAGE` 指定；验证非 root 迁移工具完全断网可用 |
| `corepack pnpm verify` | 常规检查统一入口，按 lint → 测试 → 类型 → 构建 → 产物 → 备份 → 工具顺序；不包含 `test:docker`、真实数据库、浏览器或恢复演练 |
| `corepack pnpm test:integration` / `corepack pnpm test:auth` | 真实 PostgreSQL 业务 / 认证测试，必须显式设置专用 `TEST_DATABASE_URL` |
| `corepack pnpm test:e2e:chromium` / `corepack pnpm test:e2e:webkit` | 已运行的隔离服务、测试账号与对应浏览器 |
| `corepack pnpm test:restore` | 两份专用数据库、附件目录、PG 客户端和 `SMOKE_*` 环境变量 |

小改动默认只运行受影响的测试文件/目录和必要类型检查，不要每次修改后重复全量。`corepack pnpm test:changed` / `check:changed` 通过 Turbo 选择相对 HEAD 的未提交改动及消费者；已提交改动需显式指定比较基点。根级运维/工具检查不在该入口中，按改动运行 `test:backup` / `test:tooling`。具体选择矩阵见测试与环境说明。

先运行与修改相关的测试，例如：

```bash
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/editor/document-editor.test.tsx
```

功能或缺陷修复应验证可观察行为及关键失败路径，避免只匹配实现文本或检查函数存在。文档改动核对路径、链接、命令语法及图示即可，不必为此跑全套应用测试。

跨包交付、合并/发布前使用适当的完整检查；检查通过后，只在新增改动或未解决失败需要时重跑受影响部分。不要为减少数量删除验证不同边界的单元、数据库与浏览器用例；优先复用准备代码和参数化状态矩阵。测试和类型检查已禁用 Turbo 缓存。若还需绕过构建缓存：

```bash
corepack pnpm exec turbo run test check build --force
corepack pnpm test:artifact:built
corepack pnpm test:backup
corepack pnpm test:tooling
```

按影响范围追加数据库、认证、浏览器或真实恢复验证。区分类型/单元测试、真实 PostgreSQL、浏览器、容器运行和人工输入法证据；报告实际执行结果、跳过项和环境限制，不将历史报告或缓存命中当成当前重跑。

## 环境与数据保护

- 数据库测试只通过根入口使用专用 `TEST_DATABASE_URL`，不回退日常 `DATABASE_URL`。先建立并迁移独立测试库；认证与业务集成使用不同数据库，避免所有者初始化和测试数据互相影响。初始结构集成测试还会创建并删除自己随机命名的数据库，需要测试角色具备 CREATEDB 权限；不得因此扩大到删除其他数据库，也不要给生产角色照搬测试权限。
- Playwright 不启动服务。Chromium 与 WebKit 使用各自的新数据库、附件目录和账号状态；固定名称用例需要重新完整运行时换新环境，不清空日常数据。登录辅助仅对真实 429 按 `Retry-After` 有界等待，不降低生产限流来通过测试。
- 测试与生产共用 `compose.yaml`，分别使用 `.env.test.example` / `.env.production.example` 所示环境配置。Compose 提供 HTTP 入口，Cloudflare 公网 HTTPS 与回源保护由部署侧管理；不要重新引入重复的生产 Compose 或证书管理配置。
- 日常热更新数据库使用 `compose.dev.yaml`，端口绑定 `127.0.0.1:54329`。已有卷由 Compose 项目名区分，切换项目出现空库时先检查项目名，不能据此重置数据。
- 不把例示密码用于共享环境，不提交 `.env` 或真实凭据。不要为解决当前任务而擅自重启 Docker Desktop、删除已有容器/卷、清理用户附件或测试数据库；复用当前会话明确授权的范围。
- 备份前暂停所有 API 写入，联合备份 PostgreSQL 与附件。恢复仅接受空数据库及空或不存在的附件目录（S3 使用空目标前缀和条件创建，禁止覆盖），恢复前不运行迁移/bootstrap；具体顺序依运维手册执行。

## 交付与文档

- 功能、命令、目录、公开契约或部署行为变化时，同步对应文档与图示；不要在本文件固定测试数量、临时环境地址或阶段完成状态。
- 完成前检查差异与 `git diff --check`；交付时说明修改内容、验证结果和仍有的限制。
- 新提交遵循[Git 提交规范](docs/commit-convention.md)：使用 Conventional Commits 英文类型和中文摘要；已有英文历史不重写。
- 用户要求提交时，只暂存本次任务的文件或差异；提交不等于推送。合并、推送、部署和清理按当前会话授权执行，不把无关本地修改带入交付。
- 已授权清理工作树时，先确认目标分支已合并，检查未提交、未跟踪以及被忽略的文件，并核实运行服务是否依赖该目录。审查记录等必要本地产物应先归档并校验，凭据和诊断资料不提交 Git。存在未合并提交、未提交代码或归属不明数据时暂停；不得强制删除。核实后只清理指定工作树及已合并分支，检查 `main`、其他工作树和运行服务未受影响。
