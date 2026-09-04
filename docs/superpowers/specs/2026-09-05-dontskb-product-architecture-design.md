# DontsKb 产品与技术架构设计

**状态：** 待最终审阅

**日期：** 2026-09-05

**阶段：** Web 首版；为 CLI、移动端和 Agent 保留稳定边界

## 1. 背景与目标

DontsKb 是一个可自行开发、部署和长期维护的个人知识库。它首先是一款高质量的写作与知识组织工具，未来再逐步成为 CLI、移动端和 Agent 共用的知识底座。

首版的核心目标不是尽快交付一个“基本可用”的富文本输入框，而是建立一套接近 Notion 的高频编辑体验，并让内容模型、接口和后端架构能够自然支持后续多端与 Agent。

### 1.1 首版目标

- 提供接近 Notion 的块编辑体验，适合长期、高频写作。
- 支持页面树、标签、内部链接、反向链接与全文搜索。
- 前后端彻底分离，Web 仅通过稳定的 HTTP API 访问业务能力。
- 后端采用务实 DDD、模块化单体和六边形依赖方向。
- 单用户、自托管优先，同一套 Docker Compose 可用于本地与公网服务器。
- 为未来 CLI、移动端和 Agent 保留文档级及块级操作能力。

### 1.2 非目标

以下能力不进入首版，以避免编辑器核心体验被稀释：

- Notion Database、看板、表格数据库等结构化数据库产品能力。
- 多人实时协作、评论、公开发布和复杂权限系统。
- 首版即引入独立搜索集群、消息队列、微服务或完整 CQRS 基础设施。
- 首版即实现 AI 写作或 Agent 自动改写。
- 逐像素复制 Notion；目标是相近的交互质量和心智模型，而非品牌复刻。

## 2. 核心设计原则

1. **编辑器是产品核心，不是表单控件。** 编辑体验作为独立垂直模块设计、实现和验收。
2. **结构化内容是唯一事实来源。** PostgreSQL 中的 Tiptap/ProseMirror JSON 是标准内容；Markdown 是交换格式。
3. **应用边界稳定。** Web、未来 CLI、移动端和 Agent 都调用公开 API，不直接连接数据库或复用 Nest 内部服务。
4. **领域内核保持纯净。** Domain 不依赖 NestJS、Drizzle、HTTP、环境变量或具体存储实现。
5. **先做模块化单体。** 在单体内建立清晰边界；只有出现明确的独立扩展需求时才拆服务。
6. **自托管优先。** 核心运行不依赖 Tiptap Cloud 或其他必需 SaaS。
7. **保护用户内容。** 自动保存、离线草稿、冲突处理、历史版本和备份都属于基础能力。

## 3. 系统全景

```text
┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐
│ Web / Vite  │  │ CLI (future)│  │Mobile(future)│  │Agent(future)│
└──────┬──────┘  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘
       └─────────────────┴────────────────┴─────────────────┘
                                  │
                        REST / OpenAPI / JSON
                                  │
                     ┌────────────▼────────────┐
                     │ NestJS Modular Monolith│
                     │ Knowledge / Search     │
                     │ Assets / Identity      │
                     │ Agent (future)         │
                     └────────────┬────────────┘
                                  │
                 ┌────────────────┴────────────────┐
                 │                                 │
          ┌──────▼──────┐                   ┌──────▼──────┐
          │ PostgreSQL  │                   │Local Volume │
          │ JSONB/Search│                   │Attachments  │
          └─────────────┘                   └─────────────┘
```

生产环境由 Caddy 提供同源入口：静态托管 Web，并将 `/api/*` 反向代理给 API。这样可简化 Cookie、安全策略和自托管部署。

## 4. 仓库与技术栈

采用 pnpm + Turborepo 的 TypeScript monorepo，但不直接 fork Skyroc 的 Admin Shell。可以借鉴 Skyroc 的工程配置、Vite/React 技术选择和跨端组织方式；产品界面与交互由 DontsKb 自己实现。

