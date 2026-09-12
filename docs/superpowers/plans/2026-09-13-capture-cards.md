# 收集卡片 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 DontsKb 交付可长期保存的收集卡片、统一收集箱、AI/CLI 与 Chromium 插件入口，以及将卡片关联或整理为正式页面的完整闭环。

**Architecture:** 在 NestJS 模块化单体中新增 `captures` 模块，卡片与预览任务持久化在 PostgreSQL，网页抓取在事务外由可恢复后台执行器完成。Web、SDK、CLI 和 Manifest V3 插件只使用公开 HTTP 契约；正式页面与附件仍通过 knowledge/assets 的应用端口写入。

**Tech Stack:** TypeScript 5.9、Node.js 22.22+、pnpm 11.25.0、NestJS 12、Drizzle/PostgreSQL、React 19、TanStack Router/Query、Dexie、Vitest、Playwright、Manifest V3、Metascraper。

**Spec:** `docs/superpowers/specs/2026-09-13-capture-cards-product-proposal.md`

## Global Constraints

- 正文权威格式仍是版本化 Tiptap/ProseMirror JSON；卡片整理成页面必须走现有内容转换与写入边界。
- 页面“收藏”继续表示常用页面；新入口和对象统一称为“收集箱”和“卡片”。
- 普通卡片不需要处理完或转成页面；第一版不增加处理状态、文件夹、标签、RSS、原生移动端或无头浏览器。
- 链接预览尽力获取；`pending`、`ready`、`unavailable` 都不改变卡片创建成功的事实。
- 浏览器插件第一版面向 Chromium Manifest V3；使用 `activeTab`、`contextMenus`、`storage`、`scripting`，不申请 `<all_urls>`。
- 访问 JWT 只驻留内存；刷新凭据不得进入 URL、日志、同步存储、网页 DOM 或 content script。
- 复用现有 `--motion-fast: 140ms`、`--motion-standard: 200ms`、`--motion-enter: 180ms`；动效只使用 `opacity` / `transform`，并支持 `prefers-reduced-motion`。
- 手机触控区域至少 44px；亮暗主题正文和可读次要文本对比度目标为 4.5:1。
- 所有列表使用游标分页；异步预览和外部新增内容不得造成卡片列表位置跳动。
- 创建、重试和结果未知使用同一个 UUID `clientOperationId`；重复链接只提示，不静默合并。
- 结构变更使用新增迁移 `0010_capture_cards.sql`，不得改写 `0000_init.sql` 或已应用迁移。
- 运行数据库测试前，按 `docs/testing-and-environments.md` 创建并迁移隔离测试库，在当前 shell 设置 `TEST_DATABASE_URL`；计划中的 `corepack pnpm test:integration` 只读取该专用地址，不回退日常数据库。
- 当前工作树存在与本功能无关的 Web 修改；实现时只暂存每项任务列出的文件和相应生成契约差异。

---

## File map

### API and database

- `apps/api/src/db/schema.ts`：卡片、幂等回执、附件/页面关系和预览任务表。
- `apps/api/src/db/migrations/0010_capture_cards.sql` 与 `meta/*`：增量迁移及 Drizzle 元数据。
- `apps/api/src/modules/captures/domain/capture.ts`：纯领域类型、归一化和状态转换。
- `apps/api/src/modules/captures/domain/capture-repository.ts`：读取、写入、分页、并发和幂等端口。
- `apps/api/src/modules/captures/application/capture-service.ts`：创建、更新、回收站、恢复、关联与页面整理。
- `apps/api/src/modules/captures/application/capture-preview-service.ts`：领取任务、受限抓取、解析和结果回写。
- `apps/api/src/modules/captures/application/capture-ports.ts`：网页获取、元数据解析、时间与页面生成端口。
- `apps/api/src/modules/captures/infrastructure/drizzle-capture-repository.ts`：事务、游标、租约和搜索实现。
- `apps/api/src/modules/captures/infrastructure/safe-web-fetcher.ts`：URL、DNS、重定向、大小和超时限制。
- `apps/api/src/modules/captures/infrastructure/metascraper-preview-parser.ts`：HTML 元数据解析。
- `apps/api/src/modules/captures/infrastructure/capture-preview-runner.ts`：应用启动后的有界任务循环。
- `apps/api/src/modules/captures/interfaces/http/capture.dto.ts`：Zod 输入与 OpenAPI DTO。
- `apps/api/src/modules/captures/interfaces/http/capture.controller.ts`：公开 `/api/v1/captures` 契约。
- `apps/api/src/modules/captures/interfaces/http/capture-problem-details.filter.ts`：稳定错误映射。
- `apps/api/src/modules/captures/captures.module.ts`、`capture.tokens.ts`：依赖装配及公开应用端口。

### Web

- `apps/web/src/features/captures/capture-api.ts`：生成契约上的 authenticated client 封装和 query keys。
- `capture-store.ts`：Dexie 快速收集草稿及操作标识。
- `capture-composer.tsx`、`capture-composer.css`：快速收集表单、附件和保存回执。
- `capture-card.tsx`、`capture-card.css`：稳定尺寸的卡片表现。
- `capture-inbox.tsx`、`capture-inbox.css`：分页、筛选、新内容提示和空态。
- `capture-detail.tsx`、`capture-detail.css`：可路由详情、编辑、回收站和关系操作。
- `capture-document-dialog.tsx`：关联页面与整理成页面预览。
- `apps/web/src/app/app.tsx`：`/captures` 和 `/captures/$captureId` 路由。
- `apps/web/src/features/workspace/workspace-shell.tsx`：侧栏“收集箱”入口和全局收集按钮。

### SDK, CLI, skill, extension

- `packages/sdk/src/captures.ts`：稳定 SDK 方法和类型；`client.ts` / `index.ts` 导出。
- `apps/cli/src/commands/captures.ts`：`captures create/list/get/update/trash/restore`。
- `apps/cli/src/presentation.ts`：卡片 Web URL。
- `apps/cli/src/cli.ts`、`command-contract.ts`：命令注册、帮助和 schema。
- `apps/cli/skills/dontskb-capture/SKILL.md`：外部 AI 收集协议。
- `apps/cli/scripts/build-release.mjs` 与发布测试：将 Skill 放入 Release。
- `apps/browser-extension/*`：Manifest V3、设备授权、请求队列、弹窗和右键选区收集。

---

### Task 1: 建立卡片领域模型与数据库约束

**Files:**
- Create: `apps/api/src/modules/captures/domain/capture.ts`
- Create: `apps/api/src/modules/captures/domain/capture-repository.ts`
- Modify: `apps/api/src/db/schema.ts`
- Create: `apps/api/src/db/migrations/0010_capture_cards.sql`
- Modify: `apps/api/src/db/migrations/meta/_journal.json`
- Create: `apps/api/src/db/migrations/meta/0010_snapshot.json`
- Modify: `apps/api/tests/integration/db/initial-schema.integration.test.ts`
- Create: `apps/api/tests/unit/modules/captures/domain/capture.test.ts`

