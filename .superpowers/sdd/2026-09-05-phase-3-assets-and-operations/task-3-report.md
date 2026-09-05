# Task 3 report: version checkpoints, safe restore and live outline

## Outcome

Implemented immutable document versions end to end. The API now creates initial and five-minute interval snapshots inside the existing document write transaction, exposes paginated metadata/full snapshots, deduplicates explicit checkpoints, and restores through a workspace-scoped CAS transaction that records both pre-restore and restored content. Restore regenerates document links, search blocks and asset references while preserving tree placement and tags. Versions and assets are retained; no pruning or garbage collection was added.

The Web app now has a quiet History context tab with explicit checkpoints, timestamped versions, a structured read-only preview, confirmation before restore, conflict/error feedback, and an explanation while unfinished uploads prevent restore. The existing save controller owns the revision boundary; confirmed restore freezes title/body editing, flushes first, and hydrates the complete returned snapshot before invalidating history/tree/backlinks. The fixed demo outline was replaced with headings derived live from current editor JSON and navigates by stable `blockId`.

## Design notes

- Content JSON remains the source of truth. No Markdown exchange or diff engine was introduced.
- Version write behavior shares `DrizzleDocumentWriteAdapter` transactions with document CAS/projection writes. The version domain/application layers do not depend on Nest, Drizzle or environment state.
- Actor/workspace authority comes from the request actor context; the server currently assigns source `web`.
- History stores title/content/schema plus revision/audit metadata only, so restore cannot rewrite parent, sort order or tags.
- A confirmed restore cannot consume unfinished upload bytes. Read-only previews reuse the editor renderer for headings, lists, code and assets, but expose neither editable controls nor upload file inputs.
- Existing explicit navigation/create and pending-upload browser-history protections were preserved. Departure checkpoints use the current controller revision and do not add a second confirmation prompt.

## TDD evidence

### RED

1. Version domain/application/controller/PostgreSQL tests were added before their implementations. The focused API run initially failed on missing version domain, service, repository, routes and `document_versions` persistence.
2. Outline/history/document-page tests were added before UI wiring. They initially failed because the context panel still rendered fixed `Notes` / `Next steps`, no history route hooks existed, restore did not freeze/hydrate the editor, and unfinished uploads did not disable restore.
3. Read-only preview accessibility RED:

   `corepack pnpm --filter @dontskb/web exec vitest run src/features/documents/version-history.test.tsx`

   Result: 1 failed / 2 passed; no textbox named `历史版本只读预览` existed. After adding the explicit label and removing upload inputs from non-editable editors, the focused history/editor run passed 29/29.
4. Navigation regression RED:

   `corepack pnpm --filter @dontskb/web test -- --run ...`

   Result: 1 failed / 203 passed. The existing fake HTTP transport classified the new `POST /versions` checkpoint as a document GET. The fixture now models the versions route explicitly; the real navigation boundary remained unchanged.

### GREEN

- `corepack pnpm --filter @dontskb/api exec vitest run src/modules/knowledge/domain/document-version.test.ts src/modules/knowledge/application/version-service.test.ts src/modules/knowledge/application/document-service.test.ts src/modules/knowledge/interfaces/http/version.controller.e2e.test.ts src/modules/knowledge/interfaces/http/version.openapi.test.ts`
  - 5 files passed, 34 tests passed.
- `corepack pnpm --filter @dontskb/web exec vitest run src/features/documents/document-outline.test.ts src/features/documents/use-document-versions.test.ts src/features/documents/version-history.test.tsx src/features/documents/document-page.test.tsx src/features/workspace/context-panel.test.tsx src/app/document-move-navigation.test.tsx src/features/editor/document-editor.test.tsx`
  - 7 files passed, 76 tests passed.
- `DATABASE_URL=postgres://dontskb@127.0.0.1:55439/dontskb_versions_task3_20260905 corepack pnpm --filter @dontskb/api exec vitest run --config vitest.integration.config.ts src/modules/knowledge/infrastructure/drizzle-document-version-repository.integration.test.ts`
  - 1 file passed, 1 real PostgreSQL transaction test passed.
- `corepack pnpm --filter @dontskb/api check && corepack pnpm --filter @dontskb/web check`
  - Both TypeScript checks passed.
- `corepack pnpm --filter @dontskb/api openapi:generate`
  - OpenAPI JSON and generated client types regenerated successfully.
- `corepack pnpm --filter @dontskb/web exec playwright test --list e2e/version-history.spec.ts`
  - Playwright discovered the one focused Chromium scenario without compilation/configuration errors.
- `git diff --check`
  - Passed.

## Independent runtime evidence

Root rebuilt the shared API, applied migration 0007, and ran an authenticated real API/SQL probe. It passed initial/checkpoint/deduplication/full snapshot/pagination behavior; A → B → move → restore A incremented revision to 4, retained B, preserved parent/tags, rebuilt link/search/asset-reference projections, and a stale restore returned 409 without document/history mutation.

