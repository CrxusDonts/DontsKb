# 开发指南

[返回项目首页](../README.md) · [文档导航](README.md)

## 当前Java开发入口

现有客户端的非 Agent 功能已接入独立 Java 后端，默认开发入口也已切换；Agent 保留源码但关闭入口与自动调用。本轮没有切换或验收生产部署。需要JDK25、Python3、Docker及本仓库固定Node/pnpm。在独立后端目录先执行`./mvnw verify`、`python3 scripts/dev.py up`和交互式`python3 scripts/dev.py init-user owner`，生成该后端自己的私有配置与专用中间件，不复制本仓库`.env`或旧数据。

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

默认寻找相邻`DontsKb-server`；可用`DONTS_BACKEND_ROOT=/absolute/path/to/backend`显式指定。入口调用后端`scripts/workspace.py`，启动Java8080、Web5173和构建后的Astro4321；Web代理`/api`至Java，`/blog`、`/blog-preview`、`/_astro`至reader。Ctrl+C只关闭本次应用进程，中间件和数据保留。Java代码修改后重新构建并重启入口。

Java类型由独立后端的权威OpenAPI生成并存入api-client，不能手改生成声明：

```bash
corepack pnpm --filter @dontskb/api-client backend:generate --source /absolute/path/to/backend/backend-app/src/main/resources/static/openapi.yaml
```

真实全栈验收从后端运行`python3 scripts/test_client.py --client-root /absolute/path/to/DontsKb`，使用本次隔离PostgreSQL/Redis/S3和随机账号，具体边界见后端docs/testing.md。普通前端fixture测试不代表Java联调结果。 2026-11-07 最终 R12 在该隔离环境通过 23 组真实 UI/CLI/扩展流程，记录位于后端 `.local/client-tests/d9d4aa216f0a/browser-report.json`；原生 debug 构建与真机验收分别报告，不以浏览器证据代替真机。

当前认证使用用户名与 opaque Bearer，会话最长 12 小时、由 Redis 支撑，没有 JWT 刷新请求；新命名空间不会认领旧刷新值。文档使用原生 `{schemaVersion:4,editor:...}`，保留现有编辑器 JSON、blockId 与 CAS 修订。已接入页面组织/标签/关系/历史/回收、收集与预览确认、附件、发布、导入导出、偏好与设备授权。各入口说明见 [Web](../apps/web/README.md)、[macOS](../apps/desktop/README.md)、[Android](../apps/mobile/README.md)、[博客](../apps/blog/README.md)、[CLI](../apps/cli/README.md) 和[扩展](../apps/browser-extension/README.md)。

<details>
<summary>旧 Nest / TypeScript 后端环境参考（非当前开发流程）</summary>

## 旧TypeScript后端环境参考

以下旧环境说明仅供已有原服务和历史记录排查使用，不是当前Java开发步骤；不要将其数据库或附件用于Java测试。上方`pnpm dev`已经切换，其中出现的历史 `pnpm dev`、3000 代理与根 `.env` 行为已失效，不能作为当前启动命令执行。

### 环境要求

- Node.js **22.22 或更新版本**，以及 Corepack。
- pnpm 版本由根目录 `package.json` 固定，使用 `corepack pnpm` 执行仓库命令。
- 旧 Compose 使用 PostgreSQL **16**；当前 Java 开发环境使用后端独立管理的 PostgreSQL 17.6。
- 使用下方 `dev:infra` 管理 PostgreSQL 和 MinIO 时，需要 Docker 引擎与 Compose。

安装依赖并启动本地基础设施：

```bash
corepack pnpm install
if [ ! -e .env ]; then
  cp .env.example .env
fi
# 在 .env 中填写 BETTER_AUTH_SECRET、JWT_SECRET 和独立的 MINIO_ROOT_PASSWORD。
# S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY 填为相同的 MinIO 用户名 / 密码。
# 不要提交此文件；POSTGRES_* 必须与 DATABASE_URL 一致。
chmod 600 .env
corepack pnpm dev:infra
```

