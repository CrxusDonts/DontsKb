# 架构与数据模型

[返回项目首页](../README.md) · [文档导航](README.md)

## 当前 Java Agent 切片

当前客户端的业务后端为同级 `DontsKb-server` 的 Java 模块化单体；下方 NestJS、JWT 与旧 Pi 图表保留为历史结构参考，不能作为 Java 当前契约。新增 `agent` 业务模块拥有会话、任务、执行协调、结果和 SSE，身份复用 owner + Sa-Token Bearer。框架执行采用 AgentScope Java 2.0.4/JDBC，产品数据和框架状态分开持久化；已接入只读知识工具及经用户确认的语义文章修改；框架通过原生HITL/外部结果继续，任务依据回执和当前目标检查完成。已增加收集文字授权、只读 MCP、逐项审批的受控远程写入和确认记忆。外部操作拥有独立PG记录/租约/核实预算，业务回执和框架提交分别处理；未知结果只查询原操作。真实外部服务及原生真机验收仍待完成。Web 新适配位于 `features/personal-agent`，生产开关仍关闭；当前边界见[Agent 运行](agent-runtime.md)。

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
        API["NestJS API<br/>身份验证 · 知识<br/>搜索 · 资源 · 收集卡片"]
        DB[("PostgreSQL<br/>正文 · 关系 · 搜索 · 历史<br/>资源元数据 · 认证会话")]
        Assets[("local 附件卷<br/>图片与文件原始内容")]

        Caddy -->|"页面与静态资源请求"| Static
        Caddy -->|"/api/* · /health/*"| API
        API -->|"Drizzle / SQL"| DB
        API -->|"local 模式 · 资源文件读写"| Assets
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

### 私有附件直传与读取

S3 模式下，API 授权并验证文件，浏览器直接与对象存储传输字节。上传成功不等于附件可用，必须通过完成接口的内容校验才能引用；local 模式仍由 API 接收 multipart 上传并鉴权返回文件。

```mermaid
sequenceDiagram
    participant Web as Web 应用
    participant API as API 服务
    participant DB as PostgreSQL
    participant S3 as 私有对象存储

    Web->>API: Bearer 鉴权，申请上传
    API->>DB: 保存 pending 上传申请
    API-->>Web: 短期 PUT URL 与必需请求头
    Web->>S3: PUT 原始字节，不携带应用 JWT/Cookie
    S3-->>Web: 对象创建成功
    Web->>API: Bearer 鉴权，确认上传完成
    API->>S3: HEAD / GET 校验大小、内容与 SHA-256
    API->>DB: 事务创建 active 附件，申请标记 completed
    API-->>Web: 返回可引用的附件元数据
    Web->>API: Bearer 鉴权，申请读取地址
    API-->>Web: 短期 GET URL
    Web->>S3: GET 原始字节，不携带应用 JWT/Cookie
    S3-->>Web: 文件内容
    Note over Web: 跨源 S3 图片直接加载；local / 同源图片和附件下载使用 Blob
```

图中展示成功路径；PUT 绑定 `Content-Type` 和 `If-None-Match: *`，禁止覆盖已有对象。校验失败的上传不能激活，过期未完成申请通过显式清理命令处理。图片加载失败时最多自动刷新一次授权，仍失败则显示手动重试入口；同一签名地址重新返回时也会触发原生图片重载。接口与失败行为见[附件 API](assets-api.md)。

### 技术选型

| 层次 | 技术与职责 |
| --- | --- |
| Web | React 19、Vite、TanStack Router / Query；Dexie 管理草稿，Web Locks 协调跨标签页的会话刷新 |
| 编辑器 | Tiptap 3 / ProseMirror；共享内容结构、版本校验和内容投影 |
| API | NestJS 12、Express 5、jose JWT；分层处理知识、搜索、资源与身份；Better Auth 仅保留初始化/密码兼容 |
| 数据库 | PostgreSQL 16/17（开发默认 16）、Drizzle ORM；保存正文、页面关系、搜索数据与历史快照 |
| 接口契约 | OpenAPI、openapi-typescript、openapi-fetch；Web 通过公开 HTTP API 访问数据 |
| 工程与部署 | pnpm workspace、Turborepo、TypeScript、Vitest、Playwright、Docker Compose、Caddy |

### 项目结构

