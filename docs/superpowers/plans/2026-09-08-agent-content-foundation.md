# Agent content foundation implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Let a second client safely read and atomically edit document blocks without a browser.
**Architecture:** Pure operations in packages/editor feed the existing document transaction adapter. Authenticated HTTP adapters expose preview/apply/read; Web coordinates external revisions with local drafts.
**Tech Stack:** TypeScript, Zod, ProseMirror content schema, NestJS, Drizzle, PostgreSQL, React, Vitest.
**Spec:** ../specs/2026-09-08-agent-content-foundation.md

## Global constraints
Use Node >=22.22 and corepack pnpm pinned by package.json. Preserve JSON authority, content versions, block IDs, session checks, immutable assets and the existing projection write boundary. Do not operate on production or concurrent main changes. Tests use an isolated database only.

### Task 1: Pure block operations
Files: packages/editor/src/content-operations.ts; packages/editor/src/index.ts; packages/editor/tests/unit/content-operations.test.ts.
- [x] Write tests for insertion into root/nested containers, content/attribute update, move, subtree deletion and unchanged original after a late failing operation.
- [x] Run focused Vitest and observe missing implementation failure.
- [x] Implement the exact operation union and function in the spec, with stable IDs and structured errors. Reject invalid IDs/ancestry; run existing final schema validation.
- [x] Add image/diagram paired-reference and duplicate-ID tests; run editor tests/check and scoped review.

### Task 2: Public changes and block-read API
Files: knowledge/application/document-changes-port.ts, document-changes-service.ts; interfaces/http/document-changes.controller.ts, document-changes.dto.ts; knowledge.module.ts and tokens; relevant HTTP/unit tests.
- [x] Define the exact request/result/port contracts in the spec. Service consumes ActorContext, DocumentRepository, DocumentChangesPort.
- [x] Test read/preview/apply authorization, schema limits, code/index errors and idempotency conflicts with a fake port.
- [x] Add GET documents/:id/blocks, POST documents/:id/changes/preview and POST documents/:id/changes; use the existing guard/actor/filter conventions.
- [x] Generate OpenAPI/types after integration and validate generated union contracts.

### Task 3: Transactional changes, audit and history
Files: db/schema.ts and new migration; drizzle-document-write-adapter.ts; document-version.ts and version DTO; PostgreSQL integration tests.
- [x] Reproduce missing transactional changes through integration tests using a new dedicated DB.
- [x] Implement DocumentChangesPort.change in the existing adapter. Lock before current read; check idempotent result before revision; validate all resources for preview and commit; reuse persistInTransaction.
- [x] Add immutable audit table with canonical request digest and original response; record before/after history under server-assigned api source. Keep one revision per batch.
- [x] Verify failed late operation/assets rolls back all state, concurrent identical retries execute once, differing key payload conflicts, stale different key fails, preview changes nothing.

### Task 4: External revision handling
Files: documents editing-session/controller hooks and affected Web tests, public capability documentation.
- [x] Inspect current refresh/conflict behavior and write regression cases for external revisions.
- [x] Adopt fresh server snapshot only when fully clean; dirty/upload/recovery paths retain local content and expose existing conflict coordination. Preserve draft-first ordering and avoid replacing undo state silently.
- [x] Verify browser interaction when behavior changes, document the new API and limitations.

### Task 5: Branch verification and review
- [x] Run affected checks, real dedicated DB integration, generated contracts, build/artifact/tooling.
- [x] Review complete diff against 1a8902bc; fix actionable findings and recheck affected cases.
- [x] Leave isolated branch ready for review; report evidence and remaining integration boundaries.

## Verification and integration notes

- Full uncached Turbo test/check/build: 14 tasks passed. API 354, Web 483, editor 189, API client 5 tests passed.
- Built API artifact: 4 passed; backup: 21 passed; tooling: 31 passed.
- Dedicated PostgreSQL integration verified transaction rollback, concurrent retries and revision conflicts. After extending the cases and fixing the initial-schema table inventory, the affected changes/schema run passed 11 tests; stronger asset-error assertions passed all 10 changes tests. Optional S3 cases were skipped because this isolated database run did not configure S3.
- Real Chromium external-revision fixture: 1 passed. This does not replace a live API plus browser end-to-end deployment test, WebKit, physical IME checks or production R2 validation.
- Independent review found no blocking issues; recursive OpenAPI node contracts and document wording were corrected.
- This branch adds migration 0003_document_changes. Concurrent work in the main checkout also adds a migration numbered 0003; reconcile the journal, snapshot and numbering before integration. Do not apply both branches blindly.
- Changes remain in the isolated worktree for review; no merge, push or production deployment was performed for this foundation.

## Main integration follow-up

On 2026-09-08, integrated main through 5ad6679f. Preserved main migration 0003_document_navigation and regenerated this change as 0004_document_changes with a combined snapshot. Previous migration-collision warning is resolved. Next-stage proposal: ../../agent-cli-roadmap.md.