```text
apps/
  web/                    React + Vite
  api/                    NestJS
  cli/                    未来的命令行客户端
  mobile/                 未来的 Expo / React Native 客户端
  worker/                 仅在异步任务确有需要时增加
packages/
  api-client/             OpenAPI 生成客户端
  editor/                 编辑器 schema、扩展、转换与迁移
  shared/                 跨端 DTO、基础值对象和通用类型
  ui/                     可复用但不强求跨端的 Web UI
  config/                 TypeScript、lint、test 等共享配置
```

### 4.1 Web

- React 19 + Vite
- TanStack Router：类型安全路由与可分享 URL 状态
- TanStack Query：服务端状态、缓存与请求生命周期
- Tiptap 3 / ProseMirror：编辑器内核
- IndexedDB：未同步草稿与崩溃恢复
- UI 以自研知识工作台为主，不采用通用后台管理模板

状态职责保持明确：

- Tiptap EditorState 管理编辑过程中的文档状态。
- TanStack Query 管理服务端状态。
- URL 管理当前页面、搜索词等可分享状态。
- 浏览器本地存储管理侧栏宽度、折叠等用户偏好。
- 在出现明确的跨组件复杂状态前，不预先引入 Jotai/Zustand。

### 4.2 API

- NestJS + 默认 Express adapter
- Drizzle ORM + PostgreSQL
- OpenAPI 作为客户端合同来源
- Better Auth 提供会话与身份基础能力
- RFC 9457 `application/problem+json` 作为统一错误结构

选择 Express adapter 是为了降低 Better Auth 集成风险；该选择不进入领域层，也不会影响未来替换 HTTP adapter。

## 5. Web 工作台信息架构

采用已确认的“均衡工作台”布局：

- 左侧：工作区、页面树、搜索和快速新建。
- 中间：克制的无边框编辑区域，正文保持合适行宽。
- 右侧：当前页面大纲、属性、内部链接和反向链接。
- 左右侧栏都可折叠，编辑器在窄屏下优先占据空间。

界面不采用卡片化 SaaS Dashboard 语言。常驻视觉噪声尽量少，块控件、格式工具和操作入口只在上下文需要时出现。

## 6. Notion 级编辑器设计

### 6.1 定位

Tiptap 只提供 headless 编辑内核。DontsKb 自己负责工具条、命令菜单、拖拽反馈、选择行为、粘贴规则、快捷键、保存反馈和错误恢复。

不把 Tiptap 官方付费 Notion-like 模板或 Tiptap Cloud 作为核心运行依赖。可以参考其交互和审查许可后复用开放组件，但必须保证自托管版本完整可用。

### 6.2 首版块类型

- Paragraph
- Heading 1–3
- Bulleted list、ordered list、task list
- Blockquote
- Code block（语言选择与复制）
- Horizontal rule
- Image / attachment
- Callout
- Internal document link

首版 schema 要克制。新增块类型必须同时定义 JSON schema、Markdown 转换、纯文本提取、迁移策略和测试。

### 6.3 关键交互

#### 输入与格式

- Markdown 输入快捷方式，例如 `# `、`- `、`[] ` 和代码围栏。
- 选中文本时显示轻量 Bubble Menu；失焦后不残留悬浮控件。
- 支持粗体、斜体、删除线、行内代码、链接和高亮。
- Undo/redo 以用户编辑事务为单位，不能被自动保存切断。
- 中文 IME 组合输入期间不触发错误的快捷键、转换、保存或光标跳动。

#### Slash 命令

- 输入 `/` 打开命令菜单，支持模糊搜索和分类。
- 全键盘操作：上下选择、Enter 执行、Esc 关闭。
- 命令基于当前 selection 执行，关闭后正确恢复焦点。
- 空结果、中文检索和快捷别名有明确行为。

#### 块操作