`dev:infra` 使用独立的 `compose.dev.yaml`，在固定的 `dontskb-dev` 项目中一起启动 PostgreSQL 和 MinIO，等待就绪并幂等初始化私有 Bucket。数据库、对象存储使用各自的持久化卷；Web/API 继续在本机热更新。首次启动后执行一次迁移与所有者初始化，再启动应用：

```bash
set -a
source .env
set +a
corepack pnpm --filter @dontskb/api db:migrate
corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
corepack pnpm dev
```

打开 <http://localhost:5173>。`dev` 自动读取根目录 `.env`，本机前后端均热更新，开发模板默认通过 S3 协议将附件存入 MinIO；显式选择 `local` 时才使用忽略提交的 `.data/assets`。Vite 将 `/api` 代理到本机 `3000` 端口；`APP_ORIGIN` 必须与浏览器实际访问的源一致。使用本机 PostgreSQL 时，先创建专用空数据库，再将 `.env` 中 `DATABASE_URL` 改为对应连接地址，其余步骤相同。开发环境不需要常驻 migrate/API/Web 容器。

日常在一个终端启动基础设施，再运行前后端热更新：

```bash
corepack pnpm dev:infra          # PostgreSQL + MinIO + 本地 Bucket 检查
corepack pnpm dev                # Web + API 热更新
```

在另一个终端查看或停止基础设施（保留数据卷）：

```bash
corepack pnpm dev:infra:status
corepack pnpm dev:infra:stop
```

`dev:db` 保留为只启动 PostgreSQL 的兼容入口，也使用根 `.env` 和同一个开发项目。`compose.dev.yaml` 是独立的本地基础设施配置，不能再与 `compose.yaml` 合并；完整部署继续使用 `compose.yaml`。

已有开发环境应对照 `.env.example` 补齐 `POSTGRES_*` 和 `MINIO_*`，保留原有密钥与数据。已有 PostgreSQL 卷不会因修改 `POSTGRES_PASSWORD` 而自动修改库内密码，连接配置应匹配现有数据库。即使只运行 `dev:db`，Compose 也会解析整个配置文件，因此仍需填写必填的 MinIO 用户名和密码。

| 本地服务 | 默认地址 | 数据 |
| --- | --- | --- |
| PostgreSQL | `127.0.0.1:54329` | `dontskb-dev_postgres16-data` 卷（PG 16） |
| MinIO S3 API | `http://127.0.0.1:59020` | `dontskb-dev_minio-data` 卷 |
| MinIO 控制台 | `http://localhost:59021` | 使用根 `.env` 的 `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` 登录 |

MinIO 仅绑定本机地址；镜像通过 digest 固定，用于本机 S3 联调。`MINIO_BUCKET` 默认 `dontskb-local`，允许的浏览器源由 `MINIO_CORS_ALLOW_ORIGIN` 设置（多个源用逗号分隔）。修改端口或 Bucket 时，同步应用的 S3 配置。初始化脚本只检查/创建本机 Bucket，已有对象和访问策略保持不变，不会使用应用的远程 `S3_ENDPOINT`。

开发模板默认选择以下 MinIO S3 配置。启动 MinIO **不会自动切换已有 `.env` 的存储配置或迁移附件**；请核对根 `.env`：

```dotenv
ASSET_STORAGE_DRIVER=s3
S3_ENDPOINT=http://127.0.0.1:59020
S3_REGION=us-east-1
S3_BUCKET=dontskb-local
S3_PREFIX=dev
S3_FORCE_PATH_STYLE=true
```

再将 `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` 填为本机 MinIO 的用户名/密码后启动或重启 `dev`。这些管理员凭据只用于本机开发，不能用于共享或生产环境；`.env` 中填写实际值，不使用 `${变量}` 占位，因为原生 Node 环境文件不做变量展开。已有数据的切换流程见下方说明和运维手册。MinIO 协议测试通过不等于真实 R2 验收通过。

