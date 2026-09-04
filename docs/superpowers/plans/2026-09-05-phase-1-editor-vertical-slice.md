# Phase 1 Editor Vertical Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a runnable self-hosted DontsKb vertical slice in which a user can open the Web workspace, create and edit a structured document with polished Notion-like interactions, and save it safely through the NestJS API to PostgreSQL.

**Architecture:** Use a pnpm/Turborepo TypeScript monorepo. The Web app consumes a generated OpenAPI client; the NestJS API exposes a pragmatic DDD Knowledge module whose domain has no framework imports; PostgreSQL stores canonical Tiptap JSON and optimistic revisions. Editor state stays in Tiptap, server state in TanStack Query, and unsaved recovery data in IndexedDB.

**Tech Stack:** Node.js 22, pnpm 11.25.0, TypeScript 5.9.3, React 19.2.8, Vite 8.2.2, Tiptap 3.31.3, TanStack Router 1.170.32, TanStack Query 5.102.8, NestJS 12.0.1, Drizzle ORM 0.45.2, PostgreSQL 17, Zod 4.5.4, Vitest 5.0.0, Playwright 1.62.1.

**Spec:** `docs/superpowers/specs/2026-09-05-dontskb-product-architecture-design.md`

## Global Constraints

- Canonical document content is Tiptap/ProseMirror JSON stored in PostgreSQL JSONB; Markdown is not the source of truth.
- Every addressable block has a stable `blockId`; normal edits, type conversion, and dragging must not replace it.
- Web accesses business data only through `/api/v1`; it never imports API application services or database code.
- Domain code is pure TypeScript and imports neither NestJS, Drizzle, HTTP types, environment variables, nor storage adapters.
- The editor is a product surface: Slash commands, selection toolbar, block controls, keyboard behavior, Chinese IME stability, visible save state, draft recovery, and conflict protection are release requirements.
- Core operation must not depend on Tiptap Cloud or another required SaaS.
- Implement the named normal flows and content-loss protections directly; do not add generic repositories, message buses, CRDTs, plugin frameworks, or speculative edge-case machinery.
- Use TDD for behavior: write one focused failing test, observe the expected failure, implement the smallest coherent behavior, and rerun the focused test plus affected suite.
- Commit after every task with the exact commit message listed in that task.

---

## File Map

```text
package.json                              root scripts and pinned toolchain
pnpm-workspace.yaml                       workspace package discovery
turbo.json                                build/test/check pipeline
tsconfig.base.json                        shared strict TypeScript settings
compose.yaml                              PostgreSQL and production-shaped services
.env.example                              documented local configuration

packages/shared/                          API-neutral identifiers and actor types
packages/editor/                          canonical JSON schema, migrations, Tiptap extensions and UI
packages/api-client/                      generated OpenAPI types and typed HTTP facade

apps/api/src/main.ts                      Nest HTTP bootstrap
apps/api/src/app.module.ts                composition root
apps/api/src/db/                          Drizzle schema, client, migrations
apps/api/src/modules/knowledge/domain/    Document aggregate and repository port
apps/api/src/modules/knowledge/application/ document use cases
apps/api/src/modules/knowledge/infrastructure/ Drizzle adapter
apps/api/src/modules/knowledge/interfaces/http/ controllers and problem responses

apps/web/src/app/                         providers and router
apps/web/src/features/workspace/          three-pane workspace shell
apps/web/src/features/documents/          query, save and draft orchestration
apps/web/src/features/editor/             polished editor composition and menus
apps/web/src/styles/                      tokens and responsive workspace styling
apps/web/e2e/                             browser acceptance tests
```

---

### Task 1: Monorepo Foundation and Canonical Editor Contract

**Files:**
- Create: `package.json`
- Create: `pnpm-workspace.yaml`
- Create: `turbo.json`
- Create: `tsconfig.base.json`
- Create: `.env.example`
- Create: `packages/shared/package.json`
- Create: `packages/shared/tsconfig.json`
- Create: `packages/shared/src/index.ts`
- Create: `packages/editor/package.json`
- Create: `packages/editor/tsconfig.json`
- Create: `packages/editor/src/content-schema.test.ts`
- Create: `packages/editor/src/content-schema.ts`
- Create: `packages/editor/src/index.ts`

**Interfaces:**
- Produces: `EditorDocument`, `EditorBlock`, `createEmptyDocument(blockId)`, `parseEditorDocument(value)`, and `extractPlainText(document)` from `@dontskb/editor`.
- Produces: branded string aliases `DocumentId`, `WorkspaceId`, `UserId` and `ActorContext` from `@dontskb/shared`.

- [ ] **Step 1: Create workspace configuration and the failing editor-contract test**

Pin the root package manager and add scripts that delegate to Turbo:

```json
{
  "name": "dontskb",
  "private": true,
  "packageManager": "pnpm@11.25.0",
  "engines": { "node": ">=22.22" },
  "scripts": {
    "build": "turbo run build",
    "check": "turbo run check",
    "test": "turbo run test",
    "dev": "turbo run dev --parallel"
  },
  "devDependencies": {
    "turbo": "2.10.12",
    "typescript": "5.9.3",
    "vitest": "5.0.0"
  },
  "pnpm": {
    "overrides": {
      "@tiptap/core": "3.31.3",
      "@tiptap/pm": "3.31.3"
    }
  }
}
```

Use strict ESM TypeScript with `moduleResolution: "Bundler"`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, and `verbatimModuleSyntax: true`.

Write `content-schema.test.ts` first:

```ts
import { describe, expect, it } from 'vitest';
import { createEmptyDocument, extractPlainText, parseEditorDocument } from './content-schema';

describe('editor document contract', () => {
  it('creates a valid paragraph with a stable block id', () => {
    const document = createEmptyDocument('block-1');
    expect(document).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { blockId: 'block-1' } }],
    });
    expect(parseEditorDocument(document)).toEqual(document);
  });

  it('extracts readable text without editor structure', () => {
    const document = parseEditorDocument({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { blockId: 'h1', level: 1 }, content: [{ type: 'text', text: 'Roadmap' }] },
        { type: 'paragraph', attrs: { blockId: 'p1' }, content: [{ type: 'text', text: 'Build the editor' }] },
      ],
    });
    expect(extractPlainText(document)).toBe('Roadmap\nBuild the editor');
  });

  it('rejects an addressable block without blockId', () => {
    expect(() => parseEditorDocument({ type: 'doc', content: [{ type: 'paragraph' }] })).toThrow();
  });
});
```

- [ ] **Step 2: Install dependencies and verify RED**

Run:

```bash
corepack pnpm install
corepack pnpm --filter @dontskb/editor test
```

Expected: the test command fails because `content-schema.ts` does not export the required functions yet.

- [ ] **Step 3: Implement the smallest recursive JSON contract**

Use a recursive Zod schema that accepts ProseMirror node fields `type`, optional `attrs`, optional `content`, optional `text`, and optional `marks`. Require a non-empty, document-unique `blockId` for every block-level addressable node, including nested list items, while allowing inline text nodes without one. Accept only the Phase 1 node/mark names used by the configured editor and reject unknown types; extending the editor therefore requires an explicit schema change and fixture.

The public shape is:

```ts
export type EditorBlock = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: EditorBlock[];
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
};

export type EditorDocument = EditorBlock & { type: 'doc' };

export function createEmptyDocument(blockId: string): EditorDocument;
export function parseEditorDocument(value: unknown): EditorDocument;
export function extractPlainText(document: EditorDocument): string;
```

`extractPlainText` joins top-level block text with `\n` and concatenates inline descendants without extra spaces.

- [ ] **Step 4: Verify GREEN and workspace checks**

Run:

```bash
corepack pnpm --filter @dontskb/editor test
corepack pnpm check
```

Expected: all editor tests pass and TypeScript reports no errors.

- [ ] **Step 5: Commit**

```bash
git add package.json pnpm-workspace.yaml turbo.json tsconfig.base.json .env.example packages
git commit -m "build: create TypeScript monorepo foundation"
```

---

### Task 2: Document Aggregate and Application Use Cases

**Files:**
- Create: `apps/api/package.json`
- Create: `apps/api/tsconfig.json`
- Create: `apps/api/src/modules/knowledge/domain/document.ts`
- Create: `apps/api/src/modules/knowledge/domain/document.test.ts`
- Create: `apps/api/src/modules/knowledge/domain/document-repository.ts`
- Create: `apps/api/src/modules/knowledge/application/document-service.ts`
- Create: `apps/api/src/modules/knowledge/application/document-service.test.ts`
- Create: `apps/api/src/modules/knowledge/application/knowledge-errors.ts`

**Interfaces:**
- Consumes: `EditorDocument`, `DocumentId`, `WorkspaceId`, `ActorContext`.
- Produces: `Document.create`, `Document.rename`, `Document.replaceContent`, `DocumentSnapshot`, `DocumentRepository`, and `DocumentService.create/get/update`.
- `DocumentRepository.save(document, expectedRevision)` must reject stale writes; repositories operate on aggregates, not tables.

The API package pins the runtime dependencies below; add matching Nest testing, Supertest and `tsx` development dependencies:

