# Phase 1 Final Fix Report

## Scope

This wave fixes only the two Important final-review findings:

1. canonical JSON accepted by the API must be compatible with the exact Phase 1 Tiptap/ProseMirror schema;
2. IME composition must keep the newest local draft durable without starting or draining a network save until composition ends.

No Phase 2 nodes or page listing, title-validation UX, `Idempotency-Key`, dialog focus trap, bundle splitting, or other deferred capability was added. The SDD ledger was not modified.

## Finding 1: canonical schema/editor compatibility

### RED

Tests were added before the production change.

```text
corepack pnpm --filter @dontskb/editor exec vitest run src/content-schema.test.ts
# 1 file failed; 7 failed, 7 passed
# Future image/attachment/callout/internalLink nodes and highlight mark were accepted.
# Root text and bulletList -> paragraph structures were accepted.

corepack pnpm --filter @dontskb/api exec vitest run \
  src/modules/knowledge/interfaces/http/document.controller.e2e.test.ts
# 1 file failed; 1 failed, 5 passed
# The API returned 200 for bulletList -> paragraph content that the editor schema rejects.
```

The representative valid nested Phase 1 fixture already passed the independently constructed actual editor schema, isolating the failure to missing rejection at the canonical boundary.

### GREEN

- Removed the future `image`, `attachment`, `callout`, and `internalLink` node names and the future `highlight` mark from the Phase 1 canonical allowlist.
- Built one ProseMirror schema from the exact `createEditorExtensions()` set at the canonical boundary.
- After Zod shape, name, and stable `blockId` checks, `parseEditorDocument` now runs `schema.nodeFromJSON(document).check()` and wraps ProseMirror errors as `Invalid editor document: ...`.
- Added a representative nested Phase 1 fixture covering headings, inline marks/link/hard break, nested bullet/ordered lists, task list, blockquote, code block, and divider.
- Added an HTTP boundary regression for both rejection of editor-incompatible JSON and round-tripping API-accepted nested JSON through `parseEditorDocument`.

Focused evidence:

```text
editor content schema: 1 file passed, 14 tests passed
editor package:        2 files passed, 17 tests passed
API controller:        1 file passed, 7 tests passed
Web DocumentEditor:    1 file passed, 16 tests passed
```

The new runtime dependency initially made the existing API artifact test fail with `ERR_MODULE_NOT_FOUND: @tiptap/core`: the API bundle inlined `content-schema.ts` while blanket `--packages=external` removed its Tiptap runtime. The bundle now externalizes the installed API runtime packages explicitly while bundling the aliased editor schema implementation and its Tiptap dependencies. The production artifact is `807.9 kB`, starts under Node 22, and serves liveness (`1/1` artifact test passed).

Runtime imports remain acyclic: `content-schema -> create-editor-extensions -> block-id`; `block-id` imports editor content types with `import type`, so it has no runtime edge back to `content-schema`.

## Finding 2: IME composition/autosave orchestration

### RED

Tests were added before `SaveController` or `DocumentPage` changed.

```text
corepack pnpm --filter @dontskb/web exec vitest run \
  src/features/documents/save-controller.test.ts
# 1 file failed; 2 failed, 12 passed
# SaveController had no pause/resume boundary.

corepack pnpm --filter @dontskb/web exec vitest run \
  src/features/documents/document-page.test.tsx
# 1 file failed; 1 failed, 9 passed
# After a 1600 ms composing pause, the API had already received one PATCH.
# The composing content had been written through the draft repository before that assertion.
```

The component RED used the real `DocumentEditor`, composition/input DOM events, `DocumentPage`, `SaveController`, an observable draft-repository boundary, and fake timers. React timer advances were wrapped in `act`; the final RED output contained no act warning.

### GREEN

- Added explicit `SaveController.pause()` / `resume()` orchestration.
- `pause()` cancels an armed idle timer but does not suppress `edit`; composing updates still replace and persist the latest draft.
- Draft persistence never schedules while paused. `resume()` arms the 800 ms idle save only when the current draft is durable; if its write is still pending, the existing edit continuation schedules after durability.
- `flush()` does not start a paused pending edit. If an older request is already active it may finish, but the drain loop checks the pause boundary again before starting another request.
- `DocumentPage` now connects `DocumentEditor.onCompositionChange` to the controller boundary.
- A concurrency regression proves request A may finish and rebase composing draft B to the acknowledged revision, while B remains unsent for another 1600 ms; after resume plus 800 ms, B is sent once against the new revision and maximum network concurrency remains one.

Focused evidence:

```text
SaveController: 1 file passed, 14 tests passed
DocumentPage:   1 file passed, 10 tests passed
```

The DocumentPage regression proves a composing update is still written through the same draft port used by production `DraftStore`; the existing `DraftStore` suite independently verifies that port against real Dexie/fake-indexeddb transactions.

## Fresh full verification

```text
CI=true TURBO_FORCE=true corepack pnpm check
# 5/5 tasks successful; 0 cached

CI=true TURBO_FORCE=true corepack pnpm test
# 5/5 tasks successful; 0 cached
# @dontskb/editor: 17 passed
# @dontskb/api-client: 1 passed
# @dontskb/api: 22 passed, 7 environment-gated auth tests skipped; Node artifact 1 passed
# @dontskb/web: 66 passed

CI=true TURBO_FORCE=true corepack pnpm build
# 4/4 build tasks successful; 0 cached

git diff --check
# exit 0
```

The full Web run retains the pre-existing Dexie database-connection cleanup messages. The Web build retains the explicitly deferred large-chunk warning (`1,192.28 kB` minified / `367.73 kB` gzip). Neither warning was introduced as a new product feature or hidden.

## PostgreSQL, Compose, smoke, and browser evidence

- The pre-existing PostgreSQL container stayed healthy and its data volume was neither reset nor torn down. It has no host-published port, so the real repository integration test was not run: doing so from the host would require recreating PostgreSQL or creating a new test container, both excluded by this wave's instructions.
- Non-escalated `docker compose up -d --build` failed immediately because Buildx could not update its activity file outside the sandbox. The approved escalated run built the latest API, Web, migrate, and Caddy images successfully. Docker Desktop then reproduced its known first-start Engine hang; bounded requests were terminated rather than restarting Desktop.
- After bounded retries, migration exited `0`, the rebuilt API was healthy, and the rebuilt Web ran. The temporary `dontskb-gateway-e2e` that previously held port 8080 was explicitly authorized for removal; it was recreatable and no database/API/Web container or volume was removed with it.
- Standard Caddy subsequently started, but Docker Desktop retained a stale host port-proxy state: its `HostConfig.PortBindings` requested 8080 while `NetworkSettings.Ports` was empty and `docker port` reported no public port. Final standard `bash scripts/smoke.sh` therefore exited `56` with `Recv failure: Connection reset by peer`. This is an environment verification gap, not reported as green.
- The same rebuilt Caddy image on a fresh temporary 18080 mapping returned success for `/health/live`, DB-backed `/health/ready`, and `/` (manual smoke exit `0`). The test bootstrap completed against the retained database and created the owner/personal workspace.
- Playwright first required the expected macOS sandbox escalation. Through 18080 it then reached the real login endpoint, where Better Auth correctly rejected the nonconfigured origin (`Invalid origin: http://localhost:18080`) because the standard API image is configured for `APP_ORIGIN=http://localhost:8080`. Further Docker port-proxy retries remained unstable, so this run was stopped and is not claimed as a passing browser acceptance.
- All temporary final-verification API/gateway containers were removed after the bounded attempts. No PostgreSQL container or volume was removed.

## Files changed

- `packages/editor/src/content-schema.ts`
- `packages/editor/src/content-schema.test.ts`
- `apps/api/package.json`
- `apps/api/src/modules/knowledge/interfaces/http/document.controller.e2e.test.ts`
- `apps/web/src/features/documents/save-controller.ts`
- `apps/web/src/features/documents/save-controller.test.ts`
- `apps/web/src/features/documents/document-page.tsx`
- `apps/web/src/features/documents/document-page.test.tsx`
- `.superpowers/sdd/2026-09-05-phase-1-editor-vertical-slice/final-fix-report.md`

## Self-review and remaining explicit limitations

- No future editor extension or Phase 2 content type was added; future canonical names remain rejected until their real editor extensions exist.
- Slash commands, selection toolbar, stable block IDs, external synchronization, conflict handling, storage errors, and unload protection retain their existing focused and full-suite coverage.
- Composition tests use real Tiptap transactions/events in jsdom but synthetic composition events; a real Chinese IME hand check remains part of browser acceptance.
- Real PostgreSQL repository integration and this wave's real-stack Playwright flow remain unverified for the environment reasons above; no success is inferred from prior runs.
- Deferred without change: divider successor paragraph, semantic JSON key-order equality, dialog focus trapping, Web bundle splitting, title-validation UX, `Idempotency-Key`, Phase 2 page listing/tree data, images/attachments, callouts, internal links, and highlight.