```text
apps/
  web/
    src/
      features/         登录与会话、编辑器、页面、工作区、搜索与附件交互
      styles/           Tailwind 入口、设计变量与工作区基础样式
    tests/unit/         组件、交互、状态与客户端测试
    tests/e2e/          真实服务环境下的 Playwright 测试及专用辅助
    tests/support/      模拟浏览器环境与公共准备
  api/
    src/
      db/               数据库连接生命周期、Drizzle 表定义与增量迁移
      modules/
        identity/       JWT 签发、刷新轮换、会话撤销与当前用户上下文
        knowledge/      页面、页面树、标签、链接与版本历史
        captures/       卡片、关联/整理事务、安全链接预览与租约 runner
        search/         搜索查询与 PostgreSQL 搜索适配
        exports/        选中页面的 Markdown 与附件导出
        imports/        Markdown/ZIP 预览、资源映射与批量新建
        assets/         本地上传、S3 直传授权、完成校验与私有读取
        settings/       账号阅读偏好、工作区服务配置的加密保存与运行时读取
        agent/          Pi Agent 运行、对话历史、工具、提案与追踪适配
      platform/         共享安全 HTTP、观测与应用 origin 配置
      scripts/          过期上传清理 CLI 入口
    scripts/            所有者初始化与 OpenAPI 生成
    tests/              unit、http、integration、artifact 和 support
  browser-extension/    MV3 收集弹窗、设备授权与持久队列
  cli/                  通过设备授权供外部 Agent 使用的可执行客户端
    src/                命令协议、文件输入、资源缓存、凭据和恢复日志
    tests/              命令、进程与发布产物验证
packages/
  editor/               内容格式、版本迁移、块操作、Markdown 转换与投影
  api-client/           OpenAPI 契约与类型化 HTTP 客户端
  sdk/                  供脚本、dontskb CLI 和外部 Agent 使用的 Node.js 客户端
  shared/               共享类型
  */tests/              按需提供包级 unit 测试与 fixtures，不混入 src
ops/                    Caddy 配置与运维镜像
scripts/                开发测试入口、冒烟检查、local/S3 备份与恢复
tests/                  工具配置与运维脚本测试
docs/                   运维手册、设计、计划与验收记录
```

知识、搜索、资源和身份模块均按 `interfaces/http`、`application`、`domain`、`infrastructure` 分离 HTTP 接口、应用流程、领域规则与具体存储实现。顶层 `DatabaseModule` 统一拥有连接的创建和关闭，各业务模块显式导入它；domain/application 的依赖方向由 Biome 和工具测试约束。测试与 `src` 平级；API 的模拟 HTTP、真实数据库和构建产物测试分别执行。

跨模块不能引用另一模块的私有 `infrastructure`。需要同事务写正文的 Agent、收集整理通过 `knowledge/public/transactions.ts` 接入，由调用方持有工作区锁，知识模块统一负责内容校验、CAS、投影与历史。共享安全 HTTP、Langfuse 适配和 origin 配置放在 `platform/`，避免 settings 与 agent 相互依赖；工具测试检查这些边界。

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

### 账号偏好与服务配置

`settings/preferences` 用独立的 `user_preferences` 表保存主题、正文字体和正文宽度，主键为 `user_id`，删除账号时级联删除。GET / PATCH `/api/v1/settings/preferences` 复用 Bearer 认证，以服务端 Actor 的 userId 确定归属；客户端不能指定其他用户。PATCH 只更新提供的字段，PostgreSQL upsert 原子合并不同设备的独立字段；同字段以最后成功写入为准。此表不含凭据，不依赖配置加密密钥。增量迁移为 `0018_user_preferences.sql`，OpenAPI 与客户端类型由 API 生成。

Web 根节点加载账号偏好，设置与正文消费同一状态。选择即时生效，串行保存并保留最新选择；服务器确认后才显示已保存。浏览器仅保留启动缓存及按账号隔离的未确认修改，失败可手动重试，恢复联网或重新登录同一账号时重试；重新聚焦窗口读取其他设备的保存结果。首次未初始化账号可导入旧浏览器阅读偏好，`initializeOnly` 在数据库已有记录时返回现值，避免覆盖另一设备。旧缓存的初始化归属只认领一次，不自动带到其他账号。

模型、网络搜索和追踪连接仍由 `workspace_settings` 按工作区保存，密钥经加密，表单显式提交；它们的加载或加密配置缺失不阻止通用账号偏好保存。侧栏尺寸、面板展开与阅读位置仍是设备布局状态。

### 数据模型：页面与知识关联

