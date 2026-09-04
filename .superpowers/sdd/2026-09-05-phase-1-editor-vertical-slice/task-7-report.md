# Task 7 Report: Autosave, IndexedDB Recovery and Conflict UI

## Status

Implemented the document save boundary end to end: canonical editor content is persisted to IndexedDB before an 800 ms idle save is armed, saves are serialized per document, optimistic revisions advance only from acknowledged responses, and drafts survive network or revision-conflict failures. The routed document page now loads through the generated API client, offers recovery before mounting the editor, and exposes the three approved conflict choices without structural auto-merge.

## RED evidence

Initial controller/store command:

```text
corepack pnpm --filter @dontskb/web test -- save-controller.test.ts draft-store.test.ts
```

Observed before implementation: exit 1. Vitest reported both suites failed to resolve `./draft-store` (and the controller import remained unavailable); the 23 pre-existing Web tests stayed green.

Subsequent focused RED checks were also observed before their implementations:

- `SaveController.dispose` and `SaveController.resolveConflict` produced three expected `TypeError: ... is not a function` failures.
- `document-page.test.tsx` failed to resolve `./document-page`, while the workspace status test failed because the shell still rendered static `Today` / `Saved` content.
- `app.test.tsx` failed because `DocumentWorkspace` still ignored the API-loaded title and route document ID.
- The acknowledged-cache regression failed with cached revision `3` and `Server content` when revision `4` and the locally acknowledged content were required.

## GREEN evidence

Final verification commands after the last source edit:

```text
corepack pnpm --filter @dontskb/web test -- save-controller.test.ts draft-store.test.ts
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web build
```

Final results:

```text
focused command: 9 test files passed, 42 tests passed, exit 0
full Web suite:  9 test files passed, 42 tests passed, exit 0
Web build:       TypeScript exit 0; Vite transformed 4,934 modules and built in 221 ms
```

The package test script is `vitest run`, so the brief's command with arguments after `--` still executes the complete Web suite. Direct Vitest focused runs were used during individual RED/GREEN cycles.

## Implemented behavior

- `DraftStore` is backed by Dexie and stores one latest canonical draft per document in IndexedDB.
- Its conditional deletion contract is explicit: `delete(documentId: string, draftRevision: string): Promise<boolean>`. `draftRevision` is a local unique acknowledgement token, separate from the server `baseRevision`; deletion returns `false` and preserves the row when a newer edit replaced the acknowledged draft.
- `SaveController.edit` queues draft writes in edit order, marks the document dirty immediately, and arms the idle timer only after the latest write is durable.
- The 800 ms timer coalesces edits. `flush` runs one drain loop, allowing at most one update request for a document at a time.
- Edits made while a request is in flight are persisted immediately and then sent by the same drain loop with the revision returned by the previous response.
- A successful response advances only the revision/acknowledgement baseline. The response body never replaces the controlled Tiptap content; the query cache is advanced with the exact local content that the server acknowledged.
- Non-conflict request failures enter `offline` and retain the draft. A generated-client HTTP 409 is mapped to `DocumentConflictError`, enters `conflict`, stops saves, and retains the draft.
- Disposal always clears the idle timer and may flush the already-persisted edit. The route-keyed page owns this lifecycle; there is no `beforeunload` dependency.
- A stored unacknowledged draft blocks editor mounting until the user chooses `恢复草稿` or `使用服务器版本`.
- Conflict actions are `保留为副本` (POST the latest local draft and navigate to the copy), `使用服务器版本` (refetch, intentionally replace the editor, and delete the matching draft), and `稍后处理` (dismiss only; state and draft remain conflicted).
- The workspace top bar reports `保存中`, `已保存`, `离线`, or `冲突`; the conflict status reopens a dismissed conflict dialog.
- The generated client uses the schema's existing `/api/v1/...` paths from the same-origin root, avoiding a duplicated `/api/v1/api/v1` prefix.

## Dependencies

- Runtime: `dexie@4.4.5`.
- Test: `fake-indexeddb@6.2.5`.

Both are recorded in `apps/web/package.json` and the root lockfile.

## Self-review

- Verified the controller's request payloads, exact 799/800 ms boundary, one-request maximum, returned-revision chaining, durable-write ordering, network and 409 branches, conditional deletion, disposal, and explicit conflict resolution.
- Verified `DraftStore` itself against `fake-indexeddb`, including a real transaction that refuses to delete a replacement draft.
- Verified `DocumentPage` with the real `DocumentEditor` and real Dexie store: recovery choices, non-overwriting success acknowledgement, query-cache baseline, conflict dismissal, copy creation/navigation, and deliberate remote-version replacement.
- Verified the OpenAPI adapter emits the versioned generated path and converts 409 responses to the controller's conflict boundary.
- Confirmed there is no structural merge logic, background sync framework, or generic state-machine dependency. `beforeunload` is now installed only while an edit exists solely in memory because IndexedDB has not protected it; it is removed after draft persistence and is not used for normal saving.
- `git diff --check` is included in the final pre-commit check.

## Concerns

