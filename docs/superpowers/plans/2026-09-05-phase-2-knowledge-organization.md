# DontsKb Phase 2 Knowledge Organization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Phase 1 single-document editor into a complete personal knowledge loop with a navigable page tree, drag-to-move, tags, internal links, backlinks, and PostgreSQL-backed search with block-level navigation.

**Architecture:** Keep Knowledge as a pragmatic DDD module: pure document/tree rules in Domain, orchestration and output ports in Application, Drizzle/PostgreSQL in Infrastructure, and HTTP DTO mapping in Interfaces. Derived links and search data are rebuilt from canonical Tiptap JSON inside the same PostgreSQL transaction as a document save. Web consumes only the generated OpenAPI client; TanStack Query owns server state, TanStack Router owns document/search/block URL state, and Tiptap owns editor selection/content.

**Tech Stack:** TypeScript 5.9, Node 22, NestJS 12, Drizzle ORM 0.45, PostgreSQL with `pg_trgm` and FTS, React 19, TanStack Router/Query, Tiptap 3.31.3, dnd-kit (`@dnd-kit/core` 6.3.1 and `@dnd-kit/sortable` 10.0.0), fractional-indexing 4.0.0, Vitest 5, Testing Library, Playwright 1.62.1.

**Spec:** `docs/superpowers/specs/2026-09-05-dontskb-product-architecture-design.md`

## Global Constraints

- Canonical content remains versioned Tiptap/ProseMirror JSON in PostgreSQL; Markdown remains an exchange format only.
- Web, future CLI, mobile, and Agent clients use the public HTTP/OpenAPI boundary and never import Nest application services or connect to PostgreSQL.
- Domain code must not import NestJS, Drizzle, HTTP, environment variables, or concrete storage implementations.
- Every document write remains workspace-scoped and compare-and-set protected by `baseRevision`; conflict responses remain RFC 9457 `application/problem+json`.
- A document save atomically updates canonical JSON, revision, internal-link projection, and search projection in one PostgreSQL transaction.
- Broken links remain recognizable after a target is trashed; cross-workspace link targets are never exposed.
- Page ordering uses case-sensitive fractional keys and native `<`/`>` comparison, never `localeCompare`.
- Internal document links address `targetDocumentId` and may include `targetBlockId`; block navigation uses stable `blockId`, never an array index.
- Search ranking is title exact > title prefix > title fuzzy > tag > body > recently updated; results return a plain-text snippet and optional source block ID.
- Phase 2 does not implement assets, history/version restore, PAT/CLI, mobile, Agent execution, or a separate search cluster.
- Preserve Phase 1 autosave, IndexedDB recovery, conflict behavior, IME pause/resume, responsive non-overlap, and production Node artifact contracts.
- New runtime dependencies are exact versions; no caret or range specifiers.

---

### Task 1: Page-tree domain rules and application use cases

**Files:**
- Modify: `apps/api/package.json`
- Modify: `pnpm-lock.yaml`
- Modify: `apps/api/src/modules/knowledge/domain/document.ts`
- Modify: `apps/api/src/modules/knowledge/domain/document.test.ts`
- Create: `apps/api/src/modules/knowledge/domain/document-tree.ts`
- Create: `apps/api/src/modules/knowledge/domain/document-tree.test.ts`
- Modify: `apps/api/src/modules/knowledge/domain/document-repository.ts`
- Modify: `apps/api/src/modules/knowledge/application/document-service.ts`
- Modify: `apps/api/src/modules/knowledge/application/document-service.test.ts`
- Modify: `apps/api/src/modules/knowledge/application/knowledge-errors.ts`

**Interfaces:**
- Consumes: Phase 1 `Document`, `DocumentSnapshot`, `DocumentRepository.findById`, `ActorContext`, and revision conflict behavior.
- Produces: `DocumentTreeItem`, `DocumentRepository.listActive`, `Document.move`, `DocumentService.listTree`, `DocumentService.move`, and create-at-parent behavior used by Tasks 2 and 3.

- [ ] **Step 1: Add exact fractional ordering dependency**

Run:

```bash
corepack pnpm --filter @dontskb/api add fractional-indexing@4.0.0 --save-exact
```

Expected: `apps/api/package.json` contains `"fractional-indexing": "4.0.0"`, and the lockfile changes without unrelated upgrades.

- [ ] **Step 2: Write failing aggregate and pure tree-rule tests**

Add tests proving that move increments one revision, preserves content/block IDs, and rejects self/descendant parenting:

```ts
const moved = Document.hydrate(parent.snapshot());
moved.move({ parentId: childId, sortOrder: 'a1V', baseRevision: 1, now });
expect(moved.snapshot()).toMatchObject({ parentId: childId, sortOrder: 'a1V', revision: 2 });

expect(() => assertValidTreeMove({
  documentId: parentId,
  targetParentId: childId,
  documents: [parent.snapshot(), child.snapshot()],
})).toThrow(DocumentTreeCycleError);
```

Also prove that a root move (`targetParentId: null`) is valid and that an unrelated subtree does not cause a false positive.

- [ ] **Step 3: Run the focused domain tests and capture RED**

Run:

```bash
corepack pnpm --filter @dontskb/api exec vitest run src/modules/knowledge/domain/document.test.ts src/modules/knowledge/domain/document-tree.test.ts
```

Expected: FAIL because `Document.move`, `assertValidTreeMove`, and `DocumentTreeCycleError` do not exist.

- [ ] **Step 4: Implement the minimal pure domain behavior**

Add these exact public shapes:

```ts
export type DocumentTreeItem = Pick<DocumentSnapshot,
  'id' | 'workspaceId' | 'title' | 'parentId' | 'sortOrder' | 'revision' | 'status' | 'updatedAt'
>;

export function assertValidTreeMove(input: {
  documentId: DocumentId;
  targetParentId: DocumentId | null;
  documents: readonly DocumentTreeItem[];
}): void;

move(input: {
  parentId: DocumentId | null;
  sortOrder: string;
  baseRevision: number;
  now: Date;
}): void;
```

`assertValidTreeMove` follows parent pointers from `targetParentId`; it throws `DocumentTreeCycleError` when it reaches `documentId`, encounters an already visited ID, or is asked to parent a document to itself. It does not know repositories or HTTP.

- [ ] **Step 5: Write failing application tests for list, parented create, and move**

Extend the in-memory repository with:

```ts
async listActive(workspaceId: WorkspaceId): Promise<readonly Document[]> {
  return [...this.documents.values()].filter((document) => {
    const snapshot = document.snapshot();
    return snapshot.workspaceId === workspaceId && snapshot.status === 'active';
  });
}
```