以下 ER 图按 [Drizzle 表定义](../apps/api/src/db/schema.ts) 绘制，只列出关键字段。`PK` 表示主键，`FK` 表示参与数据库外键；未标记 `FK` 的逻辑引用不具有数据库外键约束。实线表示标识关系（父实体键参与子实体主键），虚线表示非标识关系。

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
        text status "active 或 trashed"
        timestamp trashed_at "删除时间，可空"
        uuid trash_batch_id "同次删除批次，可空"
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

页面的父子关系使用 `(workspace_id, parent_id)` 复合外键，限定父页面位于同一工作区。`documents.workspace_id` 本身没有指向 `workspaces` 的外键。内部链接与本站普通超链接统一保留来源内容块与目标位置，反向链接从同一张 `document_links` 表查询；搜索数据由正文派生。绝对链接的站点归属由组合根注入 `APP_ORIGIN`，不硬编码生产域名。Web 的“引用”列表从当前正文草稿和当前工作区页面树派生，反向链接从已提交的索引读取，在只读 repeatable-read 事务内先查全部 occurrences，再按唯一来源读取正文生成各处最多 240 字符的摘录；两者分别展示、按页面分组。

### 数据模型：附件与版本历史

附件原始字节保存在 local 文件系统或私有 S3 对象存储中；数据库保存包含工作区、UTC 日期和附件 ID 的相对存储键，S3 环境前缀只由存储配置决定。附件 ID 本身仍为 UUID。上传申请保存在 `asset_uploads`，完成内容校验后才能成为 active 附件；历史版本保存独立的正文快照。

