# 文章私密链接分享（`/s/{token}`）设计方案

- **日期**：2026-12-07
- **状态**：已确认并实施
- **适用范围**：Java 后端（`backend/blog` + Flyway `V2` 增量迁移）、边缘与反向代理（Cloudflare Workers / Caddy / Vite Dev Proxy）、OpenAPI 与 `@dontskb/api-client`、Web 与 Flutter（macOS / Android）客户端

---

## 1. 意图与背景

DontsKb 目前已经具备「个人博客发布（`/blog/{siteKey}/{slug}`）」能力，适合经过打磨、配齐摘要/标签/固定 slug、以不可变快照对外公开发表并纳入归档与 RSS 的文章。

但在日常知识库使用中，作者经常需要把单篇笔记、技术方案或协作草稿**直接发给特定对象阅读**——不希望为此开通博客站点、不希望文章出现在博客首页/归档/标签/RSS/搜索引擎里，也希望自己在编辑器里修正错别字或补充内容后，对方刷新链接就能看到最新正文。

本功能新增独立的**文章私密链接分享**，与「个人博客」形成清晰分工：

| 维度 | 个人博客（已有） | 文章私密链接分享（本次） |
| --- | --- | --- |
| 定位 | 公开内容展示、站点归档与 SEO | 一键发给特定人的单篇只读阅读链接 |
| 前置条件 | 须先配置并发布博客站点 | **无需配置博客站点** |
| 可见性 | 博客首页、列表、标签、归档、搜索、RSS、Sitemap | **完全不列出**，高熵随机链接 + `noindex, nofollow` |
| 同步方式 | 冻结不可变发布快照，手动重新发布才更新 | **实时跟随文章最新已保存修订** |
| 访问地址 | `/blog/{siteKey}/{slug}` | `/s/{token}` |

---

## 2. 方案对比与选型

在讨论中评估了三种可行路径，最终**用户确认采用方案 A**：

1. **方案 A：独立单篇私密链接（`/s/{token}`，实时跟随最新正文）——已选定**
   - 任意文章一键开启分享，立即得到高熵随机链接，支持有效期、重置链接与随时关闭；复用 `backend/blog` 现有渲染器与 `blog-assets` 前端资源输出纯净单篇阅读页。
   - **权衡**：最轻、零维护心智，与博客冻结快照形成完美互补；缺点是作者在工作区保存的半成品会实时反映给持有链接的人（通过明确文案提示与保存后才同步本地草稿缓解）。
2. **方案 B：独立单篇快照分享（手动点「更新分享」才同步）**
   - 隔离私人修改与外发内容，但每次改错别字都需要再进弹窗点更新，且需要额外维护快照与媒体清单表，体验与复杂度都偏重。
3. **方案 C：博客的「仅链接可见（Unlisted）」模式**
   - 直接塞进现有发布流，改动最小，但强依赖博客站点且每次都要走填资料/预览/确认重流程，不符合“随手分享一篇笔记”的初衷。

---

## 3. 目标、非目标与底线约束

### 3.1 目标（v1）
- 在 Web 与 Flutter（macOS / Android）任意活动文章内一键开启/关闭链接分享，复制链接、设置有效期（永久 / 7 天 / 30 天）、一键重置链接（旧链接立刻失效）。
- 提供集中查看与管理已分享文章的入口（可在不配置博客站点的情况下使用），避免时间久了忘记哪些文章处于外放状态。
- 持有有效链接的匿名访问者在浏览器打开 `/s/{token}` 即可获得完整、安静的单篇阅读体验（支持正文排版、目录、浅/深色切换、代码高亮、数学公式、Mermaid、思维导图、受控可视化块、静态 HTML 作品 Shadow DOM 内联与交互式 HTML 作品沙箱渲染、图片灯箱放大）。
- 源文章保存新修订后，刷新 `/s/{token}` 自动展示最新内容；文章移入回收站、永久删除、分享关闭、过期或重置后，原链接与所有关联媒体链接立刻返回 `404`。