Test these contracts:

```ts
await service.create(actor, { id: childId, title: 'Child', content, parentId, now });
expect((await service.get(actor, childId)).parentId).toBe(parentId);

const tree = await service.listTree(actor);
expect(tree.map(({ id }) => id)).toEqual([parentId, childId]);

const result = await service.move(actor, childId, {
  baseRevision: 1,
  targetParentId: null,
  beforeDocumentId: parentId,
  now,
});
expect(result.parentId).toBeNull();
expect(result.sortOrder < tree[0]!.sortOrder).toBe(true);
```

Also test unknown target parent, `beforeDocumentId` outside the target sibling set, cross-workspace IDs, a descendant cycle, and stale `baseRevision`.

- [ ] **Step 6: Run application tests and capture RED**

Run:

```bash
corepack pnpm --filter @dontskb/api exec vitest run src/modules/knowledge/application/document-service.test.ts
```

Expected: FAIL because the repository and service methods are missing.

- [ ] **Step 7: Implement list/create/move orchestration**

Extend the repository port and service with these signatures:

```ts
export interface DocumentRepository {
  findById(workspaceId: WorkspaceId, id: DocumentId): Promise<Document | null>;
  listActive(workspaceId: WorkspaceId): Promise<readonly Document[]>;
  save(document: Document, expectedRevision: number | null): Promise<void>;
}

export type MoveDocumentInput = {
  baseRevision: number;
  targetParentId: DocumentId | null;
  beforeDocumentId: DocumentId | null;
  now: Date;
};
```

`create` verifies an optional parent, appends after the last case-sensitively sorted sibling with `generateKeyBetween(last?.sortOrder ?? null, null)`, and saves revision 1. `move` loads the workspace tree once, calls `assertValidTreeMove`, removes the moving item before locating neighbors, computes `generateKeyBetween(previousKey, nextKey)`, mutates a hydrated aggregate, and performs the existing compare-and-set save.

- [ ] **Step 8: Verify Task 1 and commit**

Run:

```bash
corepack pnpm --filter @dontskb/api exec vitest run src/modules/knowledge/domain src/modules/knowledge/application
corepack pnpm --filter @dontskb/api check
git add apps/api/package.json pnpm-lock.yaml apps/api/src/modules/knowledge/domain apps/api/src/modules/knowledge/application
git commit -m "feat: add page tree domain operations"
```

Expected: all focused tests and typecheck PASS; commit contains no Nest/Drizzle import under `domain/`.

---

### Task 2: Persist and expose the page tree through OpenAPI

**Files:**
- Create: `apps/api/src/db/migrations/0002_document_tree.sql`
- Modify: `apps/api/src/db/migrations/meta/_journal.json`
- Modify: `apps/api/src/db/schema.ts`
- Modify: `apps/api/src/modules/knowledge/infrastructure/drizzle-document-repository.ts`
- Modify: `apps/api/src/modules/knowledge/infrastructure/drizzle-document-repository.integration.test.ts`
- Modify: `apps/api/src/modules/knowledge/interfaces/http/document.dto.ts`
- Modify: `apps/api/src/modules/knowledge/interfaces/http/document.controller.ts`
- Modify: `apps/api/src/modules/knowledge/interfaces/http/document.controller.e2e.test.ts`
- Modify: `packages/api-client/openapi.json`
- Modify: `packages/api-client/src/schema.d.ts`
- Modify: `packages/api-client/src/api-client.exports.test.ts`

**Interfaces:**
- Consumes: Task 1 `DocumentService.listTree`, `DocumentService.move`, `DocumentTreeItem`, and optional `CreateDocumentInput.parentId`.
- Produces: `GET /api/v1/documents/tree`, parent-aware `POST /api/v1/documents`, and `POST /api/v1/documents/:id/move` contracts used by Web.

- [ ] **Step 1: Write failing HTTP contracts before implementation**

Add controller tests for:

```ts
await request(server).post('/api/v1/documents').send({ title: 'Parent' }).expect(201);
await request(server).post('/api/v1/documents').send({ title: 'Child', parentId }).expect(201);

await request(server).get('/api/v1/documents/tree').expect(200).expect(({ body }) => {
  expect(body.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: parentId, parentId: null }),
    expect.objectContaining({ id: childId, parentId }),
  ]));
});

await request(server).post(`/api/v1/documents/${childId}/move`).send({
  baseRevision: 1,
  targetParentId: null,
  beforeDocumentId: parentId,
}).expect(200);
```

Verify invalid UUIDs return 400 problem details, cycles return `DOCUMENT_TREE_CYCLE`, missing parent/before IDs return 404/400 without leaking another workspace, and stale move returns 409.

- [ ] **Step 2: Run controller tests and capture RED**

Run:

```bash
corepack pnpm --filter @dontskb/api exec vitest run src/modules/knowledge/interfaces/http/document.controller.e2e.test.ts
```

Expected: FAIL with 404 for the two new routes and rejected `parentId` on create.

- [ ] **Step 3: Add the migration and Drizzle schema**

Create an additive migration that enforces workspace-safe parents:

```sql
ALTER TABLE "documents"
  ADD CONSTRAINT "documents_workspace_id_id_unique" UNIQUE ("workspace_id", "id");
ALTER TABLE "documents"
  ADD CONSTRAINT "documents_parent_workspace_fk"
  FOREIGN KEY ("workspace_id", "parent_id")
  REFERENCES "documents" ("workspace_id", "id")
  ON DELETE RESTRICT;
CREATE INDEX "documents_workspace_parent_sort_idx"
  ON "documents" ("workspace_id", "parent_id", "sort_order")
  WHERE "status" = 'active';
```

Mirror the composite unique key, self-reference, and partial index in `schema.ts`; append journal entry index 2 without rewriting indices 0–1.

- [ ] **Step 4: Implement repository listing and prove it against PostgreSQL**

Implement `listActive` with workspace/status predicates and explicit binary ordering:

```ts
return rows
  .map(toDocument)
  .sort((left, right) => left.snapshot().sortOrder < right.snapshot().sortOrder ? -1 : 1);
```

Add an integration case that inserts two workspaces, asserts only the actor workspace is listed, asserts nested order survives reload, and proves the database rejects a cross-workspace parent.

Run when `DATABASE_URL` is available:

```bash
corepack pnpm --filter @dontskb/api test:integration
```

Expected: PASS on a migrated PostgreSQL database. If PostgreSQL is unavailable, record the exact skipped command in the task report; do not replace it with a mocked “integration” claim.

- [ ] **Step 5: Add DTOs and controller routes**