```mermaid
erDiagram
    documents ||--o{ document_asset_references : "内容块引用"
    assets ||--o{ document_asset_references : "被页面使用"
    documents ||..o{ document_versions : "历史快照"
    asset_uploads |o..o| assets : "完成后同 ID（逻辑关联）"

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
        text storage_key UK "工作区 / 日期 / 附件路径，无 S3 前缀"
        text sha256 "文件校验值"
    }
    asset_uploads {
        uuid id PK "完成后用作附件 ID"
        uuid workspace_id FK
        uuid uploaded_by FK
        text storage_key UK "申请时生成，完成后保持不变"
        integer expected_size "声明大小，完成时校验"
        timestamp expires_at "上传授权到期时间"
        text status "pending 或 completed"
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

附件引用通过两组含 `workspace_id` 的复合外键关联页面和资源，历史版本也通过复合外键关联页面。`block_id` 定位 JSON 正文中的内容块，数据库没有独立的内容块表；历史正文中的资源引用随快照保留，`document_asset_references` 记录当前页面的引用。`document_version_asset_references` 与 `document_change_asset_references` 分别投影不可变历史、成功变更回执的附件引用，与所属快照同事务持久化，并由外键随快照删除。三类正文记录的 `asset_references_projected` 标记表示投影已完成；内容变化的数据库触发器先使标记失效，正文写入器替换引用后再置为完成。清理通过索引判断引用，不在锁内解析全部正文。

`asset_uploads` 与 `assets` 没有数据库外键：直传完成时应用使用同一 ID 创建附件；pending 申请尚无附件，local 上传也不创建直传申请。因此图中两端均为可选关系。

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

## 编辑内容如何保存

保存状态中的 **已保存** 表示服务器已确认；**尚未同步** 表示服务器写入未成功，并提供重试入口。冲突与本地保存失败分别显示处理方式；本地草稿未完整落盘时不会显示“已保存在本机”。

浏览器草稿按文档与编辑会话独立保存（IndexedDB `sessions` 复合键），旧版 `drafts` 表保持原样并参与恢复。多个会话可在恢复对话框选择；恢复并保存一份后，可继续查看其他本机草稿。确认保存、放弃或另存只清理精确匹配的 draftRevision，不影响其他标签页。遇到未知未来内容版本时保留原始记录并阻止不安全恢复。自动保存与元数据更新共用 rebase 失败处理：立即撤销本地保护标记，允许重试落盘。

新建与冲突副本使用 `PageCreation` 冻结完整输入和 operationId，并在标签页 sessionStorage 保存未完成意图及回执。记录按平台 API origin、公开账号 ID 和操作目标隔离，创建前后校验认证会话；组件重挂载或刷新后重试沿用原操作。已确认创建后的导航或草稿清理失败单独提示，重试复用回执。冲突副本始终取所选恢复草稿或当前编辑器快照。sessionStorage 不能覆盖关闭整个标签页后的恢复；已落盘正文仍由 IndexedDB 草稿保护。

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

## 内容与写入边界

正文格式版本由 `packages/editor/src/content-schema-version.ts` 管理，目前支持版本 1–10。内容校验使用 `createContentExtensions`，浏览器行为由 `createEditorExtensions` 组装；正文投影从最终 snapshot 在持久化边界统一生成。编辑会话由 `useDocumentEditingSession` 协调正文、标题、草稿恢复与保存，页面组件负责布局和导航。

标题输入框在中文组合输入期间由浏览器保留原生待选文字，React 不回写 value，也不把拼音中间态提交给编辑会话。标题和正文的组合输入均暂停自动保存；选字结束后，标题最终值沿用本地草稿与服务器确认流程。候选字的确认回车不移走焦点，之后的普通回车才进入正文。浏览器事件回归覆盖 Chromium 和 WebKit，物理输入法行为仍需在实际输入法中验证。

### 页面树元数据与正文写入

页面树列表与回收站查询树元数据，并为未命名页面附带 `previewText`：从现有 `document_search.body_text` 按文档 ID 与工作区读取最多 512 个字符，不读取或解析 JSON 正文。最近访问和收藏返回同一摘要投影；正式 title 与排序保持不变。移动/排序/回收/恢复事务只查询树元数据，不解析无关页面正文。树事务保留工作区锁及 revision CAS，仅更新树字段、revision、updatedAt 和搜索时间戳；不重建正文、链接、附件投影或内容历史。响应需要正文时，只读取本次操作的目标页面。新建、导入与收集整理的排序修复复用此路径，新正文仍走完整投影写入。

### 工作区与策略模块边界

工作区外壳属性与正文相关区域分开发布：正文、历史和当前页面操作由局部区域订阅，标题、权限及布局仍更新外壳。操作回调保留稳定入口，在提交后的布局阶段切换到最新实现；页面标识校验避免新旧页面内容配错。编辑会话仍是正文和保存策略的唯一负责人。

Agent 工具集合位于 `agent-tools.ts`，运行服务提供必须执行的取消/租约检查，提案的实际审批写入继续由运行服务协调。剪贴板分为纯协议解析、HTML 转换和浏览器事件适配；协议共享正文属性规则，同时保留 Slice、来源工作区及版本检查。路由入口只接入独立的历史离开保护与创建页面用例。导入的路径、排序、引用转换等计算集中于 `workspace-import-plan.ts`，上传失败补偿和数据库提交仍由导入服务统一协调。

## 收集卡片与异步预览

```mermaid
flowchart LR
  Web[Web 收集箱] --> Client[公开 API 契约]
  AI[外部 AI + Skill] --> CLI[CLI]
  CLI --> SDK[Node SDK]
  Extension[MV3 弹窗 / 后台队列] --> BrowserSDK[SDK browser 入口]
  SDK --> HTTP[Bearer API]
  BrowserSDK --> HTTP
  Client --> HTTP
  HTTP --> Capture[CaptureService]
  Capture --> DB[(PostgreSQL)]
  Runner[同进程 Preview runner] -->|短事务领取 / 回写| DB
  Runner --> Fetcher[安全 HTTP 获取 / metascraper]
  Fetcher --> Internet[外部 HTML]
  Capture --> Writer[同事务 DocumentWriteAdapter]
  Writer --> DB
