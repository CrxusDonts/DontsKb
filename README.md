# DontsKb

DontsKb 是一个面向个人、支持自托管的知识工作区。它以块编辑器为核心，用页面树整理内容，通过标签、内部链接、反向链接和全文搜索连接知识，并提供附件管理、本地草稿保护与版本历史。

项目目前提供 Web 应用，采用单用户、单工作区模式，账号由部署者初始化。登录使用可撤销的 JWT 会话，支持正常关闭浏览器后恢复登录。服务端保存正式内容，浏览器保存尚未同步的本地草稿；正文以带版本的 Tiptap / ProseMirror JSON 存储在 PostgreSQL 中。

附件支持 local 与私有 S3 存储；Web 根据存储能力使用 multipart 或预签名直传，并通过短期读取地址加载图片、附件与历史资源。直传申请、完成确认及读取地址接口见[附件 API](docs/assets-api.md)。

## 当前功能

| 能力 | 已实现内容 |
| --- | --- |
| 块编辑 | 段落、标题、列表、任务列表、引用、代码块、分隔线；斜杠菜单、选区格式工具栏和块拖拽 |
| 页面组织 | 创建根页面与子页面、重命名、折叠页面树、拖拽排序与调整层级 |
| 知识关联 | 页面标签、`[[` 内部链接、反向链接，以及定位到内容块的页面大纲 |
| 搜索 | 搜索标题、标签和正文，支持中文；结果可跳转并高亮对应内容块 |
| 图片与附件 | 菜单选择文件、粘贴图片或拖入文件，上传状态与失败重试，需登录的资源访问和下载 |
| 保存与恢复 | 自动保存、IndexedDB 本地草稿、重新打开后的草稿恢复、修订冲突提示与保留副本 |
| 版本历史 | 自动检查点、手动检查点、历史版本只读预览与恢复；恢复前保留当前版本 |
| 自托管运维 | 测试/生产共用 HTTP Docker Compose、Cloudflare 公网代理、数据库迁移、数据库与附件联合备份及空目标恢复 |
| 身份认证 | 请求头中的 JWT、刷新凭据轮换与会话撤销；正常关闭浏览器重开保持登录，不依赖 Cookie |

### 当前阶段与边界

截至 2026-09-06，页面组织、附件、历史版本、备份恢复，以及 JWT 持久登录已集成到本地 `main`。近期还统一了测试/生产 Compose 配置，将测试移出业务源码，并增加独立的数据库、认证和双浏览器测试入口。

编辑体验仍在完善。最新内容格式为 `contentSchemaVersion: 2`，支持读取旧版内容，并已加入提示块（Callout）和高亮的格式支持；已提供提示块与高亮控件、代码语言与复制操作，以及块菜单和连续块操作。

- 当前提供 Web 端；CLI、原生移动端、Agent 接入和多人协作尚未提供。
- 本地草稿用于保护未保存修改，尚不构成完整的离线工作区；冲突需要用户选择，不会自动合并结构化正文。
- 已提供独立 Markdown 转换接口和结构化粘贴；行内代码与链接/强调冲突时保留代码和文字并返回 `LOSSY_FORMAT`。自有图片、附件及内部链接的 HTML 复制尚不能保留原 atom 身份，会降为可读文字；Markdown 加附件的工作区导出与页面回收站操作仍属后续工作。现有备份用于完整恢复服务。
- JWT 阶段已覆盖真实 PostgreSQL、Chromium / WebKit、浏览器进程重启后的登录恢复及旧基线备份恢复。本次新初始基线已通过空库迁移、Docker 镜像构建、完整 Compose / Caddy 健康启动和 Chromium 全流程；新基线真实备份恢复证据按[运维手册](docs/operations.md)单独验证；物理中文输入法、实际 Safari 应用和真实 R2 仍待单独验收。500 段落性能已有修复前测量，最终修复后的整体验收状态见[编辑质量报告](docs/superpowers/reports/2026-09-05-phase-4-editor-quality.md)。

阶段细节见文末的进展与验收记录。

## 登录与会话

首次使用需要初始化所有者账号，应用不开放自行注册。登录后，浏览器按用途保存两类凭据：

| 凭据 | 存放位置与用途 | 有效期 |
| --- | --- | --- |
| 访问 JWT | 仅保存在内存，通过 `Authorization: Bearer` 访问业务 API、附件签名申请及 local 文件读取 | 15 分钟 |
| 刷新凭据 | localStorage 保存刷新凭据及到期时间，用于重新获取访问 JWT；服务器仅保存其摘要 | 会话建立后固定 30 天，每次刷新轮换凭据但不延长期限 |

重新打开页面或浏览器时，应用先恢复会话，再展示私有内容。多标签页通过 Web Locks 协调刷新，因此登录需要支持 Web Locks 的浏览器、可用的本地存储，以及 HTTPS 或 localhost 访问环境。

