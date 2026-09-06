# R2 Direct Assets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Upload and read private attachments directly from a configurable S3-compatible R2 bucket while preserving ownership, validation, immutable history and recoverability.

**Architecture:** NestJS authorizes upload intents and GET URLs, browsers transfer bytes with isolated unsigned fetch, and S3 storage adapts existing asset ports. Upload completion validates actual immutable bytes before inserting active metadata. Local storage remains an explicit development/test adapter.

**Tech Stack:** Existing NestJS/Drizzle/PostgreSQL, React, AWS SDK v3 S3 client and request presigner, Vitest/Playwright, local S3-compatible verification service.

**Spec:** `docs/superpowers/specs/2026-09-06-r2-direct-assets-design.md`.

## Status as of 2026-09-06

Tasks 1–3 implementation, local S3/PostgreSQL/operations checks and focused Chromium/WebKit S3 flows are complete at `3f71e94e`, `e4cee93f` and `0d1d70a2`. The final whole-branch review identified a bundled fix wave; its final commit verification, scoped re-review and local integration remain pending. Task 3 Step 5 stays open for that controller acceptance, even though its earlier local checks and implementation commit are complete. The [phase report](../reports/2026-09-05-phase-4-editor-quality.md) separates pre-fix measurements from final acceptance. Real Cloudflare R2 remains a deployment gate because credentials have not been supplied, not a blocker for the authorized code/local verification.

## Global Constraints

- Header JWT only for application API; never send application Authorization or cookies to S3. Never log presigned URLs, credentials or raw authenticated request data.
- Preserve stable assetId in canonical JSON, workspace ownership, original file bytes, 20 MiB limit, existing MIME/content/UTF-8/JSON validation, server-computed SHA-256 and immutable history.
- Upload TTL defaults to 600 seconds; read TTL defaults to 300 seconds; configurable within 60–3600 seconds. Private bucket, S3 endpoint URLs, no Worker/custom-domain/public-read dependency.
- Pending objects cannot be referenced/read until completion. Signed PUT includes Content-Type and If-None-Match '*'; completion and cleanup must not invalidate active objects.
- Only tests/ directories contain tests. Keep Domain pure and generated OpenAPI types authoritative. Add incremental migrations; do not rewrite 0000_init or daily data.
- User has no R2 credentials yet and explicitly authorized code plus local verification. Report actual local S3/PostgreSQL/browser evidence separately from real R2 deployment acceptance.

## Task 1: S3 storage, upload lifecycle and access API

**Files:**
- Modify `apps/api/src/modules/assets/domain/asset-storage.ts`, `asset.ts`, `asset-repository.ts` where their contracts need extension; `application/asset-service.ts`, `assets.module.ts`, HTTP controller/DTO/filter, and `apps/api/src/db/schema.ts`.
- Create focused domain/application/infrastructure files for upload-intent persistence and S3 configuration/storage; a Drizzle migration under `apps/api/src/db/migrations/`.
- Add `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` to API dependencies with pinned resolved versions; root lockfile only.
- Add tests under `apps/api/tests/unit/modules/assets`, `tests/http/modules/assets`, `tests/integration/modules/assets`; generated `packages/api-client/openapi.json` and `src/schema.d.ts`.

**Public interfaces:**
```ts
// POST /assets/uploads JSON -> 201
interface InitiateAssetUpload { filename: string; mimeType: string; size: number }
interface AssetUploadGrant { assetId: string; uploadUrl: string; method: 'PUT'; headers: Record<string,string>; expiresAt: string }
// POST /assets/uploads/:id/complete -> existing AssetResponseDto, idempotent
// POST /assets/access body { assetIds: string[] } -> 200
interface AssetAccessBatch { assets: Array<{ id: string; url: string; expiresAt: string }> }
```
local mode retains POST multipart `/assets` and protected GET `/:id/content`. Expose storage capability through authenticated GET `/assets/config` returning `{ directUpload: boolean }`, so Web chooses the correct upload path without interpreting errors as capability. Existing server `download` works on either storage. S3 mode may retain authenticated multipart server upload for existing CLI/test clients, writing immutable S3 objects and applying identical validation.