Use strict Zod schemas with UUIDs:

```ts
export const createDocumentInputSchema = z.object({
  title: titleSchema,
  content: canonicalEditorDocumentSchema.optional(),
  parentId: z.uuid().nullable().optional(),
}).strict();

export const moveDocumentInputSchema = z.object({
  baseRevision: z.number().int().positive(),
  targetParentId: z.uuid().nullable(),
  beforeDocumentId: z.uuid().nullable(),
}).strict();
```

Declare `DocumentTreeResponseDto { items: DocumentTreeItemDto[] }`, place `@Get('tree')` above `@Get(':id')`, and map all dates to ISO strings.

- [ ] **Step 6: Generate and verify the client contract**

Run:

```bash
corepack pnpm --filter @dontskb/api openapi:generate
corepack pnpm --filter @dontskb/api-client test
corepack pnpm --filter @dontskb/api test
```

Expected: generated paths include `/api/v1/documents/tree` and `/api/v1/documents/{id}/move`; API and client tests PASS.

- [ ] **Step 7: Commit Task 2**

```bash
git add apps/api/src/db apps/api/src/modules/knowledge packages/api-client
git commit -m "feat: expose persistent document tree"
```

---

### Task 3: Replace the static sidebar with a navigable, draggable page tree

**Files:**
- Modify: `apps/web/package.json`
- Modify: `pnpm-lock.yaml`
- Create: `apps/web/src/features/workspace/document-tree.ts`
- Create: `apps/web/src/features/workspace/document-tree.test.ts`
- Create: `apps/web/src/features/workspace/use-document-tree.ts`
- Create: `apps/web/src/features/workspace/sortable-page-tree.tsx`
- Create: `apps/web/src/features/workspace/sortable-page-tree.test.tsx`
- Modify: `apps/web/src/features/workspace/page-tree.tsx`
- Modify: `apps/web/src/features/workspace/workspace-shell.tsx`
- Modify: `apps/web/src/features/workspace/workspace-shell.test.tsx`
- Modify: `apps/web/src/features/documents/use-document.ts`
- Modify: `apps/web/src/features/documents/document-page.tsx`
- Modify: `apps/web/src/features/documents/document-page.test.tsx`
- Modify: `apps/web/src/app/app.tsx`
- Modify: `apps/web/src/app/app.test.tsx`
- Modify: `apps/web/src/styles/workspace.css`

**Interfaces:**
- Consumes: Task 2 generated tree/create/move endpoints.
- Produces: real page discovery after reload, active-page navigation, parent-aware creation, accessible keyboard/pointer sorting, and flush-before-route-change used by later link/search navigation.

- [ ] **Step 1: Install exact accessible drag dependencies**

Run:

```bash
corepack pnpm --filter @dontskb/web add @dnd-kit/core@6.3.1 @dnd-kit/sortable@10.0.0 @dnd-kit/utilities@3.2.2 --save-exact
```

Expected: all three exact versions appear in `apps/web/package.json`.

- [ ] **Step 2: Write failing pure tree projection tests**

Define and test:

```ts
export interface DocumentTreeNode {
  id: string;
  title: string;
  parentId: string | null;
  sortOrder: string;
  revision: number;
  depth: number;
}

export function flattenDocumentTree(items: readonly DocumentTreeItem[], collapsed: ReadonlySet<string>): DocumentTreeNode[];
export function projectDocumentDrop(input: {
  items: readonly DocumentTreeNode[];
  activeId: string;
  overId: string;
  horizontalOffset: number;
  indentationWidth: number;
}): { targetParentId: string | null; beforeDocumentId: string | null } | null;
```

Fixtures must cover roots, nested children, collapsed parents, a drag before a sibling, indentation under a previous sibling, outdent to root, and an attempted drop into the dragged node’s descendant.

- [ ] **Step 3: Capture RED and implement the pure functions**

Run:

```bash
corepack pnpm --filter @dontskb/web exec vitest run src/features/workspace/document-tree.test.ts
```

Expected: FAIL because the module is absent. Implement deterministic binary `sortOrder` comparison, depth-first flattening, and a drop projection that returns `null` for forbidden descendants before wiring UI.

- [ ] **Step 4: Write failing query/API adapter tests**

Extend `DocumentApi` with:

```ts
listDocumentTree(): Promise<readonly DocumentTreeItem[]>;
moveDocument(input: {
  documentId: string;
  baseRevision: number;
  targetParentId: string | null;
  beforeDocumentId: string | null;
}): Promise<DocumentTreeItem>;
```

Test that successful create/move invalidates `['document-tree']`, conflict refetches the tree and exposes a visible “页面位置已变化，请重试” message, and an API response from another workspace never reaches props.

- [ ] **Step 5: Implement the real PageTree and sortable behavior**

Use `DndContext`, `PointerSensor` with an 8px activation distance, `KeyboardSensor`, `SortableContext`, and `verticalListSortingStrategy`. Each row must render:

```tsx
<button
  type="button"
  className="page-link"
  aria-current={item.id === currentDocumentId ? 'page' : undefined}
  style={{ paddingInlineStart: `calc(var(--space-2) + ${item.depth} * 18px)` }}
  onClick={() => onOpenDocument(item.id)}
>
  <FileText aria-hidden="true" size={16} />
  <span>{item.title || 'Untitled'}</span>
</button>
```

The drag handle has an explicit accessible name `移动页面：${title}`. Optimistically reorder the tree, call the move endpoint, then invalidate; on failure roll back the query snapshot.

- [ ] **Step 6: Make navigation protect pending edits**

Inside `LoadedDocumentPage`, replace direct `onOpenDocument` calls with:

```ts
const openDocument = async (nextDocumentId: string, blockId?: string) => {
  try {
    await controller.flush();
  } finally {
    onOpenDocument?.(nextDocumentId, blockId);
  }
};
```

The draft remains the safety net if flush fails, so navigation continues in `finally`. Test that a pending edit calls `flush` before router navigation and that the local draft is retained after a failed flush.

- [ ] **Step 7: Verify component behavior and commit**

Run:

```bash
corepack pnpm --filter @dontskb/web exec vitest run src/features/workspace src/features/documents/document-page.test.tsx src/app/app.test.tsx
corepack pnpm --filter @dontskb/web check
git add apps/web/package.json pnpm-lock.yaml apps/web/src
git commit -m "feat: add navigable sortable page tree"
```

Expected: sidebar contains server documents, the active page is announced, keyboard sorting is testable, and static `Today/Inbox/Projects/Research` data is gone.

---

### Task 4: Add canonical internal-link nodes and projection extractors

