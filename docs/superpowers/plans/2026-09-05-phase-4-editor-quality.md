# Phase 4 Editor Quality Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the approved first-release writing-interaction gaps: versioned editor content, callouts/highlight, polished code/link controls, keyboard/multi-block operations, and structured paste/Markdown conversion.

**Architecture:** Extend the existing editor module and its canonical JSON contract. Preserve the separate API, current save/recovery/history boundaries and quiet workspace; put pure content/command helpers in `packages/editor` and browser interactions in Web. Execute only after Phase3 acceptance, not concurrently with its implementation.

**Tech Stack:** Existing TypeScript, React, Tiptap/ProseMirror3.31.3, NestJS, Vitest and Playwright. New Tiptap extensions must use3.31.3 to match the pinned core; register only selected syntax languages rather than every language.

**Spec:** `docs/superpowers/specs/2026-09-05-dontskb-product-architecture-design.md`, sections6–7,15–16,19. Concrete remaining gaps were recorded in the Phase3 report.

## Global Constraints

- PostgreSQL 中的 Tiptap/ProseMirror JSON 是标准内容；Markdown 是交换格式。
- Domain 不依赖 NestJS、Drizzle、HTTP、环境变量或具体存储实现。
- Web、未来 CLI、移动端和 Agent 都调用公开 API，不直接连接数据库或复用 Nest 内部服务。
- 不把 Tiptap 官方付费 Notion-like 模板或 Tiptap Cloud 作为核心运行依赖。
- Preserve stable blockId values, ordinary undo/redo, IME composition, pending uploads, revision CAS, offline drafts and version history.
- No Notion databases, collaboration, Agent implementation, CLI implementation, public sharing or new application shell.
- Run focused RED/GREEN while iterating, affected package suites once per task, and one final editor-quality review. Do not re-review completed Phases1–3.
- Implementers must not merge, push, publish, overwrite real user data or perform destructive cleanup. The controller merges verified completed slices into local main, as explicitly requested by the user; no remote push is authorized.

## Decisions and scope boundary

Content version1 denotes the existing Phase3 schema, including assets and internal links. Version2 adds callout and highlight. Keep version1 readable, provide an explicit pure1→2 migration preserving content and block IDs, and reject unknown future versions. Existing stored documents/history are not rewritten in bulk. Ordinary title/tree-only changes preserve the stored content version; new documents and new content writes use version2. Restoring a version1 history entry migrates its content before writing the current version, while keeping the original history entry immutable.

Use a neutral callout with `kind: 'note' | 'tip' | 'warning'`, not a new icon-picker product. Use one highlight color initially. Code blocks offer plain text, Java, TypeScript, JavaScript, JSON, SQL and shell; preserve unknown imported language identifiers rather than silently relabeling their content.

