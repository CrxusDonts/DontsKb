# Phase 3 Assets and Operations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the self-hosted knowledge workflow with authenticated images/files, recoverable document history, and executable backup/restore.

**Architecture:** Extend the existing Nest modular monolith through application ports and PostgreSQL transactions. Store binary files behind an Assets storage port and store only asset identities in editor JSON. Build on the existing React/Tiptap workspace without replacing its navigation, save controller or visual language.

**Tech Stack:** Existing TypeScript, NestJS/Express, Drizzle/PostgreSQL 17, React 19, Tiptap 3, pnpm, Vitest, Playwright, Docker Compose/Caddy.

**Spec:** `docs/superpowers/specs/2026-09-05-dontskb-product-architecture-design.md`, especially sections 6, 7.5, 10, 13–16.

## Global Constraints

- Web、未来 CLI、移动端和 Agent 都调用公开 API，不直接连接数据库或复用 Nest 内部服务。
- Domain 不依赖 NestJS、Drizzle、HTTP、环境变量或具体存储实现。
- PostgreSQL 中的 Tiptap/ProseMirror JSON 是标准内容；Markdown 是交换格式。
- 不把 Tiptap 官方付费 Notion-like 模板或 Tiptap Cloud 作为核心运行依赖。
- Every content mutation retains existing revision compare-and-swap and atomic link/search projections.
- All asset and history requests use the authenticated ActorContext workspace; never take workspace/user identity from the request body.
- No automatic history purge or physical asset deletion in this release. Unreferenced assets may be marked as cleanup candidates but remain recoverable.
- Preserve the quiet three-pane writing workspace, keyboard focus, undo history and stable blockId values.
- Run focused RED/GREEN checks during implementation. Run affected package suites once at task completion. Do not rerun already reviewed Phase 2 wholesale.
- Implementers must not merge, push, publish, overwrite real user databases or delete Docker volumes. The controller merges verified completed slices into local main as the user explicitly requested; no remote push is authorized. All runtime acceptance uses disposable fixtures.

## Implementation decisions

The approved spec leaves retention periods open. Retain all versions and files in this first release; this is a safe reversible default and avoids a speculative garbage collector. Limit uploads to 20 MiB; allow PNG, JPEG, GIF, WebP images and PDF/plain text/Markdown/CSV/JSON/ZIP attachments. Validate image/file signatures where available, reject SVG/HTML/executable uploads, and serve non-images as attachments with nosniff. Add no antivirus service or object-storage provider now.

Version policy: initial snapshot, a changed-content checkpoint at most once per five minutes during editing, explicit checkpoint/on successful page departure, and snapshots around restore. Do not snapshot every autosave. Identical title/content/schema at the same or later revision need no duplicate checkpoint. Restoring content/title does not revert tree position or tags; it increments the current revision and preserves both the pre-restore and restored content.

## Task 1: Authenticated assets and canonical editor nodes

**Files:**
- Create `apps/api/src/modules/assets/domain/asset.ts`, `asset-repository.ts`, `asset-storage.ts`.
- Create `apps/api/src/modules/assets/application/asset-service.ts` and `asset-service.test.ts`.
- Create `apps/api/src/modules/assets/infrastructure/local-asset-storage.ts`, `drizzle-asset-repository.ts`, and covering storage/database tests.
- Create `apps/api/src/modules/assets/interfaces/http/asset.controller.ts`, `asset.dto.ts`, `asset.controller.e2e.test.ts`, and a scoped problem-details filter.
- Create `apps/api/src/modules/assets/assets.module.ts`.
- Modify `apps/api/src/app.module.ts`, `apps/api/src/db/schema.ts`, and add migration `0006_assets.sql` plus matching journal/snapshot metadata under `apps/api/src/db/migrations`.
- Create `packages/editor/src/tiptap/asset-block.ts`, `packages/editor/src/asset-references.ts` and their tests.
- Modify editor extension registration, block-id node types, content validation, projections and package exports.
- Modify Knowledge document write preparation/adapter to atomically validate and replace current asset references.
- Regenerate `packages/api-client/openapi.json` and `src/schema.d.ts` using the existing generator.

