# Task 2 Report: Image and attachment editing experience

## Implemented

- Added the generated-contract-backed `AssetApi` and same-origin multipart upload implementation, including server problem-detail errors and abort support.
- Added an upload controller that owns transient `File`, object URL, abort, retry, remove, attempt and completion state. Object URLs are revoked on completion/removal/disposal, and stale completions are ignored.
- Added mapped ProseMirror widget decorations for pending/failed uploads. Editing and selection changes map placeholder positions; successful uploads replace the placeholder with a canonical `assetImage` or `attachment` block containing stable metadata only.
- Added image and attachment slash commands, hidden native pickers, image paste and file drop. The existing editor instance, selection, focus, undo history, save JSON and block identity remain in place.
- Added authenticated, same-origin image and attachment node views. Both preserve `data-blockid`; images expose the canonical `alt` field as the editable description and render responsively; attachments expose filename, readable size and download.
- Added unfinished-upload warnings for browser unload and in-app page navigation/creation. Failed uploads remain retryable/removable only while the current page is open.
- Fixed the 375 px workspace header: breadcrumb stays single-line/ellipsized, save state does not shrink or stack, controls remain reachable, and the editable title grows to readable wrapped lines without horizontal overflow.
- Tightened the text formatting BubbleMenu to valid non-empty text selections while the editor/menu owns focus. Image node selections and stale selections while focus is in the sidebar no longer display it; toolbar pointer interaction still preserves selection/focus.
- Added a real-stack Playwright flow for PNG and attachment upload, editing while pending, persistence/reload, image dimensions, edited description, identical download bytes and 375 px layout. Its upload delay uses a controlled route gate followed by `route.continue()`, preserving the browser's original multipart body.

## Files

Created:

- `apps/web/src/features/assets/asset-api.ts`
- `apps/web/src/features/assets/asset-api.test.ts`
- `apps/web/src/features/assets/asset-upload-controller.ts`
- `apps/web/src/features/assets/asset-upload-controller.test.ts`
- `apps/web/src/features/assets/asset-node-view.tsx`
- `apps/web/src/features/assets/asset-node-view.test.tsx`
- `apps/web/src/features/editor/asset-upload-extension.ts`
- `apps/web/src/features/editor/asset-upload-extension.test.ts`
- `apps/web/src/features/editor/selection-toolbar.test.tsx`
- `apps/web/e2e/assets-flow.spec.ts`

Modified:

- `apps/web/src/features/editor/document-editor.tsx`
- `apps/web/src/features/editor/document-editor.test.tsx`
- `apps/web/src/features/editor/selection-toolbar.tsx`
- `apps/web/src/features/editor/slash-items.ts`
- `apps/web/src/features/editor/slash-items.test.ts`
- `apps/web/src/features/editor/slash-menu.tsx`
- `apps/web/src/features/editor/editor.css`
- `apps/web/src/features/documents/document-page.tsx`
- `apps/web/src/features/documents/document-page.test.tsx`
- `apps/web/src/features/workspace/workspace-shell.tsx`
- `apps/web/src/features/workspace/workspace-shell.test.tsx`
- `apps/web/src/styles/workspace.css`

## RED / GREEN evidence

### Upload API, controller, decorations and slash commands

RED command:

```text
pnpm --filter @dontskb/web exec vitest run src/features/assets src/features/editor/asset-upload-extension.test.ts src/features/editor/slash-items.test.ts
```

Result: 4 test files failed as expected because the asset modules did not exist and the image/attachment slash aliases were absent.

GREEN result after implementation: 4 files passed, 10 tests passed.

### Node views and editor interactions

RED command:

```text
pnpm --filter @dontskb/web exec vitest run src/features/assets src/features/editor/asset-upload-extension.test.ts src/features/editor/document-editor.test.tsx src/features/editor/slash-items.test.ts
```

Result: failed as expected because node views and picker/paste integration were not yet present.

GREEN result after implementation: 6 files passed, 38 tests passed.

### Navigation warning and mobile title

RED command:

```text
pnpm --filter @dontskb/web exec vitest run src/features/documents/document-page.test.tsx src/features/workspace/workspace-shell.test.tsx
```