```

Web 收集草稿按公开 `/auth/me` 返回的 user/workspace 绑定归属，IndexedDB 通过复合索引只恢复当前账号的草稿；写入与回执清理也校验归属和认证代次。切换账号取消旧会话请求并卸载表单，再打开时重新取得身份。旧版没有归属字段的草稿保留原样，不自动认领或提交给任何账号。

`captures` 是独立聚合，不把临时收集塞入页面树。`captures` 保存原文、用户字段、来源、预览、CAS revision、请求 hash 与不可变创建回执；`capture_asset_references`、`capture_document_links` 通过 workspace 复合外键保留资源/页面关系；`capture_preview_jobs` 保存来源版本、状态和租约；`capture_document_previews` 保存不可变整理预览及提交回执。来源 hostname 是可重建投影；`db:migrate` 在 SQL 迁移后显式按每批 100 条跨工作区回填并校验完整性。无效历史 URL 保留空字符串 sentinel。搜索只读：含卡片的搜索与 readiness 共享完整性校验，首次未成功时合并并发校验，失败可重试、成功缓存；未校验成功不返回部分结果。该缓存依赖现代写入端同步维护 hostname，升级期间必须停止旧写入端。数据库不可达不阻止 listener 与 liveness。搜索在同一个 PostgreSQL UNION ALL 查询中按相关度、时间、类型和 ID 排序。

创建事务先获取与正文写入、Agent 引用和孤立附件清理相同的 workspace advisory lock，再获取成员/卡片/资源锁；同时保存卡片、active 附件引用、原始回执和预览任务。清理的 retain 集合包含所有正常及回收站卡片的 content/preview 引用；deleting 标记提交后拒绝新增引用，存储字节删除在事务外也不会与新引用竞争；同 actor/workspace/operation ID 相同 hash 重放回执，不同 hash 冲突。整理成页面先生成持久化预览，提交锁定预览、卡片和工作区树，复验修订/归属/附件，再通过唯一正文写入适配器的同事务入口写页面、所有投影、初始历史、关联及回执。事务中不请求外网。普通关联不改正文或卡片修订；整理成功只递增一次。

runner 每秒尝试领取，最多五个并发任务，`FOR UPDATE SKIP LOCKED` 和 60 秒租约支持重启及多进程。完成时校验 owner、attempt、租约、来源版本和回收状态。来源版本首版固定为 1，用户标题/备注修改不使网络结果失效；预览不会覆盖用户字段、编辑 revision 或 updatedAt。网络/5xx 最多三次重试，延迟 1/5/30 分钟；其他终态保持 unavailable。关闭 API 时取消网络并等待批次，之后关闭 DB。

获取器每跳校验全部 A/AAAA，阻止私网、loopback、link-local、组播及特殊地址，并将已验证 IP 固定到连接；HTTPS 保留 SNI 和正常证书校验。最多五次跳转、2 MiB HTML、连接/TLS 三秒、总共十五秒；不携带 Cookie/Auth/Referer，不执行脚本，压缩或非 HTML 响应降级。metascraper 仅提供有界文本元数据，远端封面下载尚未实现；日志仅稳定错误码。

扩展只在明确页面/选区操作时读取有限元数据。可选 host 声明允许自托管，实际授权仅配置服务器的精确 origin；非 loopback HTTP 被拒绝。storage.local 保存刷新凭据、绑定 server/account 的队列，访问 JWT 只在 storage.session/内存；受信任扩展上下文可读，网页与内容脚本不可读。后台 Web Locks、持久租约状态与 epoch 防止 worker 重启或账号切换污染请求；不依赖弹窗存活，浏览器关闭期间暂停。队列至多 200 条，只淘汰最旧成功回执，unknown/pending 保留。

整理预览未提交时有效 30 天；新预览请求按 actor/workspace 机会清理至多 50 条已过期且无回执的记录，使用部分索引及 SKIP LOCKED。提交在锁内再次验证期限，已提交回执永不被该清理删除。空闲系统允许过期记录延后物理清理。

工作区顶栏的页面模式（浏览/编辑）与正文宽度（标准/宽版）共用圆角矩形分段按钮，复用 surface/border/text/focus token。选中状态不平移、不改变文字字重或占位；桌面最小 44×32px，窄屏和 coarse pointer 高度至少 44px。该调整只改变这两组同容器控件的样式，保留 aria-pressed、离开保护、键盘操作及阅读锚点/选区逻辑。

### macOS 客户端

`apps/desktop` 提供 Tauri 2 原生壳，打包 `apps/web` 的 desktop 模式静态产物。`apps/web/src/platform` 是平台边界：启动时注入服务 origin、HTTP transport、内存凭据镜像和异步 Keychain 持久化钩子，认证/路由模块随后才加载。凭据落盘成功后发布会话状态；原生 HTTP 禁用 Cookie jar，非 API origin 不携带应用授权。关闭事务复用 UI 离开保护并冻结新输入。后端与公开 HTTP 契约不变；详见 [桌面端](desktop.md)。

## 发布与公开阅读

publishing 模块持有公开快照、预览、资源清单、搜索和回执；通过 knowledge/public 与 assets/public 获取工作区内来源。packages/blog-content 是 Tiptap 公共投影，apps/blog 是只使用匿名公开契约的 Astro SSR 站点。新表随增量迁移 0018 创建，公开快照与私有文档生命周期分离。见[个人博客](personal-blog.md#发布内容与数据)。