### 3.2 非目标（v1 不做）
- 不支持访客编辑、评论、批注或访问计数统计。
- 不支持目录/子树或批量多篇文章打包分享（仅单篇）。
- 不支持访客口令/密码门禁（作为我的默认取舍，后续若需可增量扩展，当前不预留无用字段）。
- 不开放普通非图片附件（PDF / ZIP 等）匿名下载（作为我的默认取舍：正文内联图片、图表 PNG 预览与 HTML 作品正常渲染；普通文件附件仅展示不可点击的静态占位或略过，不暴露私有下载字节）。
- 不参与 SEO、RSS、Sitemap，不暴露博客站点信息。
- 不暴露客户端尚未保存到服务器的本机草稿（仅展示服务端权威修订）。

### 3.3 安全与工程底线（Anti-Goals & Constraints）
- **严禁泄露私有工作区信息**：`/s/{token}` 页面 HTML、响应头、媒体 URL 与错误页均不得包含私有 `documentId`、`ownerId`、`blockId`、`assetId`、私有标签、其他未分享页面标题或博客站点 `siteKey`/导航。
- **站内双链安全降级**：文章内的 `[[页面引用]]` 与本站文档链接统一降级为纯文本（传 `targets = List.of()` 给 `BlogRenderer`），绝不泄露站内其他文章的存在或链接。
- **防同源凭据与来源泄露**：
  - 公开路径 `/s`、`/s/*` 必须在 Cloudflare Worker（`apps/web/worker/index.ts` & `wrangler.jsonc`）、Caddy（`apps/web/Caddyfile`）与 Vite 开发代理（`apps/web/blog-proxy.ts`）中强制剥离 `Authorization`、`Cookie` 请求头与上游 `Set-Cookie` 响应头，防止 `kb.ddonts.com` 工作区登录态进入公开路径；
  - `/s/{token}` 响应统一返回 `Referrer-Policy: no-referrer`、`X-Robots-Tag: noindex, nofollow`、`Cache-Control: no-store`、`X-Content-Type-Options: nosniff`，防止读者点击文章内外部链接时把秘密 `token` 通过 `Referer` 头泄露给第三方站点；
  - 交互式 HTML 作品继续隔离在 `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer">`，纯静态离线 HTML/SVG 作品继续复用 `BlogStaticHtmlInline` 严格白名单 Declarative Shadow DOM；
  - 后端、Worker 与代理日志禁止打印原始分享 `token`（只可记录 `shareId` 或脱敏状态）。
- **防枚举与统一错误**：不存在、已关闭、已过期、或对应文章在回收站的 `token`，统一返回同一份不泄露状态的纯净 `404` HTML 页面（不带返回某博客首页的链接）。
- **模块化单体边界**：复用既有 `backend/blog` 模块与 `BlogRenderer` / `BlogHtmlEmbed` / `BlogStaticHtmlInline` / `blog-assets`，不新建独立 Maven 模块，不跨模块直查 `knowledge` 物理表（仅通过 `KnowledgeApi` 与 `AssetApi` 访问），单生产源文件继续遵守 600 行上限。

---

## 4. 架构与数据模型

### 4.1 模块归属
落在 `backend/blog` 模块的 `share` 功能子包中（`com.donts.backend.blog.{domain,application,infrastructure.persistence,interfaces.http}.share`）：
- `backend/blog` 已具备 `KnowledgeApi`、`AssetApi`、`OwnerLockApi` 依赖以及全部安全 HTML 渲染与 `blog-assets` 能力；
- 仅在 `backend/blog` 内部复用 `BlogRenderer`、`BlogHtmlEmbed`、`BlogStaticHtmlInline`、`BlogAssets`，零重复造轮子。

### 4.2 数据库增量迁移（`V2__document_shares.sql`）
在已归并的 `V1__initial_schema.sql` 基础上新增单一增量迁移 `V2__document_shares.sql`（1 张表，沿用 `publishing_posts` 的跨模块隔离约定：只外键到 `identity_accounts`，不跨模块外键到 `knowledge` 表）：

```sql
CREATE TABLE public.document_shares (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    document_id character varying(36) NOT NULL,
    token character varying(64) NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    expires_at timestamp with time zone,
    revision bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT document_shares_pkey PRIMARY KEY (id),
    CONSTRAINT document_shares_owner_document_unique UNIQUE (owner_id, document_id),
    CONSTRAINT document_shares_token_unique UNIQUE (token),
    CONSTRAINT document_shares_token_format CHECK ((token)::text ~ '^[A-Za-z0-9_-]{32,64}$'),
    CONSTRAINT document_shares_revision_positive CHECK (revision > 0),
    CONSTRAINT document_shares_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id) ON DELETE CASCADE
);

CREATE INDEX document_shares_owner_updated_idx
    ON public.document_shares USING btree (owner_id, updated_at DESC, id ASC);
```

