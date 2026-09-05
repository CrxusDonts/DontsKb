# Phase 3 progress and runtime acceptance

Status: in progress. Branch `codex/phase-3-assets-and-operations`, based on verified Phase 2 runtime fix `11bba710`; plan `ad07fda9`.

## Runtime checks before adding assets

- Phase 2 production Web build and built API passed both existing Chromium flows on native PostgreSQL 17.9. See the Phase 2 report for migration/auth/database evidence.
- Actual offline recovery probe passed: edit offline, wait for the offline status, close the tab, reconnect, reopen the document, choose the persisted IndexedDB draft, and verify the recovered title on the server.
- Actual multi-tab conflict probe passed: save in the first tab, edit from a stale second tab, observe conflict, preserve the local edit as a new document, and verify the original server version remains intact.
- The recovery/conflict scenario is now an executable Playwright test in `apps/web/e2e/recovery-flow.spec.ts`; its first production-artifact run passed in 7.4 seconds.
- The new `apps/web/e2e/long-document.spec.ts` uses 500 ordinary Chinese paragraphs and explicitly verifies the request exceeds 100 KiB. Its first actual run failed at document creation with HTTP 413. `configureHttpApplication` currently uses the default Express JSON limit; Task 1 includes the targeted correction and parser-limit regression. No performance budget is claimed before this save path works.
- Desktop screenshot was inspected: the quiet three-pane layout is present. The Outline tab still contains fixed `Notes` / `Next steps` entries, not document headings. This remains a concrete release UX gap to fix while integrating the next editor/context-panel work, not a completed outline feature.

## Decisions and limits

- Keep all history and binary files initially. Retention/garbage collection remains disabled until recoverable backups exist; the tradeoff is disk growth.
- Reuse the existing isolated worktree on a new local Phase 3 branch; the directory name remains `phase-2-knowledge-organization`. No merge or push was performed.
- Docker was not responsive at the earlier bounded probe. Native PostgreSQL and production artifacts allow meaningful runtime validation, but do not establish Compose/Caddy deployment success.
- Physical Safari/Chinese IME, measured long-document input/scroll budgets, complete Markdown exchange/export, and remaining editor feature-quality gates must be resolved or clearly disclosed before claiming the complete release meets the architecture spec's completion definition.

## Additional native compatibility/toolchain evidence

- WebKit 26.5 was installed into a temporary directory, not into the system browser. On HTTP localhost it did not retain production Secure cookies; login succeeded at the endpoint but authenticated document calls returned401. The same production Web/API artifacts were then tested over a temporary localhost HTTPS proxy without changing product cookie settings or system certificate trust.
- Over HTTPS, WebKit `editor-flow.spec.ts` and `recovery-flow.spec.ts` both passed (10.5 seconds total). This establishes automated engine-level editing/recovery compatibility, not physical Safari IME acceptance. The test context accepted only the local self-signed certificate for this run.
- WebKit `knowledge-organization.spec.ts` also passed over HTTPS (17.1 seconds), including actual page reparenting, persisted tags/links, backlinks and title/tag/Chinese-body block jumps.
- PostgreSQL17.11 client backup tools were unpacked into a temporary directory from the published Homebrew bottles, with SHA-256 verification; no system package installation was performed. Actual `pg_dump` and `pg_restore` succeeded from a disposable source to a fresh destination database. Counts and row digests matched for documents(7), links(1), document-tags(2), tags(2), and search(7). This proves the toolchain works; the coordinated Phase3 database-plus-files backup is still to be implemented and verified.

## Long-document retest

- With the Task1 API build and migration0006, the unchanged 500-block Chromium acceptance test passed (2.9 seconds total): create a JSON request over100KiB, edit, save, reload, preserve all500 blocks and the first blockId.
- A separate instrumented Chromium probe on this machine observed121ms from navigation until ready to type;36 keydown-to-next-animation-frame samples had median6ms, p95 22.8ms and maximum26.1ms. A second small Chromium acceptance run was concurrent; these are initial observations, not a calibrated cross-device performance guarantee or an IME/paint measurement.
- The mobile document width equalled the375px viewport, but visual inspection exposed a long-title header defect: the save label wrapped vertically and the single-line title clipped. Task2 now includes a targeted responsive header/title regression and correction. Geometry-only assertions were insufficient to establish presentation quality.
- An additional headless Chromium interaction probe on the current production Web artifact performed30 Shift+ArrowDown selections (860 selected characters),24 wheel inputs and navigation to the final paragraph. All500 blocks and the final blockId remained present. Selection keydown-to-next-rAF measured median6.2ms/p95 9.9ms/max10.9ms;72 rAF intervals during the wheel sequence measured median10.5ms/p95 25.7ms/max27.3ms. These are local observations only, not actual-paint, physical IME or cross-device acceptance budgets.

