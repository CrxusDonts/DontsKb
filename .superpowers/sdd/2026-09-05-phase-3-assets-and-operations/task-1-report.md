# Task 1 Report: Authenticated assets and canonical editor nodes

## Implemented

- Added the pure TypeScript asset model, upload policy, stable errors, repository port and binary storage port.
- Added `AssetService` with a server-generated asset id and independent storage key, 20 MiB service-side enforcement, allowed MIME/signature validation, SHA-256 hashing, binary-first persistence and workspace-scoped metadata/content reads.
- Added bounded multipart upload (`file` only, one file, 20 MiB), authenticated metadata/content endpoints, RFC 9457 asset errors, `nosniff`, and attachment disposition for non-images.
- Normalized UTF-8 multipart filenames at the HTTP adapter boundary only when Busboy's Latin-1 decoding produces a reversible mojibake candidate; already decoded Unicode and genuine Latin-1 names remain unchanged.
- Added local filesystem storage rooted at `ASSET_STORAGE_PATH` (default `./data/assets`) with UUID-only keys and non-overwriting writes.
- Added Drizzle asset persistence, `assets` and `document_asset_references` schema, migration `0006_assets.sql`, journal entry and generated full snapshot metadata.
- Added canonical Tiptap `assetImage` and `attachment` block atoms with validated metadata-only attributes; `blob:` preview URLs and upload state are rejected as unknown canonical attributes.
- Added asset-reference extraction, block-id registration, plain-text/search projection of asset labels and attachment filenames, and package exports.
- Document write preparation now always extracts asset references. The Drizzle write adapter validates every distinct reference in the document workspace after CAS and atomically replaces reference/link/search projections; legacy adapter callers may omit the list and receive an empty list.
- Added explicit 2 MiB JSON parsing in `configureHttpApplication`, preserving Better Auth handler registration before the parser and returning problem+json 413 beyond the limit.
- Regenerated `packages/api-client/openapi.json` and `src/schema.d.ts`.

## Files

- New asset module files under `apps/api/src/modules/assets/{domain,application,infrastructure,interfaces/http}` plus `assets.module.ts` and focused tests.
- New editor files `packages/editor/src/asset-references.ts`, `packages/editor/src/tiptap/asset-block.ts` and tests; updated schema, projections, block-id registration, extensions and exports.
- Updated `apps/api/src/app.module.ts`, `apps/api/src/main.ts`, `apps/api/src/db/schema.ts`, migration metadata, Knowledge document write service/port/adapter/filter and their tests.
- Updated generated API client OpenAPI/schema artifacts.

## RED evidence

- `pnpm --filter @dontskb/editor exec vitest run src/asset-references.test.ts` — 3 failed as expected: missing extractor and unknown `assetImage` node.
- `pnpm --filter @dontskb/api exec vitest run src/modules/assets` — failed as expected: missing asset domain/storage/repository/module plus missing OpenAPI paths.
- After registering minimal asset atoms, editor asset tests — 3 failed as expected for invalid UUID, blank filename and negative size, proving attribute validation was still absent.
- PostgreSQL repository/write-adapter focused run — 2 failed as expected because asset tables/schema were absent.
- `pnpm --filter @dontskb/api exec vitest run src/main.test.ts` — 2 failed as expected: 150 KiB rejected by Express's 100 KiB default and oversize errors were not problem+json.
- Document controller focused run — 1 failed as expected: missing asset references surfaced as HTTP 500 instead of stable 404.
- Asset controller unexpected-field test — 1 failed as expected: an extra multipart field was accepted before the bounded file-only policy.
- Real controller upload with `实栈附件.png` — 1 failed as expected with the exact persisted mojibake `å®æ éä»¶.png` before HTTP-boundary normalization.

## GREEN and final verification

- Focused editor nodes/references: 10/10; asset service/storage: 18/18; asset HTTP including Unicode filenames: 10/10; main parser: 3/3; document controller: 24/24; repository/write transaction: 6/6.
- Migration applied successfully to the fresh disposable `dontskb_assets_task1` PostgreSQL database; database was retained and not dropped.
- `pnpm --filter @dontskb/editor test` — 6 files, 40/40 passed.
- `pnpm --filter @dontskb/api test` — 23 files passed, 1 skipped; 167 passed, 7 skipped; production artifact build/start/liveness passed.
- `DATABASE_URL=postgres://dontskb@127.0.0.1:55439/dontskb_assets_task1 pnpm --filter @dontskb/api test:integration` — 7 files, 22/22 passed.
- `pnpm --filter @dontskb/api-client test` — 5/5 passed.
- Typechecks passed for `@dontskb/editor`, `@dontskb/api`, and `@dontskb/api-client`; `git diff --check` passed.

## Self-review and concerns

- Domain code has no Nest, Drizzle, HTTP, environment or storage implementation dependencies; ActorContext is the sole HTTP identity source.
- Public metadata does not expose `storageKey` or filesystem paths. Document reference checks are workspace-scoped and rollback CAS plus all projections on missing/foreign assets.
- Schema version 1 is additive and existing fixtures remain valid. Older unreleased clients will not render the two new node types; no general migration subsystem was added.
- Markdown conversion remains intentionally out of scope because no conversion library exists. Attachment filenames are nevertheless included in shared plain-text/search projections.
- Filesystem and PostgreSQL cannot share one transaction: a database failure after a successful binary write can leave an unreferenced recoverable file. No physical deletion/garbage collector was added, consistent with the release policy.
- Signature checks cover the approved formats but are not antivirus scanning, consistent with the implementation decision. Shared API/Vite processes were not restarted.
