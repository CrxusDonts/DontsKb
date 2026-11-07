# 测试与运行环境

测试与业务源码分开存放；本文件是当前操作入口。历史阶段计划/报告保留当时的文件路径与验证记录，不作为现行执行指令。

## 测试目录

```text
apps/api/
  src/                  业务源码与数据库迁移
  tests/
    unit/               领域、应用、适配器的快速测试，按模块镜像目录
    http/               进程内 Nest HTTP 行为与 OpenAPI 契约，不是全栈 E2E
    integration/        真实 PostgreSQL 与认证集成
    artifact/           构建产物启动验证
    support/            测试辅助代码
apps/web/
  src/
  tests/unit/           组件、交互、状态与客户端逻辑
  tests/e2e/            真实浏览器访问完整服务
    support/             仅 E2E 使用的登录与限流调度辅助
  tests/support/        浏览器模拟环境与公共准备
packages/*/
  src/
  tests/unit/           包契约与实现行为
  tests/fixtures/       仅测试使用的样本（按需建立）
tests/tooling/          测试入口、浏览器选择、Compose 与目录边界
tests/operations/       备份/恢复脚本验证
scripts/                可执行的开发/运维工具，不混放测试文件
```

API 和 editor 的测试使用独立的 no-emit TypeScript 配置；生产构建只编译 `src/`。Web 同时检查业务和测试类型，但只打包应用入口。`packages/shared` 目前无测试，不为凑数量添加空测试。

## 按影响范围验证

小改动不要求每次执行全量测试。按下面的顺序扩大范围，已经通过的检查只在新增改动或未解决的失败需要时重跑：

| 改动 | 日常验证 | 扩大验证的条件 |
| --- | --- | --- |
| 单个函数或组件 | 对应测试文件；需要时检查所属包类型 | 改到多个消费者或公共契约 |
| 一个业务模块 | 该模块测试目录 + 所属包 check | 状态/事务/认证边界改变 |
| 共享 editor、shared 或 api-client | `test:changed` + `check:changed` | 跨包交付使用 `verify`，再补相应专项 |
| 保存、导航、输入/撤销交互 | 定向组件测试 + 对应真实浏览器夹具 | 不以 jsdom 代替原生事件顺序证据 |
| 数据库写入、投影、历史恢复 | 专用测试库中的相关 integration | 不对日常库跑集成测试 |
| 备份/运维脚本、Compose | `test:backup` / `test:tooling` | 改动字节传输或恢复边界时补真实演练 |
| 纯文档 | 核对路径、链接、命令/图示 | 不运行无关应用测试 |

外部 PG 部署配置改动运行 `test:tooling`（含自部署/外部模式的真实 Compose 解析及部署预检失败保护）、API 的 `tests/unit/scripts/preflight-database.test.ts` 和 API 类型检查。备份镜像通过 `--build-arg POSTGRES_MAJOR_VERSION=16` 构建后，使用该镜像内的 PG 16 工具对两份独立测试库执行 `scripts/restore-smoke.mjs`；仅构建成功不能代替实际恢复。PG 16 业务/认证验证仍通过根 `test:integration` / `test:auth` 入口，使用各自独立的 `TEST_DATABASE_URL`，不接入生产云库。

```bash
# 最小反馈：指定文件或目录，真正执行测试
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/documents/document-departure.test.ts
# 未提交的工作区改动（含暂存、未跟踪文件）及其消费者
corepack pnpm test:changed
corepack pnpm check:changed
# 查看自动选择范围，不执行测试
corepack pnpm test:changed --dry=json
# 已提交的一个或多个改动：显式选择比较基点
corepack pnpm exec turbo run test --filter='...[origin/main]' --concurrency=2
```