- [x] **Step 1: RED behavior tests.** Add tests that fail for the missing lifecycle and direct storage: missing/foreign upload yields 404, unsupported filename/type and size rejected before intent creation, no-object completion rejected, actual size/type mismatch rejected, valid completion returns active metadata, duplicate and concurrent completion returns the same immutable object, expired cleanup cannot delete completed assets. Mock only the port at application tests; S3 adapter is exercised against HTTP service in integration tests.
```ts
expect(await service.completeUpload(actor, grant.assetId)).toEqual(firstMetadata);
expect(await repository.findById(otherWorkspace, grant.assetId)).toBeNull();
expect(() => validateAssetUpload({filename:'fake.png',mimeType:'image/png',bytes:new TextEncoder().encode('not png')})).toThrow();
```
- [x] **Step 2: Observe RED and implement ports/config.** Record commands/failures before adding missing behavior. Parse explicit local/s3 driver and required config; reject insecure remote endpoint and missing credentials in s3 mode. Use AWS SDK signer with supplied headers included in SignedHeaders; endpoint is server-configured, keys generated by server. Bound S3 response reads to MAX_ASSET_SIZE_BYTES even when HEAD metadata lies, and preserve conditional read ETag.
```ts
new PutObjectCommand({ Bucket: config.bucket, Key: objectKey, ContentType: mimeType, IfNoneMatch: '*' });
new GetObjectCommand({ Bucket: config.bucket, Key: objectKey, IfMatch: etag });
```
- [x] **Step 3: Implement persistence and HTTP.** New pending upload table stores workspace/user/id/key/name/type/expected size/created/expiry. Activation is a DB transaction coordinating pending state and unique asset insert; cleanup after expiry plus grace locks only pending records. Return generic sanitized errors, no upstream request details. Upload intent and read responses no-store. Read batch deduplicates and caps 100 entries and fails whole batch on any unavailable/foreign asset. Keep existing multipart clients functional.
- [x] **Step 4: GREEN and actual S3/PostgreSQL checks.** Generate OpenAPI and run asset unit/HTTP tests plus types. On local S3, verify actual signed PUT/GET, raw bytes, altered/missing signed header rejection, second PUT rejection, expiry rejection, canonical SHA-256, tenant checks and completion/cleanup concurrency against separate test DB. No AWS credential bypass or signature-insensitive mock qualifies. Label service-specific/R2-only behavior honestly.
- [x] **Step 5: Self-review and commit** `feat(assets): add private S3 upload grants and access URLs`; record evidence and exact contracts for Web/operations tasks.

## Task 2: Browser direct upload/read and history integration

**Files:** Modify `apps/web/src/features/assets/asset-api.ts`, `asset-content.ts`, `asset-upload-controller.ts`, asset node views and current document/history resource consumers as necessary. Add focused access cache/helper files; tests in matching `apps/web/tests/unit/features/assets`; E2E `apps/web/tests/e2e/direct-assets.spec.ts`.

**Consumes:** Task1 generated `GET /assets/config`, `POST /assets/uploads`, `POST /assets/uploads/:id/complete`, `POST /assets/access`, unchanged metadata; keep `AssetApi.upload(file, signal)` interface so editor upload placement remains unchanged.