- **Token 生成与保存**：使用 `SecureRandom` 生成 32 字节（256 bit）随机数，经无填充 `Base64.getUrlEncoder().withoutPadding()` 编码为 43 字符的 URL 安全串。由于作者跨设备（Web / macOS / Android）重新打开「分享」弹窗时需要看到并再次复制当前有效链接，且该 token 仅赋予单篇已授权文档的匿名只读权（非账号会话凭据），直接以唯一索引列 `token` 持久化保存，禁止写入任何日志。
- **回收站恢复行为（我的默认取舍）**：文章移入回收站后，`KnowledgeApi.readSnapshot` 返回 `NOT_FOUND`，分享链接即时 `404`；若作者从回收站恢复该文章，原未关闭且未过期的分享链接随之恢复可用（列表管理页会对回收站中的文档显式标出「原文章在回收站，链接暂不可访问」，作者可随时手动关闭）。

### 4.3 实时渲染、媒体隔离与缓存
1. **文章实时渲染（`GET /s/{token}`）**：
   - 校验 `token` 格式合法 → 查询 `document_shares`；若不存在、`enabled = false` 或 `expires_at <= now` → 统一返回 `404`；
   - 调用 `KnowledgeApi.readSnapshot(share.ownerId(), share.documentId())`；若文档不存在或已移入回收站 → 统一返回 `404`；
   - 构建本次分享的确定性媒体白名单（见下）与 HTML 作品内联映射（复用 `PublicationMedia` 的静态检查与 `BlogHtmlEmbed.fromBytes`，不开放普通文件下载）；
   - 调用 `BlogRenderer.render(snapshot.content(), "/s/" + share.token() + "/media/", bindings, List.of(), "", inlineHtml)` 生成安全 HTML 与目录 `headings`。
2. **零私有 ID 泄露的确定性媒体键（`GET /s/{token}/media/{mediaKey}`）**：
   - 不需要单独维护媒体映射表：对当前文档正文引用的安全图片/图表预览，计算 `mediaKey = sha256Hex(share.id() + ":" + share.token() + ":" + assetId).substring(0, 32)`；
   - 每次媒体请求重新校验分享有效（存在、开启、未过期）→ 读取当前活动文档快照 → 仅从正文实际引用的安全图片资产集合中匹配 `mediaKey` → 经 `AssetApi.read(ownerId, assetId)` 校验归属并输出原始字节；
   - **安全特性**：
     - 永不暴露私有 `assetId`；
     - 重置 `token` 后所有旧 `/s/{oldToken}/media/*` 立即失效；
     - 从文章正文中删除某张图片并保存后，该图片对应的媒体 URL 立即失效（`404`）。
3. **渲染缓存（我的默认取舍）**：
   - 复用/对齐博客现有有界缓存思路，按 `key = share.id + ":" + share.token + ":" + snapshot.revision` 缓存渲染后的单篇 HTML 与目录（单页 ≤ 1 MiB，短 TTL 如 5 分钟，小容量有界 LRU）。
   - 因为 key 内嵌 `snapshot.revision` 与 `share.token`：**文章保存新版本或重置链接时自然缓存未命中，无需跨模块缓存失效回调**；关闭或过期在查库阶段直接拦掉，绝不会吐出已关闭页面的缓存。

---

## 5. HTTP 接口契约

### 5.1 管理接口（需 opaque Bearer 鉴权，统一 `ApiResponse<T>` 与 `Cache-Control: no-store`）

所有写入均在 `OwnerLockApi.lockOwner("share", ownerId)` 账号事务咨询锁下执行，防止并发操作冲突。