点击 **退出登录** 时，会先处理当前编辑与上传的离开检查，再清除本机凭据、隐藏私有内容并请求撤销服务端会话；未提交的草稿保留。服务器确认撤销后，该会话中尚未过期的访问 JWT 也立即失效。网络异常时，界面会明确提示仅完成本机退出，不能据此认定远端已撤销。

认证入口统一为 `/api/v1/auth/login`、`refresh`、`logout`、`me`。业务请求和 `me` 使用访问 JWT，`refresh` 与 `logout` 使用刷新凭据作为 Bearer；旧 Cookie 登录入口已移除。受保护图片与附件先通过统一鉴权请求获取读取地址：local 内容继续鉴权读取，S3 文件使用不携带 JWT/Cookie 的独立请求。两种路径均加载为 Blob URL，退出或卸载时清理。

若刷新已在服务器完成但响应永久丢失，重用旧刷新凭据会撤销会话，需要重新登录。刷新凭据的本地存储风险、多实例登录限流等部署边界见[认证发布报告](docs/superpowers/reports/2026-09-06-jwt-authentication.md)。

## 快速启动

使用 Docker Compose 在本机运行完整服务，需要 Docker 和 Compose，且 `8080` 端口可用。在仓库根目录执行：

```bash
docker compose --env-file .env.test.example up -d --build
bash scripts/smoke.sh
docker compose --env-file .env.test.example run --rm migrate corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
```

初始化命令会提示输入密码，输入时不回显。完成后访问 <http://localhost:8080>，使用刚创建的邮箱和密码登录。服务尚未就绪时，等待启动完成后再运行冒烟检查。

默认配置只将 Caddy 暴露到宿主机，数据库、API 和 Web 通过 Compose 网络通信。Compose 会等待 PostgreSQL 健康检查通过和迁移成功，再启动 API；数据库使用持久化数据卷；附件可选择 local 持久化卷或私有 S3 Bucket。

此模板使用本地 HTTP 和仅限本机的测试密钥。测试和生产共用 `compose.yaml`，通过环境文件区分；公网 HTTPS 由 Cloudflare 提供，项目不维护证书。生产需替换全部测试凭据，并保护回源链路。完整测试栈默认项目名为 `dontskb-test`，日常热更新数据库另用 `dontskb-dev`。旧开发卷已在用户授权的无数据重置中清理；今后切换项目出现空库时，应先核对项目名，不擅自删除持久卷。

## 开始使用

1. **创建与组织页面**：在首页点击 **Create new page（创建新页面）** 创建根页面；打开页面后，同一按钮会创建子页面。使用左侧页面树打开页面，拖动行右侧的六点手柄调整顺序，水平拖动改变层级。
2. **编写内容**：输入 `/` 选择内容块，选中文字打开格式工具栏。块手柄菜单支持前后插入、移动、缩进和复制块链接；菜单使用方向键、Home/End 导航，Escape 返回手柄。正文中按 Escape 进入块选择模式，再用 Shift+↑/↓ 扩展连续兄弟块，Escape 返回文字编辑。Cmd/Ctrl+Shift+↑/↓ 移动当前块或选中的连续块；列表用 Tab/Shift+Tab 调整层级，代码块保留代码缩进。拖拽手柄可移动连续块和嵌套列表项，落点指示器显示目标层级。正文自动保存，看到 **已保存** 表示服务器已确认本次修改。
3. **关联知识**：在 **Page context → Properties（页面上下文 → 属性）** 中添加标签。输入 `[[` 并搜索已有标题可插入内部链接；在目标页面的 **Backlinks（反向链接）** 中查看引用来源。每页最多 20 个标签，每个标签最多 64 个字符；标签独立保存。
4. **搜索与定位**：按 `Cmd/Ctrl+K` 打开搜索，通过方向键和 Enter 选择结果。右侧 **Outline（大纲）** 可跳转到标题；搜索和反向链接也支持内容块定位。
5. **添加资源**：通过斜杠菜单选择图片或附件，也可粘贴图片或拖入文件。单文件上限为 **20 MiB**，允许 PNG、JPEG、GIF、WebP、PDF、纯文本、Markdown、CSV、JSON 和 ZIP。上传尚未完成时，离开页面会提示确认。
6. **恢复内容**：在 **History（历史）** 中创建检查点、预览并恢复旧版本。恢复会保留恢复前的内容，页面位置和标签保持不变。若出现本地草稿或保存冲突提示，可恢复草稿、保留副本或使用服务器版本。

粘贴网页时保留段落、列表、强调和安全链接，并清理脚本、事件属性和无关样式；网页远程图片只保留说明，不自动读取或上传。粘贴 Markdown 可生成标题、任务列表、引用和代码块；在代码块内始终按纯文本插入。选中文字后粘贴安全 URL 会为原文字添加链接。