**Files:**
- Create: `packages/editor/src/tiptap/internal-link.ts`
- Create: `packages/editor/src/tiptap/internal-link.test.ts`
- Create: `packages/editor/src/projections.ts`
- Create: `packages/editor/src/projections.test.ts`
- Modify: `packages/editor/src/tiptap/create-editor-extensions.ts`
- Modify: `packages/editor/src/content-schema.ts`
- Modify: `packages/editor/src/content-schema.test.ts`
- Modify: `packages/editor/src/index.ts`
- Modify: `apps/api/package.json`

**Interfaces:**
- Consumes: canonical `EditorDocument`, stable block IDs, and Tiptap extension factory.
- Produces: `internalLink` JSON nodes, `InternalDocumentLink`, `SearchBlock`, `extractInternalDocumentLinks`, and `extractSearchBlocks` for Tasks 5, 6, and 8.

- [ ] **Step 1: Write failing schema round-trip tests**

Use a canonical fixture:

```ts
const linked: EditorDocument = {
  type: 'doc',
  content: [{
    type: 'paragraph',
    attrs: { blockId: 'source-block' },
    content: [
      { type: 'text', text: 'See ' },
      { type: 'internalLink', attrs: {
        targetDocumentId: '00000000-0000-4000-8000-000000000002',
        targetBlockId: null,
        label: 'Architecture',
      } },
    ],
  }],
};
expect(parseEditorDocument(linked)).toEqual(linked);
```

Also reject missing/invalid UUID, blank label, unknown attributes, inline children on the atom node, and invalid `targetBlockId` type.

- [ ] **Step 2: Write failing extractor tests**

Prove that two links in the same block deduplicate by `(targetDocumentId, sourceBlockId, targetBlockId)`, links in nested list paragraphs retain the nearest text-block `blockId`, and search blocks preserve block identity:

```ts
expect(extractInternalDocumentLinks(linked)).toEqual([{
  targetDocumentId: targetId,
  targetBlockId: null,
  sourceBlockId: 'source-block',
}]);
expect(extractSearchBlocks(linked)).toEqual([{
  blockId: 'source-block',
  text: 'See Architecture',
}]);
```

- [ ] **Step 3: Capture RED**

Run:

```bash
corepack pnpm --filter @dontskb/editor exec vitest run src/content-schema.test.ts src/tiptap/internal-link.test.ts src/projections.test.ts
```

Expected: FAIL because `internalLink` is outside the exact schema and extractor exports are missing.

- [ ] **Step 4: Implement the atom node and extractors**

Create a Tiptap `Node.create` with:

```ts
name: 'internalLink',
inline: true,
group: 'inline',
atom: true,
selectable: true,
```

Attributes are `targetDocumentId`, nullable `targetBlockId`, and `label`; `renderHTML` emits an anchor with a same-origin document `href`, `data-internal-link`, `data-target-document-id`, optional `data-target-block-id`, and text label. Add an `insertInternalLink(attributes)` command that inserts the node plus a trailing space. Include `internalLink` in the canonical node set and rely on `editorSchema.nodeFromJSON(...).check()` for structural validity.

`extractSearchBlocks` emits only text-bearing addressable textblocks (`paragraph`, `heading`, `codeBlock`) to avoid duplicate list-container snippets. Internal-link labels contribute to plain text.

- [ ] **Step 5: Keep the API production artifact self-contained**

Because the API bundle aliases `@dontskb/editor`, update its esbuild alias from the single `content-schema.ts` file to `packages/editor/src/index.ts`, leaving Tiptap/editor source bundled and API production dependencies external.

Run:

```bash
corepack pnpm --filter @dontskb/editor test
corepack pnpm --filter @dontskb/api test:artifact
corepack pnpm --filter @dontskb/editor check
git add packages/editor apps/api/package.json
git commit -m "feat: define internal document links"
```

Expected: editor tests and the real `node dist/server.mjs` liveness contract PASS.

---

### Task 5: Atomically project links and expose backlinks

**Files:**
- Create: `apps/api/src/db/migrations/0003_document_links.sql`
- Modify: `apps/api/src/db/migrations/meta/_journal.json`
- Modify: `apps/api/src/db/schema.ts`
- Create: `apps/api/src/modules/knowledge/application/document-write-port.ts`
- Create: `apps/api/src/modules/knowledge/application/backlink-service.ts`
- Create: `apps/api/src/modules/knowledge/application/backlink-service.test.ts`
- Create: `apps/api/src/modules/knowledge/domain/document-link-repository.ts`
- Create: `apps/api/src/modules/knowledge/infrastructure/drizzle-document-write-adapter.ts`
- Create: `apps/api/src/modules/knowledge/infrastructure/drizzle-document-write-adapter.integration.test.ts`
- Create: `apps/api/src/modules/knowledge/infrastructure/drizzle-document-link-repository.ts`
- Modify: `apps/api/src/modules/knowledge/application/document-service.ts`
- Modify: `apps/api/src/modules/knowledge/application/document-service.test.ts`
- Modify: `apps/api/src/modules/knowledge/infrastructure/drizzle-document-repository.ts`
- Modify: `apps/api/src/modules/knowledge/interfaces/http/document.dto.ts`
- Modify: `apps/api/src/modules/knowledge/interfaces/http/document.controller.ts`
- Modify: `apps/api/src/modules/knowledge/interfaces/http/document.controller.e2e.test.ts`
- Modify: `apps/api/src/modules/knowledge/knowledge.module.ts`
- Modify: `apps/api/src/modules/knowledge/knowledge.tokens.ts`
- Modify: `packages/api-client/openapi.json`
- Modify: `packages/api-client/src/schema.d.ts`

**Interfaces:**
- Consumes: Task 4 `extractInternalDocumentLinks` and Task 1 document writes.
- Produces: transactional `DocumentWritePort.persist`, `BacklinkService.list`, and `GET /api/v1/documents/:id/backlinks`.

- [ ] **Step 1: Write failing application tests for derived links**

Define the write port:

```ts
export interface DocumentWritePort {
  persist(input: {
    document: Document;
    expectedRevision: number | null;
    links: readonly InternalDocumentLink[];
    searchBlocks: readonly SearchBlock[];
  }): Promise<void>;
}
```

Update the fake so tests assert `create`, `update`, and `move` each pass projections derived from the exact snapshot being saved. Add backlink-service tests that return only active source documents from the actor workspace and include `sourceDocumentId`, `sourceTitle`, `sourceBlockId`, and `targetBlockId`.

- [ ] **Step 2: Capture RED**

Run:

```bash
corepack pnpm --filter @dontskb/api exec vitest run src/modules/knowledge/application/document-service.test.ts src/modules/knowledge/application/backlink-service.test.ts
```

Expected: FAIL because the write port and backlink service do not exist.

- [ ] **Step 3: Add link storage without a target foreign key**

Migration shape:

```sql
CREATE TABLE "document_links" (
  "workspace_id" uuid NOT NULL,
  "source_document_id" uuid NOT NULL REFERENCES "documents"("id") ON DELETE CASCADE,
  "source_block_id" text NOT NULL,
  "target_document_id" uuid NOT NULL,
  "target_block_id" text,
  "created_at" timestamptz NOT NULL,
  CONSTRAINT "document_links_unique_source_target_block"
    UNIQUE NULLS NOT DISTINCT
    ("source_document_id", "source_block_id", "target_document_id", "target_block_id")
);
CREATE INDEX "document_links_workspace_target_idx"
  ON "document_links" ("workspace_id", "target_document_id");
```

Do not add a target FK: trashed/deleted targets must continue to appear as broken links. Workspace scope is stored and checked on every query.

- [ ] **Step 4: Implement one transaction for CAS save and link replacement**

`DrizzleDocumentWriteAdapter.persist` opens `db.transaction`, performs the existing insert/CAS update, deletes rows for `sourceDocumentId`, and bulk-inserts the supplied link projection with one `createdAt` value. On a CAS miss it loads the actual revision inside the transaction and throws `RevisionConflictError`; no link row changes may commit.

Add a real PostgreSQL integration test that starts with revision 1/link A, successfully saves revision 2/link B, then attempts a stale save with link C and proves both document and links remain at revision 2/link B.

- [ ] **Step 5: Add backlink query and HTTP contract**

Repository port:

```ts
export interface DocumentLinkRepository {
  listBacklinks(workspaceId: WorkspaceId, targetDocumentId: DocumentId): Promise<readonly Backlink[]>;
}
```

Return active source documents only, order by source `updatedAt DESC, id ASC`, and never resolve titles from another workspace. `GET /documents/:id/backlinks` first requires the target in the actor workspace, then returns `{ items }`.

- [ ] **Step 6: Generate contracts, verify, and commit**

Run:

```bash
corepack pnpm --filter @dontskb/api openapi:generate
corepack pnpm --filter @dontskb/api exec vitest run src/modules/knowledge
corepack pnpm --filter @dontskb/api-client test
corepack pnpm --filter @dontskb/api check
git add apps/api packages/api-client
git commit -m "feat: project document backlinks atomically"
```

Expected: focused tests PASS; if PostgreSQL is available, the transaction integration test PASSes without cleanup of user databases.

---

### Task 6: Build the `[[` link picker, backlink panel, and block navigation

**Files:**
- Create: `apps/web/src/features/editor/internal-link-menu.tsx`
- Create: `apps/web/src/features/editor/internal-link-items.ts`
- Create: `apps/web/src/features/editor/internal-link-items.test.ts`
- Modify: `apps/web/src/features/editor/document-editor.tsx`
- Modify: `apps/web/src/features/editor/document-editor.test.tsx`
- Modify: `apps/web/src/features/editor/editor.css`
- Create: `apps/web/src/features/documents/use-backlinks.ts`
- Create: `apps/web/src/features/documents/use-backlinks.test.ts`
- Create: `apps/web/src/features/documents/backlinks-panel.tsx`
- Create: `apps/web/src/features/documents/backlinks-panel.test.tsx`
- Modify: `apps/web/src/features/documents/use-document.ts`
- Modify: `apps/web/src/features/documents/document-page.tsx`
- Modify: `apps/web/src/features/documents/document-page.test.tsx`
- Modify: `apps/web/src/features/workspace/context-panel.tsx`
- Modify: `apps/web/src/features/workspace/workspace-shell.tsx`
- Modify: `apps/web/src/app/app.tsx`
- Modify: `apps/web/src/app/auth-routing.test.ts`
- Modify: `apps/web/src/styles/workspace.css`

**Interfaces:**
- Consumes: Task 3 tree/reference data, Task 4 Tiptap node/command, Task 5 backlinks API, and flush-aware navigation.
- Produces: keyboard-complete `[[` insertion, clickable internal links, real backlink context, and route-owned `block` positioning reused by search.

- [ ] **Step 1: Write failing internal-link filtering and editor tests**

Test NFKC/lowercase fuzzy filtering across English and Chinese labels. In `DocumentEditor` test:

```ts
await user.keyboard('[[架构{Enter}');
expect(lastDocument(onChange)).toMatchObject({
  content: [{ content: [expect.objectContaining({
    type: 'internalLink',
    attrs: expect.objectContaining({ targetDocumentId: architectureId, label: '架构' }),
  })] }],
});
```

Also prove ArrowUp/ArrowDown, Esc, empty results, click without editor focus loss, IME composition not opening/committing a menu, read-only mode, and pointer/click on a rendered link calls `onOpenInternalLink(documentId, blockId)`.

- [ ] **Step 2: Capture RED and implement `[[` session mapping**

Run:

```bash
corepack pnpm --filter @dontskb/web exec vitest run src/features/editor/internal-link-items.test.ts src/features/editor/document-editor.test.tsx
```

Expected: new tests FAIL. Implement a mapped `{ from, to }` session parallel to the slash session: the second `[` opens it, transaction mappings keep it attached to edits/paste, selection leaving the range closes it, and choosing an item deletes `[[query` then calls `insertInternalLink`.

- [ ] **Step 3: Write failing backlink and block-route tests**

Test that the Backlinks tab renders source titles and snippets from API data, clicking one calls `(sourceDocumentId, sourceBlockId)`, empty state is accurate, and failures offer a retry button. Add a router test proving:

```ts
router.navigate({
  to: '/documents/$documentId',
  params: { documentId },
  search: { block: 'source-block' },
});
```

loads the document then calls `scrollIntoView({ block: 'center' })` on `[data-blockid="source-block"]` and adds/removes `block-target-flash`.

- [ ] **Step 4: Implement real context data and navigation**

Change `ContextPanel` to receive `{ documentId, backlinks, onOpenDocument }`; remove the static `No linked pages yet` branch. Extend the document route search validator with optional `block` and later-compatible optional `q`. Escape block IDs with `CSS.escape`; if the block is absent, show a non-blocking “目标块已不存在” notice without preventing document editing.

- [ ] **Step 5: Verify and commit**

Run:

```bash
corepack pnpm --filter @dontskb/web exec vitest run src/features/editor src/features/documents src/app/auth-routing.test.ts
corepack pnpm --filter @dontskb/web check
git add apps/web/src
git commit -m "feat: connect internal links and backlinks"
```