**Interfaces:**
- Consumes current `ActorContext`, `DocumentWritePort`, `DatabaseConnection` and `parseEditorDocument`.
- Produces `POST /api/v1/assets` multipart field `file`, `GET /api/v1/assets/:id` metadata, and `GET /api/v1/assets/:id/content` authenticated bytes.
- Metadata response: `{ id, filename, mimeType, size, sha256, createdAt }`; no disk path/storage key in API response.
- Editor node types `assetImage` and `attachment`, both block atoms with `{ blockId, assetId, filename, mimeType, size, alt? }`. `assetId` is a UUID; local preview URLs/upload state must never enter canonical JSON.
- Export `extractAssetReferences(document): readonly { assetId: string; blockId: string }[]` from `@dontskb/editor`.
- Infrastructure reads `ASSET_STORAGE_PATH` (default `./data/assets`). Storage keys are server-generated, not derived from filenames.

- [x] **Step 1: Write focused RED tests** for upload/download, cross-workspace denial, invalid/oversize file, binary persistence, valid/invalid asset nodes, and transactional reference validation. Use real local files in `mkdtemp` for the storage adapter; fake repository/storage ports for service tests. Essential assertions:

```ts
expect(extractAssetReferences(document)).toEqual([{ assetId, blockId }]);
expect(parseEditorDocument(document).content?.[0]?.attrs?.assetId).toBe(assetId);
expect(JSON.stringify(document)).not.toContain('blob:');
// HTTP integration through the actual controller/service:
expect(upload.status).toBe(201);
expect(download.body).toEqual(fileBytes);
expect(foreignDownload.status).toBe(404);
// A missing/foreign asset reference rejects the save; revision and projections stay unchanged.
expect(after.revision).toBe(before.revision);
```

- [x] **Step 2: Run the new test files and record expected failures.** Commands: `pnpm --filter @dontskb/editor exec vitest run src/asset-references.test.ts` and `pnpm --filter @dontskb/api exec vitest run src/modules/assets`.
- [x] **Step 3: Implement storage/domain/application/HTTP and editor schema.** Store SHA-256 and immutable metadata after binary write succeeds. Enforce the same size bound at HTTP ingestion and in the service; do not buffer unbounded bodies. Return RFC 9457 errors with stable asset error codes. Persist assets and reference rows in PostgreSQL; validate workspace membership of every reference inside the same transaction as document CAS/projections. Use an optional empty reference list at adapter boundaries only for existing callers; production document writes must always extract references.

```ts
export interface AssetStorage {
  put(key: string, bytes: Uint8Array): Promise<void>;
  read(key: string): Promise<Uint8Array>;
}
export type AssetReference = { assetId: string; blockId: string };
// In the document transaction, after CAS but before commit:
// validate each distinct referenced asset belongs to snapshot.workspaceId;
// replace rows keyed by (documentId, blockId, assetId), retaining binary files.
```

- [x] **Step 4: Run GREEN tests, migration against a fresh disposable PostgreSQL database, affected editor/API suites and typecheck; generate OpenAPI and verify public response shapes.** Existing Phase 2 adapters/tests must still work with migrations applied. Extend integration fixture setup when it creates isolated minimal schemas.
- [x] **Step 5: Self-review and locally commit only this task.** `git commit -m "feat(assets): add authenticated storage and document references"`.

## Task 2: Image and attachment editing experience

**Files:**
- Create `apps/web/src/features/assets/asset-api.ts`, `asset-upload-controller.ts`, their tests, and `asset-node-view.tsx` / `asset-node-view.test.tsx`.
- Create editor upload integration under `apps/web/src/features/editor/asset-upload-extension.ts` with covering tests.
- Modify `apps/web/src/features/editor/document-editor.tsx`, `slash-items.ts`, `editor.css` and associated tests.
- Modify `apps/web/src/features/documents/document-page.tsx` only for asset integration props if needed.
- Modify `apps/web/src/features/workspace/workspace-shell.tsx` and `apps/web/src/styles/workspace.css` for the observed mobile-header defect: at 375 px a long page title must not squeeze `已保存` into a vertical stack or clip the readable page heading. Keep navigation buttons tappable, breadcrumb single-line/ellipsized, save status nonshrinking/nowrap, and the title textbox readable across multiple lines (preserve accessible label and current save behavior).
- Create `apps/web/e2e/assets-flow.spec.ts`.