Tiptap documents [CodeBlockLowlight](https://tiptap.dev/docs/editor/extensions/nodes/code-block-lowlight) as an extension backed by a separately supplied lowlight instance. Use it only for Web rendering; the server schema need not load syntax-language dictionaries. Tiptap's [Markdown bridge](https://tiptap.dev/docs/editor/markdown) is labeled beta. Keep its [standalone MarkdownManager](https://tiptap.dev/docs/editor/markdown/api/markdown-manager) behind a conversion adapter with fixtures; do not install its command-overriding behavior into the active editor just to support paste.

This plan provides the content conversion library, not the complete workspace download/import product. A separate portability plan must expose Markdown plus attachments as a usable export escape hatch; it remains a release gate. Physical Chinese IME and calibrated performance acceptance also remain explicit, not inferred from DOM tests.

## Task 1: Versioned content, callout and highlight schema

**Files:**
- Create `packages/editor/src/content-version.ts`, `content-version.test.ts`, `tiptap/callout.ts`, `tiptap/callout.test.ts` and JSON fixtures under `packages/editor/src/fixtures/content-v1` / `content-v2`.
- Modify `packages/editor/src/content-schema.ts`, `tiptap/create-editor-extensions.ts`, `tiptap/block-id.ts`, `projections.ts`, `index.ts` and related tests. Add `@tiptap/extension-highlight@3.31.3` to `packages/editor/package.json` and update the lockfile without changing the core version.
- Modify `apps/api/src/modules/knowledge/domain/document.ts`, `interfaces/http/document.dto.ts`, `infrastructure/document-mapper.ts`, `application/document-service.ts`, `application/document-write-port.ts` and Phase3 `application/version-service.ts` to carry the supported content version correctly. Update the generated client and Web `apps/web/src/features/documents/use-document.ts`, `save-controller.ts` and `draft-store.ts` where their version is currently literal1; locate the exact draft type definition before editing rather than creating a parallel type.
- Update Phase3 `domain/document-version.ts`, `interfaces/http/version.dto.ts` and `infrastructure/drizzle-document-version-repository.ts` as well: their schema-version types and row mapper currently assume version1. Read history using its stored version instead of relabeling it, and cover an immutable version1 snapshot plus a newly written version2 snapshot in the same history list.
- Update `apps/api/src/db/schema.ts` and add migration `0008_content_schema_version_default.sql` with matching journal/snapshot metadata to change the document default to2, without rewriting existing document/history rows.
- Add focused API migration/restore and Web draft compatibility tests alongside the existing document/version tests; no SQL bulk-content migration.

**Interfaces:**

```ts
export type ContentSchemaVersion = 1 | 2;
export const CURRENT_CONTENT_SCHEMA_VERSION: ContentSchemaVersion = 2;
export function parseVersionedDocument(input: unknown, version: number): EditorDocument;
export function migrateEditorDocument(input: unknown, fromVersion: number): {
  content: EditorDocument;
  contentSchemaVersion: 2;
};
// Canonical new shapes:
// callout: attrs { blockId, kind }, content block+; highlight: mark with no custom color attr.
```

- [x] **Step1: Write failing fixtures and compatibility tests.** Cover version1 assets/internal links/nested lists, version2 callouts/highlight, future-version rejection, duplicate IDs, and restoring a version1 snapshot through the real transaction boundary.

```ts
const upgraded = migrateEditorDocument(version1Fixture, 1);
expect(upgraded.content).toEqual(version1Fixture);
expect(upgraded.contentSchemaVersion).toBe(2);
expect(() => parseVersionedDocument(version2CalloutFixture, 1)).toThrow();
expect(() => parseVersionedDocument(version1Fixture, 999)).toThrow();
expect(restored.contentSchemaVersion).toBe(2);
expect(originalHistory.contentSchemaVersion).toBe(1);
```

- [x] **Step2: Run the new editor/API tests and record RED.** Use `corepack pnpm --filter @dontskb/editor exec vitest run tests/unit/content-version.test.ts tests/unit/tiptap/callout.test.ts` and only the new API compatibility test files.
- [x] **Step3: Implement a version-aware schema registry and the single explicit migration.** Validate against the declared stored version before migrating, then validate the result against version2. Register callout as a block container with validated kind, preserve existing child IDs on wrap/unwrap, and add the callout container to addressable node types. Parse version1 with its original allowed node/mark set. Request DTOs may accept an optional declared content version; absent version on a new content write means current2, while title-only updates do not change it.

```ts
export function migrateEditorDocument(input: unknown, fromVersion: number) {
  const content = parseVersionedDocument(input, fromVersion);
  return { content: parseVersionedDocument(content, 2), contentSchemaVersion: 2 as const };
}
```

- [x] **Step4: Run GREEN, affected editor/API/client/Web typechecks and the focused native history migration test.** Reopening a persisted version1 draft must not throw or regenerate IDs. A future-version draft must remain recoverable for export/diagnosis and must not be silently replaced with an empty document.
- [x] **Step5: Self-review and commit** `feat(editor): version content and add callout and highlight schema`.

## Task 2: Writing controls and contextual link/code experience

**Files:**
- Create Web editor `link-popover.tsx`, `link-popover.test.tsx`, `code-block-node-view.tsx`, `code-block-node-view.test.tsx`, `syntax-languages.ts`, and `callout-node-view.tsx` with its tests.
- Modify `selection-toolbar.tsx`, `slash-items.ts`, `slash-menu.tsx`, `document-editor.tsx`, `editor.css`, extension options and related tests. Add matched `@tiptap/extension-code-block-lowlight@3.31.3`, a pinned compatible lowlight and its selected language imports.
- Create `packages/editor/src/safe-link.ts` and tests; use this URL policy for new link controls and imported link marks.
- Create `apps/web/e2e/writing-controls.spec.ts`.

**Interfaces:**

```ts
export function normalizeSafeLink(value: string): string | null;
// Allowed: http, https and mailto; bare host input gets https. Reject executable/data/file schemes.
// LinkPopover receives editor + open/onOpenChange; its mapped bookmark owns the original text selection.
// Code block node name/attrs remain codeBlock { blockId, language }; highlighting is presentation only.
```

- [x] **Step1: Write RED interactions** for opening the link editor from selected text, editing/removing a link, Esc/cancel, invalid URL feedback, selecting/copying code language, callout wrap/unwrap, and highlight. Verify focus, content and stable IDs, not just button presence.

```ts
await user.click(screen.getByRole('button', { name: '添加链接' }));
await user.type(screen.getByRole('textbox', { name: '链接地址' }), 'https://example.test');
await user.click(screen.getByRole('button', { name: '应用链接' }));
expect(editor.getAttributes('link').href).toBe('https://example.test');
expect(editor.isFocused).toBe(true);
expect(editor.getJSON().content[0].attrs.blockId).toBe(originalBlockId);
expect(normalizeSafeLink('javascript:alert(1)')).toBeNull();
```

- [x] **Step2: Run the new focused Web/editor tests and record RED.** Do not modify the active document merely by opening a toolbar or selecting a language menu.
- [x] **Step3: Implement the contextual controls.** Replace the existing browser URL prompt with an accessible popover: labeled input, validation, Enter apply, Esc cancel and predictable focus return. Keep a mapped selection bookmark while focus is in the input; do not apply to a stale numeric range. Use a Web code-node view with controls outside its editable `pre > code`, preserve `data-blockid`, expose language selection and clipboard success/error state. Keep code input literal; Tab/Shift+Tab indent/outdent and an explicit Escape/Mod+Enter path prevents keyboard trapping. Add Chinese aliases and clear categories to slash items.

```ts
// Successful link submission, with a bookmark mapped by intervening transactions:
const selection = bookmark.resolve(editor.state.doc);
editor.view.dispatch(editor.state.tr.setSelection(selection));
editor.chain().focus().setLink({ href: normalizedHref }).run();
// The code copy action copies only node.textContent, never toolbar labels.
await navigator.clipboard.writeText(node.textContent);
```

- [x] **Step4: Run GREEN and actual-browser writing-controls E2E.** Type Java/TypeScript code, change language, copy exact bytes, undo ordinary edits, save/reload, format a link and cancel its popup without content changes. Check callout/highlight rendering and the code controls at375px. Run affected package suites once.
- [x] **Step5: Self-review and commit** `feat(web): polish link code and callout editing`.

## Task 3: Complete block commands and contiguous range editing

**Files:**
- Create `packages/editor/src/tiptap/block-commands.ts`, `block-commands.test.ts`, `block-range-selection.ts`, and its tests.
- Add direct `@tiptap/extension-node-range@3.31.3` dependency to the editor package and wrap its range selection instead of inventing a second document model. Check whether the drag-handle integration already mounts this extension and register it only once.
- Create Web editor `block-menu-keyboard.ts`, tests, and extend `block-controls.tsx`, `document-editor.tsx`, `editor.css` and their tests.
- Create `apps/web/e2e/block-interactions.spec.ts` with actual pointer drag and keyboard sequences.

**Interfaces:**

```ts
export type BlockDirection = 'up' | 'down';
export type BlockOperation =
  | { kind: 'insert'; side: 'before' | 'after' }
  | { kind: 'move'; direction: BlockDirection }
  | { kind: 'indent' }
  | { kind: 'outdent' };
export function transformSelectedBlocks(state: EditorState, operation: BlockOperation): Transaction | null;
// Tiptap commands registered by the new extension:
// insertSiblingBlock('before'|'after'), moveSelectedBlocks(BlockDirection),
// indentSelectedBlocks(), outdentSelectedBlocks(), selectAdjacentBlock(BlockDirection, extend).
export function blockLink(documentId: string, blockId: string, origin: string): string;
// Contiguous selection is represented in editor state, never in saved JSON.
```

- [x] **Step1: Write RED tests** for insert-before/after, copy block link, moving/indenting/outdenting selected blocks, contiguous Shift-selection and nested drag. Verify order, hierarchy, selection, every existing ID and undo/redo.

```ts
editor.commands.moveSelectedBlocks('up');
expect(editor.getJSON().content.map((node) => node.attrs.blockId)).toEqual(['b', 'c', 'a']);
editor.commands.undo();
expect(editor.getJSON()).toEqual(beforeMove);
expect(blockLink('doc-id', 'block-id', 'https://kb.example')).toBe('https://kb.example/documents/doc-id?block=block-id');
```

- [x] **Step2: Run focused block-command/range tests and record RED.** Seed fixtures with top-level paragraphs, nested bullet/task lists, callout content and an asset atom.
- [x] **Step3: Implement commands as single editor transactions.** Reuse ProseMirror replace/lift/wrap operations and actual schema constraints; do not serialize the entire document and recreate the editor for a move. Preserve IDs for existing nodes, generate IDs only for genuinely new wrappers/blocks, and keep selection mapped. Add menu before/after/copy-link actions with roving keyboard navigation. Provide Mod+Shift+ArrowUp/Down for block movement, Tab/Shift+Tab for list nesting outside code blocks, and Shift range extension without overriding native text selection until block-selection mode is active. Drag handles must move the current selected range and display the destination hierarchy.

```ts
// Every successful block transform closes as one undoable transaction.
const next = transformSelectedBlocks(editor.state, operation);
if (next !== null) editor.view.dispatch(next.scrollIntoView());
// transformSelectedBlocks(state, operation): Transaction | null is implemented in block-commands.ts.
```

- [x] **Step4: Run GREEN and real pointer/keyboard E2E.** Drag a nested list item across parents, drag a contiguous pair, then undo/redo and save/reload. Compare canonical order/hierarchy/IDs from the API, not only the rendered text. Copy a block link and reopen it through the existing target navigation. Run the affected editor/Web suites once.
- [x] **Step5: Self-review and commit** `feat(editor): complete block commands and range interactions`.

## Task 4: Markdown conversion and predictable clipboard behavior

**Files:**
- Create `packages/editor/src/markdown/markdown-codec.ts`, `markdown-codec.test.ts`, `markdown-node-handlers.ts`, and fixtures for all version2 nodes/marks plus unsupported tables/raw HTML/external images.
- Create Web editor `clipboard-extension.ts`, `clipboard-extension.test.ts` and `apps/web/e2e/clipboard-flow.spec.ts`; integrate with `document-editor.tsx` without replacing the asset-file paste/drop extension.
- Add matched `@tiptap/markdown@3.31.3` and update the lockfile. Export the pure conversion interface from the editor package.

**Interfaces:**

```ts
export type ConversionWarning = { code: 'UNSUPPORTED_BLOCK' | 'EXTERNAL_IMAGE' | 'LOSSY_FORMAT'; path: string; message: string };
export type MarkdownContext = {
  assetHref: (assetId: string) => string;
  documentHref: (documentId: string, blockId: string | null) => string;
};
export function toMarkdown(content: EditorDocument, context: MarkdownContext): { markdown: string; warnings: ConversionWarning[] };
export function fromMarkdown(markdown: string): { content: EditorDocument; contentSchemaVersion: 2; warnings: ConversionWarning[] };
```

- [x] **Step1: Write RED fixtures** for headings, emphasis, links, fenced code, ordered/bullet/task lists, nested quotes/callouts, horizontal rules, image/attachment link rendering and internal links. Plain Markdown import generates fresh block IDs; it must not pretend to preserve IDs unavailable in the exchange text. Preserve all supported visible content and report lossy formats explicitly.

```ts
const imported = fromMarkdown('# Title\n\n- [x] done\n\n```java\nclass Note {}\n```');
expect(imported.contentSchemaVersion).toBe(2);
expect(imported.content.content.map((node) => node.type)).toEqual(['heading', 'taskList', 'codeBlock']);
expect(fromMarkdown('| a | b |\n|---|---|\n| 1 | 2 |').warnings.some((warning) => warning.code === 'UNSUPPORTED_BLOCK')).toBe(true);
expect(toMarkdown(assetFixture, exportContext).markdown).not.toContain('blob:');
```

- [x] **Step2: Run codec/clipboard tests and record RED.** Add actual clipboard samples for a web paragraph/list/link with irrelevant styles, a script/event attribute, a selected-text URL paste, multiline Markdown and a paste into a code block.
- [x] **Step3: Implement a standalone MarkdownManager adapter and explicit handlers.** Use ordinary CommonMark/GFM for supported text/list/code structures. Callouts serialize as quoted text with a readable kind label; highlight serializes as its text, with `LOSSY_FORMAT` warnings for presentation not represented by standard Markdown. Assets use supplied safe export URLs and never disk paths; internal links use the supplied mapping. Unresolved/external images on import become readable link/alt content with warnings, never automatic network uploads. Unsupported tables preserve cell text as paragraphs plus a warning. Raw HTML in Markdown is treated as literal/readable content, not inserted as executable markup. Normalize/validate all resulting JSON and URLs before insertion.

```ts
const converted = fromMarkdown(clipboardText);
editor.chain().focus().insertContent(converted.content.content).run();
// File payloads stay with the existing asset extension. Inside code blocks use literal text.
// A safe URL pasted over selected text applies a link mark to that selection instead of replacing its label.
```

- [x] **Step4: Run GREEN, codec fixtures in Node and browser, and actual clipboard E2E.** HTML paste must preserve useful structure while stripping scripts/event/style attributes and unsafe link schemes; it must not introduce remote image nodes. Markdown/code/list paste, undo, save/reload and stable IDs of pre-existing blocks must hold. Composition events must not trigger conversion mid-IME. Run affected suites once.
- [x] **Step5: Self-review and commit** `feat(editor): add tested markdown conversion and structured paste`.

## Final acceptance and remaining release work

2026-09-06 status: Tasks 2–4 implementation and their focused verification/commits are complete on the development branch. The final bundled review fixes are being verified; local-main integration and controller acceptance on the final fix commit are still pending. See [the phase report](../reports/2026-09-05-phase-4-editor-quality.md) for the distinction between pre-fix evidence and final verification. The previously recorded 500-block run passed at `0d1d70a2`; it does not establish final-fix performance or physical IME acceptance.

- [ ] Run the combined editor/Web/API checks and actual browser flows once after all tasks; regenerate the OpenAPI contract and check for drift.
- [ ] Repeat the500-ordinary-block input/selection/scroll probe over three warmed runs on the reference machine. Record viewport, sample counts and competing workload. Use initial local observations (input p95≈23ms, selection≈10ms, scroll rAF≈26ms) to set a concrete budget before optimization; proposed local gates are input/selection p95≤50ms and scroll frame-interval p95≤33ms. Do not present rAF timing as actual paint or IME latency.
- [ ] Exercise Chrome and Safari Chinese IME, conversion/undo, nested block drag, focus recovery and mobile layout with actual user-visible interaction. Record physical IME/manual acceptance separately from Chromium/WebKit automation.
- [ ] Perform one bounded whole-plan review and fix concrete issues. The controller verifies and merges completed slices into local main; preserve any unfinished work in its development worktree. Do not push remotely.
- [ ] Deliver the separate workspace portability/export workflow before marking the product's section19 completion definition satisfied. This plan's conversion helpers alone are not a downloadable knowledge-base backup or export product.
