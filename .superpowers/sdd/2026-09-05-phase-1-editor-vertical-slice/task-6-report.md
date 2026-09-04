# Task 6 Report: Polished Tiptap Block Editor

## Status

Implemented the first production editor surface and mounted it in the existing `WorkspaceShell` editor slot. The core editor package remains React-free; React UI and DOM behavior live in `apps/web`.

## RED evidence

Command:

```text
corepack pnpm --filter @dontskb/editor test -- block-id.test.ts
```

Observed before implementation: exit 1. Vitest reported `Cannot find module './block-id'` from `block-id.test.ts`; the existing editor contract tests remained green (`6 passed`).

Command:

```text
corepack pnpm --filter @dontskb/web test -- slash-items.test.ts document-editor.test.tsx
```

Observed before implementation: exit 1. Vitest reported two failed suites because `./slash-items` and `./document-editor` did not exist; the pre-existing web tests remained green (`2 passed`).

The workspace-slot integration test was also observed red before wiring the component: `DocumentWorkspace` was not exported and still rendered the static contentEditable placeholder.

## GREEN evidence

Final verification commands:

```text
corepack pnpm --filter @dontskb/editor test
corepack pnpm --filter @dontskb/web test -- slash-items.test.ts document-editor.test.tsx
corepack pnpm --filter @dontskb/web build
```

Final results after the last self-review pass:

```text
@dontskb/editor: 2 test files passed, 9 tests passed
@dontskb/web:    4 test files passed, 14 tests passed
@dontskb/web build: TypeScript exit 0; Vite built 4,927 modules in 208 ms
```

There were no React act warnings or test errors.

## Dependencies

All Tiptap packages are pinned exactly to `3.31.3`.

- `packages/editor`: Core, PM, StarterKit, Placeholder, Link, TaskList, TaskItem, CharacterCount, and UniqueID.
- `apps/web`: React bindings, Bubble Menu extension, and DragHandle React.
- `StarterKit.configure({ link: false })` is used before the separately configured Link extension.
- No collaboration/cloud extension is configured. Images, uploads, internal links, and collaboration UI remain out of this slice.

## Implemented interactions

- Real editable Tiptap surface using canonical `EditorDocument` JSON and `onChange(document)`.
- External content synchronization uses `setContent(..., { emitUpdate: false })`; editable-state changes also suppress synthetic update events.
- Empty active-block placeholder and typographic styles for headings, paragraphs, lists, task lists, quotes, code, links, dividers, and selections.
- Slash commands for paragraph, headings 1-3, bullet list, ordered list, task list, quote, code block, and divider.
- Slash fuzzy search supports English aliases and Chinese keywords; Arrow Up/Down, Enter, Escape, Backspace, pointer selection, empty results, and textbox `aria-activedescendant` are handled without moving focus from the editor.
- Bubble Menu uses the current 3.31.3 `@tiptap/react/menus` API and provides bold, italic, strike, inline code, and link actions.
- Block controls use the current 3.31.3 `DragHandle` React API with `nested`; the hover handle contains add and block-actions controls.
- Block actions convert to paragraph/headings, duplicate with fresh IDs recursively, and delete.
- StarterKit/TaskItem input rules provide Markdown shortcuts.
- Composition start/end is surfaced to the caller, and Slash/block command interception returns without acting while IME composition is active.
- `UniqueID` uses `attributeName: 'blockId'`; imported missing IDs are repaired once, newly created blocks get UUIDs, conversion retains the text block ID, duplication refreshes every nested addressable ID, and drag operations move existing nodes with their attributes.
- The editor is mounted in the quiet workspace and uses existing semantic tokens, Phosphor icons, focus-visible treatments, and reduced-motion behavior. There is no permanent formatting ribbon.

## Self-review and concerns

- Confirmed `packages/editor` has no React imports or React dependency.
- Confirmed all declared Tiptap versions are exactly `3.31.3` and the production code uses the installed BubbleMenu/DragHandle APIs rather than older examples.
- Component tests cover real editor keyboard conversion, block-ID preservation, duplicate/delete commands, external-sync non-emission, semantic no-op rerenders, composition gating, accessibility focus linkage, integration in the workspace slot, and delayed Tiptap destruction.
- jsdom has no trustworthy geometry or native drag implementation. Tests therefore cover the real block commands and identity logic but do not claim that hover targeting or drag-and-drop positioning works. Browser acceptance must verify top-level and nested hover handles, add positioning, drag reorder/undo, hierarchy, and unchanged `blockId` values.
- Bubble Menu geometry and a real Chinese IME session also need browser acceptance; jsdom covers only selection-independent lifecycle and composition event gating.
- Vite currently warns that the main minified chunk exceeds 500 kB (`~1,030 kB`, `~315 kB` gzip). This does not block this editor slice, but route-level code splitting should be considered when the application routes mature.