| 方法与路径 | 用途 | 请求 / 响应要点 |
| --- | --- | --- |
| `GET /api/v1/shares` | 列出当前账号所有分享记录 | 返回 `List<DocumentShareItem>`（按 `updatedAt DESC`），附带通过 `KnowledgeApi.listOwnedDocuments` 解析的 `documentTitle` 与 `documentActive`（区分活动/回收站/已删除）；不含 `skill/content` |
| `GET /api/v1/shares/documents/{documentId}` | 读取单篇文章当前分享状态 | 先核验文档归属（他人或不存在返回 `404`）；从未分享过返回 `data: null`，否则返回 `DocumentShareView` |
| `PUT /api/v1/shares/documents/{documentId}` | 创建或更新单篇文章分享配置 | 入参 `{ enabled: boolean, expirationPolicy?: "keep" \| "never" \| "until", expiresAt?: Instant, baseRevision?: long }`（**由我拍板采用显式策略枚举，避免 JSON 三态歧义**：首次创建默认 `never` 或 `until`，不可传 `keep`；更新已有记录必传 `baseRevision` 做乐观锁 CAS；`expirationPolicy = "keep"` 保留原 `expiresAt`，允许在 `enabled = false` 时关闭已过期记录而不触发 400 或篡改原过期时间；当 `enabled = true` 时，最终生效的 `expiresAt` 若非空必须严格晚于当前时间，禁止把已过期记录静默重开为永久有效；`expirationPolicy = "until"` 须传未来时间 `expiresAt`，否则返回 `400 INVALID_INPUT`；开启分享通过 `KnowledgeApi.requireActiveDocuments` 校验活动状态，回收站文档返回 `404`） |
| `POST /api/v1/shares/documents/{documentId}/rotate` | 重置分享链接 token | 入参 `{ baseRevision: long }`；生成新 43 字符 token、递增 `revision`，旧链接与旧媒体路径即刻失效，返回新 `DocumentShareView` |
| `DELETE /api/v1/shares/documents/{documentId}` | 删除分享记录 | 立即删除记录使链接失效（幂等，不存在返回 `404`） |

`DocumentShareView` 公开字段：
- `id`: string
- `documentId`: string
- `token`: string
- `url`: string（服务端基于 `BACKEND_BLOG_PUBLIC_ORIGIN` 拼接的完整链接 `https://.../s/{token}`）
- `enabled`: boolean
- `expired`: boolean（服务端按当前时钟计算的派生状态，前端无需猜时钟）
- `expiresAt`: Instant | null
- `revision`: long
- `createdAt`: Instant
- `updatedAt`: Instant

`DocumentShareItem` 在上述字段基础上补充 `documentTitle: string` 与 `documentActive: boolean`（用于集中管理列表）。

### 5.2 匿名公开访问入口（位于 `/api/**` 之外，边缘剥离凭据）
- `GET /s/{token}`：返回纯净单篇阅读页 HTML（新 Thymeleaf 模板 `templates/blog/share.html`，复用 `blogAssets.css()`、`blogAssets.script('blog')`、主题切换脚本与 `data-cfasync="false"`）。
- `GET /s/{token}/media/{mediaKey}`：返回当前正文引用的安全图片/图表 PNG 二进制字节（`inline` + `Cache-Control: no-store` + `X-Content-Type-Options: nosniff` + `Referrer-Policy: no-referrer` + `X-Robots-Tag: noindex, nofollow`）。
- 边缘与代理路由同步：
  - `apps/web/wrangler.jsonc`：`assets.run_worker_first` 新增 `"/s"`、`"/s/*"`；
  - `apps/web/worker/index.ts`：识别 `/s` 与 `/s/*` 走凭据剥离代理，上游 5xx/52x 时返回**不带博客首页链接**的独立 503 页面；
  - `apps/web/Caddyfile` 与 `apps/web/blog-proxy.ts`：同步放行 `/s` 与 `/s/*` 并剥离 `Authorization` / `Cookie` / `Set-Cookie`。

---

## 6. 界面与交互设计

### 6.1 文章页「分享」弹窗（Web & Flutter）
- **入口**：
  - Web：桌面端在 `WorkspaceTopBar` 顶部操作区直接外露「分享」图标按钮（收藏按钮旁），当文章当前处于「已开启且未过期」状态时在图标右上角显示轻柔琥珀色状态点，写作时一眼可知该文正在对外实时同步；移动端保持紧凑，将「分享」与「发布」并列收纳在 `...` 更多操作菜单中。
  - Flutter（macOS / Android）：在文章更多菜单「发布到博客」上方增加「分享链接」入口。
- **未保存草稿保护**：打开弹窗或点击开启分享时，先沿用现有 `beforePublish` 同样策略触发草稿落库/提醒，避免用户刚写完字还没同步就急着发链接。
- **弹窗草图**：