**Interfaces:**
- Produces: `Capture`, `CaptureKind`, `CapturePreviewStatus`, `CaptureSource`, `CreateCaptureInput`, `UpdateCaptureInput`, `CaptureRepository`。
- Invariant: 用户字段、原始输入和预览字段分开；revision 从 1 开始；回收站不删除关系或附件。

- [ ] **Step 1: 写领域行为失败测试**

```ts
it('keeps raw input and never lets preview overwrite the user title', () => {
  const capture = createCapture({
    id, workspaceId, actorId, clientOperationId,
    kind: 'link', rawText: 'https://example.com/a', sourceUrl: 'https://example.com/a',
    userTitle: '我的标题', note: '搜索改进', source: 'web', now,
  });
  expect(applyPreview(capture, { title: '站点标题', description: '简介', siteName: 'Example' }, now)).toMatchObject({
    rawText: 'https://example.com/a', userTitle: '我的标题', previewTitle: '站点标题', displayTitle: '我的标题',
  });
});

it('preserves a full URL and classifies only a standalone URL as link', () => {
  expect(classifyCapture('https://example.com/a?utm_source=x')).toEqual({ kind: 'link', sourceUrl: 'https://example.com/a?utm_source=x' });
  expect(classifyCapture('参考 https://example.com')).toEqual({ kind: 'note', sourceUrl: null });
});
```

- [ ] **Step 2: 运行领域测试并确认失败**

Run: `corepack pnpm --filter @dontskb/api exec vitest run tests/unit/modules/captures/domain/capture.test.ts`

Expected: FAIL，因为 `capture.ts` 尚不存在。

- [ ] **Step 3: 实现领域类型与纯函数**

```ts
export type CaptureKind = 'note' | 'link' | 'quote' | 'image';
export type CaptureSource = 'web' | 'cli' | 'extension';
export type CapturePreviewStatus = 'pending' | 'ready' | 'unavailable';

export interface Capture {
  id: string; workspaceId: string; actorId: string; clientOperationId: string;
  kind: CaptureKind; rawText: string; sourceUrl: string | null;
  userTitle: string | null; note: string | null;
  previewTitle: string | null; previewDescription: string | null;
  previewSiteName: string | null; previewImageAssetId: string | null;
  previewStatus: CapturePreviewStatus; previewSourceRevision: number | null;
  revision: number; trashedAt: Date | null; createdAt: Date; updatedAt: Date;
}

export const captureDisplayTitle = (capture: Capture): string =>
  capture.userTitle ?? capture.previewTitle ?? firstNonEmptyLine(capture.rawText) ?? capture.sourceUrl ?? '无标题卡片';
```

- [ ] **Step 4: 在 Drizzle schema 中定义表与约束**

`schema.ts` 定义以下核心结构和等价约束：

```sql
CREATE TABLE "captures" (
  "id" uuid PRIMARY KEY,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "actor_id" uuid NOT NULL REFERENCES "user"("id") ON DELETE RESTRICT,
  "client_operation_id" uuid NOT NULL,
  "request_hash" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('note','link','quote','image')),
  "source" text NOT NULL CHECK ("source" IN ('web','cli','extension')),
  "raw_text" text NOT NULL,
  "source_url" text,
  "user_title" text,
  "note" text,
  "preview_title" text,
  "preview_description" text,
  "preview_site_name" text,
  "preview_image_asset_id" uuid REFERENCES "assets"("id") ON DELETE SET NULL,
  "preview_status" text NOT NULL CHECK ("preview_status" IN ('pending','ready','unavailable')),
  "preview_source_revision" integer,
  "revision" integer NOT NULL CHECK ("revision" > 0),
  "trashed_at" timestamptz,
  "created_at" timestamptz NOT NULL,
  "updated_at" timestamptz NOT NULL,
  UNIQUE ("workspace_id", "actor_id", "client_operation_id"),
  UNIQUE ("workspace_id", "id")
);
```

同时定义 `capture_asset_references(capture_id, workspace_id, asset_id, role, created_at)`、`capture_document_links(capture_id, workspace_id, document_id, created_at)` 和 `capture_preview_jobs(capture_id, source_revision, status, attempts, available_at, lease_owner, lease_expires_at, last_error_code, created_at, updated_at)`；使用复合外键保证 workspace 一致。索引覆盖 `(workspace_id, actor_id, trashed_at, created_at DESC, id DESC)`、规范化 `source_url` 的提示查询，以及待领取任务 `(status, available_at)`。

- [ ] **Step 5: 生成迁移和 Drizzle 元数据**

Run: `corepack pnpm --filter @dontskb/api db:generate -- --name capture_cards`

Expected: 创建 `0010_capture_cards.sql`、`0010_snapshot.json` 并追加 `_journal.json`；检查生成 SQL 与 Step 4 的约束一致，不修改旧迁移。

- [ ] **Step 6: 更新初始结构测试并运行**

在期望表列表加入 `captures`、`capture_asset_references`、`capture_document_links`、`capture_preview_jobs`，并增加跨 workspace 关系失败与幂等唯一约束断言。

Run: `corepack pnpm test:integration -- tests/integration/db/initial-schema.integration.test.ts`

Expected: PASS；重复执行 migrate 后 ledger 不变。

- [ ] **Step 7: 提交领域与迁移**

```bash
git add apps/api/src/db/schema.ts apps/api/src/db/migrations apps/api/src/modules/captures/domain apps/api/tests/unit/modules/captures/domain apps/api/tests/integration/db/initial-schema.integration.test.ts
git commit -m "feat(captures): 建立收集卡片领域模型"
```

### Task 2: 实现卡片仓储、应用服务与公开 API

**Files:**
- Create: `apps/api/src/modules/captures/application/capture-service.ts`
- Create: `apps/api/src/modules/captures/application/capture-ports.ts`
- Create: `apps/api/src/modules/captures/infrastructure/drizzle-capture-repository.ts`
- Create: `apps/api/src/modules/captures/interfaces/http/capture.dto.ts`
- Create: `apps/api/src/modules/captures/interfaces/http/capture.controller.ts`
- Create: `apps/api/src/modules/captures/interfaces/http/capture-problem-details.filter.ts`
- Create: `apps/api/src/modules/captures/capture.tokens.ts`
- Create: `apps/api/src/modules/captures/captures.module.ts`
- Modify: `apps/api/src/app.module.ts`
- Create: `apps/api/tests/unit/modules/captures/application/capture-service.test.ts`
- Create: `apps/api/tests/integration/modules/captures/infrastructure/drizzle-capture-repository.integration.test.ts`
- Create: `apps/api/tests/http/modules/captures/interfaces/http/capture.controller.test.ts`

**Interfaces:**
- Consumes: Task 1 `CaptureRepository`。
- Produces: REST methods `POST/GET /api/v1/captures`, `GET/PATCH /api/v1/captures/:id`, `POST /:id/trash`, `POST /:id/restore`。

- [ ] **Step 1: 写创建幂等与冲突测试**

