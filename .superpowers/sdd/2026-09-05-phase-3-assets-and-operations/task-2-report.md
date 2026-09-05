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