- Hover 时显示块加号与拖拽手柄，不挤压正文布局。
- 支持单块和连续多块选择。
- 支持块拖拽排序、跨父级移动和层级反馈。
- 块菜单提供转换、上方/下方插入、复制、复制块链接、删除。
- 键盘可完成常用的块上移/下移、缩进/反缩进和选择扩展。
- 每个块具有稳定 `blockId`；拖拽、转换和普通编辑不得无故更换 ID。

#### 链接与粘贴

- 输入 `[[` 搜索并插入内部页面链接。
- 粘贴 URL 时能够创建链接；选中文本粘贴 URL 时包装为链接。
- 粘贴网页富文本时清理危险或无关样式，保留有意义结构。
- 多段 Markdown、代码和列表粘贴后保持合理块结构。
- 粘贴或拖入图片时先显示本地预览，再进入上传状态；失败可重试。

#### 焦点与导航

- 打开菜单、点击工具条、拖拽后焦点与 selection 可预测地恢复。
- 页面树切换、浏览器前进后退和编辑区点击不会造成内容丢失。
- 键盘导航不会陷入侧栏或浮层，所有交互符合可访问性基本要求。

### 6.4 保存状态机

```text
saved ──edit──> dirty ──800ms idle──> saving ──success──> saved
                    │                    │
                    │                    ├──network──> offline-draft
                    │                    └──409──────> conflict
                    └──more edits───────────────> dirty/new revision queued
```

- 每次保存携带 `baseRevision` 与 `idempotencyKey`。
- 编辑器持续将未确认内容写入 IndexedDB，不依赖页面正常卸载。
- 切换页面前尝试 flush，但不能把 `beforeunload` 当作唯一保障。
- 服务端成功保存后返回新 revision，客户端才清理对应本地草稿。
- 顶部只显示克制的 `保存中 / 已保存 / 离线 / 冲突` 状态。
- 409 时保留本地草稿，拉取服务器最新版本，并允许比较、另存副本或放弃本地修改。
- 首版不对结构化 JSON 做不安全的自动合并。

### 6.5 编辑器质量验收线

编辑器不能以“核心功能按钮存在”作为完成标准。首版至少满足：

1. 一篇包含 500 个普通块的文档仍能流畅输入、选择和滚动；具体性能预算在实施计划中通过基准测试校准。
2. Chrome、Safari 的中文 IME 输入和撤销序列通过自动化加人工验证。
3. Slash 菜单可完全使用键盘操作，焦点无丢失。
4. 拖拽嵌套块后，顺序、层级和 `blockId` 正确，撤销可恢复。
5. 网页、Markdown、代码和多行列表粘贴有专门测试样例。
6. 上传图片期间继续编辑不会使 selection 跳动；失败可重试。
7. 刷新、崩溃、短时断网均可恢复未确认草稿。
8. 两个页面或两个浏览器标签产生版本冲突时，不静默覆盖任何一方。
9. 编辑器 JSON 升级经过版本化迁移和 fixture 回归测试。
10. 关键流程通过 Playwright E2E，并在真实浏览器中进行手感验收。

上述验收线是发布门槛。无法满足时应缩减外围功能，而不是降低编辑器质量。

## 7. 内容模型

### 7.1 Document 聚合

`Document` 是 Knowledge 模块的核心聚合根：

```text
Document
  id
  workspaceId
  title
  parentId?
  sortOrder
  content                 JSONB / ProseMirror document
  contentSchemaVersion
  revision
  status                  active | trashed
  createdAt / updatedAt / trashedAt?
```

领域行为包括：创建、重命名、移动、更新内容、移入回收站、恢复。页面移动必须校验工作区边界并防止树循环。

`revision` 每次成功写入递增。所有修改都必须通过带期望 revision 的应用命令完成，从而提供乐观并发保护。

### 7.2 块身份