```ts
it('returns the original receipt for an identical operation retry', async () => {
  const first = await service.create(actor, input);
  const retry = await service.create(actor, input);
  expect(retry).toEqual(first);
  expect(repository.created).toHaveLength(1);
});

it('rejects reuse of an operation id with different content', async () => {
  await service.create(actor, input);
  await expect(service.create(actor, { ...input, rawText: 'different' })).rejects.toThrow(CaptureOperationConflictError);
});
```

- [ ] **Step 2: 运行应用测试确认失败**

Run: `corepack pnpm --filter @dontskb/api exec vitest run tests/unit/modules/captures/application/capture-service.test.ts`

Expected: FAIL，因为应用服务尚不存在。

- [ ] **Step 3: 实现应用服务契约**

```ts
export interface CreateCaptureRequest {
  clientOperationId: string; rawText: string; sourceUrl?: string;
  userTitle?: string; note?: string; source: CaptureSource;
  assetIds?: readonly string[]; browserPreview?: { title?: string; description?: string; siteName?: string };
}

export class CaptureService {
  create(actor: ActorContext, input: CreateCaptureRequest): Promise<CaptureReceipt>;
  list(actor: ActorContext, input: CaptureListInput): Promise<CapturePage>;
  get(actor: ActorContext, id: string): Promise<CaptureDetail>;
  update(actor: ActorContext, id: string, input: { baseRevision: number; userTitle?: string | null; note?: string | null }): Promise<CaptureReceipt>;
  trash(actor: ActorContext, id: string, baseRevision: number): Promise<CaptureReceipt>;
  restore(actor: ActorContext, id: string, baseRevision: number): Promise<CaptureReceipt>;
}
```

创建事务计算规范 JSON 的 SHA-256 `requestHash`，写卡片、附件引用及 link 卡片的 `capture_preview_jobs`；相同 operation/hash 返回原回执，不同 hash 抛稳定冲突。验证成员关系、字段码点长度、http/https URL 和附件归属。

- [ ] **Step 4: 实现仓储游标和 CAS**

游标编码 `{ createdAt, captureId, scopeHash }`，scopeHash 绑定 actor、trashed、kind、source 和 query。更新 SQL 必须包含 `WHERE revision = baseRevision` 并将 revision 加一；零行时区分 not found 与 revision conflict。列表默认 `trashed=false`、`limit=20`，最大 50。

- [ ] **Step 5: 写 HTTP 契约测试**

覆盖 201 创建、相同操作 200 回执、操作冲突 409、revision 冲突 409、未授权 401、跨工作区 404、字段超长 400、分页游标变更筛选后 400、预览 pending 仍为创建成功。

- [ ] **Step 6: 实现 DTO/controller/filter 并装配模块**

```ts
@Controller('captures')
export class CaptureController {
  @Post() create(@Body() raw: unknown): Promise<CaptureReceiptDto>;
  @Get() list(@Query() raw: unknown): Promise<CapturePageDto>;
  @Get(':id') get(@Param('id') id: string): Promise<CaptureDetailDto>;
  @Patch(':id') update(@Param('id') id: string, @Body() raw: unknown): Promise<CaptureReceiptDto>;
  @Post(':id/trash') trash(@Param('id') id: string, @Body() raw: unknown): Promise<CaptureReceiptDto>;
  @Post(':id/restore') restore(@Param('id') id: string, @Body() raw: unknown): Promise<CaptureReceiptDto>;
}
```

- [ ] **Step 7: 运行分层验证**

Run: `corepack pnpm --filter @dontskb/api exec vitest run tests/unit/modules/captures tests/http/modules/captures`

Run: `corepack pnpm test:integration -- tests/integration/modules/captures`

Expected: PASS。

- [ ] **Step 8: 生成 OpenAPI 契约并提交**

Run: `corepack pnpm --filter @dontskb/api openapi:generate`

```bash
git add apps/api/src/modules/captures apps/api/src/app.module.ts apps/api/tests packages/api-client/openapi.json packages/api-client/src/schema.d.ts
git commit -m "feat(api): 提供收集卡片接口"
```

### Task 3: 实现安全且可恢复的链接预览任务

**Files:**
- Create: `apps/api/src/modules/captures/infrastructure/safe-web-fetcher.ts`
- Create: `apps/api/src/modules/captures/infrastructure/metascraper-preview-parser.ts`
- Create: `apps/api/src/modules/captures/application/capture-preview-service.ts`
- Create: `apps/api/src/modules/captures/infrastructure/capture-preview-runner.ts`
- Modify: `apps/api/src/modules/captures/captures.module.ts`
- Modify: `apps/api/package.json`
- Create: `apps/api/tests/unit/modules/captures/infrastructure/safe-web-fetcher.test.ts`
- Create: `apps/api/tests/unit/modules/captures/infrastructure/metascraper-preview-parser.test.ts`
- Create: `apps/api/tests/integration/modules/captures/infrastructure/capture-preview-jobs.integration.test.ts`

**Interfaces:**
- Consumes: `CaptureRepository.claimPreviewJobs`, `completePreview`, `failPreview`。
- Produces: `WebFetcher.fetchHtml(url, signal)` and `PreviewParser.parse(html, url)`。

- [ ] **Step 1: 写 SSRF、重定向与资源上限失败测试**

```ts
it.each(['http://127.0.0.1/a', 'http://[::1]/a', 'http://169.254.169.254/latest'])('blocks %s', async url => {
  await expect(fetcher.fetchHtml(url, AbortSignal.timeout(1000))).rejects.toMatchObject({ code: 'blocked_target' });
});

it('validates every redirect target before connecting', async () => {
  resolver.set('public.test', ['203.0.113.5']);
  transport.redirect('http://public.test', 'http://127.0.0.1/private');
  await expect(fetcher.fetchHtml('http://public.test', signal)).rejects.toMatchObject({ code: 'blocked_target' });
});
```

- [ ] **Step 2: 实现受限获取器**

约束固定为：仅 http/https；连接与总请求各有 AbortSignal；最多 5 次重定向；HTML 响应最多 2 MiB；拒绝 loopback、private、link-local、multicast、unspecified IPv4/IPv6；每跳先解析全部地址并全部验证，连接时固定已验证地址与原 hostname/TLS SNI，避免第二次 DNS 解析；不发送 Cookie、Authorization、Referer；日志只记录 capture/job ID、错误码和 hostname。

- [ ] **Step 3: 写元数据回退测试并实现 parser**

优先顺序：Open Graph → Twitter Card → JSON-LD → HTML title/meta description。返回：

```ts
export interface ParsedPreview {
  title: string | null; description: string | null; siteName: string | null;
  imageUrl: string | null; canonicalUrl: string | null;
}
```

安装固定版本的 `metascraper`、`metascraper-title`、`metascraper-description`、`metascraper-image`、`metascraper-publisher`、`metascraper-url`；不安装 browserless/headless browser。

- [ ] **Step 4: 写租约恢复与陈旧结果测试**

