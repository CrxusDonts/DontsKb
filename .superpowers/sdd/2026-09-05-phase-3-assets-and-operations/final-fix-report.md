# Phase 3 final acceptance fix report

## Implemented

### 1. Loading context selection

- Lifted the active context tab to `DocumentPageEntry`, so the pending and loaded `WorkspaceShell` instances share one selection.
- Kept `ContextPanel` backward-compatible as an uncontrolled component while allowing the document page to control it.
- Preserved the existing mobile/medium context-panel open and collapse behavior.

### 2. Browser Back/Forward departure checkpoints

- Extended the localized capture-phase history guard to suspend a successful Back/Forward traversal, restore the current history entry, run the same flush/checkpoint lifecycle used by explicit navigation, then resume the original traversal direction.
- Preserved the inverse-index cancellation behavior for both Back and Forward.
- A rejected pending-upload departure restores the current entry without checkpointing; an accepted departure checkpoints before the route unmount disposes the upload/editor controller.
- Explicit page switches still checkpoint exactly once and do not pass through the browser traversal guard.
- Added optional document/version API injection at the router context boundary solely to exercise the real router and real document page in deterministic tests; production defaults remain unchanged.

### 3. Immutable deduplicated metadata and live revisions

- Deduplicated PostgreSQL checkpoints now return metadata hydrated from the persisted immutable version row, including its original ID, reason, time, revision, actor and title.
- Split `SaveController`'s serialized revision coordination from live-revision acknowledgement. Checkpoints use the coordination-only path, while move/restore continue acknowledging their returned live revision and rebasing drafts.

## TDD evidence

### RED

- Web: `PATH=/Users/donts/.nvm/versions/node/v22.23.1/bin:$PATH corepack pnpm --filter @dontskb/web test -- src/features/documents/document-page.test.tsx src/app/app.test.tsx`
  - Result: 5 expected failures, 203 passes.
  - Loading regression observed Backlinks change from selected to `aria-selected=false` after the document request resolved.
  - Deduplicated checkpoint regression left the live API revision at 2 instead of saving to 3.
  - Browser Back/Forward and accepted-upload tests observed no departure checkpoint; router API injection was not yet wired.
- PostgreSQL (new database `dontskb_phase3_finalfix_20260905_2233`, migrations applied only there): `DATABASE_URL=postgres://dontskb@127.0.0.1:55439/dontskb_phase3_finalfix_20260905_2233 corepack pnpm --filter @dontskb/api exec vitest run --config vitest.integration.config.ts src/modules/knowledge/infrastructure/drizzle-document-version-repository.integration.test.ts`
  - Result: 1 expected failure, 2 passes.
  - The move-to-revision-2 unchanged checkpoint returned revision 2 while GET/list persisted revision 1.

### GREEN

- Web affected package suite: same Web command above.
  - Result: 33 files passed, 208 tests passed.
- PostgreSQL focused integration on the same isolated database: same API integration command above.
  - Result: 1 file passed, 3 tests passed.
- Typechecks: `corepack pnpm --filter @dontskb/web check` and `corepack pnpm --filter @dontskb/api check`.
  - Result: both exited 0 with `tsc --noEmit`.

## Browser coverage

- Added a repository Playwright regression using unique traversal fixture titles. It autosaves B inside the checkpoint interval, navigates Back, verifies B's persisted snapshot, edits C, navigates Forward, verifies C's snapshot, then proves the next save uses the current live revision.
- Root rebuilt its owned disposable runtime and verified the code-ready worktree with deterministic browser probes:
  - Chromium delayed-document GET kept Backlinks selected across loading.
  - Chromium and WebKit both created Back and Forward departure checkpoints, returned immutable stored revision-1 metadata while the live document remained revision 2, and saved the following ordinary edit successfully as revision 3.
  - Chromium and WebKit both passed all seven existing pending-upload Back/Forward cancel/accept compatibility checks, including preserved bytes/editor state on cancellation.
- This implementer did not rebuild or restart shared ports.

## Files changed

- `apps/api/src/modules/knowledge/infrastructure/drizzle-document-write-adapter.ts`
- `apps/api/src/modules/knowledge/infrastructure/drizzle-document-version-repository.integration.test.ts`
- `apps/web/src/features/documents/save-controller.ts`
- `apps/web/src/features/documents/document-page.tsx`
- `apps/web/src/features/documents/document-page.test.tsx`
- `apps/web/src/features/workspace/context-panel.tsx`
- `apps/web/src/features/workspace/workspace-shell.tsx`
- `apps/web/src/app/app.tsx`
- `apps/web/src/app/app.test.tsx`
- `apps/web/e2e/knowledge-organization.spec.ts`

## Self-review