```json
{
  "dependencies": {
    "@dontskb/editor": "workspace:*",
    "@dontskb/shared": "workspace:*",
    "@nestjs/common": "12.0.1",
    "@nestjs/config": "12.0.0",
    "@nestjs/core": "12.0.1",
    "@nestjs/platform-express": "12.0.1",
    "@nestjs/swagger": "12.0.1",
    "drizzle-orm": "0.45.2",
    "pg": "8.23.0",
    "reflect-metadata": "0.2.2",
    "rxjs": "7.8.2",
    "zod": "4.5.4"
  }
}
```

- [ ] **Step 1: Write failing aggregate tests**

```ts
it('increments revision when content is replaced from the expected revision', () => {
  const document = Document.create({
    id: 'doc-1', workspaceId: 'ws-1', title: 'Untitled',
    content: createEmptyDocument('block-1'), now: new Date('2026-09-05T00:00:00Z'),
  });
  document.replaceContent({
    content: createEmptyDocument('block-2'), baseRevision: 1,
    now: new Date('2026-09-05T00:01:00Z'),
  });
  expect(document.snapshot().revision).toBe(2);
});

it('does not mutate when base revision is stale', () => {
  const document = makeDocumentAtRevision(2);
  expect(() => document.replaceContent({
    content: createEmptyDocument('block-2'), baseRevision: 1, now: new Date(),
  })).toThrow(RevisionConflictError);
  expect(document.snapshot().revision).toBe(2);
});
```

Write application tests with a small in-test repository fake. Verify create returns revision 1, get returns `DocumentNotFoundError` for a missing ID, and update passes the current aggregate plus expected revision to the repository.

- [ ] **Step 2: Verify RED**

Run:

```bash
corepack pnpm --filter @dontskb/api test -- document.test.ts document-service.test.ts
```

Expected: FAIL because the domain and application types do not exist.

- [ ] **Step 3: Implement the pure domain and use cases**

Use an explicit private constructor and snapshots so infrastructure cannot mutate aggregate fields directly:

```ts
export type DocumentSnapshot = {
  id: DocumentId;
  workspaceId: WorkspaceId;
  title: string;
  parentId: DocumentId | null;
  sortOrder: string;
  content: EditorDocument;
  contentSchemaVersion: 1;
  revision: number;
  status: 'active' | 'trashed';
  createdAt: Date;
  updatedAt: Date;
};

export interface DocumentRepository {
  findById(workspaceId: WorkspaceId, id: DocumentId): Promise<Document | null>;
  save(document: Document, expectedRevision: number | null): Promise<void>;
}
```

Keep authorization at the application boundary by requiring `ActorContext.workspaceId` on each service call. Only implement create, get, rename/content update needed by this vertical slice.

- [ ] **Step 4: Verify GREEN**

Run:

```bash
corepack pnpm --filter @dontskb/api test -- document.test.ts document-service.test.ts
corepack pnpm --filter @dontskb/api check
```

Expected: focused tests pass and the API package type-checks.

- [ ] **Step 5: Commit**

```bash
git add apps/api packages/shared
git commit -m "feat(api): model document aggregate and use cases"
```

---

### Task 3: PostgreSQL Persistence with Optimistic Revision

**Files:**
- Create: `compose.yaml`
- Create: `apps/api/drizzle.config.ts`
- Create: `apps/api/src/db/schema.ts`
- Create: `apps/api/src/db/client.ts`
- Create: `apps/api/src/db/migrations/0000_create_documents.sql`
- Create: `apps/api/src/modules/knowledge/infrastructure/drizzle-document-repository.ts`
- Create: `apps/api/src/modules/knowledge/infrastructure/drizzle-document-repository.integration.test.ts`
- Create: `apps/api/src/modules/knowledge/infrastructure/document-mapper.ts`

**Interfaces:**
- Consumes: `Document`, `DocumentSnapshot`, `DocumentRepository`, `parseEditorDocument`.
- Produces: `DrizzleDocumentRepository` with the same aggregate repository contract.
- Requires: `DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb` for local integration tests.

- [ ] **Step 1: Start PostgreSQL and write the failing integration test**

Define only the PostgreSQL service first:

```yaml
services:
  postgres:
    image: postgres:17-alpine
    environment:
      POSTGRES_USER: dontskb
      POSTGRES_PASSWORD: dontskb
      POSTGRES_DB: dontskb
    ports:
      - "54329:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U dontskb -d dontskb"]
      interval: 2s
      timeout: 2s
      retries: 20
    volumes:
      - postgres-data:/var/lib/postgresql/data
volumes:
  postgres-data:
```

The integration test must insert a new aggregate, reload it with identical JSON and revision, update it from revision 1 to 2, then prove a second update from revision 1 throws `RevisionConflictError` without overwriting revision 2.

- [ ] **Step 2: Verify RED**

Run:

```bash
docker compose up -d postgres
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api db:migrate
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api test:integration
```

Expected: migration or test fails because schema/repository implementation is missing.