`test:changed` 使用 [Turbo 原生 Git/依赖筛选](https://turborepo.dev/docs/reference/run#--filter)，基点固定为 `HEAD`，不是“上一次测试通过的时间”。工作区干净时不运行测试；已提交后应显式指定比较基点。修改 Web 不再连带运行其所有依赖包的测试；修改 editor 会包含 API 和 Web 消费者。根 package/锁文件/Turbo 配置及全局类型配置变更会保守扩大到全包。`check:changed` 还会检查选中包的依赖类型，因此可能比测试范围更广。

`check:deprecations` 使用 TypeScript suggestion diagnostics 的 `reportsDeprecated` 标记扫描 Web `tsconfig` 中的项目源码和测试，不用文本匹配推测 API，也不把依赖声明文件内部的弃用标记当成项目引用。项目以现代浏览器为基线，不为已弃用的旧浏览器兼容 API 设置例外；该检查不扫描未被 Web `tsconfig` 纳入的文件，也不能替代类型检查。

这是包级快速筛选，不是完整验收：根级 `scripts/`、`ops/`、`tests/operations/`、`tests/tooling/` 的专用检查不在其中，仍按上表执行。未选到包不代表这些改动无需验证。

### Web 测试环境

Web 保留原有功能目录，并按运行环境分为两个 Vitest project：`logic` 运行 `.test.ts`，默认 Node；`components` 运行 `.test.tsx`，使用 jsdom。少数需要 DOM 的协议/编辑器 `.test.ts` 用文件头 `// @vitest-environment jsdom` 显式声明，按需加载 DOM setup。纯逻辑测试不再为每个文件启动浏览器模拟环境。并发上限为 2，保留测试隔离。纯逻辑测试使用默认 5 秒超时；jsdom 组件交互测试使用 15 秒预算，以容纳真实防抖计时、路由跳转与编辑器反复挂载在共享 CI 上的耗时，具体行为断言及等待条件保持不变。

```bash
corepack pnpm --filter @dontskb/web exec vitest run --project=logic
corepack pnpm --filter @dontskb/web exec vitest run --project=components
# 开发时监听指定文件；不是每次键入都跑全仓库
corepack pnpm --filter @dontskb/web exec vitest tests/unit/features/documents/document-departure.test.ts
```

共享准备代码优先放对应 `tests/support`；相同状态矩阵用参数化用例。单元、数据库、浏览器用例即使描述相似，也可能各自验证不同边界，不按数量直接删除。测试和类型检查禁用 Turbo 缓存；它们依赖的 SDK 构建仍可复用缓存。`verify` 保留全量入口：先运行 lint、只读格式与 Web 弃用检查，再运行测试、类型、构建和 `test:artifact:built`，避免产物检查再次构建；独立 `test:artifact` 仍会先构建。

### 部署 CI 的增量验证

`deploy-production.yml` 使用 `scripts/ci-verify.mjs`，从同一工作流最近成功、且属于当前提交祖先的 `main` SHA 比较到当前提交，再用 Turbo 原生 Git/依赖图选择改动包及消费者。中间失败或跳过的提交仍在比较范围内。没有可用基点、查询失败、锁文件/全局配置/CI/根脚本等未知输入变化时回退全量；手动运行默认勾选 `full_verify`，可用于完整复核。

| 改动 | CI 验证和交付 |
| --- | --- |
| Web | Web 单元测试及依赖类型检查、弃用检查、Web 打包；不运行无关 API/SDK 产物或 CLI 安装器测试 |
| API | API 单元/HTTP、类型、构建、已构建产物和备份保护测试 |
| 共享包 | 改动包及消费者测试；检查与构建依赖由 Turbo 图补齐 |
| CLI / 扩展 | 相关包验证及专用工具检查；没有生产应用改动时跳过 SSH 部署 |
| ops / Compose / 运维测试 | 备份及工具保护检查，然后按需要部署；不连带运行无关应用测试 |
| docs / README / AGENTS | lint、格式检查；没有其他改动时跳过应用验证和部署 |

类型检查通过后，CI 对 Web 使用 `build:bundle`，省去 `build` 中第二次 `tsc`；日常独立 `build` 仍包含类型检查。API 和 SDK 仅在被选中时运行产物检查。工具检查保留部署、配置、架构和测试入口保护，CLI 安装器/发布及扩展发布检查只在对应包变化、工具测试自身变化或全量模式下执行。CLI 和扩展发布流程各自运行完整的客户端与 SDK/api-client 单元测试及类型检查；扩展的 `main` 分发仅由相关路径触发，版本 tag 和手动分发仍会验证并生成 ZIP/校验和。

服务器 Docker 构建、迁移、按迁移触发的备份及最终健康检查继续执行。这里不使用 CI 缓存替代数据库或真实浏览器验收，也不把 CI 的 Node/Web 产物当成生产镜像。

### 架构边界回归

- `tests/tooling/api-boundaries.test.mjs` 检查 domain/application 依赖以及跨模块私有基础设施引用。
- API 的 `document-tree-metadata.test.ts` 验证树查询不加载无关正文，树写入不重建正文投影。
- Agent 的 store/service 测试覆盖定向控制、旧提案重放、历史分页及停止接单/收尾；真实数据库用例验证无关历史运行未被锁定。
- Agent 恢复回归覆盖审批响应丢失与前端重挂载、完整验收/旧目标/交付/回执、无建议稿租约丢失和排队撤销、同事务 snapshot cursor 与未落最终消息的文本。PostgreSQL 集成覆盖旧 check 从已落助手消息恢复最终交付事实，保留 unmet 阻断，以及旧 checkpoint 历史表存在性；Pi 打开观测仅数字提交数、UTF-8 字节数、耗时。应用恢复目前验证的是中断后手动创建新 Run，不能将引擎同 requestId 测试描述为应用自动宿主接管。
- 附件 integration 覆盖 `0015` 老数据回填、未知格式阻止清理、历史/回执引用保留和并发清理。需要显式专用 `TEST_DATABASE_URL`；S3 生命周期用例另需隔离对象存储。
- `auth-identity-fixture.spec.ts` 使用 Chromium 与隔离 HTTP 夹具验证跨标签登录替换、正常轮换以及收集草稿账号隔离。夹具证明浏览器状态隔离，不替代生产认证或物理中文输入法验收。

## 常用命令

要求 Node.js >=22.22、Corepack、仓库固定的 pnpm 11.25.0。

| 命令 | 范围与前提 |
| --- | --- |
| `corepack pnpm test` / `test:unit` | 快速包级测试，含进程内 HTTP；不需要数据库或 Docker |
| `corepack pnpm check` | 业务与测试类型检查 |
| `corepack pnpm check:deprecations` | TypeScript 语义级 Web 弃用 API 检查；无需浏览器或数据库 |
| `corepack pnpm lint` | Biome 静态检查：领域层和应用层依赖边界、未使用导入与变量；不需要数据库或 Docker |
| `corepack pnpm format:check` | 只读检查 Biome 格式；不修改文件 |
| `corepack pnpm test:integration` | 真实 PostgreSQL；必须设置 `TEST_DATABASE_URL` |
| `corepack pnpm test:auth` | 真实认证；必须设置独立的 `TEST_DATABASE_URL` |
| `corepack pnpm test:artifact` / `test:artifact:built` | 前者先构建，后者验证已构建的 Node API 与 SDK 产物 |
| `corepack pnpm test:backup` | 本机备份格式、校验和恢复安全边界；无需 Docker |
| `corepack pnpm test:tooling` | 包含真实 Compose 配置解析；需要 Docker CLI/Compose，不需要引擎运行 |
| `corepack pnpm test:docker` | 设置 `MIGRATION_TEST_IMAGE` 为已构建的迁移镜像；验证普通用户在完全断网时能运行固定版本迁移工具，需要 Docker 引擎 |
| `corepack pnpm test:restore` | 真实 dump/restore；需要两个专用数据库、PG 工具及全部 `SMOKE_*` 环境变量 |
| `corepack pnpm test:e2e:chromium` / `test:e2e:webkit` | 已运行的完整服务、隔离测试账号和对应 Playwright 浏览器 |
| `corepack pnpm verify` | 静态检查、快速测试、类型、构建、产物、备份逻辑、工具配置；不包含真实数据库/浏览器/恢复演练 |

日常可以只运行一个文件：

```bash
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/editor/document-editor.test.tsx
```

Markdown 转换样本位于 `packages/editor/tests/fixtures/markdown/`。`clipboard-flow.spec.ts` 同时在隔离浏览器页面运行独立转换器，并通过真实系统剪贴板验证网页、Markdown、选区 URL、代码块、undo/redo 和保存重载。`support/clipboard.ts` 用真实按钮点击写入测试样本，再按 Cmd/Ctrl+V；Chromium 授予剪贴板权限，WebKit 使用受信任用户激活，不 mock `navigator.clipboard`。这些测试会覆盖系统剪贴板为测试样本；不读取或记录用户原有剪贴板内容。物理中文输入法验收仍需单独执行。

测试与类型检查已禁用缓存。仅在核查冷构建、缓存异常或新增构建输入时强制重建；已有构建后直接验证产物，再按影响范围补专项：

```bash
corepack pnpm exec turbo run test check build --force
corepack pnpm test:artifact:built
corepack pnpm test:backup
corepack pnpm test:tooling
```

## 数据库和浏览器隔离

编辑器布局专项使用真实 Web 组件和内存正文，不登录、不连接数据库。先启动 Vite 开发服务，再运行下列命令；将 `E2E_BROWSER` 换为 `webkit` 可验证另一引擎，`all` 同时运行两种引擎。此夹具仅由开发服务器提供，常规完整栈 E2E 默认跳过这些文件。

```bash
E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://localhost:5173 E2E_BROWSER=chromium \
  corepack pnpm --filter @dontskb/web exec playwright test editor-controls-layout.spec.ts editor-block-states.spec.ts page-creation-layout.spec.ts sidebar-layout.spec.ts mermaid-layout.spec.ts outline-layout.spec.ts
```

该专项覆盖桌面、窄屏和横屏的块操作区域、菜单边界与滚动、键盘焦点、复制/撤销及侧栏关闭；也检查长页面名的单行省略、悬停与聚焦提示、提示关闭及正文标题随宽度换行；块状态检查覆盖嵌套文字块空白提示、代码横向滚动、图片显示、附件失败布局及只读状态。附件字节边界使用内存样本，组件与 Blob 生命周期沿用真实实现；不替代真实保存、附件上传或物理触屏/输入法验收。

`capture-composer-modal.spec.ts` 的图片持久化用例在 WebKit 使用 `support/capture-file-context.ts` 创建独立临时 persistent profile：当前 macOS runner 的默认临时 context 原生 IndexedDB 无法写入 Blob/File，使用普通 profile 后原保存流程通过。Chromium 和其他 WebKit 用例仍使用默认 context；业务草稿存储和断言不变。所有 API 均拦截为合成数据，trace/HAR 关闭；测试结束只关闭和删除本次创建的 profile，不使用真实浏览器账号目录。该环境差异与验收结果见[Stitch 改版验收](design/stitch-redesign-acceptance.md)。

`mermaid-layout.spec.ts` 使用真实 Mermaid 渲染库和内存正文，覆盖中文流程图、时序图、源码切换、真实键盘编辑及撤销重做、语法错误恢复、只读与窄屏显示。`outline-layout.spec.ts` 使用真实路由和内存 API 的长文档，验证详情吸顶、独立滚动、收起入口，以及检查点请求悬挂时仍可立即、重复定位到标题；手机跳转后收起详情浮层。这些夹具不会写入日常数据库。

`table-editing-layout.spec.ts` 同样使用内存编辑器夹具，覆盖真实系统剪贴板中的 Markdown/HTML 表格粘贴与跨编辑器复制、行列增删、单元格 Tab 导航、列宽拖动、只读布局、多块转换的单次撤销，以及桌面/手机的更多菜单边界。运行前需启动 Vite，使用 `E2E_LAYOUT_FIXTURE=true`；该专项不替代真实数据库保存与历史恢复验收。

侧栏专项覆盖鼠标拖拽调宽、持久化、键盘微调、取消与重置，以及深层树在隐藏滚动条后的横向/纵向滚动、固定顶部入口和窄屏边界。

创建页面专项在隔离浏览器上下文使用内存 API 和真实路由、查询缓存及页面组件，覆盖缓慢后续读取时的画布连续性、页面行内子页面入口与失败重试，不会创建日常数据库中的页面。

`signed-images-layout.spec.ts` 使用相同的 `E2E_LAYOUT_FIXTURE=true` 开关：真实图片组件请求临时跨源 HTTP 服务，验证直接 URL 展示、同 URL 重新授权后的原生重载、刷新、只读预览和退出清理，并检查 Cookie/Authorization/Referer 未发送。授权响应使用合成数据，不替代 `direct-assets.spec.ts` 的真实 S3 签名端到端验收。

先创建专用测试库，再迁移。迁移命令不会创建或删除数据库；集成套件中的初始结构回归会创建、迁移并删除它自己随机命名的数据库，因此测试角色还需要 CREATEDB 权限：

```bash
DATABASE_URL="${TEST_DATABASE_URL:?请设置专用测试库}" corepack pnpm --filter @dontskb/api db:migrate
corepack pnpm test:integration
```

认证测试也使用专用、已迁移的库，建议与集成测试分开。根入口只接受 `TEST_DATABASE_URL`，不会回退到可能指向生产的 `DATABASE_URL`。不要绕过根入口把日常开发/生产库交给测试。

浏览器测试通过界面创建数据；每个引擎使用独立的新数据库、资源目录和账号状态，固定名称业务用例失败后也要换新环境再完整重跑，不能清空或复用受污染的库。Playwright 不会替你启动服务器。先安装所需浏览器，设置 `E2E_BASE_URL`、`E2E_EMAIL`、`E2E_PASSWORD` 后执行；`E2E_BROWSER=all` 只适合两个项目确实指向各自隔离后端的编排环境，否则应分别运行 Chromium 与 WebKit 命令。

E2E 通过真实 `/api/v1/auth/login` 界面登录，不注入 Cookie。共享辅助只在真实返回 429 时按 `Retry-After` 做最多两次、总计 125 秒的测试调度等待；401、5xx 和业务写入都不重试，也不修改生产限流。测试需要直接调用 API 时，从同源、已授权的浏览器业务请求临时取得访问 JWT，并交给测试专用原生 Node fetch client；client 固定 HTTP(S) origin，只接受同源 `/api/` 目标，逐请求显式发送 Bearer、不发送 Cookie、拒绝重定向，并把 transport/JSON 失败替换成不含原始 cause 的静态诊断。不得用 Playwright `page.request` 携带凭据，因为它的失败 step 可能回显 Authorization。JWT 不写入 storage、测试报告或产品全局变量。默认验证 TLS，仅本机自签名测试可显式设置 `E2E_IGNORE_HTTPS_ERRORS=true`。浏览器引擎自动化能证明持久登录、布局与资源字节，但不能替代物理中文输入法和人工写作体验验收。

`assets-flow.spec.ts` 专用于 local 模式，验证 multipart 上传与受保护内容读取；`direct-assets.spec.ts` 专用于 s3 模式。两者应分别在隔离的 Chromium/WebKit 环境运行，不能用一种模式的跳过代替另一种模式的验收。

`direct-assets.spec.ts` 在 s3 浏览器环境验证真实 PUT/GET、签名请求头、凭据隔离、服务端 SHA-256、下载字节、历史预览/恢复和退出取消；local 环境明确跳过直传用例。WebKit 可能不提供 File PUT 的 `postDataBuffer`，此时载荷证据使用后端 SHA-256 与下载原始字节，仍验证真实请求头。可选 `E2E_EXPIRED_ASSET_GRANT_PATH` 指向私有 JSON 夹具 `{ assetId, asset: { filename, mimeType, size }, url }`：资产必须已激活且属于该隔离环境，url 必须是真正过期的该 PNG 的 S3 GET 签名。该用例只替换一次读取授权响应，真实 S3 返回 403 后客户端重新向后端申请；这属于注入真实过期签名的故障验证，不能称为浏览器等待完整 TTL。夹具含短期能力信息，禁止提交或附加到报告；trace/HAR 保持关闭。

认证 E2E 明确关闭 Playwright trace：trace/HAR 的网络记录会保留完整请求头，包括 Bearer 凭据，不能作为失败产物保存，也不要添加环境变量或命令行 opt-in 重新启用。失败时保留 `screenshot: 'only-on-failure'`、Playwright 的无凭据错误上下文和已脱敏的服务端 method/path/status 记录；分享旧诊断产物前必须将它视为可能含凭据的敏感文件。

断言失败文本也属于测试产物。不得把 localStorage 原值、完整 origins、Cookie 或 Authorization 字符串直接传给 Playwright matcher；认证 E2E 应使用共享的凭据安全断言，只向 matcher 传递布尔结果和静态诊断。刷新存储解析失败时只报告固定错误，不拼接原 JSON。相应单元回归使用合成凭据强制触发每条失败路径，并验证安装中的 Playwright `expect` 不会在错误消息中回显这些标记。

真实备份恢复及仅含枚举的空库保护测试见[运维说明](operations.md)。后者使用**尚未迁移的空库**，明确设置 `BACKUP_TEST_DATABASE_URL` 后运行 `node --test tests/operations/backup-postgres.test.mjs`，不会自动删除该库。

## 同一套 HTTP Docker

```bash
# 本地整套运行，显式使用仅限本机的测试模板，入口 http://localhost:8080
docker compose --env-file .env.test.example up -d --build

# 测试环境：先复制模板并修改端口、项目名和凭据
cp .env.test.example .env.test
docker compose --env-file .env.test config --quiet
docker compose --env-file .env.test up -d --build

# 生产环境：替换所有占位值，公开 HTTPS 由 Cloudflare 提供
cp .env.production.example .env.production
chmod 600 .env.production
docker compose --env-file .env.production config --quiet
docker compose --env-file .env.production up -d --build
```

两个环境共用构建文件、服务拓扑和生产运行模式；通过环境变量区分公开地址、HTTP 监听地址/端口、数据库凭据、`BETTER_AUTH_SECRET`、独立的 `JWT_SECRET`、备份目录和 Compose 项目名。独立项目名隔离 PostgreSQL 与附件卷。默认凭据仅限本机测试，不能直接用于共享/生产环境。Cloudflare 到源站的 HTTP 链路不是自动加密的，接入方式和防火墙由部署侧负责。

本机热更新先运行 `corepack pnpm dev:infra`：根 `.env` 提供本地 PostgreSQL 和 MinIO 配置，独立的 `compose.dev.yaml` 固定在 `dontskb-dev` 项目中启动两项持久化基础设施，等待就绪后幂等初始化本地私有 Bucket。PostgreSQL 绑定 `127.0.0.1:54329`；MinIO S3 API / 控制台默认绑定本机 `59020` / `59021`。复制 `.env.example` 为 `.env`，填写两个独立认证密钥及 MinIO 随机密码，保持 `POSTGRES_*` 与 `DATABASE_URL` 一致；首次执行迁移和所有者初始化后，再运行 `corepack pnpm dev` 启动本机 API 3000 和 Web 5173。

`dev:infra:status` 查看状态，`dev:infra:stop` 停止基础设施并保留数据卷，`dev:db` 保留为只启动 PostgreSQL 的兼容入口。本地基础设施配置不再是完整部署的覆盖文件；不要组合 `compose.yaml` 与 `compose.dev.yaml`。完整栈继续使用 `compose.yaml`，不暴露数据库/API/Web 宿主机端口。完整栈中的 migrate 成功后退出（Exit 0）是正常状态。

开发模板默认通过 MinIO 使用 S3；未设置 driver 时 API 仍回退 local。运行 MinIO 不会修改已有应用配置；需要在独立空测试库的服务环境中显式设置 `ASSET_STORAGE_DRIVER=s3` 和本机 S3 参数，见 [开发指南](development.md)。浏览器测试继续使用独立数据库与前缀，不通过切换日常数据库的 driver 来隔离测试；MinIO 的 CORS 必须包含实际测试 Web 源。HTTP loopback endpoint 只供本机 development/test API 使用，不能替代生产 HTTPS 要求。

常规启动不删除已有数据。已确认隔离的测试可运行、修复并重跑受影响用例，无需逐步确认；清理范围来自当前会话对具体资源的授权，不能继承历史重置许可或使用全局 prune。`docker compose config` 成功只证明配置可解析。

## 数据库基线

基线为 `0000_init.sql`，后续结构变更使用增量迁移；完整迁移链以 `apps/api/src/db/migrations/` 与 Drizzle journal 为准。重复迁移应保留业务数据，初始结构测试验证空库启动、约束、搜索与幂等性。发现不兼容的旧迁移链时，先核对实际迁移账本及数据归属，再制定迁移方案，不直接重建日常库。

一次性环境整理与旧链处理记录见[历史环境验收](superpowers/reports/2026-09-06-test-environment-hygiene.md)，不能视为当前操作指令或授权。当前认证与图片请求行为分别见[认证生命周期](operations.md#authentication-lifecycle)和[附件 API](assets-api.md)。

## S3 运维验证

`corepack pnpm test:backup` 包含便携归档兼容、active 清单与校验、非空目标、部分恢复失败、S3 配置及条件写入的快速测试。内置 HTTP 夹具验证 SDK 传输边界，不代表真实 SigV4 或 R2 验收。

真实运维 smoke 位于 `tests/operations/s3-restore-smoke.mjs`。准备已迁移且无业务数据的专用源数据库、完全空的目标数据库、两个空且互不包含的 S3 前缀，以及可写的新备份路径。脚本会保留所有夹具及失败目标，不创建、清空或删除数据库。除源和目标外还使用目标前缀去掉尾部 `/` 后追加 `-partial` 的独立兄弟前缀验证部分失败，也必须为空。完整变量与镜像调用见[运维手册](operations.md#s3-restore-smoke)。

该 smoke 在实际运维镜像中验证 active 与只存在历史中的附件、未完成/无关对象排除、真实 `pg_dump`/`pg_restore`、恢复后字节及迁移账本、非空拒绝和条件写入；执行真实清理 CLI，比较只读预览前后状态，持有 PostgreSQL 行锁验证 execute 跳过，并验证精确删除与幂等重试。真实 R2 的 CORS、签名请求头、权限与条件写入仍需独立部署验收。

## 内容导出与应用内剪贴板

选择页面导出需要同时验证选择范围、归档内容和 Web 保存顺序。API 的 exports 单元/HTTP 测试实际解压 ZIP，检查空选择、失效与跨工作区页面、子树去重、100/101 页面边界、包含 ZIP 元数据的 20 MiB 边界、同名页面、所选内链与未选原站链接、附件去重和字节校验、转换告警与未授权。PostgreSQL reader 测试通过根 `test:integration` 入口在专用库验证工作区隔离、有效页面过滤、选择范围、标签和当前正文快照；无关超大或未知格式页面不得影响所选页面的导出。导出不会修改正文修订、历史或附件；可用系统 `unzip -t` 和独立 ZIP 读取器补充校验。

`workspace-export.spec.ts` 浏览器导出测试必须使用各引擎独立的服务、数据库和账号，确认尚未自动保存的最后一次修改先提交再进入 ZIP，并检查下载后可继续编辑和撤销。`clipboard-flow.spec.ts` 应用内剪贴板测试使用真实系统复制/剪切/粘贴，覆盖图片、附件、内部链接、跨页面新块 ID 和 undo/redo；外部、跨工作区和无法识别的载荷继续安全降级。系统剪贴板是机器共享资源，因此 Chromium/WebKit 剪贴板测试必须顺序执行，也不要与其他操作系统剪贴板的任务同时运行。

这些新增路径沿用既有 trace/HAR 关闭与凭据安全 HTTP 客户端。MinIO 导出字节验证证明本机 S3 读取与归档路径，不能代替真实 R2 或物理中文输入法验收。

编辑工具栏可通过 `E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://localhost:5173 E2E_BROWSER=all corepack pnpm --filter @dontskb/web exec playwright test format-toolbar-layout.spec.ts` 在隔离夹具中验收。覆盖桌面/手机宽度、选区格式与链接、颜色的原生剪贴板复制、工具栏收起及吸顶；不写日常文档。

文档内查找、折叠块、对齐与表格合并/拆分使用同一夹具的 `writing-extensions-layout.spec.ts`，`?writing` 提供有隐藏命中的折叠内容。浏览器检查真实焦点、隐藏内容展开、替换独立撤销、桌面/手机布局、大纲定位及单元格身份；共享包和 Web 单元测试检查版本 5 校验、旧版迁移、搜索/链接/附件投影、剪贴板及 Markdown 降级。此类夹具不包含真实数据库保存或物理输入法验收。

## 回收站与批量导入

回收站测试需要验证子树删除、同批次恢复、此前独立删除的后代保留、原父页面不可用时回退，以及修订冲突。真实 PostgreSQL 验证状态、正文、标签、历史、资源引用和搜索之间的一致性；增量迁移还需在已有基线数据的专用库上运行。

导入测试覆盖多 Markdown、导出 ZIP、普通目录 ZIP、路径与体积限制、资源缺失及内容签名失败。预览前后比较数据库，确认无写入；提交后检查全新页面/块/附件 ID、包内链接映射、精确附件字节、初始历史与标签。数据库失败不得留下半批页面。

浏览器使用独立账号与数据库验证先保存再删除、恢复及导入预览/确认。失败诊断沿用凭据安全 HTTP client，关闭 trace/HAR；本机 MinIO 的实际导入与导出字节验证不等于生产 R2 全流程验收。

### 富媒体与分栏交互

`rich-media-fixture.spec.ts` 使用生产图片/分栏 NodeView 和页面预览组件，验证桌面并排、375px 堆叠、鼠标调宽、一次撤销、键盘及触屏预览。`diagrams-fixture.spec.ts` 使用真实 iframe/postMessage 和内存附件 API 验证图表保存失败、重试与取消；`/tests/e2e/fixtures/diagrams.html?official` 可人工验证官方在线画布加载与导出。它们不会写入日常数据库，不能替代真实 S3 上传或数据库保存验收。

```bash
E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://localhost:5173 E2E_BROWSER=all \
  corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/rich-media-fixture.spec.ts tests/e2e/diagrams-fixture.spec.ts
```

## 侧栏稳定性与暖白界面

`E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://127.0.0.1:5180 E2E_BROWSER=all corepack pnpm --filter @dontskb/web exec playwright test sidebar-layout.spec.ts` 使用已经运行的 Vite 服务和内存夹具。覆盖 375/667/833/1440 宽度、调宽、深层标题、慢加载与失败期间 DOM/滚动/折叠保留、方向键导航、指针调整层级及收起后恢复。`page-creation.html?sidebar` 可人工查看暖白侧栏。此夹具不访问日常数据库，不代替真实服务器写入或物理中文输入法验证。

## 编辑内容保留与离开保护

`divider-fixture.spec.ts` 在真实编辑器中验证段落、标题和列表首/中/尾插入分隔线保留文字、blockId 唯一以及单次撤销。`departure-fixture.spec.ts` 使用真实 IndexedDB（注入写入失败）、原生浏览器历史和生产路由，验证跳页、新建、后退、前进、退出登录必须经用户明确放弃才丢弃未持久化内容，以及新建等待期间标题/正文禁止编辑。文档 API 与会话使用内存替身，不访问日常数据库或真实账号。

```bash
E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://localhost:5173 E2E_BROWSER=all \
  corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/divider-fixture.spec.ts tests/e2e/departure-fixture.spec.ts
```

先运行指定地址的 Vite；Playwright 不负责启动服务。跳过上述夹具时不能把普通单元测试通过视为原生浏览器历史、焦点或撤销已验证。


## 内容变更基础专项

纯操作内核：`corepack pnpm --filter @dontskb/editor exec vitest run tests/unit/content-operations.test.ts`。
HTTP 契约：`corepack pnpm --filter @dontskb/api exec vitest run tests/http/modules/knowledge/interfaces/http/document-changes.controller.test.ts tests/http/openapi.contract.test.ts`。
数据库使用专用 `TEST_DATABASE_URL`，迁移后通过根入口运行 `corepack pnpm test:integration tests/integration/modules/knowledge/infrastructure/document-changes.integration.test.ts`；用例覆盖同时重试、修订竞争、预览零写入及成功回执落库失败的整事务回滚。
外部修订浏览器 fixture 使用独立 Web 服务，通过 `E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://127.0.0.1:5187 E2E_BROWSER=chromium corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/external-revision-fixture.spec.ts` 验证（先在该地址启动 Vite）；不需要登录或后端，仍遵守浏览器测试环境隔离规则。

### SDK 隔离验证

SDK 单元测试和类型检查纳入 Turbo；`test:artifact:built` 同时验证 SDK 的 NodeNext 声明和独立 Node 导入。真实 PostgreSQL/local/MinIO 流程单独执行，见 [SDK 集成验证](../packages/sdk/tests/integration/README.md)，不得回退日常 `DATABASE_URL`。

## 内置助手的关键验证

快速检查设置的密钥脱敏、运行队列、审批与未知回执恢复：

```bash
corepack pnpm --filter @dontskb/api exec vitest run tests/unit/modules/settings tests/unit/modules/agent
corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/settings tests/unit/features/agent
```

关系存储的约束、定向写入、检查点恢复，以及页面预览回滚与幂等回执使用专用 PostgreSQL；先迁移测试库，再通过根入口运行：

```bash
TEST_DATABASE_URL='<专用测试数据库>' corepack pnpm test:integration tests/integration/modules/agent/infrastructure/
```

已有 Agent 数据的升级回归：`corepack pnpm test:integration tests/integration/agent-harness-upgrade.integration.test.ts`。必须设置专用 `TEST_DATABASE_URL`，其测试账号需要 `CREATEDB` 权限。用例创建独占临时数据库，迁移至 0013、写入旧运行和消息，再运行 0014；核对历史保留、字段回填及非空约束。结束时只删除本用例创建的数据库，不修改传入的测试库。空库迁移通过不能替代这项升级检查。

该目录验证 Pi Durable 1.0.4 的官方 Storage conformance、提交原子性、恢复序号、持久 ID、宿主 fencing、过期投影拒绝和无损 Unicode 日志；引擎测试使用真实 Harness 与模拟模型传输覆盖多轮、重复 Run 和 PostgreSQL 重开。`0020` 状态迁移回归核对旧运行中断、fencing 失效以及业务 Task/待确认建议稿保留。旧 Pi 执行历史不转换，不属于新版恢复来源；遗留应用 checkpoint 用例只覆盖仍存在的业务存储边界。

`pi-agent-engine.test.ts` 使用官方内存 Storage 验证 safe/unsafe 工具恢复、稳定调用身份、单 Run 预算、上下文及图片投影、观察者断开、用户停止和最终回答。故障注入覆盖验收 memo 提交后宿主丢失、恢复答案变化、关键钩子异常以及同 Run 再进入，防止未经验收的持久回答被当成完成结果。

`corepack pnpm --filter @dontskb/api test:agent-eval` 默认离线运行 Task 契约与业务工具夹具检查，不读取 `.env`，真实模型场景明确 skip。`--real` 才从本地 `.env` 解析 `DEEPSEEK_API_KEY`，使用官方 `https://api.deepseek.com` 与 `deepseek-flash`；可用 `AGENT_EVAL_API_KEY`、`AGENT_EVAL_BASE_URL`、`AGENT_EVAL_MODEL_ID` 覆盖评测配置，运行器限定 DeepSeek 公共 HTTPS 端点，不执行 shell source 或输出原始 provider 异常。

真实场景使用生产 interaction 解析、prompt 组装、Pi 引擎、业务工具、编辑器操作与完成判定；内存端口仅替代存储、文档和搜索。九个合成场景验证自动理解的问答与修改建议、重复文字与格式保护、长冻结草稿分页、三篇材料冲突与引用、整篇建议调整、选区新长度调整、冻结修订冲突和参数恢复。修订冲突必须安全阻止旧范围自动重绑；参数恢复场景明确注入一次错误，不能视为模型天然错误率。它们不访问日常数据库，也不能替代真实进程重启、认证或联网检索验证。

每个场景默认一次，独立有 12 次模型请求、32 次工具调用及 300 秒 abort，Vitest 预算更长；结束时清理计时器并终止请求。整次默认最多 64 次模型请求、1,800 秒，可用运行参数调整。只输出场景、状态、工具错误码、用量、耗时和布尔业务断言。复跑与筛选示例：

```bash
corepack pnpm --filter @dontskb/api test:agent-eval --real --case selection,selection-refinement --repetitions 2
# 自动问答不生成建议；自然语言修改生成不可变预览且保持正式正文不变。
corepack pnpm --filter @dontskb/api test:agent-eval --real --case auto-answer,auto-proposal
# 仅本机代理返回 fake-IP 时，使用既有安全公共 DNS 解析。
AI_PROVIDER_DNS_MODE=cloudflare corepack pnpm --filter @dontskb/api test:agent-eval --real
```

任务进度浏览器夹具复用生产 `AgentTaskProgress` 和公开 `AgentSnapshot` 协议：

```bash
E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://127.0.0.1:5194 E2E_BROWSER=chromium \
  corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/agent-review.spec.ts
```

夹具覆盖桌面和窄屏的进展、材料、失败反馈与样式；它不访问数据库。材料正文和 Pi Session 的恢复需由上述专用 PostgreSQL 集成测试证明。

`agent-business-results.spec.ts` 使用同一隔离开关，验证博客字段展示、内部 JSON 默认隐藏、对话/功能任务历史分组、停止与继续运行、收集材料读取，以及普通聊天的 JSON 保持原样。`agent-business-result.test.tsx` 与 `agent-panel.test.tsx` 覆盖 Run 已结束但 Task 未通过验收、续跑后旧结果不再作为成功建议展示；`agent-task-materials.test.tsx` 覆盖版本读取取消、局部重试和非法整理材料。`conversation-purpose-migration.integration.test.ts` 在专用临时数据库验证 `0025` 的保守分类与原始记录保留，不把标题或任意 JSON 当作业务用途证据。

真实模型、Tavily 和 Langfuse 验证仅使用隔离账号和无业务数据的少量请求，不将输出逐字匹配作为主要测试。浏览器重点验证预览就绪后才能确认、编辑草稿保护、跨路由输入保留、断线回执核实和窄屏布局。云端凭据不进入测试报告，认证测试不启用 trace/HAR。

### 嵌套 pnpm 版本

根 Turbo 入口把仓库 `scripts/bin` 放到当前子进程 PATH 前面，令 Turbo 调用的 `pnpm` 经 Corepack 解析仓库固定版本。API 构建及产物测试的嵌套命令也显式使用 `corepack pnpm`，避免全局 pnpm 版本覆盖；不修改全局配置。

## 收集卡片验证

常规 `corepack pnpm verify` 包含收集 API/Web/SDK/CLI/扩展单元测试与类型/构建、API 和 SDK artifact、备份和安装器工具测试；真实 PostgreSQL 与浏览器单独执行。卡片任务领取是全局队列，preview jobs suite 创建、迁移并在结束时删除自己的随机专用数据库，以隔离其他 fixture 的任务；测试角色因此需要 CREATEDB（与初始 schema suite 一致）。下例串行仅是本轮运行方式，不能代替数据库隔离，也不要求生产账号具备 CREATEDB：

```sh
TEST_DATABASE_URL=<专用新建且已迁移的测试库> corepack pnpm test:integration --no-file-parallelism
E2E_BASE_URL=http://127.0.0.1:5186 E2E_BROWSER=chromium corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/capture-inbox.spec.ts
corepack pnpm --filter @dontskb/browser-extension build
corepack pnpm --filter @dontskb/browser-extension test:artifact
corepack pnpm --filter @dontskb/browser-extension test:e2e
```

Web capture suite 使用实际 app/router 与拦截公开 HTTP 的无凭据 fixture；扩展 suite 使用真实 MV3 worker/storage/网络与本地协议 fixture。它们分别证明浏览器行为，不能代替真实 API+DB 验证。扩展 popup 作为扩展标签加载，原生工具栏、右键菜单、初次权限面板仍需普通桌面人工验收；不添加生产测试后门来绕过原生限制。

视觉矩阵包括 375/768/1024/1440、手机横屏、light/dark、200% 文本、键盘/焦点/44px、预览空间稳定、新内容提示和 reduced-motion。截图只使用非敏感 fixture；trace/HAR 关闭。CLI 产物+授权协议、Skill 压力用例与真实手机 AI 转发必须分别报告。最新证据见[收集卡片验收](superpowers/reports/2026-09-13-capture-cards-acceptance.md)。

### HTML CLI 验证

CLI 单元测试覆盖资源缓存、准备变更、替换保留展示、独立创建冻结与同操作恢复、跨服务器/账号拒绝和成功回执落盘失败。`corepack pnpm --filter @dontskb/cli test:process` 使用构建产物与本机 HTTP 协议夹具，验证 UTF-8 stdin 原字节（含 BOM/换行）、上传与丢响应恢复、无效/超限输入和 SIGINT。它不连接真实 API/数据库，不能作为生产写入或 HTML 浏览器运行验收。可设 `DONTKSB_CLI_BINARY=<当前平台的独立可执行文件>`，用同一 process suite 验证原生打包运行时；不要在 macOS 运行 Linux 二进制。

## 博客发布验收

发布集成测试只运行在显式专用 TEST_DATABASE_URL 中。博客浏览器脚本自行启动公共 API 夹具与 SSR 进程，产物在 apps/blog/.data/acceptance；知识库发布入口需核对真实保存确认顺序。执行命令见[个人博客](personal-blog.md#验证与主题来源)。

仅验证文章发布向导时，先构建 Blog，再执行 `corepack pnpm --filter @dontskb/blog test:publishing`。此入口自行启动独立 Web、Blog SSR 和 Chromium/WebKit，复用内存发布 API 与真实 SaveController / iframe；不连接日常、测试或生产数据库。截图保存在 `apps/blog/.data/publishing/<browser>/`，覆盖三步、首次发布/更新、待确认恢复、长标题/网址、预览失败、窄屏、短屏和深色。`E2E_BROWSER=chromium` 或 `webkit` 可聚焦单个引擎。脚本只关闭自己启动的进程，不复用或重启日常开发服务。

### 收集卡片 AI 处理验证

`capture-enrichment-service.test.ts` 覆盖文字直达、正文提取/截断、配置缺失、会话撤销、失败保留正文、任务归属与 JSON 交付、丢失绑定恢复和重试续跑；Agent service 用例验证工具范围及续跑边界。`capture-enrichment.integration.test.ts` 创建独立临时库并迁移，验证同事务入队、幂等、过期租约/新操作栅栏、所有者隔离、用户修订保留与正文不进入列表；需要显式 `TEST_DATABASE_URL`。

`capture-enrichment.spec.ts` 使用隔离 HTTP 夹具，在 Chromium/WebKit、375/1440px 验证后台结果刷新保留未保存备注、正文展开与无横向溢出。它不调用真实模型/Tavily，不代表生产提取质量或完整网页存档验收。测试库运行其他 capture integration 前先对该专用库执行 db:migrate，不得使用日常库。

## Java 通用 Agent：研究、业务审批与个人设置

上方 Pi/Drizzle Agent 用例属于旧实现。新切片快速测试为 `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent tests/unit/features/agent/agent-capabilities.test.tsx`，后端为 `./mvnw -pl agent -am test`。

在同级 Java 后端执行 `python3 scripts/test_agent.py --client-root <DontsKb 绝对路径>`。入口自建本次 PostgreSQL/Redis/S3，显式设置 `TEST_DATABASE_URL`，通过 `agent-integration` profile 运行真实 Flyway/JDBC 接受、幂等、预算、fencing、取消、回滚与事件过期测试，再启动真实 JAR、认证 SSE 与当前 Web。provider 是合成 HTTP/SSE 服务，没有真实模型密钥；MCP 使用官方客户端连接本次回环合成 JSON-RPC 服务，不访问真实外部服务。不读取 `.env`、不连接日常库。

浏览器脚本为 `apps/web/scripts/agent-acceptance.mjs`，由该入口提供临时账号、地址与证据目录。验证真实发送、停止、结果、刷新/草稿恢复、长内容、固定 composer、390/1440、浅深色及程序化 composition 保护。关闭 trace/HAR；截图不包含真实业务数据。物理中文输入法、手机软键盘、原生壳和屏幕阅读器仍需独立验收。实际执行结果见[受控MCP写入报告](superpowers/reports/2026-11-07-agent-mcp-writes.md)及历史[阶段4报告](superpowers/reports/2026-11-07-agent-stage-four.md)。

阶段2验收还覆盖知识研究的Plan/Skills、三文综合、冻结版本、S3长材料分页、模型完成自检、排队编辑、显式引导和新预算继续；模型端仍为合成传输。当前能力与大小边界见[Agent运行](agent-runtime.md)。

文章审批验收进一步覆盖原生Permission/HITL与external结果恢复、两篇文章依次确认后完成检查、真实语义写入与事务回执、丢弃确认HTTP响应后按原键查询、版本冲突、拒绝、文章侧栏、浏览器离线结果未知后刷新/重试，以及本地多提案核实记录隔离。生产开关仍关闭；真实模型和原生端未因此视为通过。

阶段3/4新增实际协议验收覆盖：收集卡片冻结、不可变文字提案与原子回执、设备授权及撤销、跨登录会话恢复而不继承授权、待确认提案调整、记忆 CAS 纠正/撤销/清空与模型请求实时读取、MCP 目录参数 schema、只读 ACL 与初始化期间撤销、101 次授权续期、输入摘要与证据重放。网络测试覆盖原始响应字节上限、跨源拒绝与流式 headers 返回后真正取消连接，均不需要模型密钥。

浏览器采用真实 Java/PG/S3/SSE 与合成 provider/MCP。新增设置和完整审批均有 390px 截图；原生 safe inset/keyboard overlap 仅通过 CSS 变量模拟布局。共享流式桥的 Response/AbortSignal 单元与 Android debug 构建不能替代物理设备、软键盘、输入法、屏幕阅读器或真实外部 SSE/MCP 验收。

受控远程写入新增 `AgentExternalActionAcceptance` 7项真实PG测试：原生审批到异步派发、原操作幂等、未知结果核实、取消/租约等待竞态、取消后迟到回执及原任务预算耗尽后的独立核实预算。并发测试等待实际PG锁，不以固定延迟模拟锁成功；派发测试复核请求体准备之后的即时鉴权。真实JAR/浏览器覆盖丢失远端响应后刷新并只查询原操作。远端是本次合成JSON-RPC服务，不能证明任何外部服务的幂等/CAS语义。

前端设计对齐回归还覆盖：共享Select下显式排队/引导的原操作恢复；桌面内嵌审批切到移动面板保留原UUID；同任务从未知提案A切换到B时不继承A的pending、不跳过B的文章保存/草稿检查。真实浏览器新增320px默认输入区、发送方式箭头可见性、紧凑composer高度断言、最近会话本地搜索、桌面内嵌审批切移动全屏、任务详情桌面/移动面板及关闭后焦点恢复。结果与截图见[设计稿对齐报告](superpowers/reports/2026-11-07-agent-design-alignment.md)。

本次审批/会话视觉补齐回归还包括：行级差异的Unicode与末尾换行往返、有界大文本降级；审批展开时去除重复卡片并接续键盘焦点；任务入口只预填草稿且不跨会话重复注入；会话真实状态计数与 owner 隔离。Java持久化专项使用显式专用 TEST_DATABASE_URL，浏览器实际检查增删行、筛选与桌面/移动审批。当前命令、截图和未验证边界见[审批与会话样式落实报告](superpowers/reports/2026-11-07-agent-design-completion.md)。