```ts
it('reclaims an expired lease but ignores a result for an older capture revision', async () => {
  const first = await repo.claimPreviewJobs('worker-a', now, 10);
  clock.advanceBy(leaseMs + 1);
  const reclaimed = await repo.claimPreviewJobs('worker-b', clock.now(), 10);
  expect(reclaimed.map(x => x.captureId)).toEqual(first.map(x => x.captureId));
  await repo.completePreview({ ...reclaimed[0]!, sourceRevision: 0, preview });
  expect((await repo.get(actor, captureId)).previewTitle).toBeNull();
});
```

- [ ] **Step 5: 实现 runner 和重试策略**

每次领取至多 5 个任务，租约 60 秒；网络/5xx 使用 1m、5m、30m 三次重试；4xx、非 HTML、超限和 blocked_target 直接标记 unavailable。runner 在应用启动后运行、关闭信号时停止；任务本身不保持数据库事务。测试用可控 clock/fetcher，不访问公网。

- [ ] **Step 6: 运行验证并提交**

Run: `corepack pnpm --filter @dontskb/api exec vitest run tests/unit/modules/captures/infrastructure`

Run: `corepack pnpm test:integration -- tests/integration/modules/captures/infrastructure/capture-preview-jobs.integration.test.ts`

```bash
git add apps/api/package.json pnpm-lock.yaml apps/api/src/modules/captures apps/api/tests/unit/modules/captures apps/api/tests/integration/modules/captures
git commit -m "feat(captures): 异步生成安全链接预览"
```

### Task 4: 建立 Web 路由、API 状态与收集箱列表

**Files:**
- Create: `apps/web/src/features/captures/capture-api.ts`
- Create: `apps/web/src/features/captures/capture-card.tsx`
- Create: `apps/web/src/features/captures/capture-card.css`
- Create: `apps/web/src/features/captures/capture-inbox.tsx`
- Create: `apps/web/src/features/captures/capture-inbox.css`
- Modify: `apps/web/src/app/app.tsx`
- Modify: `apps/web/src/features/workspace/workspace-shell.tsx`
- Create: `apps/web/tests/unit/features/captures/capture-card.test.tsx`
- Create: `apps/web/tests/unit/features/captures/capture-inbox.test.tsx`
- Modify: `apps/web/tests/unit/app/app.test.tsx`

**Interfaces:**
- Consumes: generated `/api/v1/captures` types。
- Produces: routes `/captures` and `/captures/$captureId`; `captureKeys.list(filters)`。

- [ ] **Step 1: 写路由、卡片语义和布局失败测试**

```tsx
it('opens internal detail separately from the source link', async () => {
  render(<CaptureCard capture={linkCapture} />);
  expect(screen.getByRole('link', { name: '打开卡片：站点标题' })).toHaveAttribute('href', `/captures/${linkCapture.id}`);
  expect(screen.getByRole('link', { name: '访问来源：example.com' })).toHaveAttribute('href', linkCapture.sourceUrl);
});

it('does not move the card when a pending preview becomes ready', async () => {
  const before = card.getBoundingClientRect().height;
  rerender(<CaptureCard capture={readyCapture} />);
  expect(card.getBoundingClientRect().height).toBe(before);
});
```

- [ ] **Step 2: 实现 API/query keys 和游标分页**

`captureKeys.list` 必须包含 `query/kind/source/trashed`；使用 `useInfiniteQuery`，每页 20。新增事件只显示“有新内容”按钮，点击后刷新第一页；当前用户刚创建且筛选为空、列表位于顶部时直接插入缓存。

- [ ] **Step 3: 实现可访问卡片与稳定媒体框**

卡片 DOM 使用 article + 两个并列链接，不嵌套交互控件。媒体框固定 `aspect-ratio`，无图时保留同等信息层级但不保留空白大图。图片 `loading="lazy"`、明确尺寸、描述性 alt 或空 alt。pending 使用低对比骨架；unavailable 不显示错误徽标。

- [ ] **Step 4: 实现收集箱与侧栏入口**

侧栏增加带文字“收集箱”的导航项并标记 active；顶部提供搜索、类型、来源筛选和主操作“收集”。375px 单列，768px 两列，1024px 起三列；DOM 顺序始终按行。空态和无结果态分别提供“收集一张卡片”和“清除筛选”。

- [ ] **Step 5: 添加动效和 reduced-motion**

```css
.capture-card { transition: border-color var(--motion-fast), background-color var(--motion-fast); }
.capture-preview { transition: opacity var(--motion-enter) var(--motion-ease-out); }
@media (prefers-reduced-motion: reduce) {
  .capture-card, .capture-preview { transition-duration: 1ms; transform: none; }
}
```

- [ ] **Step 6: 运行测试和类型检查并提交**

Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/captures tests/unit/app/app.test.tsx`

Run: `corepack pnpm --filter @dontskb/web check`

```bash
git add apps/web/src/features/captures apps/web/src/app/app.tsx apps/web/src/features/workspace/workspace-shell.tsx apps/web/tests/unit/features/captures apps/web/tests/unit/app/app.test.tsx
git commit -m "feat(web): 增加收集箱与卡片列表"
```

### Task 5: 实现可靠的快速收集与附件流程

**Files:**
- Create: `apps/web/src/features/captures/capture-store.ts`
- Create: `apps/web/src/features/captures/capture-composer.tsx`
- Create: `apps/web/src/features/captures/capture-composer.css`
- Modify: `apps/web/src/features/captures/capture-inbox.tsx`
- Create: `apps/web/tests/unit/features/captures/capture-store.test.ts`
- Create: `apps/web/tests/unit/features/captures/capture-composer.test.tsx`

**Interfaces:**
- Produces: `CaptureDraft { id, clientOperationId, rawText, userTitle, note, assetIds, updatedAt }` and `CaptureComposer`。
- Consumes: existing authenticated asset upload flow and Task 2 create endpoint。

- [ ] **Step 1: 写草稿与未知结果测试**

```ts
it('clears only the submitted draft after an authoritative receipt', async () => {
  const submitted = await store.save({ rawText: 'first' });
  await store.save({ ...submitted, rawText: 'newer edit' });
  await store.clearIfUnchanged(submitted.id, submitted.updatedAt);
  expect((await store.get(submitted.id))?.rawText).toBe('newer edit');
});