`@dontskb/editor` 提供 `fromMarkdown` / `toMarkdown`：导入生成新的块 ID 和版本 2 JSON；表格保留单元格文字、原始 HTML 保留为字面文本。导出使用调用方提供的资源/页面 URL，提示块转为带类型说明的引用，高亮与下划线保留文字；转换结果附带 `UNSUPPORTED_BLOCK`、`EXTERNAL_IMAGE` 或 `LOSSY_FORMAT` 告警。导出映射可用 `./`、`../` 相对链接；导入时无法解析的相对链接只保留标签。转换接口尚不是可下载的工作区导出功能。

窄屏下通过 **Expand pages（展开页面列表）** 和 **Expand page context（展开页面上下文）** 打开侧边面板；手机宽度下同一时间只显示一个侧边面板。

### 编辑内容如何保存

正文修改先写入本机草稿，再提交到服务端。下面展示一次修改的主要路径；服务器确认后，只清理对应的草稿，保存过程中产生的新修改会继续排队提交。

```mermaid
sequenceDiagram
    autonumber
    participant Web as Web 编辑器
    participant Draft as IndexedDB 草稿
    participant API as API 服务
    participant DB as PostgreSQL

    Web->>Draft: 写入正文、标题与基础修订号
    alt 本地草稿写入失败
        Draft-->>Web: 存储错误
        Note over Web: 保留当前页面修改，提示重试草稿保存
    else 本地草稿写入成功
        Draft-->>Web: 草稿已保存
        Web->>API: 提交修改与 baseRevision
        alt 保存成功
            API->>DB: 校验修订号，事务写入正文及关联数据
            DB-->>API: 提交成功
            API-->>Web: 返回新修订号
            Web->>Draft: 清理本次已确认的草稿
            Note over Web: 没有后续修改时显示“已保存”
        else 修订冲突
            API-->>Web: HTTP 409
            Note over Web,Draft: 保留草稿，等待选择副本或服务器版本
        else 网络或服务异常
            Note over Web,Draft: 保留草稿，等待重试或重新打开后恢复
        end
    end
```

## 本地开发

### 环境要求

- Node.js **22.22 或更新版本**，以及 Corepack。
- pnpm 版本由根目录 `package.json` 固定，使用 `corepack pnpm` 执行仓库命令。
- PostgreSQL **17**，可使用本机安装或 Docker 容器。

安装依赖并启动开发数据库：

```bash
corepack pnpm install
if [ ! -e .env ]; then
  cp .env.example .env
fi
# 在 .env 中填写两个独立随机密钥，不要提交此文件。
chmod 600 .env
corepack pnpm dev:db
```

`dev:db` 固定使用独立的 `dontskb-dev` 项目，只启动 PostgreSQL，端口绑定 `127.0.0.1:54329`。等待数据库接受连接后，执行一次迁移与所有者初始化，再启动应用：

```bash
set -a
source .env
set +a
corepack pnpm --filter @dontskb/api db:migrate
corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
corepack pnpm dev
```

打开 <http://localhost:5173>。`dev` 自动读取根目录 `.env`，本机前后端均热更新，附件默认存于忽略提交的 `.data/assets`。Vite 将 `/api` 代理到本机 `3000` 端口；`APP_ORIGIN` 必须与浏览器实际访问的源一致。使用本机 PostgreSQL 时，先创建专用空数据库，再将 `.env` 中 `DATABASE_URL` 改为对应连接地址，其余步骤相同。开发环境不需要常驻 migrate/API/Web 容器。

