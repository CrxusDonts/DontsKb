# Phase4 editor quality progress and acceptance

Status: in progress. Phase base `afd68964`; Task1 integrated into local main at `3cf5ac1b`; isolated branch `codex/phase-4-editor-quality`. This phase implements the approved editor-quality plan; it does not reopen completed Phase1–3 implementation/reviews or declare the remaining product release gates complete.

## Task1: Versioned content, callout and highlight

Task1 accepted at `1961e4a0` (implementation `8fabf0f8` plus one review fix). Existing content/history version1 remains readable and immutable where appropriate; new documents/content writes and restored historical content use explicit migration to version2. Title/tree-only mutations preserve the stored content version. Legacy IndexedDB drafts without a version field are treated as1, and unsupported future drafts are retained rather than overwritten with empty content.

Root prepared an independent fixture through the genuine Phase3 production API before updating the server. It contains a nested list, internal document link, authenticated text attachment, Java code, stable block IDs and an immutable version1 snapshot. The fixture lives only in a disposable native PostgreSQL browser-test database and temporary asset directory. The runtime probe already demonstrated RED against the old API: explicitly declared legacy content import is rejected because the old DTO does not accept `contentSchemaVersion`. An earlier probe invocation omitted the required nullable `beforeDocumentId`; that harness parameter was corrected without changing product code. The acceptance probe will rerun against the upgraded API, checking metadata-only version preservation, current-version writes, old snapshot equality, migrated restore and unchanged attachment bytes.

### Independent upgrade acceptance

The built API and Web now pass the independent upgrade probes against genuine pre-upgrade fixtures. Migration0008 changed the document default from1 to2 while all8 existing documents and13 historical snapshots retained exactly the same IDs, stored versions and content hashes. No bulk content rewrite occurred.

The authenticated API probe passed legacy reads, title/move-only version preservation, explicitly declared version1 import to2, callout/highlight content writes, immutable original history, restore to2 with exact original block IDs, mixed history versions, invalid-version rejection and byte-identical attachment download.

Real Chromium then reopened the IndexedDB state saved by the old production Web app. The unversioned local draft recovered to2 with its exact title/body/IDs and was deleted only after the server acknowledgment. The unsupported future-version draft remained byte-for-byte equivalent as a raw IndexedDB row, showed a readable compatibility alert without mounting an editor, and left the server revision/content unchanged. These are runtime checks, not solely mocked draft tests.

Root API build and Web build passed; the latter reports a large-bundle warning (1,329.20kB minified /408.16kB gzip), with no claim that Task1 caused it. Root's cache-bypassed package run passed editor55/client5/Web212/API184/production startup1, with7 database-gated authentication tests skipped and shared containing no tests; all5 typechecks passed. React act warnings and Dexie test teardown connection warnings remain explicitly recorded for final-review triage rather than suppressed. Probe artifacts are temporary test data, not committed application files.

The independent Task1 review found an actionable gap beyond the successful initial draft-read probe: clicking “继续编辑” after a future-version alert could permit a subsequent save to overwrite the retained raw draft. A new actual Chromium probe reproduced RED against the committed Web artifact (unsafe Continue remained present); the original implementer is fixing this boundary, including the separate title-edit path. Task1 is not accepted or merged yet. Existing DocumentEditor tests provide current automated undo/IME-guard evidence; new callout/highlight undo coverage is being added, while physical IME remains a separate gate.

That finding is now fixed in `1961e4a0`: the unsupported-draft UI blocks unsafe continuation, title/body editing and historical restore; the storage transaction also refuses to replace an unsupported raw row. Ordinary storage-failure recovery remains unchanged. Focused Web40/editor8 tests and types passed; the rebuilt Web passed the unchanged real-Chromium RED→GREEN probe, including retry/raw preservation and unchanged server title/body/revision. Scoped re-review approved the fix with no new breakage. Root's final cache-bypassed pre-integration run passed editor57/client5/Web213/API184 plus production startup1 (7 database-gated auth skips, shared no tests). The task is accepted; the earlier paragraphs retain chronological failure evidence.

No callout controls, link/code polishing, block-range interactions, Markdown conversion or final editor-quality acceptance are claimed complete yet. Actual Docker startup, physical Chrome/Safari Chinese IME, calibrated500-block performance and usable workspace export remain explicit release work.

### Local-main integration

Main acquired an independent README Chinese-translation commit (`18dce261`) during Task1, so the requested fast-forward correctly refused. A normal local merge (`3cf5ac1b`) preserved that commit and integrated the verified Task1 implementation/fix/report without conflicts. The development worktree was then fast-forwarded to the same merge baseline. No remote push, branch deletion or workspace cleanup occurred; the user's untracked `.pnpm-store/` remains intact.

From the main directory, the complete cache-bypassed test/check command passed all10 tasks: editor57/client5/Web213/API184/production startup1 and all5 typechecks, with7 database-gated auth skips and shared containing no tests. An initial offline dependency check lacked cached package-policy metadata; the normal command fetched it and verified all500 lockfile entries successfully without disabling policies or changing global configuration.

## Decisions

1. Reuse the existing isolated worktree on a new Phase4 branch; tradeoff: its folder name still mentions Phase2, while main remains stable.
2. Continue independent editor work after Phase3 code/native/browser acceptance while Docker runtime is unavailable; tradeoff: container-specific corrections may remain before release, and native restore is not claimed as container proof.
3. Treat legacy unversioned drafts as1 and preserve unsupported raw future drafts; tradeoff: a future-version draft requires a compatible client or explicit diagnostic/export handling before editing.
4. Leave the existing recursive projections and typed DocumentWritePort/VersionService implementation unchanged, with compatibility tests, despite their appearance in Task1's edit list. Both root and reviewer inspected these interfaces and found the required version flow already present. Tradeoff: future schema changes may require explicit interface work; empty edits now would not improve the behavior or evidence.