- [ ] **Step 3: Implement schema, mapper and compare-and-set update**

The `documents` table contains:

```ts
export const documents = pgTable('documents', {
  id: uuid('id').primaryKey(),
  workspaceId: uuid('workspace_id').notNull(),
  title: text('title').notNull(),
  parentId: uuid('parent_id'),
  sortOrder: text('sort_order').notNull().default('a0'),
  content: jsonb('content').notNull(),
  contentSchemaVersion: integer('content_schema_version').notNull().default(1),
  revision: integer('revision').notNull(),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});
```

New aggregates use `INSERT`. Existing aggregates use one `UPDATE ... WHERE id = ? AND workspace_id = ? AND revision = expectedRevision`; zero affected rows becomes `RevisionConflictError`. Parse JSON through `parseEditorDocument` when mapping from persistence.

- [ ] **Step 4: Verify GREEN**

Run:

```bash
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api test:integration
corepack pnpm --filter @dontskb/api test
```

Expected: the real PostgreSQL integration test and unit suite pass.

- [ ] **Step 5: Commit**

```bash
git add compose.yaml apps/api
git commit -m "feat(api): persist documents with optimistic locking"
```

---

### Task 4: Versioned Document HTTP API and Generated Client

**Files:**
- Create: `apps/api/src/main.ts`
- Create: `apps/api/src/app.module.ts`
- Create: `apps/api/src/modules/knowledge/knowledge.module.ts`
- Create: `apps/api/src/modules/knowledge/interfaces/http/document.controller.ts`
- Create: `apps/api/src/modules/knowledge/interfaces/http/document.dto.ts`
- Create: `apps/api/src/modules/knowledge/interfaces/http/problem-details.filter.ts`
- Create: `apps/api/src/modules/knowledge/interfaces/http/document.controller.e2e.test.ts`
- Create: `apps/api/scripts/generate-openapi.ts`
- Create: `packages/api-client/package.json`
- Create: `packages/api-client/src/client.ts`
- Create: `packages/api-client/src/index.ts`
- Generate: `packages/api-client/src/schema.d.ts`
- Generate: `packages/api-client/openapi.json`

**Interfaces:**
- Consumes: `DocumentService`, `DrizzleDocumentRepository` and the canonical editor contract.
- Produces: `POST /api/v1/documents`, `GET /api/v1/documents/:id`, and `PATCH /api/v1/documents/:id`.
- Produces: `createApiClient(baseUrl, fetch?)` from `@dontskb/api-client`.

- [ ] **Step 1: Write failing HTTP tests**

Build a Nest test app with the real controller/application service and an in-memory repository adapter. Assert:

```ts
const created = await request(app.getHttpServer())
  .post('/api/v1/documents')
  .send({ title: 'First page' })
  .expect(201);
expect(created.body).toMatchObject({ title: 'First page', revision: 1 });

await request(app.getHttpServer())
  .patch(`/api/v1/documents/${created.body.id}`)
  .send({ baseRevision: 1, content: createEmptyDocument('block-next') })
  .expect(200)
  .expect(({ body }) => expect(body.revision).toBe(2));

await request(app.getHttpServer())
  .patch(`/api/v1/documents/${created.body.id}`)
  .send({ baseRevision: 1, title: 'stale' })
  .expect(409)
  .expect(({ body }) => expect(body.code).toBe('DOCUMENT_REVISION_CONFLICT'));
```

Use a fixed test `ActorContext` adapter with one workspace; authentication wiring comes in Task 8.

- [ ] **Step 2: Verify RED**

Run:

```bash
corepack pnpm --filter @dontskb/api test -- document.controller.e2e.test.ts
```

Expected: FAIL because the Nest module and routes do not exist.

- [ ] **Step 3: Implement controllers, RFC 9457 errors and OpenAPI generation**

Use DTO classes decorated for Nest Swagger and validate incoming bodies through Zod before calling the application service. Return document snapshots as ISO date strings. Map missing documents to 404 and stale revisions to:

```json
{
  "type": "https://dontskb.local/problems/document-revision-conflict",
  "title": "Document revision conflict",
  "status": 409,
  "code": "DOCUMENT_REVISION_CONFLICT",
  "detail": "The document changed after revision 1."
}
```

The OpenAPI script bootstraps `AppModule` without listening, writes deterministic JSON, and `openapi-typescript` generates `schema.d.ts`. Wrap `openapi-fetch` so Web imports one configured client rather than endpoint-specific fetch code.

- [ ] **Step 4: Verify GREEN and contract generation**

Run:

```bash
corepack pnpm --filter @dontskb/api test -- document.controller.e2e.test.ts
corepack pnpm --filter @dontskb/api openapi:generate
git add packages/api-client/openapi.json packages/api-client/src/schema.d.ts
corepack pnpm --filter @dontskb/api openapi:generate
corepack pnpm --filter @dontskb/api-client check
git diff --exit-code packages/api-client/openapi.json packages/api-client/src/schema.d.ts
```

Expected: HTTP tests pass and rerunning generation creates no diff.

- [ ] **Step 5: Commit**

```bash
git add apps/api packages/api-client
git commit -m "feat(api): expose versioned document contract"
```

---

### Task 5: Quiet Three-Pane Web Workspace

**Files:**
- Create: `apps/web/package.json`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/vite.config.ts`
- Create: `apps/web/index.html`
- Create: `apps/web/src/main.tsx`
- Create: `apps/web/src/app/app.tsx`
- Create: `apps/web/src/app/providers.tsx`
- Create: `apps/web/src/features/workspace/workspace-shell.tsx`
- Create: `apps/web/src/features/workspace/workspace-shell.test.tsx`
- Create: `apps/web/src/features/workspace/page-tree.tsx`
- Create: `apps/web/src/features/workspace/context-panel.tsx`
- Create: `apps/web/src/styles/tokens.css`
- Create: `apps/web/src/styles/workspace.css`
- Create: `apps/web/src/test/setup.ts`

**Interfaces:**
- Consumes: `@dontskb/api-client` through a Query provider.
- Produces: `WorkspaceShell` with collapsible `PageTree`, central editor slot, and collapsible `ContextPanel`.
- Produces: URL route `/documents/$documentId` and a stable central content width of `720px`–`820px` on desktop.

Pin React/ReactDOM `19.2.8`, Vite `8.2.2`, `@vitejs/plugin-react` `6.1.1`, TanStack Router `1.170.32`, TanStack Query `5.102.8`, Testing Library React `16.3.3`, Testing Library user-event `14.6.7`, and jsdom `30.0.1` in `apps/web/package.json`.

- [ ] **Step 1: Write the failing workspace interaction test**

```tsx
it('keeps writing space central while both context panels can collapse', async () => {
  render(<WorkspaceShell editor={<div aria-label="Document editor" />} />);
  expect(screen.getByRole('navigation', { name: 'Pages' })).toBeVisible();
  expect(screen.getByLabelText('Document editor')).toBeVisible();
  expect(screen.getByRole('complementary', { name: 'Page context' })).toBeVisible();

  await userEvent.click(screen.getByRole('button', { name: 'Collapse pages' }));
  await userEvent.click(screen.getByRole('button', { name: 'Collapse page context' }));

  expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
  expect(screen.queryByRole('complementary', { name: 'Page context' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Document editor')).toBeVisible();
});
```

- [ ] **Step 2: Verify RED**

Run:

```bash
corepack pnpm --filter @dontskb/web test -- workspace-shell.test.tsx
```

Expected: FAIL because the Web app and shell do not exist.

- [ ] **Step 3: Implement the workspace shell and visual foundation**

Use CSS variables for warm neutral surfaces, text, borders, accent, spacing and motion. Desktop layout uses `grid-template-columns` with 248px left, fluid center, and 288px right. At widths below 980px, right context becomes an overlay; below 720px, page tree also becomes an overlay. Store only collapse preferences in local storage.

The visible workspace must include:

- search/new-page controls and a compact nested page list on the left;
- a quiet top row with breadcrumbs and save state;
- generous centered writing canvas without a card border;
- outline/backlinks/properties tabs on the right;
- icon buttons with accessible labels and predictable hover/focus states.

Do not use dashboard stat cards, a permanent formatting ribbon, gradients, or decorative analytics.

- [ ] **Step 4: Verify GREEN and production build**

Run:

```bash
corepack pnpm --filter @dontskb/web test -- workspace-shell.test.tsx
corepack pnpm --filter @dontskb/web build
```

Expected: interaction test passes and Vite produces a build.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): create quiet knowledge workspace"
```

---

### Task 6: Polished Tiptap Block Editor

**Files:**
- Create: `packages/editor/src/tiptap/create-editor-extensions.ts`
- Create: `packages/editor/src/tiptap/block-id.ts`
- Create: `packages/editor/src/tiptap/block-id.test.ts`
- Create: `apps/web/src/features/editor/document-editor.tsx`
- Create: `apps/web/src/features/editor/document-editor.test.tsx`
- Create: `apps/web/src/features/editor/slash-menu.tsx`
- Create: `apps/web/src/features/editor/slash-items.ts`
- Create: `apps/web/src/features/editor/slash-items.test.ts`
- Create: `apps/web/src/features/editor/selection-toolbar.tsx`
- Create: `apps/web/src/features/editor/block-controls.tsx`
- Create: `apps/web/src/features/editor/editor.css`

**Interfaces:**
- Consumes: `EditorDocument` and emits `onChange(document: EditorDocument)`.
- Produces: `DocumentEditor({ content, onChange, editable, onCompositionChange })`.
- Produces: `filterSlashItems(query)` and stable block IDs through Tiptap `UniqueID` configured with `attributeName: 'blockId'`.

- [ ] **Step 1: Write failing behavior tests**

First, test pure command filtering:

```ts
expect(filterSlashItems('代办').map((item) => item.id)).toContain('task-list');
expect(filterSlashItems('code').map((item) => item.id)).toEqual(['code-block']);
```

Then mount the real editor in jsdom and assert:

```tsx
it('opens slash commands and applies the highlighted block type from the keyboard', async () => {
  render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={vi.fn()} />);
  const editor = screen.getByRole('textbox');
  await userEvent.click(editor);
  await userEvent.keyboard('/head{ArrowDown}{Enter}');
  expect(screen.queryByRole('listbox', { name: 'Insert block' })).not.toBeInTheDocument();
  expect(editor.querySelector('h2, h3')).not.toBeNull();
});

it('keeps a block id when converting a paragraph to a heading', async () => {
  const onChange = vi.fn();
  render(<DocumentEditor content={createEmptyDocument('block-1')} onChange={onChange} />);
  await convertFirstBlockToHeading();
  expect(lastDocument(onChange).content?.[0]?.attrs?.blockId).toBe('block-1');
});
```

- [ ] **Step 2: Verify RED**

Run:

```bash
corepack pnpm --filter @dontskb/editor test -- block-id.test.ts
corepack pnpm --filter @dontskb/web test -- slash-items.test.ts document-editor.test.tsx
```

Expected: FAIL because editor extensions and components are absent.

- [ ] **Step 3: Implement the first polished editor slice**

Configure `@tiptap/core`, `@tiptap/pm`, StarterKit, Placeholder, Link, TaskList, TaskItem, CharacterCount, UniqueID and DragHandleReact at the exact shared version `3.31.3`. Configure `StarterKit.configure({ link: false })` before adding the dedicated Link extension. Do not enable collaboration/cloud extensions. Image nodes and upload handling remain in the Assets phase so this slice does not present a non-functional image command.

Implement these behaviors as one coherent editing surface:

- placeholder text only on the empty active block;
- Bubble Menu for bold, italic, strike, code and link;
- Slash menu with paragraph, heading 1–3, bullet list, ordered list, task list, quote, code block and divider;
- keyboard navigation and Escape for Slash menu;
- left-side add button and drag handle shown for the hovered block, including nested list items via the extension's nested mode;
- block menu for convert, duplicate and delete;
- Markdown input rules supplied by the selected Tiptap extensions;
- typographic CSS for paragraphs, headings, lists, quotes, code and selections;
- composition tracking so command interception does nothing while `event.isComposing` is true.

Block ID preservation is explicit: new blocks get UUIDs, imported missing IDs are repaired once, and node-type conversion carries the existing `blockId` attribute.

- [ ] **Step 4: Verify GREEN and editor build**

Run:

```bash
corepack pnpm --filter @dontskb/editor test
corepack pnpm --filter @dontskb/web test -- slash-items.test.ts document-editor.test.tsx
corepack pnpm --filter @dontskb/web build
```

Expected: editor unit/component tests pass with no React act warnings and Web builds.

- [ ] **Step 5: Commit**

```bash
git add packages/editor apps/web
git commit -m "feat(editor): add polished block editing interactions"
```

---

### Task 7: Autosave, IndexedDB Recovery and Conflict UI

**Files:**
- Create: `apps/web/src/features/documents/save-controller.ts`
- Create: `apps/web/src/features/documents/save-controller.test.ts`
- Create: `apps/web/src/features/documents/draft-store.ts`
- Create: `apps/web/src/features/documents/draft-store.test.ts`
- Create: `apps/web/src/features/documents/use-document.ts`
- Create: `apps/web/src/features/documents/document-page.tsx`
- Create: `apps/web/src/features/documents/conflict-dialog.tsx`
- Modify: `apps/web/src/app/app.tsx`
- Modify: `apps/web/src/features/workspace/workspace-shell.tsx`

**Interfaces:**
- Consumes: `createApiClient`, `DocumentEditor`, `EditorDocument`.
- Produces: save states `'saved' | 'dirty' | 'saving' | 'offline' | 'conflict'`.
- Produces: `DraftStore.get/put/delete(documentId, revision)` backed by Dexie.
- Produces: `SaveController.edit`, `SaveController.flush`, `SaveController.resolveConflict` with an 800ms idle delay.

- [ ] **Step 1: Write failing save-state and draft tests**

Use fake timers and `fake-indexeddb`:

```ts
it('coalesces edits and saves the newest content after 800ms idle', async () => {
  const api = new RecordingDocumentApi({ revision: 3 });
  const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts, delayMs: 800 });
  controller.edit(documentA);
  controller.edit(documentB);
  await vi.advanceTimersByTimeAsync(799);
  expect(api.updates).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1);
  expect(api.updates).toEqual([{ documentId: 'doc-1', baseRevision: 3, content: documentB }]);
  expect(controller.state()).toMatchObject({ status: 'saved', revision: 4 });
});

it('keeps the draft and enters conflict without overwriting', async () => {
  const api = new ConflictDocumentApi();
  const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts, delayMs: 800 });
  controller.edit(documentA);
  await controller.flush();
  expect(controller.state().status).toBe('conflict');
  expect(await drafts.get('doc-1')).toMatchObject({ content: documentA, baseRevision: 3 });
});
```

Test that successful save deletes only the acknowledged draft and that a network error leaves the draft with state `offline`.

- [ ] **Step 2: Verify RED**

Run:

```bash
corepack pnpm --filter @dontskb/web test -- save-controller.test.ts draft-store.test.ts
```

Expected: FAIL because save controller and draft store do not exist.

- [ ] **Step 3: Implement document orchestration**

Implement a small explicit controller rather than a generic state-machine library. Each edit synchronously stores the latest draft, marks `dirty`, and resets one 800ms timer. `flush` serializes saves: if more edits arrive during a request, schedule the newest content after the response using the returned revision.

`DocumentPage` loads server content with TanStack Query, checks IndexedDB for a newer local draft, and offers “恢复草稿” or “使用服务器版本”. Conflict UI offers:

- “保留为副本”：create a new document from the local draft;
- “使用服务器版本”：delete the local draft and reload;
- “稍后处理”：close the dialog while keeping conflict state and draft.

Do not attempt structural auto-merge in this phase.

- [ ] **Step 4: Verify GREEN**

Run:

```bash
corepack pnpm --filter @dontskb/web test -- save-controller.test.ts draft-store.test.ts
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web build
```

Expected: focused tests, full Web suite and build pass.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): protect document edits with autosave and drafts"
```

---

### Task 8: Single-User Authentication Boundary

**Files:**
- Create: `apps/api/src/modules/identity/identity.module.ts`
- Create: `apps/api/src/modules/identity/infrastructure/auth.ts`
- Create: `apps/api/src/modules/identity/interfaces/http/auth.middleware.ts`
- Create: `apps/api/src/modules/identity/interfaces/http/actor-context.decorator.ts`
- Create: `apps/api/src/modules/identity/interfaces/http/auth.e2e.test.ts`
- Create: `apps/api/scripts/bootstrap-user.ts`
- Create: `apps/api/src/db/migrations/0001_create_auth_tables.sql`
- Create: `apps/web/src/features/auth/login-page.tsx`
- Create: `apps/web/src/features/auth/auth-client.ts`
- Modify: `apps/api/src/app.module.ts`
- Modify: `apps/api/src/main.ts`
- Modify: `apps/api/package.json`
- Modify: `apps/web/src/app/app.tsx`
- Modify: `.env.example`

**Interfaces:**
- Consumes: Better Auth with its Drizzle PostgreSQL adapter and the existing Nest Express server.
- Produces: `/api/auth/*`, a Web cookie session, and request-scoped `ActorContext` for `/api/v1/*`.
- Preserves: no public sign-up UI; first-user bootstrap is a local command, not a public route.

- [ ] **Step 1: Write failing authentication boundary tests**

```ts
it('rejects document access without a session', async () => {
  await request(app.getHttpServer()).get('/api/v1/documents/doc-1').expect(401);
});

it('maps an authenticated session to ActorContext', async () => {
  const cookie = await signInAsBootstrapUser(app);
  const created = await request(app.getHttpServer())
    .post('/api/v1/documents')
    .set('Cookie', cookie)
    .send({ title: 'Private page' })
    .expect(201);
  expect(created.body.workspaceId).toBe(BOOTSTRAP_WORKSPACE_ID);
});
```

- [ ] **Step 2: Verify RED**

Run:

```bash
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api test -- auth.e2e.test.ts
```

Expected: FAIL because unauthenticated API calls are still accepted.

- [ ] **Step 3: Implement the smallest production-safe single-user flow**

Mount Better Auth's standard handler under the Express 5 route `/api/auth/*splat`, before `express.json()` consumes the body stream. Configure httpOnly cookies, same-site `lax`, secure cookies in production, trusted origin from `APP_ORIGIN`, and Drizzle persistence. Disable public sign-up after the bootstrap user exists. Generate Better Auth tables once and keep all SQL migrations under Drizzle's single migration ledger.

Add `pnpm --filter @dontskb/api user:bootstrap --email <email>` as an interactive command that asks for a password without echo and creates one user plus one workspace. For automated local E2E only, accept `--password-env E2E_PASSWORD`; never accept the password as a command-line value. Do not add roles, invitations, OAuth providers, PATs, or a generalized authorization policy engine in this phase.

Replace Task 4's fixed actor adapter in the production module with session-derived `ActorContext`; retain the fixed adapter only inside controller tests. Add a quiet email/password login page and session redirect in Web.

- [ ] **Step 4: Verify GREEN**

Run:

```bash
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api test -- auth.e2e.test.ts document.controller.e2e.test.ts
corepack pnpm test
```

Expected: unauthenticated requests return 401, authenticated document operations pass, and all existing suites remain green.

- [ ] **Step 5: Commit**

```bash
git add apps/api apps/web .env.example
git commit -m "feat(identity): protect the workspace with single-user auth"
```

---

### Task 9: Production-Shaped Runtime and Browser Acceptance

**Files:**
- Create: `apps/api/Dockerfile`
- Create: `apps/web/Dockerfile`
- Create: `ops/Caddyfile`
- Create: `apps/web/playwright.config.ts`
- Create: `apps/web/e2e/editor-flow.spec.ts`
- Create: `scripts/smoke.sh`
- Modify: `compose.yaml`
- Modify: `package.json`
- Create: `README.md`

**Interfaces:**
- Consumes: built Web, API, PostgreSQL, authentication bootstrap and document endpoints.
- Produces: `docker compose up --build` at `http://localhost:8080` with same-origin `/api` routing.
- Produces: one browser acceptance flow covering login, document creation, Slash insertion, editing, save indication, reload persistence and sidebar collapse.

- [ ] **Step 1: Write the failing browser acceptance test**

```ts
test('writes and restores a document through the real stack', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(process.env.E2E_EMAIL!);
  await page.getByLabel('Password').fill(process.env.E2E_PASSWORD!);
  await page.getByRole('button', { name: '登录' }).click();

  await page.getByRole('button', { name: '新建页面' }).click();
  await page.getByRole('textbox', { name: '页面标题' }).fill('DontsKb 第一篇笔记');
  await page.getByRole('textbox', { name: '文档编辑器' }).press('Enter');
  await page.getByRole('textbox', { name: '文档编辑器' }).pressSequentially('/code');
  await page.getByRole('option', { name: '代码块' }).click();
  await page.getByRole('textbox', { name: '文档编辑器' }).pressSequentially('const ready = true;');
  await expect(page.getByText('已保存')).toBeVisible();

  await page.reload();
  await expect(page.getByText('DontsKb 第一篇笔记')).toBeVisible();
  await expect(page.getByText('const ready = true;')).toBeVisible();
});
```

- [ ] **Step 2: Verify RED**

Run:

```bash
corepack pnpm --filter @dontskb/web exec playwright test e2e/editor-flow.spec.ts
```

Expected: FAIL because the production-shaped services and E2E bootstrap are not wired.

- [ ] **Step 3: Implement images, Caddy routing, health checks and smoke path**

Extend Compose with `api`, `web` and `caddy`; only Caddy exposes port 8080. API health endpoints are `/health/live` and `/health/ready`; readiness checks PostgreSQL connectivity. Run migrations before API start using a one-shot `migrate` service.

`scripts/smoke.sh` must:

```bash
#!/usr/bin/env bash
set -euo pipefail
curl --fail --silent http://localhost:8080/health/live >/dev/null
curl --fail --silent http://localhost:8080/health/ready >/dev/null
curl --fail --silent http://localhost:8080/ >/dev/null
```

README documents exact local commands: install, start PostgreSQL, migrate, bootstrap user, run dev, run tests, run the full Compose stack. Do not add backup automation, search, attachments, telemetry stack or deployment-provider configuration in this phase.

- [ ] **Step 4: Verify the full slice**

Run:

```bash
corepack pnpm check
corepack pnpm test
corepack pnpm build
docker compose up -d --build
bash scripts/smoke.sh
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb E2E_PASSWORD=dontskb-local-test corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local --password-env E2E_PASSWORD
E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test corepack pnpm --filter @dontskb/web exec playwright test e2e/editor-flow.spec.ts
```

Expected: type checks, all unit/integration tests, builds, runtime smoke and browser flow pass.

Additionally inspect the running page in Chrome at desktop and narrow widths. Confirm Chinese IME composition, Slash keyboard navigation, block controls, selection toolbar, side panel collapse and visible save state behave without focus jumps or sticky overlays.

- [ ] **Step 5: Commit**

```bash
git add apps compose.yaml ops scripts package.json README.md
git commit -m "feat: ship runnable editor vertical slice"
```