## Asset API runtime smoke

The first real authenticated multipart upload against the built API, PostgreSQL and temporary file directory returned201. Download returned200 with identical bytes and SHA-256, canonical attachment JSON was saved and read back, and an unauthenticated download returned401. The same probe exposed incorrect UTF-8 multipart filename decoding (`实栈附件.txt` persisted as mojibake); the Task1 implementer is correcting this HTTP-adapter issue with a Chinese-filename regression before completion.

Task1 implementation was committed as `658b8b45`, including the filename correction. A rebuilt-API retest passed the exact Chinese filename assertion plus the upload/download/hash/reference/auth checks. The implementer's verification passed API167 tests plus production-artifact smoke, PostgreSQL22 integration tests, editor40 tests, API-client5 tests and the relevant typechecks. The7 database-gated auth tests were skipped in that package run; earlier native auth acceptance and these authenticated runtime probes remain separate evidence. Task-scoped independent review is pending; frontend upload UI and version/backup tasks are not complete.

Task1 review and fix round1 are now complete at `41fc089a`: both asset renderers preserve `data-blockid`, and multipart normalization handles the additional real failing filename `好.txt`. Focused renderer2/controller12 regressions and typechecks passed; scoped independent re-review approved both corrections. The rebuilt API passed the exact `好.txt` filename, bytes/hash, reference-save and anonymous-denial probe. Task2 frontend upload implementation is in progress.

## Database and asset restore preflight

An actual custom-format dump of the disposable native database and a copy of its immutable asset directory were restored into a fresh database and directory. Source and destination counts and deterministic row digests matched for documents(10), document-links(1), document-tags(2), tags(2), search(10), assets(4), and document-asset-references(3). Every restored asset file matched its database SHA-256 and byte size (4/4).

This is a controlled toolchain/data-shape preflight, not completion of the production backup workflow: API maintenance coordination, the manifest/validation scripts, version-history coverage and Docker deployment still belong to the remaining Phase3 work.

## Editor release gates after this phase

Phase3 acceptance must not be confused with the complete Notion-quality release gate. A source inventory at `41fc089a` confirms these specific follow-ups, beyond the assets/history/operations tasks already underway:

- `create-editor-extensions.ts` and schema tests still intentionally omit callout and highlight; the code block has no language/copy UI. Add these with canonical schema, projections and exchange fixtures.
- `selection-toolbar.tsx` uses a browser prompt for links. Replace it with a keyboard-accessible contextual link interaction and verify selection/focus restoration and dismissal.
- `block-controls.tsx` currently exposes conversion, duplicate, delete and a single add-after action. Complete the approved insert-before/after, copy-block-link and keyboard block operations; verify contiguous multi-block selection and nested drag/undo in an actual browser rather than assuming the drag-handle dependency proves them.
- The editor package has schema validation and stable-ID tests but no Markdown exchange/conversion or explicit content-version migration module. Add the migration/export escape hatch before declaring the content model portable.
- Existing tests cover slash/internal-link composition guards, not physical Chinese IME behavior. Rich HTML/Markdown/list paste fixtures, genuine Chrome/Safari input/undo, and a calibrated 500-block input/selection/scroll budget remain release acceptance work.

This inventory is a bounded release checklist, not a second review of completed Phase2 or an instruction to widen the in-flight Task2 implementation.

## Asset editor runtime acceptance (in progress)

Task2's focused tests passed76/76, the Web suite188/188 and Web typecheck/build passed. The first real Chromium run exposed `font: inherit` overriding the intended title line-height; restoring explicit line-height fixed the measurable mobile assertion. A subsequent run completed upload, typing while pending, caption save, reload and intrinsic image size checks, but its download was canceled by Chromium in the temporary self-signed HTTPS environment. Pinning only that disposable certificate's SPKI in the temporary browser launch configuration made the unchanged full scenario pass (4.9 seconds), including identical downloaded bytes. No product cookie/TLS setting or system trust store was changed.

Desktop and375px screenshots now show readable multiline titles, nonwrapping save status and fitting attachment rows. They also exposed an integration defect: a first-block image node selection triggered the text formatting BubbleMenu, even with sidebar focus. Task2 is correcting text-selection/focus eligibility with targeted regressions before its review gate; this visual issue is not waived by the passing asset E2E.