## Commit

Commit message: `feat(editor): add polished block editing interactions`

The immutable SHA is reported in the task handoff because a commit cannot contain its own hash.

---

## Fix round 1 (2026-09-05)

### Status

Resolved all four Important review findings without changing the slice boundaries. Slash state now follows real ProseMirror transactions, read-only mode removes and gates every mutation surface, missing block IDs are normalized into initial state exactly once and reported upstream, external synchronization is excluded from undo history, and container block menus omit unsupported conversions while retaining duplicate/delete.

### RED evidence

Command:

```text
corepack pnpm --filter @dontskb/web exec vitest run src/features/editor/document-editor.test.tsx src/features/editor/block-controls.test.tsx
```

Observed before the fix: exit 1, `2 failed` files, `8 failed | 8 passed` tests. The focused failures reproduced stale Slash results after composition/paste/cursor edits, a Slash menu surviving external replacement and read-only transition, missing-ID normalization not notifying the controlled owner, external `setContent` entering undo history, and absent container-conversion capability handling.

The first implementation pass also exposed an unconditional transaction-to-React-state feedback loop. The run was stopped, reduced to the first Slash test, and the callback was corrected to update React state only for document/range changes or invalidation.

### GREEN evidence

Focused and package verification:

```text
corepack pnpm --filter @dontskb/web exec vitest run src/features/editor/document-editor.test.tsx src/features/editor/block-controls.test.tsx
# 2 files passed, 17 tests passed

corepack pnpm --filter @dontskb/editor exec vitest run src/tiptap/block-id.test.ts
# 1 file passed, 3 tests passed

corepack pnpm --filter @dontskb/editor test
# 2 files passed, 9 tests passed

corepack pnpm --filter @dontskb/web test
# 5 files passed, 23 tests passed
```

Workspace verification:

```text
corepack pnpm test
# 5 successful tasks, 0 failed

corepack pnpm check
# 5 successful tasks, 0 failed

corepack pnpm build
# 4 successful tasks, 0 failed; Web transformed 4,927 modules and built successfully
```

No React `act` warnings, unhandled errors, or TypeScript errors remained in the final runs.

### Dependencies

No dependency was added or changed in this fix round. Every declared Tiptap package remains pinned exactly to `3.31.3`, and `packages/editor` remains React-free.

### Interaction changes

- Slash sessions store a mapped document range. Their query is read from the current editor document, including composition, paste, Backspace, and edits made with the cursor inside the range. Leaving the range or replacing the document closes the menu.
- IME transactions keep the range mapped without intercepting composition keys; after composition ends, the menu is refreshed from the committed document text.
- Slash, Bubble Menu, block controls, and every retained command callback check editability. Switching to read-only immediately unmounts open menus and toolbar/drag controls.
- Missing block IDs are normalized before editor creation. An identity cache prevents React StrictMode's repeated initializer from generating different UUIDs, and the normalized document is emitted once through controlled `onChange` so the owner can persist it.
- External content synchronization uses a chained `setContent(..., { emitUpdate: false })` transaction with `addToHistory: false`, so it neither loops through `onUpdate` nor becomes undoable.
- Type conversion is offered only for text blocks. List-item/blockquote-style container targets retain Duplicate and Delete actions without exposing a conversion that would silently affect an inner paragraph.
- Tests add deterministic Range geometry only to jsdom, allowing real Tiptap selection/paste/component behavior to run without pretending to validate browser layout.

### Self-review and concerns

- Focused coverage includes Chinese composition completion, paste, cursor-in-range editing, external replacement, read-only Slash and active Bubble Menu transitions, StrictMode ID stability, one-time normalization feedback, undo after repair, external-sync undo isolation, and a real nested list-item ProseMirror node passed through the block-menu capability path.
- The two deferred Minor findings (divider successor paragraph and semantic JSON key-order equality) were intentionally left out of this round.
- jsdom still cannot validate native drag geometry, hover targeting, or reorder behavior. Real-browser acceptance must verify top-level and nested hover handles, list-item/blockquote target selection, add placement, drag reorder/undo, and preserved IDs.
- A real Chinese IME session and Bubble Menu placement should still receive browser acceptance. The component tests exercise actual Tiptap transactions/events but synthetic jsdom composition and zero-sized Range geometry.
- The existing Vite chunk warning remains (`~1,032 kB` minified, `~315 kB` gzip); it is unchanged and does not block this fix.

### Commit

Commit message: `feat(editor): add polished block editing interactions`

The immutable fix-round SHA is reported in the task handoff because a commit cannot contain its own hash.