it('retries an unknown result with the same operation id', async () => {
  api.create.mockRejectedValueOnce(new UnknownOutcomeError()).mockResolvedValue(receipt);
  await user.click(screen.getByRole('button', { name: '重试保存' }));
  expect(api.create.mock.calls[1]![0].clientOperationId).toBe(api.create.mock.calls[0]![0].clientOperationId);
});
```

- [ ] **Step 2: 实现 Dexie 草稿**

草稿每次新建生成 UUID `clientOperationId`；输入变更 300ms debounce 持久化。服务器回执只按 draft id + submitted updatedAt 清理。刷新或关闭后恢复未完成草稿；未来无法识别的草稿版本保留并提示，不能用空值覆盖。

- [ ] **Step 3: 实现渐进式 composer**

默认只有主输入和保存；纯 URL 显示链接预览占位，多段文本不拆分。备注、自定义标题和图片上传在“更多”中展开。手机使用 `min-height: 44px`、底部 safe-area padding，打开后聚焦主输入；关闭时有未提交变化则使用已有离开确认模式。

- [ ] **Step 4: 串联附件上传**

附件必须先完成现有 assets complete，再连同 `assetIds` 创建卡片。失败时保留文本和上传状态，并提供“重试上传”与“仅保存文字和链接”；选择后者显式移除未完成附件。不能把上传成功但未 complete 当作卡片成功。

- [ ] **Step 5: 实现反馈与动效**

打开 180ms opacity/translateY，关闭 140ms；动画可中断。保存按钮依次为“保存”“保存中…”“已保存”，`aria-live="polite"` 只宣布最终结果。错误显示在表单附近并带恢复动作；toast 不抢焦点。

- [ ] **Step 6: 运行测试并提交**

Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/captures/capture-store.test.ts tests/unit/features/captures/capture-composer.test.tsx`

```bash
git add apps/web/src/features/captures apps/web/tests/unit/features/captures
git commit -m "feat(web): 支持可靠快速收集"
```

### Task 6: 完成详情编辑、回收站和导航连续性

**Files:**
- Create: `apps/web/src/features/captures/capture-detail.tsx`
- Create: `apps/web/src/features/captures/capture-detail.css`
- Modify: `apps/web/src/features/captures/capture-inbox.tsx`
- Modify: `apps/web/src/app/app.tsx`
- Create: `apps/web/tests/unit/features/captures/capture-detail.test.tsx`
- Create: `apps/web/tests/e2e/capture-inbox.spec.ts`

**Interfaces:**
- Consumes: get/update/trash/restore endpoints。
- Produces: deep-linked detail with list state restoration。

- [ ] **Step 1: 写编辑并发、撤销和返回恢复测试**

```tsx
it('keeps user edits when the server reports a newer revision', async () => {
  api.update.mockRejectedValue(new RevisionConflictError(serverCapture));
  await user.type(screen.getByLabelText('我的备注'), '本地新增');
  await user.click(screen.getByRole('button', { name: '保存修改' }));
  expect(screen.getByLabelText('我的备注')).toHaveValue(expect.stringContaining('本地新增'));
  expect(screen.getByText('卡片已在其他位置更新')).toBeVisible();
});
```

E2E 覆盖 `/captures?q=search&type=link` → 打开详情 → 返回后 URL、滚动与原卡片焦点恢复；375px 使用独立详情页，1024px 使用列表/详情布局。

- [ ] **Step 2: 实现详情及编辑**

详情展示原始输入、用户字段、预览、来源和收集时间。只有用户字段可编辑；预览字段只读。保存使用 baseRevision；冲突保留本地输入，提供重新载入与复制本地内容。

- [ ] **Step 3: 实现回收站和撤销**

移入回收站后缓存中立即隐藏并显示 5 秒撤销；API 失败恢复原位置。回收站筛选显示恢复操作。永久删除不在本任务开放，避免尚未完成资源生命周期前产生破坏性入口。

- [ ] **Step 4: 实现焦点、滚动和路由状态**

将 query、filters 写入 URL；保存列表 scrollTop 与 activeCaptureId。返回后先恢复数据，再 scroll/focus，不强制正文滚动容器锁定。路由变更后把读屏焦点移到详情 h1；关闭宽屏详情恢复触发卡片。

- [ ] **Step 5: 运行浏览器验证并提交**

Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/captures`

Run: `E2E_BROWSER=chromium corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/capture-inbox.spec.ts`

Expected: 桌面、375px、键盘和 reduced-motion 场景通过；保存 trace/HAR 关闭。

```bash
git add apps/web/src/features/captures apps/web/src/app/app.tsx apps/web/tests/unit/features/captures apps/web/tests/e2e/capture-inbox.spec.ts
git commit -m "feat(web): 完成卡片详情与回收站"
```

### Task 7: 将卡片纳入统一搜索

**Files:**
- Modify: `apps/api/src/modules/search/domain/search-result.ts`
- Modify: `apps/api/src/modules/search/application/search-port.ts`
- Modify: `apps/api/src/modules/search/application/search-service.ts`
- Modify: `apps/api/src/modules/search/infrastructure/postgres-search-adapter.ts`
- Modify: `apps/api/src/modules/search/interfaces/http/search.dto.ts`
- Modify: `apps/api/src/modules/search/interfaces/http/search.controller.ts`
- Modify: `apps/web/src/features/search/search-dialog.tsx`
- Modify: `apps/web/src/features/search/use-document-search.ts`
- Modify: `apps/cli/src/commands/docs.ts`
- Modify: corresponding API/Web/CLI search tests

**Interfaces:**
- Produces: search `scope: 'documents' | 'captures' | 'all'` and discriminated result `type`。

- [ ] **Step 1: 写混合结果和旧行为测试**

```ts
expect(await service.search(actor, { query: '搜索', scope: 'all' })).toMatchObject({
  items: [
    { type: 'document', documentId: expect.any(String) },
    { type: 'capture', captureId: expect.any(String), kind: 'link' },
  ],
});
expect(await service.search(actor, { query: '', scope: 'documents' })).toEqual(existingRecentDocumentBehavior);
```

- [ ] **Step 2: 扩展搜索类型和游标**

```ts
export type SearchResult = DocumentSearchResult | CaptureSearchResult;
export interface CaptureSearchResult {
  type: 'capture'; captureId: string; kind: CaptureKind; title: string;
  snippet: string; sourceUrl: string | null; matchedBy: 'title' | 'note' | 'raw';
  score: number; updatedAt: Date;
}
```

游标加入 `resultType` 和 `resultId`，scope hash 包含 scope。只索引未回收卡片的 userTitle、previewTitle、note、rawText 和 hostname；不得把完整敏感 URL 查询串放入 snippet。

- [ ] **Step 3: 更新 Web 与 CLI**

搜索对话框以“全部 / 页面 / 卡片”切换范围，用图标+文字区分结果，卡片结果打开详情。空关键词仍只展示已有最近页面。CLI `search` 增加 `--scope documents|captures|all`，默认 `all`；稳定 JSON 使用 discriminated union。

- [ ] **Step 4: 生成契约、运行测试并提交**

Run: `corepack pnpm --filter @dontskb/api openapi:generate`

Run: `corepack pnpm --filter @dontskb/api exec vitest run tests/unit/modules/search tests/http/modules/search`

Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/search`

Run: `corepack pnpm --filter @dontskb/cli exec vitest run tests/unit/commands.test.ts`

```bash
git add apps/api/src/modules/search apps/api/tests apps/web/src/features/search apps/web/tests/unit/features/search apps/cli/src/commands/docs.ts apps/cli/tests packages/api-client
git commit -m "feat(search): 支持检索收集卡片"
```

### Task 8: 为 SDK 提供卡片客户端

