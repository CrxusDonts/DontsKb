# Workspace Portability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Provide a usable Markdown-plus-attachments download of the personal knowledge base, separate from the complete PostgreSQL runtime backup.

**Architecture:** An authenticated API application service assembles a read-only workspace export through a snapshot read port and the existing Assets application service. Web downloads the archive through the public API. Reuse Phase4's Markdown codec; do not introduce a second conversion engine or an import/sync platform.

**Tech Stack:** Existing NestJS, TypeScript, Drizzle/PostgreSQL, React, generated OpenAPI client, Vitest/Playwright; pin API-only `fflate@0.8.3` for ZIP packaging. Its official [documentation](https://github.com/101arrowz/fflate#usage) provides ZIP APIs; its [package metadata](https://github.com/101arrowz/fflate/blob/master/package.json) declares the version and MIT license (checked2026-09-05). Do not load the ZIP implementation in the production Web bundle.

**Spec:** `docs/superpowers/specs/2026-09-05-dontskb-product-architecture-design.md`, sections7,8,12,14.2 and19. Execute after the Phase4 Markdown codec is implemented and reviewed. This is a plan only, not a claim that export exists.

## Global Constraints

- PostgreSQL 中的 Tiptap/ProseMirror JSON 是标准内容；Markdown 是交换格式。
- Domain 不依赖 NestJS、Drizzle、HTTP、环境变量或具体存储实现。
- Web、未来 CLI、移动端和 Agent 都调用公开 API，不直接连接数据库或复用 Nest 内部服务。
- No writes to documents, revisions, history, links, tags or asset bytes during export.
- Derive workspace identity exclusively from authenticated ActorContext; no workspace selector in the export request.
- Preserve the quiet writing workspace, pending uploads, local drafts and ordinary save/undo behavior.
- No public share links, remote storage, server jobs, export database table, scheduled export, import wizard or CLI implementation in this plan.
- Implementers do not merge or push. The controller merges verified slices into local main; all runtime fixtures are disposable.

## Export contract and deliberate limits

`GET /api/v1/exports/workspace` returns `application/zip`, `Cache-Control: no-store` and an attachment filename `dontskb-export-<UTC-date>.zip`. It exports saved server content; Web must explicitly flush its current page before initiating the download and explain that unfinished uploads/offline drafts are not included.

ZIP entries:

- `README.md`: readable export index and explanation of scope/warnings.
- `documents/<documentId>.md`: title followed by converted content, including both active and trashed current documents. Use UUID filenames to avoid title collisions, platform filename rules and path traversal. The index displays the real Unicode title and tree relationship.
- `assets/<assetId>/<safe-original-filename>`: each asset referenced by an exported current document once, with exact original bytes.
- `manifest.json`: `formatVersion: 1`, UTC `createdAt`, document identity/title/parent/status/revision/content-schema version/tags/path, asset identity/original filename/export path/size/SHA-256, and per-document conversion warnings.

This is current-content portability, not a full backup: omit credentials/sessions, search indexes, version-history snapshots and unreferenced files. Full history and orphan assets remain in the Phase3 backup. Internal document links target relative exported Markdown paths. For a link to a specific block, retain the document link and emit a `LOSSY_FORMAT` warning because Markdown cannot reliably preserve the editor's block addressing. Links to a missing/unexported document remain readable text with an explicit warning; never emit a broken application-only URL without telling the user.

The first implementation assembles one ZIP in memory, with a visible256MiB uncompressed aggregate limit across generated Markdown/manifest and referenced asset bytes. Enforce the running size before retaining each payload; reject with413 `EXPORT_TOO_LARGE`, never truncate or silently omit files. This bounded personal-workspace limit keeps the implementation small; streaming large exports is later optimization, not an implied success for oversized workspaces. Missing or mismatched asset bytes fail the whole download visibly rather than returning an apparently complete archive.

## Task 1: Authenticated portable archive API

**Files:**
- Create `apps/api/src/modules/exports/application/workspace-export-port.ts`, `workspace-export-service.ts`, `workspace-export-service.test.ts` and `export-paths.ts` with tests.
- Create `apps/api/src/modules/exports/infrastructure/drizzle-workspace-export-reader.ts` and its PostgreSQL integration test.
- Create `apps/api/src/modules/exports/interfaces/http/workspace-export.controller.ts`, its HTTP tests, `export-problem-details.filter.ts`, and `exports.module.ts`.
- Modify `apps/api/src/app.module.ts`, `apps/api/package.json`, lockfile, OpenAPI JSON and generated client schema.
- Reuse `AssetService.download(actor, id)` from exported `AssetsModule`; do not reach into asset disk paths from the controller or export application service.

**Interfaces:**

```ts
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import type { EditorDocument, ContentSchemaVersion, ConversionWarning } from '@dontskb/editor';
export type ExportDocument = {
  id: DocumentId; title: string; parentId: DocumentId | null;
  status: 'active' | 'trashed'; revision: number;
  content: EditorDocument; contentSchemaVersion: ContentSchemaVersion;
  tags: readonly string[];
};
export interface WorkspaceExportReader {
  readSnapshot(workspaceId: WorkspaceId): Promise<readonly ExportDocument[]>;
}
export type ExportWarning = ConversionWarning & { documentId: DocumentId };
export type WorkspaceExport = { filename: string; bytes: Uint8Array };
// WorkspaceExportService.create(actor: ActorContext): Promise<WorkspaceExport>
// documentExportPath(id: string): string -> documents/<id>.md
// assetExportPath(id: string, filename: string): string -> assets/<id>/<safe filename>
```

- [ ] **Step1: Write focused RED tests.** Export two documents with the same Chinese title, nested parent metadata, active/trashed status, one shared attachment, an internal document link, a block link and a warning-producing callout/highlight. Unzip the returned bytes and compare entries and actual bytes. Cover401 unauthenticated, foreign-workspace exclusion, empty workspace, missing file, unsafe filename normalization and the aggregate limit; no mock-only ZIP assertion.

```ts
const files = unzipSync((await service.create(actor)).bytes);
expect(Object.keys(files).filter(path => path.startsWith('assets/'))).toHaveLength(1);
expect(files[assetExportPath(asset.id, asset.filename)]).toEqual(asset.bytes);
expect(strFromU8(files[documentExportPath(first.id)]!)).toContain(`./${second.id}.md`);
expect(JSON.parse(strFromU8(files['manifest.json']!)).documents).toHaveLength(2);
expect(await reader.readSnapshot(otherWorkspaceId)).toEqual([]);
```

- [ ] **Step2: Run the new focused service/path/controller tests and capture RED.** Use API Vitest paths under `src/modules/exports`; the PostgreSQL reader test uses a new disposable database migrated through the current schema, not an existing user's data.
- [ ] **Step3: Implement the read port, service and route.** Read document and tag rows from one PostgreSQL repeatable-read read-only transaction, scoped by workspace, then close the transaction before reading immutable asset files. Decode each document using its declared schema version and use the reviewed Phase4 codec. ZIP paths use forward slashes; strip filename path components/control characters, falling back to `attachment` when empty. Verify each downloaded asset's declared size/hash before including it. Reuse the existing authentication middleware/ActorContext decorator and RFC9457 response shape.

```ts
const documents = await reader.readSnapshot(actor.workspaceId);
const paths = new Map(documents.map(document => [document.id, documentExportPath(document.id)]));
// Each document is under documents/, so sibling links are ./<id>.md
// and asset links are ../assets/<assetId>/<safe filename>.
const archiveBytes = zipSync(entries, { level: 0 });
return { filename: `dontskb-export-${now().toISOString().slice(0, 10)}.zip`, bytes: archiveBytes };
```

- [ ] **Step4: Run GREEN, API/client checks and one real archive download.** Decode the ZIP with a separate reader (system `unzip -t` plus extracted fixture assertions), check readable Unicode titles, resolved relative document/asset paths, exact attachment hashes and unchanged source revisions/history. Regenerate OpenAPI and verify binary response metadata.
- [ ] **Step5: Self-review and commit** `feat(exports): provide authenticated markdown and attachment archive`.

## Task 2: Workspace download interaction and documentation

**Files:**
- Create `apps/web/src/features/exports/export-api.ts`, `export-workspace-button.tsx` and their tests.
- Modify `apps/web/src/features/workspace/workspace-shell.tsx`, `apps/web/src/features/documents/document-page.tsx` and covering tests to expose the action and pass the current-page save/upload gate.
- Create `apps/web/e2e/workspace-export.spec.ts`; update README and `docs/operations.md` with portability versus runtime-backup boundaries and the256MiB limit.

**Interfaces:**

```ts
export interface WorkspaceExportApi { download(): Promise<{ filename: string; blob: Blob }> }
// ExportWorkspaceButton props:
// api?: WorkspaceExportApi; beforeExport?: () => Promise<void>;
// disabledReason?: string; // explicit pending-upload/offline/conflict reason
// download uses generated-client GET /exports/workspace with binary parsing.
```

- [ ] **Step1: Write RED interaction tests.** The single workspace action is labeled `导出 Markdown 与附件`. Clicking it flushes the currently edited document once before starting the API request; a failed flush prevents download and preserves the draft. Pending upload/offline/conflict shows a reason rather than silently exporting stale content. Loading disables duplicate clicks; success downloads the server filename;413/server failure is visible and retryable. Creating and revoking the temporary download URL must not change the editor or undo history.

```ts
await user.click(screen.getByRole('button', { name: '导出 Markdown 与附件' }));
expect(beforeExport).toHaveBeenCalledTimes(1);
expect(download).not.toHaveBeenCalled();
flushGate.resolve();
await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
expect(editor.getJSON()).toEqual(contentBeforeExport);
```

- [ ] **Step2: Run the new focused Web tests and capture RED.** Match existing authenticated asset-download/client patterns, not a separate fetch/auth implementation.
- [ ] **Step3: Implement the compact action and save gate.** Place it in the existing workspace controls, not a new dashboard/settings system. Root/home export has no current-page flush. Loaded document export awaits the existing controller flush, then makes the public binary request; keep pending-upload and conflict warnings visible. Use a temporary object URL only for the returned ZIP Blob and revoke after the download has started. Restore focus predictably without stealing editor selection.

```ts
await beforeExport?.();
const result = await api.download();
const url = URL.createObjectURL(result.blob);
// Activate an attachment download with result.filename, then revoke the URL.
```

- [ ] **Step4: Run GREEN and actual Chromium/WebKit export E2E.** Create linked documents and upload an attachment through the UI/API, type an unsaved last sentence, trigger export and assert that sentence is in the downloaded Markdown. Read the downloaded ZIP, resolve exported links, compare attachment bytes, and inspect the export control/error feedback at375px. Recheck ordinary typing/undo after export. Run affected suites once.
- [ ] **Step5: Self-review and commit** `feat(web): download portable workspace archives`.

## Final acceptance and scope coverage

- [ ] One whole-plan review and one bounded fix wave, then merge verified work into local main without remote push.
- [ ] A fresh browser download opens independently of the running app; Markdown, manifest warnings, referenced attachments and same-title documents are complete.
- [ ] Reconfirm workspace isolation, no credential/history leakage, source revision stability and readable failure for the explicit size limit.
- [ ] This plan implements the export escape hatch in spec14.2. Full runtime recovery remains Phase3; rich editing/Markdown conversion remains Phase4. Write idempotency, document trash/restore commands and structured logs/metrics remain separate recorded release work, not silently treated as covered by this plan.