- Dexie/fake-indexeddb uses host timers internally; globally freezing timers before a Dexie transaction causes the database operation to stall. Controller timing/concurrency tests therefore use a small observable in-memory implementation of the same draft port, while `DraftStore` tests and all document-page recovery/conflict integration tests use the real Dexie implementation. Production always uses `DraftStore`.
- The conflict/recovery dialogs have semantic dialog labels, autofocus, keyboard-accessible actions, and visible focus styles, but jsdom does not validate browser focus trapping or overlay interaction. A real-browser acceptance pass should verify focus containment/return and document switching while a save is in flight.
- Vite still reports the existing large-chunk warning. The final main bundle is about 1,154.55 kB minified / 354.41 kB gzip; route-level splitting remains later work.

## Commit

Commit message: `feat(web): protect document edits with autosave and drafts`

The immutable SHA is reported in the task handoff because a commit cannot contain its own hash.

---

## Fix round 1 (2026-09-05)

### RED evidence

The review findings were first captured as observable regression tests:

```text
controller + DraftStore RED: 3 failed, 41 passed
DocumentPage RED:            4 failed, 5 passed; 1 unhandled IndexedDB read rejection
in-flight storage RED:       1 failed, 10 passed
```

- An in-flight newer draft remained at `baseRevision: 3` after the preceding request acknowledged revision `4`.
- `DraftStore.rebase` did not exist, and a failed draft write reported `offline` with no retry API.
- A refetch failure with cached query data left the conflict flow able to consume stale data.
- A mismatched recovery draft was offered as an ordinary restorable draft.
- An IndexedDB read failure left the page permanently checking; a write failure had no visible recovery or unload protection.
- The additional concurrency regression caught the state getting stuck at `saving` when the newer in-flight draft write failed just before the older server request returned.

### GREEN implementation

- `DraftRepository.rebase(documentId, draftRevision, baseRevision)` is a real Dexie transaction. It updates only the row whose local `draftRevision` still matches, preserving content and timestamp; a replacement draft is untouched.
- After a request is acknowledged, `SaveController` conditionally rebases the latest in-flight durable draft to the returned server revision before sending it. If that draft write failed, the in-memory edit receives the acknowledged baseline and remains `storage-error` until `retryDraftStorage()` durably writes it.
- Draft write failures retain the latest edit in memory, never call the server prematurely, expose `storage-error`, and remain blocked from a saved state until retry or explicit discard. `hasUnprotectedChanges()` drives a narrowly scoped `beforeunload` safeguard only while no IndexedDB/server copy exists.
- Recovery compares the draft and server base revisions. Equal revisions enter normal recovery; any mismatch opens explicit conflict recovery, keeps the server editor read-only, and offers keep-copy/server/later without structural auto-merge.
- Initial draft reads now terminate in an explicit “本地草稿不可用” state with retry and continue choices.
- Conflict “使用服务器版本” accepts only a successful result from the current refetch (`isSuccess && !isError`). A failed refetch with cached data preserves editor content, controller conflict, and the draft, and shows a retryable error.

### Final verification

```text
focused controller/DraftStore/page: 3 files passed, 23 tests passed, exit 0
full Web suite:                    9 files passed, 49 tests passed, exit 0
Web check:                         TypeScript exit 0
Web build:                         TypeScript exit 0; Vite transformed 4,934 modules and built in 236 ms
git diff --check:                  exit 0
```

### Fix-round self-review and concerns

- Verified the cached-data regression retries successfully only after a later refetch succeeds and that the draft is not deleted on the failed attempt.
- Verified the recovery mismatch branch cannot invoke ordinary restore and remains read-only after “稍后处理”.
- Verified the unload safeguard is present during an unprotected write failure and absent again after the retry is server-confirmed.
- Controller timing tests still use an observable draft port because Dexie depends on host timers; the conditional rebase transaction is independently covered against real Dexie/fake-indexeddb, and page recovery is exercised with the production store.
- The existing Vite large-chunk warning remains (about 1,157.68 kB minified / 355.29 kB gzip). No chunking work was added to this data-safety fix.

---

## Fix round 2 (2026-09-05)

### RED / GREEN

A deterministic controller regression pauses draft B's conditional rebase after request A acknowledges revision `4`, persists replacement draft C at revision `4`, then resumes B's rebase. Before the fix, the test failed because only request A was recorded: the normal `rebase(B) === false` replacement result incorrectly entered `storage-error` and stranded durable draft C.

The minimal production change re-checks pending-edit identity after the awaited rebase. If C replaced B during that boundary, the controller continues its existing drain loop and sends C automatically against revision `4`. A `false` rebase for the same still-current pending edit continues to mean `storage-error`.

Final evidence:

```text
focused SaveController: 1 file passed, 12 tests passed, exit 0
full Web suite:         9 files passed, 50 tests passed, exit 0
Web check:              TypeScript exit 0
Web build:              TypeScript exit 0; 4,934 modules; 237 ms
git diff --check:       exit 0
```

Self-review verified that request serialization remains at one active request, B is never sent after C replaces it, C is removed only after its own acknowledgement, and no retry or additional edit is needed. The only remaining concern is the pre-existing Vite large-chunk warning (about 1,157.72 kB minified / 355.30 kB gzip).