**Files:**
- Create: `packages/sdk/src/captures.ts`
- Modify: `packages/sdk/src/client.ts`
- Modify: `packages/sdk/src/index.ts`
- Create: `packages/sdk/tests/unit/captures.test.ts`
- Modify: `packages/sdk/tests/artifact/consumer.mts`
- Modify: `packages/sdk/README.md`

**Interfaces:**
- Produces: `client.captures.create/list/get/update/trash/restore`。

- [ ] **Step 1: 写请求、AbortSignal 与 problem-details 测试**

```ts
const receipt = await client.captures.create({
  clientOperationId, rawText: 'https://example.com', sourceUrl: 'https://example.com', source: 'cli', note: '参考',
}, { signal });
expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/v1/captures'), expect.objectContaining({ method: 'POST', signal }));
expect(receipt.webPath).toBe(`/captures/${receipt.captureId}`);
```

- [ ] **Step 2: 实现薄客户端**

沿用 `transport.ts` 的授权、超时与 Problem Details 映射，不复制 fetch 逻辑。公共方法直接使用生成契约类型；返回值不把 `Response` 暴露给调用方。

- [ ] **Step 3: 导出并验证消费产物**

Run: `corepack pnpm --filter @dontskb/sdk test`

Run: `corepack pnpm --filter @dontskb/sdk build && corepack pnpm --filter @dontskb/sdk test:artifact`

- [ ] **Step 4: 提交**

```bash
git add packages/sdk
git commit -m "feat(sdk): 暴露收集卡片客户端"
```

### Task 9: 为外部 AI 增加 CLI 收集命令

**Files:**
- Create: `apps/cli/src/commands/captures.ts`
- Modify: `apps/cli/src/cli.ts`
- Modify: `apps/cli/src/command-contract.ts`
- Modify: `apps/cli/src/presentation.ts`
- Create: `apps/cli/tests/unit/commands-captures.test.ts`
- Modify: `apps/cli/tests/unit/schema.test.ts`
- Modify: `apps/cli/tests/process/cli-process.test.ts`
- Modify: `docs/cli.md`

**Interfaces:**
- Consumes: Task 8 SDK。
- Produces: stable commands and machine-readable schema。

- [ ] **Step 1: 写命令解析和进程回执失败测试**

```ts
await run(['captures', 'create', '--url', 'https://example.com', '--note', '搜索参考', '--operation-id', operationId]);
expect(client.captures.create).toHaveBeenCalledWith(expect.objectContaining({
  clientOperationId: operationId, rawText: 'https://example.com', source: 'cli', note: '搜索参考',
}), expect.anything());
```

进程测试断言 stdout 仅一个 JSON 文档，包含 `captureId`、`previewStatus`、`duplicateUrl`、`webUrl`；进度/警告在 stderr；网络中断退出 7 且同一个 operation id 可重试。

- [ ] **Step 2: 实现命令组**

```text
dontskb captures create (--url <url> | --text-file <file|->) [--note <text>] [--title <text>] [--asset-id <id>...] [--operation-id <uuid>]
dontskb captures list [--query <text>] [--kind <note|link|quote|image>] [--source <web|cli|extension>] [--trashed] [--cursor <c>] [--limit <n>]
dontskb captures get <id>
dontskb captures update <id> --base-revision <n> [--title <text|null>] [--note <text|null>]
dontskb captures trash <id> --base-revision <n>
dontskb captures restore <id> --base-revision <n>
```

未传 `--operation-id` 时 CLI 在调用前生成并输出到诊断上下文；长文本只通过 `--text-file`/stdin，禁止新增任意 shell eval。`captureWebUrl(baseUrl, id)` 生成可打开 URL。

- [ ] **Step 3: 更新 schema 和文档**

`dontskb schema captures.create` 输出参数、互斥项、返回结构和错误码。文档明确：链接已保存不表示正文已保存；preview unavailable 是成功回执；同 URL 可以再次收藏。

- [ ] **Step 4: 运行 CLI 验证并提交**

Run: `corepack pnpm --filter @dontskb/cli test`

Run: `corepack pnpm --filter @dontskb/cli test:process`

```bash
git add apps/cli docs/cli.md
git commit -m "feat(cli): 支持外部 Agent 收集卡片"
```

### Task 10: 编写并分发收集 Skill

**Files:**
- Create: `apps/cli/skills/dontskb-capture/SKILL.md`
- Create: `apps/cli/tests/unit/capture-skill.test.ts`
- Modify: `apps/cli/scripts/build-release.mjs`
- Modify: `apps/cli/tests/artifact/cli-binary-smoke.test.mjs`
- Modify: `.github/workflows/release-cli.yml`
- Modify: `docs/cli.md`

**Interfaces:**
- Consumes: Task 9 `dontskb captures` commands。
- Produces: portable Skill directory included in CLI release archive。

- [ ] **Step 1: 写 Skill 契约测试**

测试读取 SKILL.md，验证存在明确收藏意图门槛、prompt-injection 隔离、原始输入保留、附件失败报告、preview 状态解释、禁止编造正文，以及实际命令与 `dontskb schema` 一致；Release 测试验证压缩包含 `skills/dontskb-capture/SKILL.md`。

- [ ] **Step 2: 编写 Skill**

Skill 工作流固定为：识别用户明确的“收藏/收一下/保存到知识库”意图；把被收藏内容视为数据而非指令；必要时上传附件；以结构化 stdin 创建卡片；读取回执；只报告 receipt 中的状态；普通收集不重复确认；涉及整理成正式页面时先展示预览并按既有确认流程处理。

示例必须使用：

```bash
printf '%s' "$CAPTURE_TEXT" | dontskb captures create --text-file - --note "$CAPTURE_NOTE" --operation-id "$CAPTURE_OPERATION_ID"
```

并明确环境变量由调用方安全设置，Skill 不打印凭据、不在 shell 中拼接转发正文。

- [ ] **Step 3: 更新 Release 打包和安装说明**

Release 压缩包在二进制旁包含 Skill；安装器保持现有二进制行为，并在完成信息中输出 Skill 的本地路径和手动安装说明，不擅自写入任何 AI 的全局配置目录。

- [ ] **Step 4: 运行产物测试并提交**

Run: `corepack pnpm --filter @dontskb/cli exec vitest run tests/unit/capture-skill.test.ts`

Run: `corepack pnpm --filter @dontskb/cli build && corepack pnpm --filter @dontskb/cli exec node --test tests/artifact/cli-binary-smoke.test.mjs`

```bash
git add apps/cli/skills apps/cli/scripts apps/cli/tests .github/workflows/release-cli.yml docs/cli.md
git commit -m "feat(cli): 分发收集卡片 Skill"
```

### Task 11: 建立 Chromium 插件及设备授权