**Interfaces:**
- Consumes Task 1 asset routes, generated metadata DTOs and `assetImage`/`attachment` nodes.
- Exposes `AssetApi.upload(file: File, signal?: AbortSignal): Promise<AssetMetadata>`; `AssetMetadata` is a generated DTO alias, not a hand-copied server contract.
- Upload callbacks accept an injected AssetApi for tests; production defaults use the same-origin authenticated API client.

- [x] **Step 1: Write RED interaction tests.** Select an image through slash command, paste/drop an image, type while upload is pending, resolve upload and verify insertion remains at the mapped placeholder position with current selection intact. Reject upload, retry, and remove the placeholder before completion. Ensure no pending upload state is serialized into saved content.

```ts
expect(screen.getByRole('status', { name: '图片上传状态' })).toHaveTextContent('上传中');
// Type after the placeholder, then complete deferred upload.
expect(savedDocument.content).toContainEqual(expect.objectContaining({ type: 'assetImage' }));
expect(JSON.stringify(savedDocument)).not.toContain('blob:');
expect(screen.getByRole('button', { name: '重试上传' })).toBeEnabled();
```

- [x] **Step 2: Run the new Web tests to demonstrate RED.** `pnpm --filter @dontskb/web exec vitest run src/features/assets src/features/editor/asset-upload-extension.test.ts`.
- [x] **Step 3: Implement upload previews as transient editor decorations/node views backed by upload controller state, mapping positions through transactions.** Keep preview object URLs out of canonical nodes and revoke when no longer needed. Failed uploads offer retry/remove and retain the File for retry while the page remains open. Warn before navigation with unfinished uploads (do not promise crash recovery for file bytes). On success insert the canonical block, keeping undo/redo logical. Add image/attachment slash entries with Chinese aliases and keyboard access. Images render from authenticated content endpoints with editable alt/caption and a readable maximum width; attachments show filename/size and a download action. Do not expose disk paths or fetch arbitrary external URLs.

```ts
// The successful canonical node has only stable metadata.
const node = { type: image ? 'assetImage' : 'attachment', attrs: {
  blockId, assetId: asset.id, filename: asset.filename,
  mimeType: asset.mimeType, size: asset.size, ...(image ? { alt: '' } : {}),
} };
```

- [x] **Step 4: Run focused GREEN tests, Web package tests/typecheck, and the real-stack asset E2E in a disposable workspace.** E2E creates a page, uploads an actual PNG and text attachment, edits while upload is pending, waits for saved state, reloads, verifies image dimensions and downloads identical attachment bytes. Root owns shared app/database restarts. Check desktop and 375 px layouts without horizontal overflow.
- [x] Include a long-title 375 px regression: save label stays on one line, header actions remain reachable, and the editable title can show its full text without horizontal scrolling. Inspect the screenshot rather than relying only on document scrollWidth.
- [x] **Step 5: Self-review and locally commit.** `git commit -m "feat(web): add inline image and attachment uploads"`.

## Task 3: Version checkpoints and safe restore

**Files:**
- Create Knowledge `domain/document-version.ts`, `document-version-repository.ts`, `application/version-service.ts` and tests.
- Create Knowledge `infrastructure/drizzle-document-version-repository.ts` and PostgreSQL integration tests.
- Create `interfaces/http/version.controller.ts`, `version.dto.ts` and controller/contract tests.
- Modify `knowledge.module.ts`, document write application/adapter and `apps/api/src/db/schema.ts`; add migration `0007_document_versions.sql` with matching metadata.
- Regenerate API client, add `apps/web/src/features/documents/version-history.tsx` and `use-document-versions.ts` with tests.
- Integrate checkpoint/restore into `document-page.tsx`, existing save/navigation boundary and context panel. Create `apps/web/e2e/version-history.spec.ts`.
- Replace the context panel's hard-coded `Notes` / `Next steps` outline with `apps/web/src/features/documents/document-outline.ts` and tests, deriving `{ blockId, title, level }` entries from current editor heading nodes. Heading buttons use existing block navigation; an empty document outline shows an honest empty state.