- 所有可寻址块都有稳定 `blockId`。
- `blockId` 在客户端创建时生成，服务端验证唯一性与格式。
- 文档内块链接使用 `documentId + blockId`，不依赖标题或数组位置。
- 未来 Agent 和 CLI 可提交块级 patch 命令，避免盲目覆盖整篇 JSON。

### 7.3 内部链接与反向链接

编辑器中的内部链接节点保存 `targetDocumentId` 和显示文本。保存文档时提取链接，更新派生投影：

```text
document_links
  workspaceId
  sourceDocumentId
  sourceBlockId?
  targetDocumentId
  createdAt
```

`document_links` 不是内容事实来源，可以从文档 JSON 重建。删除目标页面后保留可识别的失效链接，以支持修复。

### 7.4 标签

- `tags` 保存工作区内唯一标签。
- `document_tags` 建立文档与标签的多对多关系。
- 页面树负责稳定导航；标签与反向链接负责横向组织。

### 7.5 历史版本

不为每个按键创建快照。以下时机创建 `document_versions`：

- 重要 checkpoint 或显式保存。
- 离开文档且相对上个快照有实质变化。
- CLI/Agent 执行内容修改。
- 未来用户手动命名版本。

版本记录包含 actor、来源工具、摘要、revision、schema version 和完整内容快照。清理策略必须在有可靠备份之后再启用。

## 8. 后端 DDD 与模块边界

### 8.1 模块化单体

```text
modules/
  knowledge/
    domain/
    application/
    infrastructure/
    interfaces/http/
  search/
    domain/
    application/
    infrastructure/
    interfaces/http/
  assets/
    domain/
    application/
    infrastructure/
    interfaces/http/
  identity/
    domain/
    application/
    infrastructure/
    interfaces/http/
  agent/                   future
```

依赖方向：

```text
interfaces ──> application ──> domain
infrastructure ──────────────> domain/application ports
composition root wires everything together
```

### 8.2 各层职责

- **Domain：** 聚合、实体、值对象、领域服务、领域错误、仓储端口。纯 TypeScript。
- **Application：** 用例、命令/查询、事务边界、授权检查和端口协调。
- **Infrastructure：** Drizzle 仓储、PostgreSQL、文件存储、搜索实现和外部服务 adapter。
- **Interfaces：** HTTP controller、DTO 映射、认证上下文和错误响应。

仓储按聚合设计，例如 `DocumentRepository`，而不是为每张表机械创建 Repository。首版不引入装饰性领域层、通用 BaseRepository 或仅转发参数的“DDD 套壳”。

### 8.3 模块职责

- **Knowledge：** 文档、页面树、标签、内部链接、版本。
- **Search：** 索引投影、查询、结果排序与高亮。
- **Assets：** 上传、元数据、引用和存储生命周期。
- **Identity：** 用户、工作区成员、Session 与 Personal Access Token。
- **Agent（未来）：** 工具调用、运行记录、审批和块级修改；只能通过其他模块的应用端口交互。

## 9. 搜索设计

首版使用 PostgreSQL，避免过早引入独立搜索服务：

- `pg_trgm` 支持中文标题、正文子串和模糊匹配。
- PostgreSQL FTS 支持英文词法检索。
- 保存文档时生成纯文本搜索投影，移除编辑器展示结构。
- 排序优先级：标题精确匹配 > 标题前缀 > 标题模糊 > 标签 > 正文 > 最近更新。
- 返回命中摘要和来源块 ID，点击后定位到块。

应用层只依赖 `SearchPort`。当数据量或召回质量证明 PostgreSQL 不足时，可替换为 Meilisearch/OpenSearch，无需改变客户端合同。

## 10. 资源与附件

`Asset` 记录文件名、MIME、大小、SHA-256、存储 key、上传者和状态。正文只引用 `assetId`，不保存真实磁盘路径。

`AssetStorage` 端口首版实现为 Docker volume 本地存储；后续可替换 S3、R2 或 MinIO。