- [x] **Step 1: RED browser behavior tests.** Assert direct upload makes authenticated initiate, foreign-origin raw PUT without JWT/cookies, authenticated complete, and resolves only after completion; aborted upload never inserts node. PUT412 after a lost response calls complete rather than overwrites. Failed retry requests fresh grant. Existing local capability uses multipart. Read expiry/abort/401 cannot resurrect images after logout; copied/downloaded file names and bytes unchanged.
```ts
expect(s3Request.headers.has('authorization')).toBe(false);
expect(s3Request.credentials).toBe('omit');
expect(savedNode.attrs.assetId).toBe(completed.id);
expect(JSON.stringify(savedNode)).not.toContain('X-Amz-');
```
- [x] **Step 2: Observe RED and implement upload adapter.** Load storage capability via authenticated API, cache per authenticated context (clear on logout). Preserve content type and signed headers exactly, use raw File not FormData on direct PUT, preserve AbortSignal and friendly safe error text. Completion is part of upload pending state, including mapped editor placement and departure checks.
- [x] **Step 3: Implement resource access.** Request access via authenticated generated client, cache grants in memory until safely before expiresAt, deduplicate concurrent requests. Same-origin relative local content uses existing authenticated fetch; cross-origin grant fetch gets no JWT/cookies. Resolve images/downloads to managed Blob URLs, preserving existing cleanup and readonly history. On a non-abort transport/expired grant failure, reacquire once; 401/logout abort stops retry. No string matching only status errors leaking URLs.
- [x] **Step 4: GREEN + real Chromium/WebKit.** On separate DBs and local S3 buckets upload PNG/text via UI, inspect actual S3 traffic has no app auth, verify bytes, edit while upload pending, reload, history preview/restore, expired-grant reacquisition and logout UI cleanup. Rerun focused local-mode existing resource regressions too.
- [x] **Step 5: Self-review and commit** `feat(web): upload and read private assets with presigned URLs`.

## Task 3: Recoverable S3 operations and deployment documentation

**Files:** `scripts/backup.mjs`, `restore.mjs`, `backup-format.mjs`, new focused S3 operations helper; root package dependencies if Node scripts need AWS imports, `ops/backup.Dockerfile`, `compose.yaml`, `.env*.example`, `docs/operations.md`, `docs/testing-and-environments.md`, README resource diagrams and AGENTS resource wording; tests under `tests/operations` and `tests/tooling`.

**Consumes:** Task1 immutable object keys and S3 environment configuration; pending upload objects are not active attachments, but interrupted intent objects present in DB backup must never be accidentally activated after recovery without validation. Preserve existing portable backup manifest; optional storage metadata must be explicit and backward compatible.

- [x] **Step 1: RED backup/restore tests.** An S3 backup contains exactly active asset bytes referenced by DB metadata including assets used in historical snapshots; corrupted bytes fail checksum. Restoration rejects nonempty DB or target prefix and must not overwrite any object; staged/uploaded partial failure never reports success. Include local archive compatibility.
```js
assert.equal(hash(restoredAttachment), originalSha256);
await assert.rejects(restoreToOccupiedPrefix(), /empty/i);
```
- [x] **Step 2: Implement storage adapter for archive operations.** Under documented write-maintenance window, gather immutable active inventory and copy bytes to backup assets using canonical relative storage keys; verify byte counts/hash. Restore validates entire manifest first, checks empty target, uses conditional create-only S3 writes and verifies resulting files/migration ledger. Respect endpoint/secret parsing and redact errors. Keep direct local functions and old CLI usage backward compatible. Do not silently delete failed target data: report remediation clearly.
- [x] **Step 3: Add explicit expired-intent cleanup entrypoint.** Only pending intents beyond expiry plus grace, lock/recheck against completion, delete exact recorded key then retire intent idempotently. Tests show no wildcard deletion or touch of active/unrelated prefix. Provide dry-run count and deliberate execute flag, no scheduled background automation.
- [x] **Step 4: Integrate config and docs.** Compose/operations image supports configured S3 driver; local development remains usable without real R2 secrets. Document bucket CORS PUT/GET/HEAD, content-type/if-none-match permitted headers, private access, short URL lifetimes, extra validation read, signature-safe diagnostics, no automatic local-data migration, and separate R2 acceptance steps. Update AGENTS statement that forbids all credentials in URLs to distinguish approved short-lived object grants from forbidden application JWT/query credentials.
- [ ] **Step 5: GREEN and final checks.** Run backup/tooling tests, real local-S3 + PostgreSQL backup and empty-target restore, full force test/check/build and affected browser flows. Final independent review, local commit(s); no remote push/deploy. Report missing real R2 acceptance explicitly.