**Interfaces:**
- `GET /api/v1/documents/:id/versions?cursor=&limit=` -> `{ items, nextCursor }`, descending `(createdAt,id)` order, default 20/max100.
- `GET /api/v1/documents/:id/versions/:versionId` -> metadata plus full title/content/schema snapshot.
- `POST /api/v1/documents/:id/versions` body `{ baseRevision }` -> checkpoint metadata; repeat unchanged checkpoint returns existing version.
- `POST /api/v1/documents/:id/versions/:versionId/restore` body `{ baseRevision }` -> existing generated DocumentResponseDto with incremented revision.
- Snapshot metadata `{ id, documentId, revision, contentSchemaVersion, title, actorId, source, reason, summary, createdAt }`; source currently server-assigned `web`; reason initial/interval/checkpoint/before-restore/restore. Snapshot retains complete title/content. No user-visible named versions yet.

- [x] **Step 1: Write RED tests** for changed-content five-minute policy, deduplication, current-revision checkpoint, immutable versions, foreign workspace denial and restore conflict. Include a real PostgreSQL transaction test that verifies restore refreshes links/search/assets and preserves pre-restore content.

```ts
expect(restored.revision).toBe(current.revision + 1);
expect(restored.content).toEqual(selectedVersion.content);
expect(restored.parentId).toBe(current.parentId);
expect(history.some(v => v.reason === 'before-restore')).toBe(true);
// Stale baseRevision must leave document, versions and projections unchanged.
expect(conflict.status).toBe(409);
```

- [x] **Step 2: Run version tests to record RED.** Use existing API/Web Vitest configurations; integration suite gets its own disposable schema/database.
- [x] **Step 3: Implement checkpoints in document-write transactions and explicit version commands.** Snapshot title/content/schema only when changed according to the above policy; no version pruning. Restore must verify selected version belongs to current document/workspace, atomically record current content, CAS-update through domain behavior, and regenerate all projections. Add a quiet history tab with timestamp/summary list, read-only selected version preview, explicit confirmation to restore, and visible conflict/error feedback. Flush pending edits before checkpoint/restore; on flush failure/conflict do not proceed. Refresh controller and query cache from the returned document rather than silently overwriting unsaved local input.
- If the current editor has unfinished uploads, disable restore with an explanation to finish or remove them first. Do not silently dispose transient file bytes while hydrating a historical snapshot. Cover this Task2/Task3 boundary with a focused UI test.
- Preserve headings, lists, code and assets in the read-only version preview using the existing editor renderer, with a distinct accessible label and without editable controls/upload inputs. A compact scrollable preview is sufficient; no diff engine is required.

```ts
// UI boundary, using the existing save controller lifecycle:
await controller.flush();
// Proceed only if its state is saved and the acknowledged revision is current.
// Freeze editing during the confirmed restore request, preserve state on failure,
// then hydrate the returned document and invalidate history/tree/backlink queries.
```

- [x] **Step 4: Run GREEN policy/controller/UI tests and real PostgreSQL restore tests.** Browser E2E creates checkpoint A, changes to B, previews A, restores A, reloads and verifies A plus retained B history. Include one stale-revision restore with no data loss. Do not rerun unrelated browser specs while iterating.
- [x] Verify the live outline updates after heading edits/restores, empty content has no fabricated headings, and selecting a heading uses its stable blockId.
- [x] **Step 5: Self-review and locally commit.** `git commit -m "feat(knowledge): add version history and safe restore"`.

## Task 4: Production deployment and recoverable backups

**Files:**
- Create `compose.production.yaml`, `.env.production.example`, `ops/Caddyfile.production`.
- Create `ops/backup.Dockerfile` and an on-demand Compose operations profile with Node and compatible PostgreSQL17 client tools. Run the same backup/restore scripts inside the internal Compose network with the asset volume and an explicitly configured backup directory mounted; do not expose the database port just to make backup commands usable.
- Adjust local-only HTTP Compose mode if needed so WebKit can retain its session: production remains HTTPS/Secure cookies; local development may run the built API with `NODE_ENV=development`, never weaken production cookie defaults.
- Modify API/ops Dockerfiles only as needed to persist assets and run production topology.
- Create `scripts/backup.mjs`, `scripts/restore.mjs`, shared `scripts/backup-format.mjs`, and `scripts/backup.test.mjs`.
- Create `scripts/restore-smoke.mjs` and `docs/operations.md`; update README and phase acceptance report.