- 上传需要鉴权并校验大小与 MIME。
- 下载默认经过鉴权 API。
- 内容保存后更新资源引用投影。
- 资源不立即物理删除，先进入延迟清理队列，避免历史版本引用失效。

## 11. 身份认证与授权

虽然首版是个人使用，数据模型仍保留 `userId`、`workspaceId` 和成员关系，避免未来迁移所有主键与唯一约束。

- 不开放公网自助注册。
- 首个管理员通过容器内交互命令初始化。
- Web 使用 httpOnly、secure、sameSite Cookie Session。
- CLI 使用可撤销、可设置 scope 的 Personal Access Token；数据库只保存 token hash。
- 所有入口统一映射为 `ActorContext`，记录 user、client、token/agent 身份。
- 领域对象不感知 Cookie、JWT 或 Better Auth 类型。

## 12. API 合同

- 统一前缀 `/api/v1`。
- 使用 OpenAPI 生成 `packages/api-client`，Web 不手写重复 DTO。
- 列表接口采用 cursor pagination。
- 写接口接受 `Idempotency-Key`。
- 更新文档要求 `baseRevision`。
- 错误采用 RFC 9457 problem details，并提供稳定业务错误码。

首批资源示意：

```text
GET    /api/v1/documents/:id
POST   /api/v1/documents
PATCH  /api/v1/documents/:id
POST   /api/v1/documents/:id/move
POST   /api/v1/documents/:id/trash
GET    /api/v1/documents/:id/backlinks
GET    /api/v1/documents/:id/versions
GET    /api/v1/search?q=...
POST   /api/v1/assets
POST   /api/v1/tokens
DELETE /api/v1/tokens/:id
```

未来 CLI/Agent 优先增加意图明确的块级命令，例如 replace block、insert after block、append blocks，而不是暴露任意数据库结构。

## 13. 一致性与失败处理

单次文档保存事务中完成：

1. 校验 `baseRevision`。
2. 验证并规范化编辑器 JSON。
3. 保存文档与递增 revision。
4. 更新纯文本、内部链接和资源引用投影。
5. 按策略创建版本快照。

这些步骤在首版共用 PostgreSQL 事务，不需要消息队列。未来出现独立 worker 或外部搜索服务时，再增加 transactional outbox。

客户端对失败的处理原则：内容首先留在本地；错误要可见但不阻塞继续编辑；所有重试保持幂等；任何冲突都不得静默覆盖。

## 14. 部署、备份与可观测性

### 14.1 Docker Compose

```text
caddy       静态 Web + TLS + /api 反向代理
api         NestJS API
postgres    PostgreSQL
migrate     一次性数据库迁移任务
volumes     postgres-data / asset-data
```

开发与生产使用相同的服务边界，通过环境配置区分域名、日志级别和资源限制。Secret 只从环境或 Docker secret 注入，不写入仓库。

### 14.2 备份

备份必须同时包含：

- PostgreSQL 一致性备份。
- 附件目录快照。
- manifest：版本、时间、校验和与 schema migration 版本。

提供可执行的恢复流程，并定期在临时环境做 restore smoke test。另提供 Markdown + 附件导出作为可迁移逃生通道，但它不是完整运行时备份的替代品。

### 14.3 可观测性

- JSON 结构化日志与 request ID。
- 写操作记录 actor、workspace、document、revision 和耗时，不记录正文与凭据。
- `/health/live` 和 `/health/ready`。
- 基础请求时延、错误率、保存冲突数和上传失败数指标。
- 首版不强制部署 Prometheus/Grafana；先保持可导出的标准指标接口。

## 15. 测试策略

### 15.1 后端

- Domain：聚合行为、树循环、revision、标签和版本策略单元测试。
- Application：使用 fake ports 验证用例、事务与授权。
- Infrastructure：真实 PostgreSQL 集成测试，覆盖 JSONB、事务和索引。
- Contract：OpenAPI schema snapshot 与生成客户端 drift 检查。