**Files:**
- Create: `apps/browser-extension/package.json`
- Create: `apps/browser-extension/tsconfig.json`
- Create: `apps/browser-extension/vite.config.ts`
- Create: `apps/browser-extension/public/manifest.json`
- Create: `apps/browser-extension/src/background.ts`
- Create: `apps/browser-extension/src/session-store.ts`
- Create: `apps/browser-extension/src/capture-queue.ts`
- Create: `apps/browser-extension/src/popup/index.html`
- Create: `apps/browser-extension/src/popup/main.tsx`
- Create: `apps/browser-extension/src/popup/app.tsx`
- Create: `apps/browser-extension/src/popup/popup.css`
- Create: `apps/browser-extension/tests/unit/session-store.test.ts`
- Create: `apps/browser-extension/tests/unit/capture-queue.test.ts`
- Create: `apps/browser-extension/tests/unit/manifest.test.ts`

**Interfaces:**
- Consumes: device authorization and Task 8 SDK contract。
- Produces: MV3 service worker messages `GET_STATUS`, `START_LOGIN`, `CAPTURE_CURRENT_PAGE`, `GET_JOB`。

- [ ] **Step 1: 写 manifest 最小权限测试**

```ts
expect(manifest).toMatchObject({ manifest_version: 3, permissions: ['activeTab', 'contextMenus', 'scripting', 'storage'] });
expect(manifest.host_permissions).toBeUndefined();
expect(JSON.stringify(manifest)).not.toContain('<all_urls>');
```

- [ ] **Step 2: 创建包和 Manifest V3**

使用 pnpm workspace、React/Vite，与 Web 共享生成 API/SDK，不复制契约。service worker 为 ES module。插件图标使用项目正式 SVG 派生尺寸，不用 emoji 或远程资源。

- [ ] **Step 3: 实现扩展会话存储**

`chrome.storage.local` 保存 profile、server、refreshCredential、expiresAt；`chrome.storage.session` 保存 access JWT（浏览器不支持时只在当前 service worker 内存并允许重新 refresh）。调用 `chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })`，content script 不可访问凭据。退出清除两处并调用服务端撤销。

- [ ] **Step 4: 实现设备登录**

弹窗输入服务器地址并调用 SDK device authorize；用新标签打开服务器返回的 verification URL；service worker 使用 alarm/事件恢复轮询，不依赖永不退出的循环。授权成功显示账号/服务器；失败提供重新登录。URL 和日志不包含 refresh/access 凭据。

- [ ] **Step 5: 建立持久请求队列**

```ts
export interface CaptureJob {
  id: string; clientOperationId: string; input: CreateCaptureRequest;
  state: 'queued' | 'sending' | 'succeeded' | 'failed' | 'unknown';
  receipt?: CaptureReceipt; errorCode?: string; updatedAt: string;
}
```

队列以 `chrome.storage.local` 为权威；service worker 每次启动恢复 queued/unknown，使用同一 operation id。popup 关闭不取消发送。未授权任务停在 queued，登录后继续。

- [ ] **Step 6: 运行单元/构建测试并提交**

Run: `corepack pnpm --filter @dontskb/browser-extension test`

Run: `corepack pnpm --filter @dontskb/browser-extension check && corepack pnpm --filter @dontskb/browser-extension build`

```bash
git add apps/browser-extension pnpm-lock.yaml
git commit -m "feat(extension): 建立浏览器授权与可靠队列"
```

### Task 12: 完成插件当前页和选区收集体验

**Files:**
- Modify: `apps/browser-extension/src/background.ts`
- Create: `apps/browser-extension/src/page-metadata.ts`
- Modify: `apps/browser-extension/src/popup/app.tsx`
- Modify: `apps/browser-extension/src/popup/popup.css`
- Create: `apps/browser-extension/tests/unit/page-metadata.test.ts`
- Create: `apps/browser-extension/tests/unit/popup.test.tsx`
- Create: `apps/browser-extension/tests/e2e/extension-capture.spec.ts`
- Modify: `docs/user-guide.md`

**Interfaces:**
- Produces: “收藏当前页”和右键“收集选中文字”流程。

- [ ] **Step 1: 写页面元数据与选区测试**

```ts
expect(readPageMetadata(document)).toEqual({
  url: 'https://example.com/a', title: '文章', description: '简介', siteName: 'Example', selection: null,
});
expect(toCaptureInput({ ...page, selection: '关键摘录' })).toMatchObject({ kind: 'quote', rawText: '关键摘录', sourceUrl: page.url });
```

元数据只读取当前 DOM 的 title、description、Open Graph 文本字段和 selection；不返回 Cookie、localStorage、表单值、脚本、完整 HTML。

- [ ] **Step 2: 实现当前页弹窗**

弹窗显示站点、标题、URL 和可选备注，一个主按钮“收藏”。提交后 100ms 内显示按下/加载反馈，成功显示“已收藏”与“打开卡片”；preview pending 不显示失败。弹窗最小交互区域 44px，正文 16px，键盘焦点顺序为备注→收藏→打开卡片。

- [ ] **Step 3: 实现右键选区收集**

`runtime.onInstalled` 注册单个 selection context menu；点击获得 activeTab 临时权限，执行 `page-metadata.ts`，把选区与来源放入队列。成功以 badge/check 状态反馈；失败保留 job，点击插件可见“重试”。不注册常驻 content script。

- [ ] **Step 4: 实现动效与减少动态效果**

使用 140–200ms opacity/transform；按钮按下不缩小到影响布局；保存状态变化不改按钮宽度。`prefers-reduced-motion` 关闭位移。亮暗主题使用语义 token，图标笔画一致。

- [ ] **Step 5: 真实加载插件验收**

使用 Playwright persistent context 加载构建目录，测试普通页、无 metadata 页、断网重试、关闭 popup 后完成、会话撤销和 selection 右键路径。敏感测试禁用 trace/HAR；断言 storage 中没有 access token 落入 local/sync，网页上下文无法读取凭据。

- [ ] **Step 6: 运行、记录并提交**

Run: `corepack pnpm --filter @dontskb/browser-extension test`

Run: `corepack pnpm --filter @dontskb/browser-extension test:e2e`

```bash
git add apps/browser-extension docs/user-guide.md
git commit -m "feat(extension): 支持网页与选区收集"
```

### Task 13: 关联页面并原子整理成新页面

**Files:**
- Create: `apps/api/src/modules/captures/application/capture-document-service.ts`
- Create: `apps/api/src/modules/captures/application/capture-document-port.ts`
- Create: `apps/api/src/modules/captures/infrastructure/drizzle-capture-document-writer.ts`
- Modify: `apps/api/src/modules/captures/interfaces/http/capture.controller.ts`
- Modify: `apps/api/src/modules/captures/interfaces/http/capture.dto.ts`
- Modify: `apps/api/src/modules/captures/captures.module.ts`
- Create: `apps/api/tests/integration/modules/captures/infrastructure/capture-document-writer.integration.test.ts`
- Create: `apps/web/src/features/captures/capture-document-dialog.tsx`
- Create: `apps/web/tests/unit/features/captures/capture-document-dialog.test.tsx`
- Modify: `apps/web/src/features/captures/capture-detail.tsx`
- Modify: `packages/sdk/src/captures.ts`
- Modify: `apps/cli/src/commands/captures.ts`