Expected: all focused tests PASS and `DocumentEditor` still passes the Phase 1 slash/IME/read-only cases.

---

### Task 7: Add workspace tags and editable document properties

**Files:**
- Create: `apps/api/src/db/migrations/0004_tags.sql`
- Modify: `apps/api/src/db/migrations/meta/_journal.json`
- Modify: `apps/api/src/db/schema.ts`
- Create: `apps/api/src/modules/knowledge/domain/tag-repository.ts`
- Create: `apps/api/src/modules/knowledge/application/tag-service.ts`
- Create: `apps/api/src/modules/knowledge/application/tag-service.test.ts`
- Create: `apps/api/src/modules/knowledge/infrastructure/drizzle-tag-repository.ts`
- Create: `apps/api/src/modules/knowledge/infrastructure/drizzle-tag-repository.integration.test.ts`
- Create: `apps/api/src/modules/knowledge/interfaces/http/tag.dto.ts`
- Create: `apps/api/src/modules/knowledge/interfaces/http/tag.controller.ts`
- Create: `apps/api/src/modules/knowledge/interfaces/http/tag.controller.e2e.test.ts`
- Modify: `apps/api/src/modules/knowledge/knowledge.module.ts`
- Modify: `apps/api/src/modules/knowledge/knowledge.tokens.ts`
- Modify: `packages/api-client/openapi.json`
- Modify: `packages/api-client/src/schema.d.ts`
- Create: `apps/web/src/features/documents/use-document-tags.ts`
- Create: `apps/web/src/features/documents/tag-editor.tsx`
- Create: `apps/web/src/features/documents/tag-editor.test.tsx`
- Modify: `apps/web/src/features/workspace/context-panel.tsx`
- Modify: `apps/web/src/features/documents/document-page.tsx`
- Modify: `apps/web/src/styles/workspace.css`

**Interfaces:**
- Consumes: authenticated workspace-scoped documents and generated API client.
- Produces: `TagService.listWorkspaceTags`, `TagService.replaceDocumentTags`, `GET /api/v1/tags`, `GET/PUT /api/v1/documents/:id/tags`, and a Properties-tab tag editor used by search ranking.

- [ ] **Step 1: Write failing domain/application behavior tests**

Normalize names with `trim().normalize('NFKC').toLocaleLowerCase()` for uniqueness while retaining the first entered display name. Tests must prove:

```ts
await service.replaceDocumentTags(actor, documentId, [' TypeScript ', 'typescript', '知识库']);
expect(await service.listDocumentTags(actor, documentId)).toEqual([
  expect.objectContaining({ name: 'TypeScript', normalizedName: 'typescript' }),
  expect.objectContaining({ name: '知识库', normalizedName: '知识库' }),
]);
```

Reject blank names, names over 64 code points, more than 20 tags per document, a missing document, and all cross-workspace access.

- [ ] **Step 2: Capture RED**

Run:

```bash
corepack pnpm --filter @dontskb/api exec vitest run src/modules/knowledge/application/tag-service.test.ts
```

Expected: FAIL because tag ports/service are absent.

- [ ] **Step 3: Add tag schema and transactional replacement**

Migration creates:

```sql
CREATE TABLE "tags" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "normalized_name" text NOT NULL,
  "created_at" timestamptz NOT NULL,
  UNIQUE ("workspace_id", "normalized_name")
);
CREATE TABLE "document_tags" (
  "document_id" uuid NOT NULL REFERENCES "documents"("id") ON DELETE CASCADE,
  "tag_id" uuid NOT NULL REFERENCES "tags"("id") ON DELETE CASCADE,
  PRIMARY KEY ("document_id", "tag_id")
);
CREATE INDEX "document_tags_tag_id_idx" ON "document_tags" ("tag_id");
```

`replaceDocumentTags` performs upsert-by-normalized-name, delete old associations, and insert new associations in one transaction. Workspace and document predicates occur inside that transaction.

- [ ] **Step 4: Add HTTP contracts and generated client**

Contracts:

```text
GET /api/v1/tags?q=<optional-prefix>                 -> { items: TagDto[] }
GET /api/v1/documents/:id/tags                      -> { items: TagDto[] }
PUT /api/v1/documents/:id/tags { names: string[] }  -> { items: TagDto[] }
```

Use strict Zod input and RFC 9457 errors. Generate OpenAPI and verify the three paths in the client export test.

- [ ] **Step 5: Build the Properties-tab tag editor**

Render existing tags as quiet removable chips, an input with label `添加标签`, an accessible suggestion list from workspace tags, Enter/comma commit, Escape close, Backspace-on-empty remove-last, and optimistic PUT with rollback. Do not block editor typing while a tag request is pending.

- [ ] **Step 6: Verify and commit**

Run:

```bash
corepack pnpm --filter @dontskb/api exec vitest run src/modules/knowledge/application/tag-service.test.ts src/modules/knowledge/interfaces/http/tag.controller.e2e.test.ts
corepack pnpm --filter @dontskb/api openapi:generate
corepack pnpm --filter @dontskb/api-client test
corepack pnpm --filter @dontskb/web exec vitest run src/features/documents/tag-editor.test.tsx src/features/workspace
corepack pnpm --filter @dontskb/api check
corepack pnpm --filter @dontskb/web check
git add apps/api packages/api-client apps/web/src
git commit -m "feat: organize documents with tags"
```

---

### Task 8: Add atomic PostgreSQL search projections and ranked Search API

**Files:**
- Create: `apps/api/src/db/migrations/0005_document_search.sql`
- Modify: `apps/api/src/db/migrations/meta/_journal.json`
- Modify: `apps/api/src/db/schema.ts`
- Create: `apps/api/src/modules/search/domain/search-result.ts`
- Create: `apps/api/src/modules/search/application/search-port.ts`
- Create: `apps/api/src/modules/search/application/search-service.ts`
- Create: `apps/api/src/modules/search/application/search-service.test.ts`
- Create: `apps/api/src/modules/search/infrastructure/postgres-search-adapter.ts`
- Create: `apps/api/src/modules/search/infrastructure/postgres-search-adapter.integration.test.ts`
- Create: `apps/api/src/modules/search/interfaces/http/search.dto.ts`
- Create: `apps/api/src/modules/search/interfaces/http/search.controller.ts`
- Create: `apps/api/src/modules/search/interfaces/http/search.controller.e2e.test.ts`
- Create: `apps/api/src/modules/search/search.module.ts`
- Create: `apps/api/src/modules/search/search.tokens.ts`
- Modify: `apps/api/src/app.module.ts`
- Modify: `apps/api/src/modules/knowledge/application/document-write-port.ts`
- Modify: `apps/api/src/modules/knowledge/infrastructure/drizzle-document-write-adapter.ts`
- Modify: `apps/api/src/modules/knowledge/infrastructure/drizzle-document-write-adapter.integration.test.ts`
- Modify: `packages/api-client/openapi.json`
- Modify: `packages/api-client/src/schema.d.ts`