**Interfaces:**
- `node scripts/backup.mjs --output <new-directory>` consumes `DATABASE_URL`, `ASSET_STORAGE_PATH`, optional `PG_BIN_DIR`; uses `pg_dump --format=custom` without logging credentials.
- Output: `database.dump`, `assets/`, `manifest.json` with format version1, timestamp, migration ledger entries, and SHA-256/size for dump and every relative asset path.
- `node scripts/restore.mjs --input <backup-directory>` consumes `RESTORE_DATABASE_URL`, `RESTORE_ASSET_STORAGE_PATH`, optional `PG_BIN_DIR`. Refuse a nonempty database/asset destination; never drop or overwrite user data.
- Deployment docs use a maintenance window for coordinated backup: stop API writers, keep PostgreSQL available, snapshot database and assets, restart API. Binary files are immutable; no GC runs during backup.
- Document both native invocation and the operations-profile invocation. Restore instructions start only an empty destination PostgreSQL/asset volume before restoring; they must not run migrations or bootstrap into the destination first, since the restore command correctly refuses a nonempty target.

- [x] **Step 1: Write RED format tests** for checksum/size verification, missing files, path traversal, unknown format, and refusal to overwrite nonempty destinations. Test argument parsing and subprocess failure without credentials in diagnostics.

```js
assert.equal(manifest.formatVersion, 1);
assert.ok(manifest.files.some(file => file.path === 'database.dump'));
await assert.rejects(verifyBackup(corruptBackup), /checksum/i);
await assert.rejects(restoreInto(nonemptyTarget), /empty/i);
```

- [x] **Step 2: Run `node --test scripts/backup.test.mjs` and capture RED.**
- [x] **Step 3: Implement backup/restore using Node built-ins plus installed pg tools.** Use spawn argument arrays and environment for secrets. Verify all manifest paths and hashes before restoring, stage assets before moving into the empty destination, and fail visibly on subprocess errors. Production Compose requires supplied secrets/origin, persists asset/PostgreSQL/Caddy volumes, exposes only Caddy HTTP/HTTPS, and configures restart/healthchecks. Development Compose defaults may remain explicitly local-only. Document tested native deployment and Docker prerequisites separately.
- [x] **Step 4: Run GREEN unit tests and a real restore smoke test.** Create source and destination disposable databases/directories. Seed a document, internal link, tag/search row, asset file/reference and version; run actual pg_dump/pg_restore and verify exact content, history and file hashes in the destination. If Docker responds, build/start a uniquely named Compose project and repeat HTTP smoke; otherwise record Docker as NOT RUN, never infer success from YAML parsing.
- [x] **Step 5: Self-review and locally commit.** `git commit -m "feat(ops): add production deployment and verified backup restore"`.

## Final acceptance

- [x] Run affected workspace checks/build/tests once after all tasks; regenerate OpenAPI and ensure no drift.
- [x] Run all browser specs on production Web/API artifacts with fresh PostgreSQL and asset directories. All seven scenarios passed in Chromium and WebKit; final test-only navigation-readiness corrections were rechecked in both engines on fresh databases. See the report for the separate batch runs and retained failures.
- [x] Inspect real screenshots at desktop/mobile and exercise image upload, history restore and normal editing. Record remaining physical Safari/IME/performance acceptance honestly.
- [x] Run one whole-Phase-3 review and fix concrete issues in one bounded wave. The controller verifies and merges completed slices into local main, preserving unfinished work in its development worktree. Do not push remotely.

Phase3 code/native/browser acceptance is complete. Actual Docker/Compose/Caddy startup remains NOT RUN and is still a product release gate; native restore does not substitute for it. Local-main integration is recorded separately in the acceptance report.