| 环境变量 | 用途 |
| --- | --- |
| `DATABASE_URL` | API、迁移和用户初始化使用的 PostgreSQL 连接地址 |
| `APP_ORIGIN` | 浏览器访问的完整源，包含协议、主机和必要的端口 |
| `BETTER_AUTH_SECRET` | 所有者初始化和既有密码兼容使用的密钥；部署时与 `JWT_SECRET` 分开配置至少 32 字节的随机值 |
| `JWT_SECRET` | 访问 JWT 签名密钥，显式配置至少 32 字节，与上项分开 |
| `ASSET_STORAGE_DRIVER` | `local`（默认）或 `s3`；S3 配置、CORS、清理及恢复步骤见[运维手册](docs/operations.md#private-s3--r2-storage) |
| `ASSET_STORAGE_PATH` | 上传文件的持久化目录；模板的 `../../.data/assets` 相对于 `apps/api`，也可指定绝对路径；不是可随意清理的构建缓存 |

用户初始化对相同邮箱和工作区可重复执行，但不会重置已有密码；已初始化后会拒绝设置其他所有者。应用不开放自行注册。

### 数据库与内容升级

数据库迁移位于 `apps/api/src/db/migrations/`，基线 `0000_init.sql` 建立完整表结构、索引、约束、搜索投影及认证会话，并创建 `pg_trgm` 扩展；增量 `0001_asset_uploads.sql` 增加直传申请表。数据库角色需要创建扩展的相应权限。此前未发布的旧迁移链已压成 `0000` 基线，旧链备份不能直接用于新基线；这段历史不构成重建现有数据库的授权。基于当前 `0000` 的数据库正常执行增量升级，重复迁移不会重置业务数据。

数据库结构版本与正文格式版本分别管理。旧版正文和历史快照仍可读取；新建正文、正文写入和历史恢复使用当前格式。仅修改标题或页面位置不会重写正文版本。旧版无版本字段的本地草稿按版本 1 处理；遇到当前客户端无法读取的较新草稿时，会保留原始数据并阻止编辑，避免覆盖。

## 技术栈与目录

### 系统架构

下图展示 Compose 部署下的主要访问关系。Web 应用在浏览器中运行，Web 容器提供静态资源；API 是同一个 NestJS 服务，内部按业务模块组织。正文、资源元数据及认证会话存入 PostgreSQL，附件文件独立存储。Cloudflare 公网入口由部署者在仓库之外配置。

```mermaid
flowchart TB
    Web["浏览器中的 Web 应用<br/>React · Tiptap<br/>访问 JWT 仅存内存"]
    Draft[("浏览器 IndexedDB<br/>未同步的本地草稿")]
    Refresh[("浏览器 localStorage<br/>刷新凭据与到期时间")]
    Web <-->|"草稿写入与恢复"| Draft
    Web <-->|"登录恢复与凭据轮换"| Refresh

    subgraph Server["自托管服务 · Docker Compose"]
        Caddy["Caddy<br/>同源访问入口"]
        Static["Web 容器<br/>静态资源"]
        API["NestJS API<br/>身份验证 · 知识<br/>搜索 · 资源"]
        DB[("PostgreSQL<br/>正文 · 关系 · 搜索 · 历史<br/>资源元数据 · 认证会话")]
        Assets[("local 附件卷<br/>图片与文件原始内容")]

        Caddy -->|"页面与静态资源请求"| Static
        Caddy -->|"/api/* · /health/*"| API
        API -->|"Drizzle / SQL"| DB
        API -->|"资源文件读写"| Assets
    end

    S3[("私有 S3 / R2 Bucket<br/>不可变原始字节")]
    API -->|"s3 模式 · 授权签名 / 完成校验读取"| S3
    Web -->|"短期 PUT / GET 对象授权 · 无应用 JWT/Cookie"| S3
    CF["Cloudflare<br/>公网 HTTPS 入口"]
    Web -->|"公网同源请求 · HTTPS"| CF
    CF -->|"HTTP 回源 · 部署侧保护链路"| Caddy
    Web -->|"本机完整栈 · HTTP"| Caddy
```

浏览器通过带 Bearer 的 API 请求访问正式内容；API 同时检查 JWT、服务端会话与当前工作区成员关系。Compose 仅暴露 Caddy 的 HTTP 入口；本机热更新开发由 Vite 提供前端入口及 `/api` 代理，不经过 Caddy。

| 层次 | 技术与职责 |
| --- | --- |
| Web | React 19、Vite、TanStack Router / Query；Dexie 管理草稿，Web Locks 协调跨标签页的会话刷新 |
| 编辑器 | Tiptap 3 / ProseMirror；共享内容结构、版本校验和内容投影 |
| API | NestJS 12、Express 5、jose JWT；分层处理知识、搜索、资源与身份；Better Auth 仅保留初始化/密码兼容 |
| 数据库 | PostgreSQL 17、Drizzle ORM；保存正文、页面关系、搜索数据与历史快照 |
| 接口契约 | OpenAPI、openapi-typescript、openapi-fetch；Web 通过公开 HTTP API 访问数据 |
| 工程与部署 | pnpm workspace、Turborepo、TypeScript、Vitest、Playwright、Docker Compose、Caddy |

### 项目结构

```text
apps/
  web/
    src/
      features/         登录与会话、编辑器、页面、工作区、搜索与附件交互
      styles/           工作区样式与设计变量
    tests/unit/         组件、交互、状态与客户端测试
    tests/e2e/          真实服务环境下的 Playwright 测试及专用辅助
    tests/support/      模拟浏览器环境与公共准备
  api/
    src/
      modules/
        identity/       JWT 签发、刷新轮换、会话撤销与当前用户上下文
        knowledge/      页面、页面树、标签、链接与版本历史
        search/         搜索查询与 PostgreSQL 搜索适配
        assets/         资源上传、下载与文件存储
      db/               Drizzle 表定义、数据库连接与迁移
    scripts/            所有者初始化与 OpenAPI 生成
    tests/              unit、http、integration、artifact 和 support
packages/
  editor/               内容格式、版本迁移、编辑器扩展与投影
  api-client/           OpenAPI 契约与类型化 HTTP 客户端
  shared/               共享类型
  */tests/              按需提供包级 unit 测试与 fixtures，不混入 src
ops/                    Caddy 配置与运维镜像
scripts/                冒烟检查、备份与恢复脚本
tests/                  工具配置与运维脚本测试
docs/                   运维手册、设计、计划与验收记录
```

知识、搜索、资源和身份模块均按 `interfaces/http`、`application`、`domain`、`infrastructure` 分离 HTTP 接口、应用流程、领域规则与具体存储实现。测试与 `src` 平级；API 的模拟 HTTP、真实数据库和构建产物测试分别执行。

### 应用与共享包的关系

实线表示工作区包依赖，虚线表示由 API 生成接口契约与客户端类型。`packages/editor` 同时供前后端使用，保证编辑器内容与服务端校验使用同一套格式定义；`packages/shared` 提供文档、用户、工作区标识和用户上下文类型。

```mermaid
flowchart TB
    Web["apps/web<br/>浏览器应用"]
    API["apps/api<br/>NestJS 服务"]
    Client["packages/api-client<br/>HTTP 客户端与接口类型"]
    Editor["packages/editor<br/>内容格式与编辑器能力"]
    Shared["packages/shared<br/>共享标识与上下文类型"]

    Web --> Client
    Web --> Editor
    API --> Editor
    API --> Shared
    API -.->|"生成 OpenAPI 与类型"| Client
```

Web 通过 HTTP 调用 API；图中的共享包依赖不代表在浏览器中运行后端服务。Markdown 作为交换格式由共享编辑器包转换；当前正文的权威数据源仍是数据库中的结构化 JSON。

### 数据模型：页面与知识关联

以下 ER 图按 [Drizzle 表定义](apps/api/src/db/schema.ts) 绘制，只列出关键字段。`PK` 表示主键，`FK` 表示参与数据库外键；未标记 `FK` 的逻辑引用不具有数据库外键约束。实线表示标识关系（父实体键参与子实体主键），虚线表示非标识关系。

```mermaid
erDiagram
    direction LR
    documents |o..o{ documents : "父页面与子页面"
    documents ||--o{ document_tags : "页面标签"
    tags ||--o{ document_tags : "标签关联"
    documents ||..o{ document_links : "链接来源"
    documents |o..o{ document_links : "链接目标（逻辑引用）"
    documents ||--o| document_search : "搜索投影"

    documents {
        uuid id PK
        uuid workspace_id FK "父子关系作用域"
        uuid parent_id FK "可空；同工作区父页面"
        text title
        jsonb content "结构化正文"
        integer revision "并发写入修订号"
    }
    tags {
        uuid id PK
        uuid workspace_id FK
        text normalized_name "工作区内唯一"
    }
    document_tags {
        uuid document_id PK, FK
        uuid tag_id PK, FK
    }
    document_links {
        uuid source_document_id FK
        text source_block_id
        uuid target_document_id "逻辑引用，无外键"
        text target_block_id "可空"
    }
    document_search {
        uuid document_id PK, FK
        text body_text
        jsonb blocks "内容块定位数据"
        tsvector search_vector
    }
```

页面的父子关系使用 `(workspace_id, parent_id)` 复合外键，限定父页面位于同一工作区。`documents.workspace_id` 本身没有指向 `workspaces` 的外键。内部链接保留来源内容块与目标位置，反向链接从同一张 `document_links` 表查询；搜索数据由正文派生。

### 数据模型：附件与版本历史

附件原始字节保存在 local 文件系统或私有 S3 对象存储中；数据库保存稳定 UUID 逻辑键，环境前缀只由存储配置决定。上传申请保存在 `asset_uploads`，完成内容校验后才能成为 active 附件；历史版本保存独立的正文快照。

```mermaid
erDiagram
    documents ||--o{ document_asset_references : "内容块引用"
    assets ||--o{ document_asset_references : "被页面使用"
    documents ||..o{ document_versions : "历史快照"

    documents {
        uuid id PK
        uuid workspace_id FK
        integer content_schema_version "正文格式版本"
        integer revision "当前修订号"
    }
    assets {
        uuid id PK
        uuid workspace_id FK
        uuid uploaded_by FK "上传用户"
        text storage_key UK "UUID 逻辑键，不含环境前缀"
        text sha256 "文件校验值"
    }
    document_asset_references {
        uuid workspace_id FK "复合外键组成部分"
        uuid document_id PK, FK
        text block_id PK
        uuid asset_id PK, FK
    }
    document_versions {
        uuid id PK
        uuid workspace_id FK "复合外键组成部分"
        uuid document_id FK
        uuid actor_id FK "操作用户"
        integer revision "快照对应修订号"
        integer content_schema_version
        jsonb content "不可变正文快照"
    }
```

附件引用通过两组含 `workspace_id` 的复合外键关联页面和资源，历史版本也通过复合外键关联页面。`block_id` 定位 JSON 正文中的内容块，数据库没有独立的内容块表；历史正文中的资源引用随快照保留，`document_asset_references` 记录当前页面的引用。

### 数据模型：认证会话

JWT 会话关联用户与密码记录，初始迁移包含 `auth_sessions` 和 `auth_refresh_tokens`。一个会话关联历次轮换凭据的摘要，旧凭据的使用记录用于检测重放。

```mermaid
erDiagram
    user ||..o{ account : "登录凭据"
    user ||..o{ auth_sessions : "登录会话"
    auth_sessions ||..o{ auth_refresh_tokens : "轮换凭据记录"

    user {
        uuid id PK
        text email UK
    }
    account {
        uuid id PK
        uuid user_id FK
        text password "已有密码哈希"
    }
    auth_sessions {
        uuid id PK
        uuid user_id FK
        timestamp expires_at "固定会话期限"
        timestamp revoked_at "可空；撤销时间"
    }
    auth_refresh_tokens {
        uuid id PK
        uuid session_id FK
        text digest UK "刷新凭据摘要"
        timestamp used_at "可空；首次使用时间"
    }
```

刷新操作在事务中锁定会话、标记旧凭据已使用并写入新摘要；重用已使用的凭据会撤销整条会话。数据库不保存访问 JWT 或刷新凭据原文。旧 `session`、`verification` 表保留兼容，但不再用于公开 Cookie 登录。

工作区归属由 `workspaces` 和 `workspace_members` 管理。成员表的 `user_id` 唯一，一个用户最多关联一个工作区；每次业务鉴权重新读取成员关系，表结构不代表已开放多人协作。

## 检查与测试

统一验证入口：

```bash
corepack pnpm verify
```

`verify` 依次运行包级测试、类型检查、构建、Node 产物启动、备份逻辑和工具配置检查。工具配置检查需要 Docker CLI 与 Compose，但不需要容器引擎运行。`test:docker`、真实数据库、浏览器和备份恢复演练另行执行。

| 单独执行 | 范围 |
| --- | --- |
| `corepack pnpm test:unit` | 包级单元、组件与进程内 HTTP 测试，无需数据库 |
| `corepack pnpm check` / `corepack pnpm build` | 类型检查 / 构建 |
| `corepack pnpm test:artifact` | 构建并启动实际 Node API 产物 |
| `corepack pnpm test:backup` / `corepack pnpm test:tooling` | 备份逻辑 / 测试入口、目录及 Compose 配置 |
| `corepack pnpm test:docker` | Docker 引擎和已构建的 `MIGRATION_TEST_IMAGE`；验证非 root 迁移工具完全断网可用 |
| `corepack pnpm test:integration` / `corepack pnpm test:auth` | 分别使用专用 PostgreSQL 数据库执行集成 / 认证测试 |
| `corepack pnpm test:e2e:chromium` / `corepack pnpm test:e2e:webkit` | 分别访问独立环境执行浏览器验收 |
| `corepack pnpm test:restore` | 使用两份专用数据库、附件目录和 PG 工具执行真实恢复演练 |

需要绕过缓存验证时：

```bash
CI=true TURBO_FORCE=true corepack pnpm exec turbo run check --force
CI=true TURBO_FORCE=true env -u DATABASE_URL corepack pnpm exec turbo run test --force
CI=true TURBO_FORCE=true corepack pnpm exec turbo run build --force
```

普通测试不依赖数据库；上方强制测试示例额外移除 `DATABASE_URL`。真实数据库测试通过根入口显式读取 `TEST_DATABASE_URL`，不会回退到日常数据库。作为入口的专用测试库需手动创建并迁移；初始结构回归还会创建、迁移并删除它自己随机命名的临时数据库，需要测试角色具备 CREATEDB 权限，不会删除作为入口的测试库或其他数据库。完整目录和执行入口见[测试与环境说明](docs/testing-and-environments.md)。

修改 API 契约后，重新生成 OpenAPI 和客户端类型，并检查生成差异：

```bash
corepack pnpm --filter @dontskb/api openapi:generate
```

### PostgreSQL 集成测试

集成测试会写入测试数据，必须使用**独立的一次性数据库**。例如，在未占用的 `54330` 端口启动内存存储的测试实例：

```bash
validation_db="dontskb-validation-$(date +%Y%m%d%H%M%S)"
docker run -d --name "$validation_db" --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=dontskb -e POSTGRES_PASSWORD=dontskb -e POSTGRES_DB=dontskb -p 127.0.0.1:54330:5432 postgres:17-alpine
docker exec "$validation_db" pg_isready -U dontskb -d dontskb
```

等待 `pg_isready` 报告接受连接后执行：

```bash
DATABASE_URL=postgres://dontskb:dontskb@localhost:54330/dontskb corepack pnpm --filter @dontskb/api db:migrate
TEST_DATABASE_URL=postgres://dontskb:dontskb@localhost:54330/dontskb corepack pnpm test:integration
```

测试涵盖空库初始化、写入后重复迁移的幂等性、页面树与并发写入、标签、搜索、资源引用、历史恢复及内容版本兼容。上方容器初始化的测试角色满足 CREATEDB 要求；使用自建 PostgreSQL 时需另行确认测试权限，不要将其照搬到生产角色。认证集成还需在另一份全新迁移的专用库设置 `TEST_DATABASE_URL` 并执行 `corepack pnpm test:auth`；常规无数据库测试通过不代表这些用例已执行。

### 迁移镜像断网验证

先在仓库根目录构建迁移镜像，再指定该镜像运行测试：

```bash
docker build --target migrate -f apps/api/Dockerfile -t dontskb-migrate-check .
MIGRATION_TEST_IMAGE=dontskb-migrate-check corepack pnpm test:docker
```

构建需要下载依赖；测试阶段以 `--network none` 运行临时容器，确认非 root 用户能使用构建时缓存的固定版本 pnpm 和 Drizzle，结束后清理自己创建的容器。此测试不连接数据库，不等同于真实迁移或完整 Compose 启动验收。

### 浏览器验收

Playwright 默认使用 Chromium，访问 `http://localhost:8080`，不会自动启动服务。先安装测试浏览器：

```bash
corepack pnpm --filter @dontskb/web exec playwright install chromium webkit
```

使用全新 Compose 项目启动服务，确保 `8080` 端口可用，并初始化测试账号：

```bash
acceptance_project="dontskb-acceptance-$(date +%Y%m%d%H%M%S)"
docker compose --env-file .env.test.example -p "$acceptance_project" up -d --build
bash scripts/smoke.sh
docker compose --env-file .env.test.example -p "$acceptance_project" run --rm -e NODE_ENV=test -e E2E_PASSWORD=dontskb-local-test migrate corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local --password-env E2E_PASSWORD
E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test corepack pnpm test:e2e:chromium
```

环境变量传入密码的方式仅在 `NODE_ENV=test` 下可用。每个引擎使用独立的新项目、数据库和附件目录；WebKit 使用另一套新环境执行 `corepack pnpm test:e2e:webkit`，同时运行需区分端口和 `E2E_BASE_URL`。不得复用已写入固定名称页面的测试库。使用已有测试账号时，必须提供其原始密码。登录辅助只对真实 429 按 `Retry-After` 有界等待，不重试 401、5xx 或业务写入，也不修改生产限流。

使用本机 API 和 Vite 时，设置 `E2E_BASE_URL=http://localhost:5173`。现有八个场景覆盖编辑保存、页面组织、浏览器前进/后退检查点、附件、长文档、草稿与冲突恢复、版本历史及无 Cookie 持久登录/退出；受保护资源核对 Bearer、无 Cookie、下载文件名与字节。长文档功能测试不等同于性能验收。认证测试关闭 trace/HAR，断言及直接 API 调用使用凭据安全诊断；不要把令牌、storage 原值或完整请求头写入日志。

### 已记录的验收结果

[2026-09-06 开发环境重置报告](docs/superpowers/reports/2026-09-06-development-environment-reset.md) 记录了当前 `0000_init.sql` 基线的验收及本地 `main` 集成后复验：

| 验证层次 | 已记录结果 |
| --- | --- |
| 主分支无缓存验证 | 531 个常规测试，所有类型检查与构建通过；产物、备份逻辑和工具配置检查另行通过 |
| 真实 PostgreSQL | 业务集成 29 项、认证集成 12 项通过，包含空库初始化与重复迁移验证 |
| 完整 Docker | API/Web/migrate/Caddy 镜像实际构建；空库迁移成功，常驻服务全部健康，HTTP readiness 与首页通过 |
| 迁移镜像断网 | 非 root 用户运行固定版本迁移工具通过，1 项 |
| 真实浏览器 | Docker 完整栈上的 Chromium 8 项通过，覆盖编辑、附件、持久登录、知识组织、草稿与历史恢复 |

这些是报告所对应代码与隔离环境的记录，不代表每次文档更新都重跑测试。新基线尚未重跑 WebKit 和真实 dump/restore；旧阶段的双浏览器、浏览器进程重启及备份恢复证据保留在[JWT 发布报告](docs/superpowers/reports/2026-09-06-jwt-authentication.md)，不替代新基线验收。物理中文输入法和经校准的长文档性能仍待独立验收；现有 React `act`、前端包体积和测试环境提示也仍有记录。

## 生产部署与数据恢复

生产环境与测试共用 [compose.yaml](compose.yaml)，参考 [.env.production.example](.env.production.example) 配置公开访问源、数据库凭据、相互独立的 `BETTER_AUTH_SECRET` / `JWT_SECRET` 和宿主机备份目录，然后通过 `docker compose --env-file .env.production up -d --build` 启动。入口仅暴露 Caddy 的 HTTP 端口，认证使用 Header JWT；持久化数据库和附件，不维护证书或 Cookie 会话。公网 HTTPS 由 Cloudflare 提供，HTTP 回源链路及源站访问控制由部署侧负责。

完整操作步骤见[生产运维手册](docs/operations.md)，包括首次部署、所有者初始化、维护窗口、容器备份和恢复演练。

备份由 PostgreSQL 转储、完整附件目录和带 SHA-256 校验的清单组成。备份时需要暂停 API 写入，协调数据库与文件快照。

```mermaid
flowchart TB
    Pause["维护窗口：暂停 API 写入"] --> Backup["执行备份脚本"]
    DB[("PostgreSQL")] -->|"数据库转储"| Backup
    Assets[("附件目录")] -->|"复制原始文件"| Backup
    Backup --> Archive["备份目录<br/>database.dump · assets/<br/>manifest.json"]
    Archive --> Resume["备份完成后恢复源服务写入"]
    Archive -->|"需要恢复时"| Verify["校验文件清单、SHA-256<br/>以及数据库和附件目标为空"]
    Verify --> Restore["恢复数据库与附件<br/>写入新的空目标"]
    Restore --> Start["运行迁移<br/>启动恢复后的服务"]
```

图中展示成功路径；备份失败后也需要显式重启源 API，保留诊断信息再排查。

本机和 Compose 运维容器使用同一套脚本：

```bash
node scripts/backup.mjs --output /new/backup/directory
node scripts/restore.mjs --input /existing/backup/directory
```

备份需要 `DATABASE_URL` 和 `ASSET_STORAGE_PATH`；恢复需要 `RESTORE_DATABASE_URL` 和 `RESTORE_ASSET_STORAGE_PATH`。可通过 `PG_BIN_DIR` 指定兼容的 PostgreSQL 17 客户端工具。

数据库备份包含认证会话和刷新凭据摘要。部署密钥不在备份中，需要独立保管；浏览器内存中的访问 JWT 和 localStorage 中的刷新凭据原文也不属于此备份。

恢复仅接受空数据库和不存在或为空的附件目录，执行前会校验清单与文件，不会删除或覆盖已有用户数据。**恢复目标不要预先运行迁移或用户初始化**；恢复成功后再启动迁移与应用。真实 PostgreSQL 恢复冒烟测试的准备及执行方式见运维手册。

## 项目文档

| 文档 | 内容 |
| --- | --- |
| [编码代理协作指南](AGENTS.md) | 项目职责、实现边界、验证命令、数据保护与交付约定 |
| [生产运维手册](docs/operations.md) | HTTP 部署、Cloudflare 公网入口、备份格式、维护窗口与恢复演练 |
| [测试与环境说明](docs/testing-and-environments.md) | 独立测试目录、隔离数据库/浏览器、统一 Docker 配置与安全诊断 |
| [开发环境重置报告](docs/superpowers/reports/2026-09-06-development-environment-reset.md) | 当前初始迁移基线、完整 Docker 与 Chromium 验收、本地 main 复验及限制 |
| [JWT 认证发布报告](docs/superpowers/reports/2026-09-06-jwt-authentication.md) | 持久登录、会话撤销、双浏览器与本地 main 集成证据及限制 |
| [产品与架构设计](docs/superpowers/specs/2026-09-05-dontskb-product-architecture-design.md) | 产品方向、系统边界和设计约束，包含尚未实现的目标 |
| [第二阶段：知识组织](docs/superpowers/reports/2026-09-05-phase-2-knowledge-organization.md) | 页面树、标签、内部链接、反向链接与搜索验收 |
| [第三阶段：资源与运维](docs/superpowers/reports/2026-09-05-phase-3-assets-and-operations.md) | 附件、版本历史、备份恢复与跨浏览器验收 |
| [第四阶段：编辑体验](docs/superpowers/reports/2026-09-05-phase-4-editor-quality.md) | 内容格式升级进展、兼容性证据与待完成事项 |
| [工作区导出计划](docs/superpowers/plans/2026-09-05-workspace-portability.md) | Markdown 加附件导出的后续实现计划 |