The BubbleMenu correction subsequently passed29 focused editor/toolbar tests and the Web production build. Re-inspected desktop and375px screenshots with an actual1600x1000 PNG show a fitting image/caption and no stray formatting toolbar. WebKit initially exposed a test-harness issue: replaying intercepted multipart uploads with `route.fetch` sent an empty file. Replacing that replay with a controlled pending-upload gate followed by `route.continue` preserved the browser's original file bytes; the full unchanged-product WebKit asset scenario then passed in4.4 seconds. The gate now deterministically holds the first upload while the test continues typing, rather than depending on a250ms delay. Task-scoped review remains pending.

Task2's first review found a normal navigation gap: browser back/forward bypassed the explicit page-switch warning and silently disposed unfinished uploads. A real Chromium probe reproduced RED (expected one confirmation, observed zero). Fix round1 added history-navigation protection and accurate wording for both pending and retryable failed uploads. Focused app/document/editor tests passed66/66, typecheck/build passed, and the same actual Chromium/WebKit probe passed all seven decisions: cancel/accept back, cancel/accept forward, explicit page switch once, cancel/accept new-page creation. Canceling kept the route, file and typed text; accepted navigation proceeded without double prompts. The implementation's history integration is awaiting scoped re-review before Task2 is considered complete.

Task2 is now complete (`9739a68a`, fix `29d5c544`). Scoped re-review approved both findings with no new breakage. Root and reviewer separately confirmed the installed TanStack History1.162.1 public blocker unconditionally rolls blocked history pops forward by one entry, which breaks cancellation of FORWARD traversal. The localized inverse-index guard is an explicit compatibility decision, protected by route tests and actual Chromium/WebKit traversal checks; revisit its `__TSR_index` dependency when upgrading the router. History/restore and production backup tasks remain unfinished.

## Local main integration

At the user's request, local `main` was fast-forwarded from `8a5b16fc` to `5ab34763`, including completed Phases1–2 and Phase3 Tasks1–2. Task3's uncommitted backend implementation stayed in its development worktree. No remote push or worktree deletion occurred.

The exact committed snapshot passed all package typechecks and the complete package test command before merging. An initial simultaneous test/typecheck run had one editor-mount timeout; the unchanged focused file passed10/10 and the full package-serial run passed. After merging, the main-directory run independently passed Web193, API169, editor40, generated-client5 and production-artifact startup1. The7 database-gated auth tests then passed explicitly, as did PostgreSQL22 integration tests against a newly created disposable database migrated through0006. Use the existing Node22 Corepack shim first in command-local PATH: the globally earlier Homebrew pnpm11.10 does not match the repository-pinned11.25. No package-manager version or global installation was changed.

## Remaining specification coverage

The Phase4 editor-quality plan covers the writing gaps listed above; it is not implemented yet. A current source check also confirms that the specification's write idempotency contract, actual document trash/restore commands, request-correlated structured logs/basic metrics, and usable Markdown-plus-attachments export are not proven complete by Phases1–3. These remain bounded release work, not reasons to widen the active history task or introduce a service platform. PAT/CLI/Agent implementation remains future scope.

Docker Desktop's current socket still timed out on a three-second read-only ping after local-main integration. Native PostgreSQL/HTTPS acceptance remains valid, but does not establish production Compose/Caddy startup.

## History backend runtime acceptance

Task3's backend-ready checkpoint reported61 passing focused unit/controller/OpenAPI tests,1 real PostgreSQL atomic-restore integration test and a clean API typecheck. Root independently rebuilt the production API, applied0007 to the disposable browser database, and ran an authenticated browser/API/SQL probe. It passed initial snapshot creation, identical-checkpoint deduplication, full snapshot metadata, cursor pagination and A→B→move→restore A. Restore incremented revision to4 while preserving current parent/tags, rebuilt link/search/asset-reference projections, retained B in history, and rejected a stale restore with409 without changing document or history. The frontend history/outline and its restore lifecycle are not yet accepted; this is backend evidence only.

## History frontend runtime acceptance

The Task3 Web build passed and root ran the actual production artifacts over local HTTPS. A visual probe verified a read-only structured heading/list/code preview, cancel preserving current B, confirm restoring A, exact restored API content and a stable outline block URL. Desktop1440px and mobile375px screenshots were inspected: the preview and four context tabs fit, and no editable/upload controls appeared in the preview. The first probe asserted the URL before asynchronous navigation finished; adding an explicit URL wait fixed the probe without changing product code.

The first committed-spec browser run timed out because the1280px viewport starts with a collapsed context panel. The test now explicitly opens that panel when needed and waits for the new document URL before reading its ID. The unchanged product then passed `version-history.spec.ts` in Chromium5.1s and WebKit5.3s, covering explicit checkpoint A, editing B, preview A, restore A, reload persistence, retained B history, and a stale restore409 with unchanged document/history. This is engine-level browser evidence, not physical Safari/Chinese IME acceptance. Task-scoped code review is pending before the history slice is complete or merged.