- Confirmed the guard preserves the existing inverse history-index rollback instead of installing a router replacement.
- Confirmed cancelled upload traversal neither invokes the checkpoint callback nor unmounts the editor/upload controller.
- Confirmed metadata-only coordination does not alter move/restore acknowledgement semantics or CAS ordering.
- Confirmed the context state resets naturally for a different `documentId` because `DocumentPageEntry` remains keyed by document, but survives only the pending-to-loaded boundary for the same document.
- No unrelated product changes, dependency changes, service restarts, existing-database changes, merge or remote write were made.

## Limitations

- Root is responsible for the final full repository browser suite after the follow-up commit; the deterministic cross-engine probes and the corrected scoped Chromium traversal test passed as recorded here.

## Follow-up: repository traversal fixture correction

- Root's first full Chromium run exposed a test-fixture mistake in the new traversal spec: using the document-level create action while A is current intentionally creates B as A's child, but the test expected `parentId: null`.
- Corrected B's explicit expected parent to A and added condition-based waits for A's and B's unique title textboxes after Back/Forward. URL changes alone are insufficient because the capture-phase inverse restoration and resumed traversal legitimately make the URL transient before the target document finishes loading.
- No product, authentication, throttling or runtime code changed in this follow-up.
- RED evidence: root's Chromium suite failed the new spec at `expect(document.parentId).toBe(null)`, receiving A's document ID while the UI correctly showed B nested beneath A.
- GREEN command: `PATH=/Users/donts/.nvm/versions/node/v22.23.1/bin:$PATH E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test corepack pnpm --filter @dontskb/web exec playwright test e2e/knowledge-organization.spec.ts --config=/private/tmp/dontskb-chromium.config.mjs --grep "checkpoints autosaved pages"`.
  - Result: Chromium 1/1 passed in 6.8 seconds; the test itself completed in 6.5 seconds.
  - The first sandboxed launch was denied by macOS Mach-port permissions before the test started; the identical approved browser launch outside that restriction produced the passing result above.

## Follow-up: shared create-page readiness

- Root's fresh WebKit acceptance run exposed the same readiness race in both knowledge-organization tests. The shared `createPage` helper waited only for the target URL, which changes before the loaded target editor replaces the previous document editor.
- Network evidence showed the second document POST succeeded, then the helper's immediate title fill PATCHed the previous document. The previous page was renamed `TypeScript notes`, while the actual new child remained `Untitled`; the traversal test similarly timed out waiting for B's title save.
- Added one condition-based readiness assertion to the shared helper: after confirming the exact target URL and parent relationship, wait until the visible title editor contains the new document's server value `Untitled`, then fill the requested title.
- This changes only the new repository E2E test helper. No product, authentication, throttling or runtime code changed, and no sleep or assertion weakening was added.
- RED evidence: root's WebKit run failed both knowledge-organization tests after the new-document POST because the old editor remained actionable during the transient URL state. The first test later had no `Architecture` link option; the traversal test timed out waiting for B's title save.

### Backlinks navigation trace ruling

- After the shared helper correction, the traversal scenario passed in WebKit, while the original knowledge scenario reached its later Backlinks step with Architecture loaded but Outline selected.
- Trace timing established that this was a test-target race rather than the repaired pending-to-loaded boundary: the Architecture tree click began at 7098.3 ms and the Backlinks click began only 9.8 ms later at 7108.1 ms. The Backlinks input snapshot had the target URL but still belonged to the old TypeScript-notes document context; immediately afterward, the newly keyed Architecture `DocumentPageEntry` rendered its pending shell with its intentional per-document Outline default.
- The accepted Backlinks click therefore did not occur inside Architecture's pending-to-loaded lifecycle. Added the same condition already used by the earlier navigation in this file: wait until the title textbox contains `Architecture`, then operate Architecture's Backlinks tab.
- The deterministic deferred-GET regression remains unchanged and continues to prove that a click within one document entry's actual pending shell survives into its loaded shell. Per-document context-tab reset semantics remain unchanged.
- GREEN verification used a new disposable database for each engine:
  - WebKit: `corepack pnpm --filter @dontskb/web exec playwright test knowledge-organization.spec.ts --config=/private/tmp/dontskb-webkit.config.mjs --output=/private/tmp/dontskb-phase3-accept-assets.VcTuST/webkit-final-knowledge` with the root runner's configured WebKit browser path. Result: 2/2 passed (16.4 seconds and 6.8 seconds; 23.6 seconds total), runner 6559.
  - Chromium: `corepack pnpm --filter @dontskb/web exec playwright test knowledge-organization.spec.ts --config=/private/tmp/dontskb-chromium.config.mjs --output=/private/tmp/dontskb-phase3-accept-assets.VcTuST/chromium-final-knowledge`. Result: 2/2 passed (13.8 seconds and 6.5 seconds; 20.7 seconds total), runner 85269.