**Interfaces:**
- Consumes: Task 4 `SearchBlock`, Task 5 transactional document writer, and Task 7 tags.
- Produces: `SearchPort.search` and `GET /api/v1/search?q=&cursor=&limit=` returning ranked, workspace-scoped, block-addressable results.

- [ ] **Step 1: Write failing search-service contracts**

Public shapes:

```ts
export interface SearchResult {
  documentId: DocumentId;
  title: string;
  snippet: string;
  sourceBlockId: string | null;
  matchedBy: 'title' | 'tag' | 'body';
  score: number;
  updatedAt: Date;
}

export interface SearchPage {
  items: readonly SearchResult[];
  nextCursor: string | null;
}
```

Test trimmed NFKC query, minimum 1/maximum 200 characters, limit default 20/max 50, invalid opaque cursor, workspace propagation to the port, and no query execution for blank input.

- [ ] **Step 2: Capture RED**

Run:

```bash
corepack pnpm --filter @dontskb/api exec vitest run src/modules/search
```

Expected: FAIL because the Search module does not exist.

- [ ] **Step 3: Add PostgreSQL projection schema and backfill existing documents**

Migration:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE "document_search" (
  "document_id" uuid PRIMARY KEY REFERENCES "documents"("id") ON DELETE CASCADE,
  "workspace_id" uuid NOT NULL,
  "title" text NOT NULL,
  "body_text" text NOT NULL,
  "blocks" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "search_vector" tsvector GENERATED ALWAYS AS
    (setweight(to_tsvector('simple', coalesce("title", '')), 'A') ||
     setweight(to_tsvector('simple', coalesce("body_text", '')), 'B')) STORED,
  "updated_at" timestamptz NOT NULL
);
CREATE INDEX "document_search_vector_idx" ON "document_search" USING gin ("search_vector");
CREATE INDEX "document_search_title_trgm_idx" ON "document_search" USING gin ("title" gin_trgm_ops);
CREATE INDEX "document_search_body_trgm_idx" ON "document_search" USING gin ("body_text" gin_trgm_ops);
```

Backfill active documents using `jsonb_path_query(content, '$.**.text')` joined into plain text and `[]` blocks; future saves replace it with exact Task 4 block projections.

- [ ] **Step 4: Extend the existing document transaction**

After document CAS and link replacement, upsert `document_search` with current title, `searchBlocks.map(block => block.text).join('\n')`, serialized blocks, workspace, and updatedAt. Add integration assertions that a stale document save changes neither links nor search projection.

- [ ] **Step 5: Implement ranked PostgreSQL search**

Filter active actor-workspace documents by title/body trigram or substring, FTS, or matching tag. Calculate a deterministic score with non-overlapping bands:

```text
title exact 1000
title prefix 800
title substring/fuzzy 600 + similarity * 100
tag match 400
body substring/trigram/FTS 200 + relevance * 100
updated-at tie breaker only
```

Choose the first matching serialized block in application code for `sourceBlockId` and a maximum 180-code-point snippet. Encode/decode a base64url JSON cursor containing `{ score, updatedAt, documentId }`; keyset predicate follows `score DESC, updatedAt DESC, documentId ASC` and fetches `limit + 1`.

- [ ] **Step 6: Prove ranking, Chinese lookup, isolation, and block result with real PostgreSQL**

Seed documents where the same query hits exact title, prefix title, tag, English body FTS, and Chinese body substring. Assert required order, correct first matching `sourceBlockId`, cursor non-duplication, trashed exclusion, and workspace isolation.

Run:

```bash
corepack pnpm --filter @dontskb/api exec vitest run src/modules/search
corepack pnpm --filter @dontskb/api test:integration
```

- [ ] **Step 7: Add HTTP/OpenAPI contract and commit**

The controller accepts `q`, optional `cursor`, and optional integer `limit`; errors are problem details. Generate client then run:

```bash
corepack pnpm --filter @dontskb/api openapi:generate
corepack pnpm --filter @dontskb/api test
corepack pnpm --filter @dontskb/api-client test
corepack pnpm --filter @dontskb/api check
git add apps/api packages/api-client
git commit -m "feat: add ranked PostgreSQL document search"
```

---

### Task 9: Add a keyboard-first search palette and result navigation

**Files:**
- Create: `apps/web/src/features/search/use-document-search.ts`
- Create: `apps/web/src/features/search/use-document-search.test.ts`
- Create: `apps/web/src/features/search/search-dialog.tsx`
- Create: `apps/web/src/features/search/search-dialog.test.tsx`
- Create: `apps/web/src/features/search/search-snippet.tsx`
- Create: `apps/web/src/features/search/search-snippet.test.tsx`
- Modify: `apps/web/src/features/workspace/page-tree.tsx`
- Modify: `apps/web/src/features/workspace/workspace-shell.tsx`
- Modify: `apps/web/src/app/app.tsx`
- Modify: `apps/web/src/app/auth-routing.test.ts`
- Modify: `apps/web/src/styles/workspace.css`

**Interfaces:**
- Consumes: Task 8 search endpoint and Task 6 `(documentId, blockId)` navigation.
- Produces: sidebar search, Cmd/Ctrl+K palette, URL-owned `q`, debounced/cancellable results, cursor “更多结果”, and block-level result jumps.

- [ ] **Step 1: Write failing hook tests**

With fake timers, prove no request for blank input, one request 200ms after the last keystroke, stale response suppression, query key `['document-search', normalizedQuery, cursor]`, and append-without-duplicates for `nextCursor`.

- [ ] **Step 2: Write failing dialog accessibility/interaction tests**

Required behavior:

```tsx
expect(screen.getByRole('dialog', { name: '搜索知识库' })).toBeVisible();
expect(screen.getByRole('combobox', { name: '搜索页面' })).toHaveFocus();
await user.keyboard('{ArrowDown}{Enter}');
expect(onOpenDocument).toHaveBeenCalledWith(result.documentId, result.sourceBlockId);
```

Also test Cmd+K/Ctrl+K open, Escape close/restore focus, loading, no results, retryable failure, matched title/snippet emphasis without `dangerouslySetInnerHTML`, and “更多结果”.

- [ ] **Step 3: Capture RED and implement hook/dialog**

Run:

```bash
corepack pnpm --filter @dontskb/web exec vitest run src/features/search
```

Expected: FAIL because the feature is absent. Implement with TanStack Query and `AbortSignal`; render `<mark>` by splitting plain strings around case-insensitive NFKC matches.

- [ ] **Step 4: Wire URL and workspace controls**

The sidebar Search button opens the dialog. Both `/` and `/documents/$documentId` accept optional `q`; opening/retyping uses router `replace`, selecting clears `q` and navigates with optional `block`. A direct URL containing `?q=架构` opens the dialog after auth. Do not place search results in localStorage.

- [ ] **Step 5: Verify and commit**

Run:

```bash
corepack pnpm --filter @dontskb/web exec vitest run src/features/search src/features/workspace src/app
corepack pnpm --filter @dontskb/web check
git add apps/web/src
git commit -m "feat: add workspace search palette"
```

Expected: all interaction tests PASS and search selection reuses the same block navigation path as backlinks.

---

### Task 10: Prove the complete knowledge loop and document the checkpoint

**Files:**
- Create: `apps/web/e2e/knowledge-organization.spec.ts`
- Modify: `apps/web/e2e/editor-flow.spec.ts`
- Modify: `README.md`
- Create: `.superpowers/sdd/2026-09-05-phase-2-knowledge-organization/progress.md`
- Create: `docs/superpowers/reports/2026-09-05-phase-2-knowledge-organization.md`

**Interfaces:**
- Consumes: all Task 1–9 features.
- Produces: browser/runtime evidence for page discovery, move, tag, link, backlink, search, reload persistence, responsive controls, and Phase 1 non-regression.

- [ ] **Step 1: Write the real-stack Playwright contract before final implementation cleanup**

The test logs in through Better Auth and performs this exact sequence through UI only:

```text
create “Architecture” and type unique body text in block A
create “TypeScript notes” as a child page and add tags “TypeScript” and “知识库”
insert [[Architecture]] from the keyboard and wait for Saved
reload the root workspace and reopen both pages from the real page tree
drag “TypeScript notes” to root, reload, and verify its new depth/order
open Architecture > Backlinks and jump to TypeScript notes at the source block
search by exact title, by tag, and by unique Chinese body text
open each result and assert the addressed block is scrolled/highlighted
```

Use role/name selectors. For drag geometry, assert pre/post row indentation and API 200 response rather than only checking that a pointer sequence completed.

- [ ] **Step 2: Run Playwright to capture the first genuine RED**

Run against the documented Compose origin:

```bash
E2E_EMAIL="$E2E_EMAIL" E2E_PASSWORD="$E2E_PASSWORD" corepack pnpm --filter @dontskb/web test:e2e -- knowledge-organization.spec.ts
```

Expected before all wiring is complete: FAIL at the first missing application behavior. Environment errors such as an unavailable Docker daemon or unbound host port must be reported separately and never labeled an application RED.

- [ ] **Step 3: Run clean-room database and transaction verification**

On a disposable database only:

```bash
corepack pnpm --filter @dontskb/api db:migrate
corepack pnpm --filter @dontskb/api test:integration
```

Expected: migrations 0000–0005 apply from empty; tree parent FK, link rollback, tag uniqueness, search ranking, and workspace isolation tests PASS. Do not reset or delete an existing user volume.

- [ ] **Step 4: Run the full forced quality gate**

```bash
CI=true TURBO_FORCE=true corepack pnpm exec turbo run check --force
CI=true TURBO_FORCE=true corepack pnpm exec turbo run test --force
CI=true TURBO_FORCE=true corepack pnpm exec turbo run build --force
git diff --check
```

Expected: all tasks PASS with 0 cached. Record exact test counts and warnings; do not hide the existing Vite chunk warning.

- [ ] **Step 5: Run deployment smoke and browser GREEN when the runtime is healthy**

```bash
docker compose config
docker compose up -d --build
bash scripts/smoke.sh
E2E_EMAIL="$E2E_EMAIL" E2E_PASSWORD="$E2E_PASSWORD" corepack pnpm --filter @dontskb/web test:e2e
```

Expected: config/build/start/smoke PASS and both editor plus knowledge-organization specs PASS. If Docker Desktop is still unhealthy, stop after one bounded diagnosis, preserve all data volumes, and mark runtime evidence as unavailable rather than retrying indefinitely.

- [ ] **Step 6: Update README and write the final report**

README must document: create/open/move pages, tag editing, `[[` links, backlinks, Cmd/Ctrl+K search, block result navigation, local dev environment, migrations, and the same-origin production entry. The committed report at `docs/superpowers/reports/2026-09-05-phase-2-knowledge-organization.md` records immutable commit SHAs, RED/GREEN evidence per task, full gate output, runtime evidence/limitations, and deferred Phase 3 work only. The ignored `.superpowers/sdd/.../progress.md` remains process scratch and is deleted only after the final SDD review is clean.

- [ ] **Step 7: Review the whole Phase 2 diff and commit the checkpoint**

```bash
git diff df5780703cdeb6fb8d0bba4400cfd90aa260433f...HEAD --stat
git diff df5780703cdeb6fb8d0bba4400cfd90aa260433f...HEAD
git add README.md apps/web/e2e docs/superpowers/reports/2026-09-05-phase-2-knowledge-organization.md
git commit -m "feat: complete knowledge organization loop"
git status --short --branch
```

Expected: the task commit is complete, branch is clean, and the SDD controller can dispatch the required whole-branch reviewer. No Phase 1/Phase 2 branch is merged, pushed, or deleted without the user’s explicit integration choice.

---

## Plan self-review

- **Spec coverage:** Page tree/navigation/drag is Tasks 1–3; internal links/backlinks/block identity is Tasks 4–6; tags are Task 7; PostgreSQL FTS + trigram, ordering, snippets, cursor, and result jump are Tasks 8–9; DDD layers, atomic projections, OpenAPI, browser acceptance, clean migration, and full verification are explicit throughout Tasks 1–10.
- **Scope control:** Assets, history/restore, backups, CLI/PAT, mobile, Agent, independent search services, and real-time collaboration stay outside this plan.
- **Type consistency:** `DocumentTreeItem`, `MoveDocumentInput`, `InternalDocumentLink`, `SearchBlock`, `DocumentWritePort`, `Backlink`, `SearchResult`, and `(documentId, blockId)` navigation are defined before their consumers.
- **No placeholders:** Every task names files, public interfaces, focused RED command, minimal GREEN behavior, verification commands, and a commit boundary.