Task3 implementation committed as `329b1a5c`. Root's fresh complete package test command passed Web204, API179 (plus7 database-gated skips), editor40, client5 and production-artifact startup1. A further actual-browser check restored A and then edited the title: the server advanced one revision and retained the exact A body, proving the ordinary post-restore save did not resurrect B. The task-scoped reviewer has this evidence; its verdict is still pending.

The task review subsequently found one important issue: restore creates before/after snapshots at the same timestamp, and the policy's random-UUID tie-breaker can select the pre-restore snapshot as latest, causing an immediate unchanged checkpoint to duplicate the restored content. Root confirmed the code and requested a revision-first policy lookup plus deterministic PostgreSQL regression, without changing the public timestamp/ID cursor contract. The same bounded fix round also handles an invalid decoded cursor UUID and provides selected-preview load error/retry feedback. The history slice is not yet merged; earlier happy-path evidence does not waive this deduplication requirement.

Task3 is now complete at `d214d463` (implementation `329b1a5c` plus fix round1). The original reviewer approved all three fixes with no new breakage. Focused regressions passed PostgreSQL2/controller5/historyUI4; root rebuilt both artifacts and passed actual post-restore checkpoint exact-ID/count assertions plus a browser preview503→visible error→successful retry. The complete pre-merge package run passed Web205, API180 (plus7 database-gated skips), editor40, client5 and production startup1. Public pagination remains timestamp/ID ordered; only the internal checkpoint policy uses revision-first ordering. The controller will integrate this verified slice into local main, preserving the development worktree for Task4. Production deployment/backups and remaining editor/release work are still unfinished.

Local-main integration is now complete through `cd7bdaaa`. Post-merge validation exposed an old concurrency fixture that supplied an actor ID without an actual user row; the new history foreign key correctly rejected it. The narrowly reviewed fixture fix seeds user/workspace/membership and preserves both independent clients and original concurrency assertions, without changing product code or constraints. Main now passes all24 PostgreSQL tests, all5 package typechecks, and the full package command (Web205/API180/editor40/client5/production startup1). The7 authentication tests passed separately in a fresh migrated database: running owner-bootstrap checks against an already populated integration-fixture database is invalid because bootstrap intentionally refuses a different existing owner. An isolated asset-controller run and the subsequent complete package run passed after one initial upload-test timeout; no product change was made for that transient result. The development worktree remains available for Task4; nothing was pushed remotely.

## Deployment and backup acceptance (in progress)

Task4's native smoke checkpoint passed with actual PostgreSQL17.9 server/17.11 client tools, not mocks. Root then independently stopped the browser API writers and ran the new backup and restore commands against the actual Chromium acceptance database, restoring into a separate empty database and absent asset directory. All15 application/migration tables matched by row count and SHA-256 of ordered row content, including8 documents,13 versions,2 asset records/references,1 internal link,2 tags and8 search projections. Both uploaded files matched their original byte sizes and SHA-256, and the source database remained unchanged. This proves coordinated native database-plus-files restore; production Docker startup remains a separate unverified gate.

OpenAPI regeneration produced no contract drift. The full fresh-database Chromium suite passed assets, basic editing,500-block content, offline/conflict recovery and version history (5/6). Page organization reached its backlink navigation step but timed out: a context-tab click was accepted while the new page was loading, then the newly mounted context panel reset to Outline. The trace records the selected Backlinks tab followed by the final Outline panel. A deterministic delayed-document-load probe is being prepared to distinguish and verify this lifecycle issue; the full browser acceptance gate is not yet complete. No test assertion has been removed or arbitrary delay added.

The fresh WebKit run subsequently produced the same5/6 outcome and identical backlink-step timeout. Root's delayed-GET browser probe then deterministically reproduced the lifecycle defect: `enabledWhileLoading=true`, selected Backlinks before releasing the document response, then `selectedAfterLoad=false`. The loading `WorkspaceShell` is replaced by the loaded page subtree, losing its local context-tab state. This is an accepted-click lifecycle issue to resolve in the final acceptance fix wave, not a request to relax the existing browser assertions.

The restored database was also exercised through the production API over HTTPS. Login succeeded, all8 document bodies matched their database snapshots, all13 history snapshots were readable, tree/tag/backlink/search routes succeeded, and both authenticated attachment downloads matched their restored bytes. Native restore now has both data-integrity and post-recovery application evidence.