Result: 2 failures as expected: the title was still an `INPUT` and pending navigation did not call `confirm`.

GREEN result in the combined focused run: 8 files passed, 76 tests passed.

### BubbleMenu focus and selection regression

RED command:

```text
pnpm --filter @dontskb/web exec vitest run src/features/editor/selection-toolbar.test.tsx
```

Result: 2 of 3 tests failed as expected: an image `NodeSelection` and a stale text selection with sidebar focus both displayed the text toolbar.

GREEN command:

```text
pnpm --filter @dontskb/web exec vitest run src/features/editor/selection-toolbar.test.tsx src/features/editor/document-editor.test.tsx
```

Result: 2 files passed, 29 tests passed.

## Completion verification

```text
pnpm --filter @dontskb/web test
```

Result before the later focused BubbleMenu/E2E test-only corrections: 28 files passed, 188 tests passed.

```text
pnpm --filter @dontskb/web exec tsc --noEmit
```

Final result: exit 0, no diagnostics.

```text
pnpm --filter @dontskb/web exec vitest run src/features/assets src/features/editor/asset-upload-extension.test.ts src/features/editor/document-editor.test.tsx src/features/editor/selection-toolbar.test.tsx src/features/editor/slash-items.test.ts src/features/documents/document-page.test.tsx src/features/workspace/workspace-shell.test.tsx
```

Final result: 9 files passed, 79 tests passed in 5.30 s.

Root-owned real-stack acceptance:

- Chromium: passed the complete `assets-flow` in 4.9 s with temporary trust for the local self-signed certificate. The earlier canceled download was isolated to that certificate environment; the unchanged product download passed with identical bytes.
- WebKit: passed the complete `assets-flow` in 4.4 s after the E2E gate was changed to continue the browser's original multipart request.
- Desktop and 375 px screenshots: image responsive sizing, readable full title, horizontal save state, reachable header controls, no horizontal overflow, and no text BubbleMenu on an image-first page were visually confirmed.

## Self-review

- Stable document JSON contains only the Task 1 canonical attributes: `blockId`, `assetId`, `filename`, `mimeType`, `size`, and nullable `alt`; no `File`, object URL, pending state, disk path or unsupported caption attribute is serialized.
- Asset rendering and downloads use only `/api/v1/assets/:assetId/content`; the UI does not accept arbitrary external URLs or expose storage paths.
- Placeholder positions map through transactions, and completion maps the current selection through the insertion transaction. Removal cancels the request, late attempts cannot insert, and node-view replacement does not recreate the editor.
- Native file inputs retain keyboard slash-menu activation and narrow accepted types to the server-supported set. The server remains authoritative for size, signature and content validation.
- Unrelated root-owned Phase 3 runtime evidence in `docs/superpowers/reports/2026-09-05-phase-3-assets-and-operations.md` is intentionally excluded from this task commit.
- `git diff --check` passed.

## Concerns / follow-up

- Pending file bytes intentionally live only in the current page process; the warning does not claim crash recovery.
- Local HTTPS download verification requires the test browser to trust the disposable self-signed certificate. This is test-environment configuration, not a product implementation change.
- No backend, database, generated API, Phase 2 suite, shared service restart, merge or push was performed by Task 2.

## Review fix round 1: browser history navigation

### Review finding and fix

The first implementation warned for explicit page open/create callbacks and native unload, but browser back/forward changed the document route directly. That unmounted `DocumentEditor`, disposed the upload controller and discarded pending or retryable file bytes without asking.

The fix adds a narrow pending-state path from `DocumentEditor` through `DocumentPage`/`DocumentWorkspace` to `DocumentRoute`. The route installs a capture-phase `popstate` guard only while the current document owns unfinished upload state. For a traversal to another pathname:

- Cancel stops the router's popstate listener, calculates the inverse traversal from TanStack's numeric `history.state.__TSR_index`, and restores the current history entry. The editor does not unmount, so the same `File`, placeholder and request remain alive.
- Accept lets the original popstate reach TanStack Router; normal route unmount then disposes the upload controller and aborts the request.
- Same-path history changes are allowed because they do not replace the keyed document/editor.
- Explicit page open/create still use the existing `DocumentPage` confirmation before their callback. The history guard does not observe PUSH navigation, so these flows prompt exactly once and retain their existing save flush/create ordering.
- The shared wording is now `文件尚未完成上传，离开此页面将取消上传。确定要离开吗？`, which also describes retryable failed uploads.

`AssetApi` is an optional router context dependency only to make the real route/editor lifetime testable with a deferred upload; production still defaults to the same-origin authenticated client.

### Why not the public Router blocker

The public `useBlocker`/`history.block` route was tested first and correctly handled BACK, but it could not preserve a canceled FORWARD traversal with the dependency installed in this worktree (`@tanstack/history@1.162.1`, confirmed by `pnpm why @tanstack/history --filter @dontskb/web`). Its browser-history implementation classifies BACK/FORWARD from the index delta, but on every blocked pop it unconditionally calls `win.history.go(1)` (`node_modules/.pnpm/@tanstack+history@1.162.1/node_modules/@tanstack/history/src/index.ts`, lines 402–433). `go(1)` restores a canceled BACK; a canceled FORWARD requires the opposite delta. In the focused test, canceling FORWARD left the app route at History A while the browser was already at History B, so the next accepted `forward()` had no entry to traverse.

The capture guard uses the same numeric index maintained by TanStack, but computes `currentIndex - nextIndex`, so BACK, FORWARD and multi-entry GO restore in the correct direction. It calls `stopImmediatePropagation()` only for the rejected pop and its restoration pop; accepted and same-path pops remain Router-owned. This is deliberately localized in `DocumentRoute` rather than replacing the router/history implementation or changing dependencies. The coupling to TanStack's `__TSR_index` is explicit and should be revisited when upgrading Router/History to a version whose public blocker correctly rolls back both directions. Entries without a numeric TanStack index are not intercepted by this SPA guard; native unload protection remains active for leaving the page.

### RED evidence

```text
pnpm --filter @dontskb/web exec vitest run src/app/app.test.tsx src/features/documents/document-page.test.tsx
```

Initial result: 2 files failed; 3 tests failed and 37 passed. The route did not receive the injected deferred upload, history navigation had no guard, and the old confirmation wording was still returned.

After the narrow dependency/state boundary was connected, the first public-blocker GREEN attempt was:

```text
pnpm --filter @dontskb/web exec vitest run src/app/app.test.tsx src/features/documents/document-page.test.tsx src/features/editor/document-editor.test.tsx
```

Result: 1 test failed and 65 passed. BACK cancel/accept succeeded, but the accepted FORWARD after a canceled FORWARD remained on `/documents/history-a`, reproducing the installed history implementation's fixed-direction rollback limitation described above.

### Final GREEN evidence

```text
pnpm --filter @dontskb/web exec vitest run src/app/app.test.tsx src/features/documents/document-page.test.tsx src/features/editor/document-editor.test.tsx
```

Result: 3 files passed, 66 tests passed in 5.24 s.

```text
pnpm --filter @dontskb/web exec tsc --noEmit
```

Result: exit 0, no diagnostics.

Root-owned real-browser verification after a fresh Web build:

- The Web build passed.
- The same navigation probe passed in Chromium and WebKit.
- In each engine it covered BACK cancel/accept, FORWARD cancel/accept, an explicit page switch with one prompt, new-page cancel preserving the pending upload, and new-page accept with one prompt.
- Each engine observed exactly the expected seven confirmation dialogs (`totalDialogs=7`).

### Fix self-review

- Cancel leaves the route, editor node, transient upload controller entry, `File`, placeholder and abort signal intact; accept reaches the existing editor disposal and abort path.
- Explicit open/create continues to await `SaveController.flush()` before invoking its callback. The create callback remains behind its existing confirmation, so cancel cannot create an orphan page.
- Retryable failure remains unfinished controller state and therefore receives the corrected warning.
- The fix changes no canonical asset metadata, position mapping, save JSON, node view, backend/API, database or shared runtime service.
- Root-owned plan edits remain excluded from this fix commit.