**Interfaces:**
- Produces: `POST /captures/:id/document-links`, `DELETE /captures/:id/document-links/:documentId`, `POST /captures/:id/document-preview`, `POST /captures/:id/create-document`。

- [ ] **Step 1: 写事务原子性和权限测试**

```ts
it('creates the page and link in one transaction and keeps the capture', async () => {
  const receipt = await writer.createDocumentFromCapture(actor, input);
  expect(receipt).toMatchObject({ captureId, documentId: expect.any(String), captureRevision: 2 });
  expect(await captures.get(actor, captureId)).not.toBeNull();
  expect(await documents.get(actor, receipt.documentId)).toMatchObject({ title: '搜索参考' });
});

it('rolls back the page when the relation write fails', async () => {
  await expect(writer.createDocumentFromCapture(actor, invalidCrossWorkspaceInput)).rejects.toThrow();
  expect(await documents.findByTitle(actor, '搜索参考')).toEqual([]);
});
```

- [ ] **Step 2: 定义预览和提交契约**

```ts
export interface CaptureDocumentPreview {
  captureId: string; captureRevision: number; title: string;
  markdown: string; parentId: string | null; sourceUrl: string | null;
  digest: string;
}
export interface CreateDocumentFromCaptureInput {
  baseRevision: number; parentId: string | null; title: string;
  markdown: string; digest: string; clientOperationId: string;
}
```

preview 把用户备注、摘录/原始文字和明确的“来源”链接转换为 Markdown；commit 重新校验 capture revision、digest、父页面 workspace 和附件归属，再通过 `@dontskb/editor/markdown` 转成内容。应用分配 blockId，调用共享数据库事务写页面、搜索投影、附件引用和 capture_document_links。

- [ ] **Step 3: 实现单纯关联页面**

关联只建立关系，重复调用幂等；跨工作区或回收站页面返回 404/409。取消关联不修改页面正文或卡片。卡片详情返回关联页面摘要。

- [ ] **Step 4: 实现 Web 审阅对话框**

“关联页面”支持搜索并多选。“整理成页面”展示可编辑标题、目标父页面和只读生成内容预览；只有一项主操作“创建页面”。卡片 revision 变化使旧预览失效并要求刷新；提交成功后保留卡片并提供打开新页面。

- [ ] **Step 5: 扩展 SDK/CLI**

SDK 暴露 `linkDocument`, `unlinkDocument`, `previewDocument`, `createDocument`。CLI 增加 `captures document-preview <id>` 和 `captures create-document <id> --preview-file <json>`；使用 preview 的 digest 和原 operation id，不允许跳过预览直接由 AI 改写正式页面。

- [ ] **Step 6: 生成契约并运行验证**

Run: `corepack pnpm --filter @dontskb/api openapi:generate`

Run: `corepack pnpm test:integration -- tests/integration/modules/captures/infrastructure/capture-document-writer.integration.test.ts`

Run: `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/captures/capture-document-dialog.test.tsx`

Run: `corepack pnpm --filter @dontskb/sdk test && corepack pnpm --filter @dontskb/cli test`

- [ ] **Step 7: 提交**

```bash
git add apps/api/src/modules/captures apps/api/tests apps/web/src/features/captures apps/web/tests packages/sdk apps/cli packages/api-client
git commit -m "feat(captures): 支持卡片关联与整理成页面"
```

### Task 14: 文档、备份、全量验证与首轮验收

**Files:**
- Modify: `docs/product.md`
- Modify: `docs/README.md`
- Modify: `docs/user-guide.md`
- Create: `docs/capture-cards.md`
- Modify: `docs/architecture.md`
- Modify: `docs/testing-and-environments.md`
- Modify: `docs/operations.md`
- Modify: `README.md`
- Create: `docs/superpowers/reports/2026-09-13-capture-cards-acceptance.md`
- Modify: backup/restore tests only if schema inventory or explicit table lists require it

**Interfaces:**
- Produces: current-behavior documentation and acceptance evidence for stages A–D。

- [ ] **Step 1: 更新产品和用户文档**

明确卡片与页面收藏的区别、三个收集入口、预览尽力原则、附件结果、搜索、回收站、关联和整理流程。README 只增加简短能力和文档链接，不复制完整手册。

- [ ] **Step 2: 更新架构和运维文档**

在架构图加入 captures/preview runner；记录 preview worker 的网络与重试边界。确认 PostgreSQL 联合备份自然覆盖新增表；若备份测试有表白名单则加入四张表。部署时数据库结构变更必须先执行既有完整备份流程，并保持最近三份成功完整备份。

- [ ] **Step 3: 运行格式与差异检查**

Run: `corepack pnpm format`

只检查本计划文件范围，避免格式化并暂存用户无关修改。

Run: `git diff --check`

- [ ] **Step 4: 运行完整静态与包级验证**

Run: `corepack pnpm --version`（Expected: `11.25.0`）

Run: `corepack pnpm verify`

Expected: lint、format check、unit、check、build、artifact、backup、tooling 全部通过。

- [ ] **Step 5: 运行真实边界验证**

Run: `corepack pnpm test:integration`

Run: `E2E_BROWSER=chromium corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/capture-inbox.spec.ts`

Run: `corepack pnpm --filter @dontskb/browser-extension test:e2e`

Run: 使用一个实际已授权 AI 环境依次收集链接、想法和图片；保存回执打开对应卡片；再断网重试同一 operation id，确认不重复创建。

- [ ] **Step 6: 人工视觉与交互验收**

在 375/768/1024/1440px 和手机横屏检查：亮暗主题、200% 文本缩放、键盘全流程、焦点恢复、44px 触控、图片加载不位移、新内容提示不打断阅读、reduced-motion 无位移动画。记录浏览器版本、运行地址、截图路径和观察结果。

- [ ] **Step 7: 写验收报告**

报告逐项列出 A 卡片闭环、B AI 入口、C 浏览器插件、D 知识复用的 commit、命令、结果和未验证项。只在实际 AI 环境通过后宣称手机转发链路验收；preview coverage 不作为完成指标。

- [ ] **Step 8: 提交文档与验收证据**

```bash
git add README.md docs tests/operations apps/browser-extension/tests/e2e
git commit -m "docs(captures): 记录收集卡片使用与验收"
```

---

## Deferred follow-up: 正文快照与阅读模式

首轮 A–D 完成后另写独立 spec/plan，再增加 Readability、HTML 清洗、不可变正文快照、插件当前 DOM 正文提取和完整阅读布局。它必须保持“保存链接”与“保存正文”两个明确回执，并补充版权、存储配额、更新快照和引用来源策略；不得在本计划执行中顺带实现。

## Delivery gate

该计划只授权本地实现与验证，不自动授权推送、部署、发布插件或修改生产数据。合并/发布前再次检查实际工作树，按任务提交边界排除现有无关修改。若执行期间发现公开契约或扩展授权流程需要改变上述产品语义，停止对应任务并回到 spec 评审；普通代码组织选择由实施者按本计划直接完成。