Root also built the Web production artifact and visually inspected the actual UI at 1440px and 375px. The runtime probe passed structured heading/list/code preview, read-only behavior, cancel keeping B, confirmed restore to A with API parity, and live outline navigation by stable block ID. The repository Playwright scenario was adjusted after the first runtime attempt to explicitly open the context panel at the existing medium responsive breakpoint and to wait for the created document URL. Root then ran it against the production Web/API and real PostgreSQL: Chromium passed in 5.1s (5.4s total) and WebKit passed in 5.3s (5.8s total), covering checkpoint A, edit B, read-only preview A, restore/reload A, retained B, and stale-restore 409 with no mutation.

## Task files

- Database/schema: `apps/api/src/db/schema.ts`, migration `0007_document_versions.sql`, Drizzle journal/snapshot metadata.
- Domain/application: document version aggregate/repository contract/tests, `VersionService`, document restore behavior, document write/version port and transaction history wiring.
- Infrastructure/HTTP: Drizzle version repository/integration test, atomic write-adapter checkpoint/restore, version DTO/controller/controller+OpenAPI tests, module tokens/providers, problem details mapping.
- Generated contract: `packages/api-client/openapi.json`, `packages/api-client/src/schema.d.ts`.
- Web: version API hooks/tests, history component/tests, document page restore/checkpoint integration/tests, real heading outline/tests, context/workspace shell integration/tests, read-only editor accessibility boundary, preserved-token responsive styles, and `apps/web/e2e/version-history.spec.ts`.
- Existing navigation test transport was extended only to model the new versions endpoint.

Root-owned changes in `docs/superpowers/plans/2026-09-05-phase-3-assets-and-operations.md` and `docs/superpowers/reports/2026-09-05-phase-3-assets-and-operations.md` are deliberately excluded from this task commit and review scope.

## Concerns / follow-up

- No product-code blocker is known. Physical Safari/IME/performance acceptance remains release-level work outside this task.
- The local shell did not expose a `psql` client, so the final disposable-database verification used the repository's real `pg`/Drizzle integration harness. Migration 0007 had already been applied and independently exercised by root's SQL/runtime probe.
- No merge or push was performed.

## Commit

Local task commit: `feat(knowledge): add version history and safe restore` (the final hash is reported to the controller after commit creation).

## Scoped review fix round 1

Base commit: `329b1a5c`.

Three review findings were fixed without changing the public history ordering or broader navigation/runtime behavior:

1. The write adapter's internal latest-snapshot policy now orders by document revision first, then timestamp/id. This deterministically treats the post-restore snapshot as current when `before-restore` and `restore` share the same command timestamp. The public list/cursor contract remains descending `(createdAt,id)`.
2. Decoded cursor IDs are validated as UUIDs before any PostgreSQL predicate is built. A malformed embedded ID now follows the existing 400 invalid-cursor boundary instead of reaching PostgreSQL.
3. A failed selected-version fetch now renders a scoped alert and `重新载入预览` action; retry success restores the structured preview.

RED evidence:

- Deterministic PostgreSQL restore-pair regression: 1 failed / 1 passed; the checkpoint created a random third version instead of returning forced restore ID `00000000-0000-4000-8000-000000000001`.
- Version controller regression: 1 failed / 4 passed; malformed embedded cursor UUID returned 200 instead of 400.
- Version history UI regression: 1 failed / 3 passed; no preview-failure alert existed.

The PostgreSQL test uses a fresh shared random suffix with lexicographically high `before-restore` and low `restore` UUID prefixes. This keeps every run isolated while deterministically reproducing the original same-timestamp ordering hazard.

GREEN evidence before final commit:

- Dedicated PostgreSQL integration file: 2/2 passed.
- Version controller file: 5/5 passed.
- Version history component file: 4/4 passed.
- API and Web TypeScript checks plus `git diff --check`: recorded in the fix-round completion message.

Fix commit message: `fix(knowledge): harden version restore history` (final hash reported after creation). Root-owned Phase 3/Phase 4 plan/report edits remain excluded.

## Post-merge integration fix round 2

Base commit: `6653645c`.

The existing `drizzle-document-tree-concurrency.integration.test.ts` fixture created random actor/workspace identifiers without corresponding identity rows. Task 3's transactional initial version now correctly enforces `document_versions.actor_id → user.id`, so both concurrency tests stopped at PostgreSQL error 23503 before reaching their original operations.

The fixture-only fix makes `createActor()` asynchronous and seeds a real user, workspace and workspace membership through the first test database client. Both service instances still use independent database connections; the concurrent create/move operations and all original ordering, cycle and reachability assertions are unchanged. No product code or foreign-key constraint changed.

RED:

- `DATABASE_URL=postgres://dontskb@127.0.0.1:55439/dontskb_versions_task3_20260905 corepack pnpm --filter @dontskb/api exec vitest run --config vitest.integration.config.ts src/modules/knowledge/infrastructure/drizzle-document-tree-concurrency.integration.test.ts`
- Result: 2/2 failed at initial version insertion with `23503 document_versions_actor_id_user_id_fk`.

GREEN:

- The same focused command passed 2/2.
- `DATABASE_URL=postgres://dontskb@127.0.0.1:55439/dontskb_versions_task3_20260905 corepack pnpm --filter @dontskb/api test:integration` passed all 8 files / 24 tests once.

Fix commit message: `test(knowledge): seed concurrency actors` (final hash reported after creation).