```text
+----------------------------------------------------+
| 分享文章                     [● 已开启]         [×] |
| 拿到链接的人可直接只读访问，不出现在博客或搜索引擎。   |
+----------------------------------------------------+
|  通过链接公开阅读                         (  ●)    |
|                                                    |
|  分享链接                                          |
|  [ https://kb.ddonts.com/s/Ab3x...9kQ ] [复制][↗] |
|                                                    |
|  有效期        [ 永久有效 ▼ ]   (永久 / 7天 / 30天) |
|  安全操作      [ 重置链接 ]     重置后原链接立即失效 |
|                                                    |
|  提示：在工作区保存修改后，链接内容自动同步。         |
+----------------------------------------------------+
```

### 6.2 集中管理入口（我的默认取舍）
- 在 Web 与 Flutter 的「博客管理」页新增第 4 个标签页 **「分享链接」**（`站点资料 | 文章管理 | 标签管理 | 分享链接`），独立于博客站点是否已开通均可直接使用：
  - 展示所有已有分享记录：文章标题（点击可跳回编辑）、状态徽章（已开启 / 已关闭 / 已过期 / 原文章在回收站）、有效期、快捷操作：
    - 正常「已开启」项：复制链接、关闭分享、删除记录；
    - 「已关闭且未过期（或永久）」项：重新开启（`enabled: true, expirationPolicy: "keep"`）、删除记录；
    - 「已过期」项：打开分享设置弹窗重新选择有效期（禁止行内一键静默改为永久有效）、关闭分享（`enabled: false, expirationPolicy: "keep"`）、删除记录。
  - 这样既不给主侧边栏新增一级入口（遵守产品共识中固定侧边栏布局原则），又保证所有外发链接有统一盘点与撤回入口。

### 6.3 访客看到的纯净单篇阅读页（`/s/{token}`）

```text
+---------------------------------------------------------------+
|  [DontsKb 极简标识（不可点跳私站）]                 [☾ 切换主题] |
+---------------------------------------------------------------+
|                                                               |
|   更新于 2026-12-07 · 8 分钟阅读                               |
|   外行看具身智能：从控制分层到端侧瓶颈                          |
|                                               +-------------+ |
|   正文内容（与博客一致的舒适排版、代码块、       | 此页目录     | |
|   思维导图、HTML 作品、图片放大查看……）         | · 一、宏观… | |
|                                               | · 二、拆解… | |
|                                               +-------------+ |
|                                                               |
|   ───────────────                                             |
|   只读分享页 · 更新于 2026-12-07                               |
+---------------------------------------------------------------+
```

- 顶部只留极简不可泄露私站信息的标识与主题切换按钮（浅/深/跟随系统）；
- 无博客导航、无站内搜索、无标签链接、无“全部文章”返回按钮、无 RSS；
- 404 错误页同样不出现任何指向 `/blog/*` 或工作区登录页的链接，只安静提示「此分享链接不存在或已失效」。

---

## 7. 留给实施阶段（Builder）的事项

- `V2__document_shares.sql` 迁移细节、MyBatis Mapper / Repository 封装与现有 `MigrationBaselineContractTest` 更新（若其校验迁移清单/表数量）。
- 抽离 `PublicationMedia` 中可复用的正文资源/HTML 作品加载逻辑，避免 `PublicationService` 与 `DocumentShareService` 重复代码，并控制各源文件 ≤ 600 行。
- OpenAPI (`openapi.yaml`) 更新与 `@dontskb/api-client` 重新生成。
- 完整自动化验证：
  - 后端单测 + Docker 集成测试（开启/关闭/过期/重置 token 立即失效/回收站立即 404/正文更新实时可见/图片增删实时生效/防跨账号越权/响应头 `no-store` & `noindex` & `no-referrer`/HTML 作品静态内联与沙箱隔离）；
  - Worker & Caddy 代理单测（`/s/*` 剥离 `Authorization`/`Cookie`/`Set-Cookie` 与 503 独立错误页）；
  - Web 单测 + 真实 Chromium 视觉核验（分享弹窗、分享管理页、`/s/{token}` 浅暗阅读页与 404 页）；
  - Flutter Widget 测试与 `check:file-length`。