| 环境变量 | 用途 |
| --- | --- |
| `DATABASE_URL` | API、迁移和用户初始化使用的 PostgreSQL 连接地址 |
| `APP_ORIGIN` | 浏览器访问的完整源，包含协议、主机和必要的端口 |
| `BETTER_AUTH_SECRET` | 所有者初始化和既有密码兼容使用的密钥；部署时与 `JWT_SECRET` 分开配置至少 32 字节的随机值 |
| `JWT_SECRET` | 访问 JWT 签名密钥，显式配置至少 32 字节，与上项分开 |
| `ASSET_STORAGE_DRIVER` | `local` 或 `s3`（开发模板默认 MinIO；未配置时 API 回退 local）；S3 配置、CORS、清理及恢复步骤见[运维手册](operations.md#private-s3--r2-storage) |
| `ASSET_STORAGE_PATH` | 上传文件的持久化目录；模板的 `../../.data/assets` 相对于 `apps/api`，也可指定绝对路径；不是可随意清理的构建缓存 |
| `S3_ENDPOINT` / `S3_REGION` / `S3_BUCKET` | s3 模式必填的服务地址、区域与私有 Bucket；完整部署的 API 要求 HTTPS，本机 development/test 允许 HTTP 回环地址 |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | s3 模式的服务端凭据，不传给浏览器 |
| `S3_PREFIX` / `S3_FORCE_PATH_STYLE` | 可选环境前缀与寻址方式；不同环境使用独立前缀，API 未配置 path style 时为 `false`，本机 MinIO 模板为 `true` |
| `ASSET_UPLOAD_URL_TTL_SECONDS` / `ASSET_READ_URL_TTL_SECONDS` | 上传 / 读取授权有效期，默认 600 秒 / 86400 秒（24 小时）；上传范围 60–3600 秒，读取范围 60–86400 秒 |

选择 S3 时还需在 Bucket 配置与 `APP_ORIGIN` 匹配的 CORS。**切换存储驱动或前缀不会搬迁已有附件**；已有数据应按运维手册备份、恢复到新的空目标并验证后再切换。

用户初始化对相同邮箱和工作区可重复执行，但不会重置已有密码；已初始化后会拒绝设置其他所有者。应用不开放自行注册。

### 环境文件的选择

| 文件 | 用途与读取方式 |
| --- | --- |
| `.env.example` → `.env` | 本机开发，默认连接 MinIO；`dev`、`dev:infra` 自动读取根 `.env` |
| `.env.test.example` → `.env.test` | 隔离的完整 Compose 测试栈，默认 local；通过 `--env-file` 指定 |
| `.env.production.example` → `.env.production` 或 `.env.prod` | 完整部署配置，模板默认 local；实际文件保持私有，通过 `--env-file` 指定 |

`.env.prod` 是可自选的文件名，`dev` 不会因文件名带 `prod` 自动切换环境。下文统一使用 `.env.production`；实际使用 `.env.prod` 时，将所有 Compose 命令中的 `--env-file .env.production` 替换为 `--env-file .env.prod`，例如只检查配置：

```bash
docker compose --env-file .env.prod -f compose.yaml config --quiet
```

此命令仅验证配置解析，不启动服务，也不证明数据库或 S3 可连接。本机迁移和用户初始化命令仍需显式加载所选环境；完整 Compose 的 API 固定运行在 production 模式，连接数据库时应使用容器内可达的地址。

### 数据库与内容升级

数据库迁移位于 `apps/api/src/db/migrations/`，基线 `0000_init.sql` 建立完整表结构、索引、约束、搜索投影及认证会话，并创建 `pg_trgm` 扩展。当前增量迁移依次覆盖附件直传、回收站、页面导航、原子文档变更、内部 Agent、手动排序、CLI 设备授权，以及强制由应用显式写入正文 schema 版本；确切文件和执行顺序以该目录及 Drizzle journal 为准。数据库角色需要创建扩展的相应权限。此前未发布的旧迁移链已压成 `0000` 基线，旧链备份不能直接用于新基线；这段历史不构成重建现有数据库的授权。基于当前 `0000` 的数据库正常执行增量升级，重复迁移不会重置业务数据。

数据库结构版本与正文格式版本分别管理。旧版正文和历史快照仍可读取；新建正文、正文写入和历史恢复使用当前格式。仅修改标题或页面位置不会重写正文版本。旧版无版本字段的本地草稿按版本 1 处理；遇到当前客户端无法读取的较新草稿时，会保留原始数据并阻止编辑，避免覆盖。

</details>

## 检查与测试

日常按修改范围选择检查。客户端单测/类型检查继续使用 pnpm；Java 真实数据库与全栈浏览器使用上方独立后端验收入口。既有[测试与环境说明](testing-and-environments.md)中的 Nest 数据库、JWT 或旧浏览器 fixture 仍是旧栈参考，不能据此声明 Java 联调通过。

```bash
corepack pnpm test:changed
corepack pnpm check:changed
```

上述命令选择相对 HEAD 的未提交改动及消费者，已提交改动需显式指定比较基点。根级运维与工具测试另行选择 `test:backup` / `test:tooling`。跨包交付使用 `corepack pnpm verify`，真实数据库、浏览器与恢复演练按影响范围追加。

静态检查与格式化由 Biome 单一工具承担，配置在根 `biome.json`：

```bash
corepack pnpm lint
corepack pnpm format
corepack pnpm format:check
```

`lint` 检查领域层依赖边界、未使用的导入与变量，秒级完成，`verify` 已把它排在测试与构建之前。`format` 按配置重写格式，`format:check` 只报告漂移。格式化不接入提交钩子，只在编辑器保存或显式运行时生效。

`format` 故意连跑两遍：Biome 单次 `--write` 对方法链等结构不是幂等的，全仓首次格式化时有 16 个文件在第二遍仍被改动。跑两遍才能落到不动点，否则下一次格式化会在没人碰过的文件上产生意外差异。

保留的旧 Nest 源码中，领域层 `apps/api/src/modules/*/domain/` 禁止引入 NestJS、Drizzle、Express 和环境变量。这条边界只有 lint 拦得住：这些包在工作区可解析，类型检查对领域层里的 `@nestjs/common` 导入完全沉默。共享包反向依赖应用内部路径则由 `rootDir` 和模块解析在类型检查阶段拒绝，不需要额外 lint 规则。

纯排版提交登记在根 `.git-blame-ignore-revs`，使 `git blame` 追溯到真实修改而非格式化。该文件不会自动生效，每个克隆或工作树执行一次：

```bash
git config blame.ignoreRevsFile .git-blame-ignore-revs
```

只有不含行为修改的机械化提交才写入该文件。夹带真实修改的提交一旦登记，blame 会连带跳过那些修改。

旧 `dontskb-dev` 栈的 PG 16 / MinIO 卷仍属于原环境，本轮没有迁移或删除它们。当前 Java 环境的 PostgreSQL 17.6、Redis 和 S3 由独立后端管理；不要将新旧数据目录、凭据或测试连接混用。


## 前端样式

主要工作区、设置和助手 React 界面使用 Tailwind v4；`packages/ui/src/tokens.css` 维护唯一明暗主题语义变量，公共 `tailwind.css` 将变量映射为工具类；Web 的同名文件只转发。Button/Input/SegmentedControl 复用 `apps/web/src/ui/` 的基础控件，类冲突由 tailwind-merge 处理。使用静态完整类名，不拼接生成颜色/尺寸类。

公共按钮的按压反馈和分段切换的共享指示器基于 [Be UI](https://beui.dev/) MIT 源码适配，来源与许可证位于 `apps/web/src/ui/beui/`。使用原生按钮事件以保留正文选区与焦点，`busy` 在已有请求期间禁用重复提交并显示等待状态；切换控件支持方向键、Home/End，并尊重减少动态效果。品牌主色保持 `accent` 语义，Be UI 的 `primary/background/card` 等别名映射到同一主题。默认暖白纸面、墨色正文与克制绿色，暗色采用低饱和中性色。

Web 与 Tauri 复用现有 React 工作区；macOS 壳加载配置的远端 Web，Android 打包同一 Web 构建，以运行时识别启用各自原生桥接。原生启动壳单独构建。桌面开发与验证见[macOS 桌面端](desktop.md)。共用 UI 使用同一套主题与控件；浏览器扩展 popup 直接消费同一 `@dontskb/ui`，使用系统明暗主题。表单输入在手机至少 1rem（默认 16px），触屏交互目标至少 44px。迁移后的呈现由 Tailwind 负责，专用 CSS 只保留正文节点、布局协调、原生 backdrop 和必要动效，不保留重复的旧呈现覆盖。

样式层顺序固定为 `theme, base, components, utilities`。每个独立导入的专用 CSS 文件先声明层顺序，再进入 components，避免模块导入顺序改变优先级。保留项目已有 reset，不加载 Tailwind Preflight，防止重置正文标题、列表和图片。Tiptap、媒体、差异预览、弹层及复杂布局约束仍使用专用 CSS；不要把任意旧规则搬成 `@apply`，也不要追加覆盖补丁层。

验证样式需要实际浏览器检查明暗主题、窄屏、滚动、编辑器列表/代码/表格，以及助手预览。仅组件测试通过不能证明 CSS 层和响应式布局正确。

工作区格式工具栏由 shell 持续挂载，文章编辑器只负责注册当前命令绑定。主编辑器使用 `showToolbar` 保留加载/草稿检查时的禁用工具栏；只读历史与助手预览不注册，避免覆盖正文编辑器。文章加载分支保留目标页面元数据及禁用的顶部控件，不以卸载工具栏表达加载状态。

阅读导航位于左侧，页面树与本文目录共享侧栏，切换视图不卸载页面树。目录通过 workspace live content 读取当前草稿快照，并复用稳定 blockId 跳转。右侧详情包含目录、引用、反向链接、属性与历史。收起后顶部提供导航入口，正文左缘的目录入口仅在有标题时显示；悬浮目录不设置遮罩或滚动锁，可固定回侧栏。侧栏平移动效和正文位置过渡只响应展开/收起，尊重减少动态效果设置，不在文章切换时触发。

页面树以标题阅读为主：桌面默认宽度为 288px，已有的 `dontskb:page-tree-width` 偏好原样保留，拖动与双击重置沿用现有调整入口。行尾仅保留「…」，新建子页面、移动和复制链接集中在页面菜单；完整标题与父级路径通过悬停或键盘聚焦提示。鼠标可从行内标题区域拖动，8px 位移阈值避免误触，展开与菜单按钮不会启动拖动；聚焦树节点后可用空格开始/结束移动、方向键排序、Escape 取消，Enter 仍打开页面。触屏保留滚动手势，通过菜单选择移动目标；目标列表排除当前页面及其后代，保留版本冲突与失败回滚保护。桌面行高 36px、触屏行高 44px，缩进与淡色引导线表达层级。

页面树共用一个原生横向滚动位置，标题保留单行完整文本，图标和实际层级缩进一起移动；侧栏宽度、顶部入口与正文不随之移动。行尾操作区和左侧选中标记使用 sticky 固定在可视边缘，操作区独立占位并使用同一行的背景，避免标题盖住按钮。滚动条隐藏，裁切边缘以轻微渐隐提示；支持触控板、触屏、Shift 加滚轮，以及聚焦「页面树滚动区域」后按 Alt 加左右方向键，树节点的左右键仍负责展开与折叠。页面切换保留横向位置，折叠分支或扩大侧栏使内容变短时由浏览器收敛到有效滚动范围；被可视区域裁切的标题仍可通过悬停或键盘聚焦查看完整标题和路径。

**以下两段为延后 Agent 源码的交互与审计设计参考；当前 Java 客户端不会初始化该功能。**

助手普通对话在宽度 >=768px 时与正文并排；768–1439px 暂时隐藏左侧导航，助手最多占视口44%，关闭后恢复原导航偏好。小于768px、用户主动展开宽阅读模式或查看完整修改预览时使用模态覆盖层及原有焦点/审批保护。上下文附加入口由 `AgentAttachments` 管理本地弹层与文件选择，实际草稿捕获和上传仍由 Agent 会话逻辑负责；输入上下文为可展开标签，执行过程默认为轻量摘要，修改预览与确认保留独立流程。

应用内执行详情与 Langfuse 内容采集独立：Pi 引擎在步骤开始事件写入 `inputSummary`，结束事件写入 `resultSummary`，现有步骤存储合并两者并随历史 timeline 返回。摘要采用字段白名单、有限长度摘录及有限结果列表，不复制写入正文、系统提示或内部推理；链接去掉凭据、查询串和片段。写入步骤的 `edits` 按修改类型、目标 blockId、锚点和片段字符数逐条投影，最多 8 条并标记截断，正文本体不进入审计记录。失败步骤把结构化失败详情翻译为可读原因、期望与实际取值、候选目标及有界的内容问题列表，不直接展示原始错误码或内部载荷。模型步骤记录输入数量、可见回答摘录、工具调用数、用量与首字耗时。旧步骤没有摘要时前端明确提示未记录，不回填推测内容。

## 实现边界

按聚合和实际用例组织仓储与应用服务，复用已有写入端口，避免通用 BaseRepository、仅转发的分层和无关拆分。标题归一化使用 `normalizeDocumentTitle`；编辑会话的正文、标题、恢复和保存由 `useDocumentEditingSession` 拥有，页面组件负责布局与导航。正文格式版本和浏览器扩展边界见[架构](architecture.md)。

## 工作树清理

仅在当前会话已授权指定工作树清理时执行：先确认分支已合并，检查未提交、未跟踪、被忽略文件及依赖该目录的服务。必要审查产物先归档并校验，凭据不提交 Git。存在未合并提交、未提交代码或归属不明的数据时保留目标并说明阻塞，不强制删除。核实后只清理指定工作树与已合并分支，并检查主工作区、其他工作树及服务未受影响。

## 公共组件

Web、桌面与扩展的 UI 入口、BeUI 来源及验证规则见 [公共组件与主题](components.md)。修改基础控件与主题时使用 `packages/ui`；业务模块只负责状态与用例。

## 通用 Agent 阶段 2 本地验证

Agent 采用同级 Java 后端，不启动本仓库旧 Nest/Pi。生产 `backendCapabilities.agent` 仍为 false；仅本地 Vite 可通过进程环境 `VITE_AGENT_PREVIEW=true` 访问 `/agent`。后端模型配置仅从独立进程的 `BACKEND_AGENT_*` 环境读取，不读写本仓库 `.env`。

隔离验收入口位于后端 `scripts/test_agent.py --client-root <本仓库绝对路径>`，自建本次 PostgreSQL/Redis/S3、显式注入 `TEST_DATABASE_URL`，运行真实 JAR、SSE 与浏览器。模型传输为明确合成 provider，不能当作真实模型兼容性验收；命令、限制与后续阶段见[执行记录](superpowers/reports/2026-11-07-agent-stage-one.md)。

阶段2验收还覆盖知识研究的Plan/Skills、三文综合、冻结版本、S3长材料分页、模型完成自检、排队编辑、显式引导和新预算继续；模型端仍为合成传输。当前能力与大小边界见[Agent运行](agent-runtime.md)。