### 15.2 编辑器与 Web

- `packages/editor`：schema fixture、校验、迁移、纯文本提取、Markdown 双向转换。
- 交互组件：Slash、Bubble Menu、块菜单、拖拽、selection、上传状态。
- Playwright：创建页面、连续编辑、导航保存、离线恢复、冲突、搜索和反向链接。
- Chrome + Safari 实机检查中文 IME、粘贴、焦点、拖拽与快捷键。
- 对长文档建立可重复的输入延迟与滚动性能基准。

### 15.3 部署

- Docker Compose 启动 smoke test。
- 从空数据库执行全部 migration。
- 备份后恢复并验证文档、链接、搜索和附件。

## 16. 分阶段交付

### Phase 0：工程地基

- monorepo、共享配置、CI、Docker Compose。
- OpenAPI 生成链路与数据库迁移框架。
- Editor schema v1 和内容 fixture。

### Phase 1：编辑器垂直切片

- 身份初始化与登录。
- 创建/读取/保存单篇文档。
- Notion 风格编辑器基础交互、自动保存、IndexedDB 恢复和 revision 冲突。
- 通过编辑器首批质量门槛后才扩展知识组织功能。

### Phase 2：知识组织

- 页面树、拖拽移动、标签。
- 内部链接、反向链接、块定位。
- PostgreSQL 搜索与结果跳转。

### Phase 3：资产与可运维性

- 图片/附件完整流程。
- 历史版本与恢复。
- Docker Compose 生产部署、备份与恢复验证。

### Future：多端与 Agent

- CLI 使用 PAT 和生成客户端。
- 移动端消费同一 API。
- AgentScope 或其他 Agent 运行层通过受控应用命令读取和修改知识。
- 对 Agent 的写操作提供预览、审批、审计和版本回滚。

## 17. 关键决策与取舍

| 决策 | 选择 | 取舍 |
|---|---|---|
| 内容事实来源 | Tiptap JSONB | 保留结构和块身份；Markdown 仅交换 |
| 前端框架 | React + Vite | 适合客户端重交互；SEO 不是核心 |
| 编辑器 | Tiptap Core + 自研 UI | 工作量更高，但体验与自托管可控 |
| 后端 | NestJS 模块化单体 | TypeScript 全栈学习目标；避免微服务成本 |
| 领域建模 | 务实 DDD + Hexagonal | 保持业务边界，不引入仪式化抽象 |
| 搜索 | PostgreSQL FTS + pg_trgm | 运维简单；通过端口保留替换能力 |
| 附件 | 本地 volume + Storage Port | 自托管简单；未来可替换对象存储 |
| 并发 | revision 乐观锁 | 保护内容；首版不做实时协作 CRDT |
| 部署 | Caddy + API + PostgreSQL | 单机可控，后续仍可水平演进 |

## 18. 开放问题

以下问题不阻塞 Phase 0，但应在对应阶段开始前确定：

- `packages/editor` 的具体开放扩展清单与第三方许可证审查。
- 长文档性能预算的最终数值，应由 Phase 1 基准测试校准。
- 历史版本保留周期和附件延迟清理周期。
- Markdown 导入对不支持节点的降级与告警格式。
- Agent 阶段是否采用 AgentScope Java 独立服务，还是先以 API consumer 方式接入；该决策不应改变 Knowledge API。

## 19. 完成定义

首版不是以“页面能打开、文字能保存”为完成。只有当以下条件同时成立时，才具备发布资格：

- 编辑器质量验收线全部通过，并经过真实高频写作体验检查。
- 页面树、标签、内部链接、反向链接和搜索构成完整知识闭环。
- 离线、冲突、迁移、备份和恢复路径经过验证。
- Web 不越过 API 直接访问数据库；Domain 不依赖框架与基础设施。
- Docker Compose 可在新环境从零启动并恢复备份。
- OpenAPI、数据库 schema、编辑器 schema 均有版本化演进路径。
