# Phase 2 knowledge organization checkpoint

Date: 2026-09-05 (Asia/Shanghai)

Status: see the latest native runtime acceptance section below. Earlier sections preserve the original checkpoint evidence and its then-unavailable database/browser environment.

## Scope and immutable history

Design: [product architecture](../specs/2026-09-05-dontskb-product-architecture-design.md). Plan: [Phase 2 implementation](../plans/2026-09-05-phase-2-knowledge-organization.md).

Phase 1 base: `df5780703cdeb6fb8d0bba4400cfd90aa260433f`.

Phase 2 plan: `902af25a52b040eb816c00c4b50b6e7ef1e7cf6b`.

| Task | Implementation commit | Review fix commits, in order |
| --- | --- | --- |
| 1 — tree domain/application | `ba23bf2000b6943baff7250456f1c5ce4287026d` | — |
| 2 — persistent tree and HTTP/OpenAPI | `36b23ae1fae5b1f75c09efad69003f4078374113` | `b90847ce3cf2cbf55cb4b8ae26e0ea9bbdb357e6` |
| 3 — navigable sortable tree | `8b45755f8e4e3e53194f0e45b69754006ab9f393` | `3d7b5af0074ba6a97f272a69806818c0d92fa038` |
| 4 — canonical links and projections | `e9eb038b92471763ac437c56ec510816633b991d` | `f1d8ff3bc89b81935f4f5c920b62cab8cf0acaea` |
| 5 — atomic links/backlinks | `f951cce7f23566b30d1463fb76fb5b2a979fc9b3` | `6a6be042dc44ea7bed29a7b2c2a0c4ab34fc0dc7` |
| 6 — editor link picker and block navigation | `215c2de33919a3842595b4d309d6753660de7c69` | — |
| 7 — tags and Properties | `09d916c882878e43d0ab1df03cd3181f146679e3` | `aec7d348b912735dd2abde79c6c19d61f1b1e53c` |
| 8 — PostgreSQL search | `2c0a40462799b41cbefe3a098cfe0b9153dce8d4` | `e2c96cd2e90a52748caea29b6c37b5c466fa19b2`, `734de1fe4e07401db59c337502ef31e1cb0cc308` |
| 9 — workspace search palette | `ce1b7e254cd8a8a78346dcd8e16aea1022705de3` | `a07516e71a0059b63b77fe05739f8a6c7c4bc3c8` |
| 10 — browser contracts, README, this report | This report's introducing commit, message `feat: complete knowledge organization loop` | Parent/base: `a07516e71a0059b63b77fe05739f8a6c7c4bc3c8` |

A commit cannot contain its own hash without changing that hash. Resolve the immutable Task 10 commit from the report's introduction, then use that SHA for review (the controller also records it after commit):

```bash
git log --diff-filter=A --format=%H -- docs/superpowers/reports/2026-09-05-phase-2-knowledge-organization.md
```

Task 10 changes only the two Playwright specs, README, and this report. No production behavior was changed on the basis of an environment failure. Ignored SDD reports, review packages, and the controller-owned ledger are not included in the checkpoint.

## Task 1–9 RED/GREEN record

These are the recorded implementation/review results, checked against the task reports and immutable history. The fresh all-package run below is separate evidence.

| Task | Recorded meaningful RED | Recorded GREEN |
| --- | --- | --- |
| 1 | Missing move/tree rules and list/create/move methods; wrong binary-order mutation failed | Domain/application 24 tests; API check |
| 2 | Parent create returned 400 and new tree/move routes returned 404; OpenAPI omitted integer/closed-object move constraints | HTTP/OpenAPI 21 tests; client 3 tests; API 51 + artifact 1 |
| 3 | Static tree lacked real pages; root row click did not navigate; create preceded flush | Root/create regressions 17 tests; full Web 86 tests; keyboard-sensor mutation failed |
| 4 | Internal-link node and extractors absent; hard break projected `foobar` instead of `foo\nbar` | Editor 30 tests; production artifact 1 |
| 5 | Application writes lacked projections and backlinks route/provider were absent | Knowledge 52 tests; API 57 + artifact 1; real PostgreSQL rollback tests written but not executed |
| 6 | Picker/backlink modules and block routing absent; direct DOM flash was removed by ProseMirror | Focused Web 81; full Web 109; editor 30 |
| 7 | Tag API routes returned 404; Properties lost optimistic state on remount; raw Enter selected a prefix suggestion | Tag editor 10; document/tag-hook 24; full Web 124; API 80 + artifact 1 |
| 8 | Search modules/contracts absent; fuzzy extent, first-block order, and deep-token snippets failed independently | Search 36; API 116 + artifact 1; client 5; all four integration suites / 17 tests collected |
| 9 | Palette/route wiring absent; cursor, focus, query, and flush regressions; removing q-only `resetScroll: false` caused real Router scroll resets | Search/app/workspace 46; Web 149; editor 30; Web check/build |

PostgreSQL execution was unavailable throughout Tasks 2, 5, 7, and 8. Their compiled tests and later collection must not be described as transaction, migration, ranking, or isolation runtime proof.

The previously reviewed boundaries remain: tags are a separate workspace relation aggregate and do not increment the document revision; canonical JSON, link projection, and search projection share the document write transaction; clients use the generated API; sort keys use case-sensitive comparison; source blocks use stable IDs. Phase 2 does not change these decisions.

## Task 10 browser contract

`apps/web/e2e/knowledge-organization.spec.ts` drives real Better Auth email/password login and then performs business writes only through UI interaction. Reading the responses to UI requests is used for assertions; it does not seed business data through API calls.

The contract creates root `Architecture`, with a unique Chinese text block containing the exact title, then creates child `TypeScript notes`, assigns `TypeScript` and `知识库`, and inserts the Architecture link by typing `[[Architecture` and pressing Enter. Both documents have numeric padding before and after their addressed block so a correct destination requires actual scrolling, and the final save assertion waits for a PATCH containing the final typed marker as well as `已保存`.

It then:

1. Reloads `/` and opens both saved pages from the real page tree, checking text, stable block ID, link, and persisted tags.
2. Uses a desktop 1600 × 1000 viewport and real pointer movement from the named drag handle. It checks the child starts 18 px deeper, the move request returns 200 with root parent and the expected before-page ID, and after reload its indentation equals the root and its row precedes Architecture.
3. Opens Architecture's Backlinks and follows the named source to the exact source-block URL.
4. Searches exact title `Architecture`, tag `知识库`, and the unique Chinese body text. Each result must have the expected title, snippet, match kind, document ID, and source-block ID. Each jump must clear `q`, address `block`, place the block fully in the viewport near its center, scroll more than 300 px, and show then remove the block flash.
5. Exercises Properties and Search controls at 768 × 768 and 375 × 812, including pointer dismissal of the palette.

The title/tag fixture intentionally also contains those terms in its target body block. Ordinary title/tag-only results may legitimately have no source block; this fixture makes all three requested block-jump assertions mandatory without changing that API contract.

`apps/web/e2e/editor-flow.spec.ts` retains its code-block editing, PATCH/save-status, direct reload, three-viewport non-overlap, and sidebar-collapse checks. It additionally requires the real Better Auth 200 response and reopening the saved code document from a reloaded root tree.

The fixed page titles require a fresh disposable browser-test workspace; duplicate rows are not silently selected by index. README documents an isolated Compose project and the idempotent test-only bootstrap command. Bootstrap reuses the same owner/workspace, does not reset its password, and refuses a different owner.

## Fresh forced package gate

Executed with Node 22.23.1, pnpm 11.25.0, Vitest 5.0.0, and Vite 8.2.2. Every command exited 0:

```text
CI=true TURBO_FORCE=true corepack pnpm exec turbo run check --force
Tasks: 5 successful, 5 total
Cached: 0 cached, 5 total

CI=true TURBO_FORCE=true corepack pnpm exec turbo run test --force
Tasks: 5 successful, 5 total
Cached: 0 cached, 5 total

CI=true TURBO_FORCE=true corepack pnpm exec turbo run build --force
Tasks: 4 successful, 4 total
Cached: 0 cached, 4 total
```

| Package/check | Fresh result |
| --- | --- |
| Editor | 4 files / 30 passed |
| API client | 1 file / 5 passed |
| API non-integration | 16 passed files, 1 skipped file / 116 passed, 7 skipped |
| API production Node artifact | 1 passed, 0 failed; process served liveness |
| Web | 23 files / 149 passed |
| Shared | No test files; configured `--passWithNoTests`, exit 0 |
| Total executed assertions/tests reported by runners | 301 passed, 7 environment-gated authentication tests skipped |

The production artifact liveness test is not database readiness, Compose startup, or a browser test. Root unit tests explicitly exclude PostgreSQL integration suites.

Warnings and diagnostics were retained:

- Web Router tests `opens a direct root query after auth and mirrors input with history replacement` and `opens a direct document query and preserves its block while replacing q` emitted React `act(...)` warnings (MatchesInner, MatchImpl, WorkspaceRoute/DocumentRoute).
- The three IndexedDB draft-store tests emitted Dexie connection-close notices for their disposable test databases.
- Vitest reported jsdom creation in 23 files as a performance advisory.
- Vite transformed 4,996 modules. Output was CSS 24.21 kB (gzip 4.65 kB) and main JS 1,275.51 kB (gzip 392.80 kB), with the existing **chunk larger than 500 kB** advisory. The warning threshold was not raised or hidden.
- Browser attempts emitted the `NO_COLOR`/`FORCE_COLOR` warning. An auxiliary parallel pnpm invocation emitted a transient missing `tsx` bin chmod warning; the migration CLI still ran and failed on its explicit missing-URL guard. No dependency manifest or lockfile change was made.

Additional static browser-contract verification:

```text
corepack pnpm --filter @dontskb/web exec playwright test --list
Total: 2 tests in 2 files

corepack pnpm --filter @dontskb/web exec playwright test e2e/knowledge-organization.spec.ts --list
Total: 1 test in 1 file
```

Both E2E files also passed a separate strict `tsc --noEmit` invocation with the installed Node type root. The normal Web tsconfig includes `src` and `vite.config.ts`, so its package check alone does not typecheck E2E files. An initial standalone invocation without Node types reported only missing `process`; supplying the installed `@types/node@26.4.1` resolved that invocation error without changing code.

## Runtime and clean-room PostgreSQL evidence

No existing user database or data volume was reset or deleted. No disposable database could be provisioned because Docker Desktop did not answer its daemon queries. No test account or business record was created during the failed browser attempts.

| Probe/command | Observed result and interpretation |
| --- | --- |
| `docker context show` | `desktop-linux` |
| `docker compose ps` | No response; interrupted |
| `docker info --format '{{json .ServerVersion}}'` | Timed out; no server version returned |
| `docker compose config --quiet` | Exit 0; configuration parses |
| Single bounded wrapper containing `docker compose up -d --build` | Interrupted without a successful build/start result; no retry/restart cycle was used |
| Read-only Docker info outside sandbox | 10-second timeout, SIGKILL; confirms the daemon problem is not just sandbox access |
| `curl --max-time 5 --fail --silent --show-error http://localhost:8080/health/live` | Exit 56, `Recv failure: Connection reset by peer` |
| Bounded `bash scripts/smoke.sh` | Exit 56 on the first liveness request; readiness and Web were not proven |
| `corepack pnpm --filter @dontskb/api db:migrate` | Exit 1: `DATABASE_URL is required to run Drizzle migrations.` No target database was contacted |
| `corepack pnpm --filter @dontskb/api test:integration` | Four suites failed during loading with `DATABASE_URL is required for PostgreSQL integration tests.` Zero tests executed |

The collector was run separately and exited 0:

```bash
corepack pnpm --filter @dontskb/api exec vitest list --config vitest.integration.config.ts --experimental.preParse
```

It enumerated all **4 suites / 17 tests**:

| Suite | Collected tests | Runtime state |
| --- | ---: | --- |
| `drizzle-document-repository.integration.test.ts` | 2 | Not executed |
| `drizzle-document-write-adapter.integration.test.ts` | 4 | Not executed |
| `drizzle-tag-repository.integration.test.ts` | 4 | Not executed |
| `postgres-search-adapter.integration.test.ts` | 7 | Not executed |

Applying migrations 0000–0005 from empty, the composite parent FK, later-statement transaction rollback, tag uniqueness, English/Chinese/fuzzy search behavior, ordering/pagination, and workspace isolation all remain unproven against real PostgreSQL in this checkpoint. README supplies the disposable-database command path; the existing volume was not used as a substitute.

## Browser RED versus application RED

The first planned invocation (`test:e2e -- knowledge-organization.spec.ts`) collected both specs because the installed Playwright CLI treats arguments after `--` differently from positional file filters. Both attempts stopped before test bodies because macOS denied Chromium's MachPort rendezvous inside the sandbox. This was an execution-environment error, not an application RED. README now uses the verified direct `exec playwright test e2e/knowledge-organization.spec.ts` form to select one spec.

An outside-sandbox pnpm launch initially stopped at `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`; dependency purging was not enabled. The already-installed Playwright CLI was then launched directly, without reinstalling dependencies. Chromium started successfully and ran one selected test:

```text
Running 1 test using 1 worker
FAIL at page.goto('/login'):
net::ERR_CONNECTION_RESET at http://localhost:8080/login
1 failed; test duration 3.0s
```

The browser was given generated temporary test-only credentials without logging them, but it never reached login. The saved trace/error context stays in ignored `apps/web/test-results/` and is not part of this commit.

**Application RED: not reached. Browser GREEN: not obtained.** No claim is made for successful Better Auth login, persisted tree/tag/link behavior, pointer geometry, backlink/search jumps, or responsive controls against the deployed stack. Both specs still require an unchanged real-stack run after Docker is healthy. This runtime gap remains Phase 2 acceptance work, not a deferred Phase 3 feature.

## Review and next checkpoint

Task 10 source/test/documentation changes were reviewed against the actual UI names, generated response contracts, block attributes, and bootstrap semantics. A separate read-only audit checked README and browser-test assumptions. `git diff --check` passed. The Phase 2 range before Task 10 comprised 108 files, 13,451 insertions, and 313 deletions; it is ready for the controller's whole-branch review after this checkpoint commit. No branch was merged, pushed, or deleted, and no worktree was removed.

Remaining Phase 2 verification is concrete: restore a healthy runtime, provision an explicitly disposable empty PostgreSQL database, apply migrations 0000–0005, run all 17 integration tests, bootstrap an isolated test owner, run smoke, and execute both browser specs. Any resulting application failure needs its own exact RED and minimal reviewed repair.

Only the design's Phase 3 product work is deferred: complete image/attachment flows, document history and restore, and production operations with backup/restore verification. This checkpoint adds no other feature deferral.

## Final review fix round

Date: 2026-09-05. Review/fix base: `5871061db4d725494c8ae9cd0bbc344a350090f3`. Commit message: `fix: close phase 2 integration gaps`.

This round addresses the six Important findings from the whole-branch review. It does not change the plan, controller progress, Phase 3 scope, or the already ledgered Minor findings. Resolve the immutable commit that introduces this final-fix report section, avoiding a self-referential hash in its own contents:

```bash
git log -1 --format=%H -G '^## Final review fix round$' -- docs/superpowers/reports/2026-09-05-phase-2-knowledge-organization.md
```

### Corrections and meaningful RED/GREEN

| Finding | Reproduced RED before implementation | Correction and GREEN evidence |
| --- | --- | --- |
| 1 — move/save revisions | Four real DocumentPage + SaveController + PageTree + keyboard-drag composition tests failed: editing after a move left the server title `Today`; pending rename did not flush before move; autosave left the old tree title; navigation completed while a move was pending. | `SaveController.mutateRevision` reserves a shared revision boundary, flushes first, waits through the move, applies its acknowledgement, and rebases newer persisted drafts. Move acknowledgements update the document cache without reverting a newer save; save acknowledgements update tree title/revision. Composition and controller tests: 44 passed, including draft-rebase races, storage retry at the new revision, and refusing a move after a failed pre-move flush. |
| 2 — duplicate legacy sort keys | Legacy before/after/reparent cases threw `generateKeyBetween`'s `>=` error; simultaneous creates returned `['a0', 'a0']`. | Migration 0002 deterministically backfills duplicate sibling groups by binary key and UUID order. The service normalizes remaining legacy duplicates before allocation. Serialized creation allocates distinct ordered keys. Domain/service tests cover insertion positions, reparenting, concurrent creates, preservation of content, and stale saves after repair. The new PostgreSQL upgrade test is collected but NOT RUN. |
| 3 — concurrent cycles | Simultaneous A → B and B → A moves both fulfilled. The new Drizzle boundary tests initially failed because the atomic port was absent. | `DocumentWritePort.mutateTree` keeps workspace locking, a fresh active-tree read, cycle validation, key allocation, CAS, and projection writes inside one Drizzle transaction. A workspace advisory transaction lock serializes tree mutations; ordinary document writes use the same lock. The in-memory port models serialized writes and rollback. The opposite-move regression now has one success, one cycle rejection, and both pages reachable from one root. Real Drizzle with a driver probe confirms lock → read → plan → CAS → projections → commit, and CAS failure → rollback. The two-pool PostgreSQL race tests remain NOT RUN. |
| 4 — same-row indentation | Same-row projections returned null, and real PointerSensor drops emitted zero moves for indentation/outdent. | The tree calculates the final parent and next sibling before deciding no-op. Same-row indentation, reverse outdent, unchanged drops, and existing keyboard sorting pass; tree/projection files: 16 passed. |
| 5 — repeated block navigation | Real Router tests for repeated identical search-result and backlink destinations centered only once instead of twice; Router also issued a top reset. | Explicit block navigation receives a new history-state token and disables Router scroll reset. A q-only history replacement retains that token and the editor instance. The editor observes the token, centers again, and restarts the flash, including same-frame repeats. The five focused Web files passed 76 tests. An isolated Chromium/CSS probe separately demonstrated why a layout read is needed to restart an already-running animation. |
| 6 — PostgreSQL rollback assertions | A real Drizzle query failure wrapped SQLSTATE in `cause`; the old top-level matcher failed before the following assertions. | Both rollback integration tests use the tested `DrizzleQueryError.cause.code` and `cause.constraint` matcher. The tag association primary-key name comes from migration 0004: `document_tags_pkey`. A real Drizzle transaction with a stub PostgreSQL driver reached `begin → update → constraint-error → rollback → outside-read` and its restored-value assertion. Wrong code, wrong constraint, and unexpected success all fail the matcher. Four probe tests passed; actual PostgreSQL rollback remains NOT RUN. |

The first focused TypeScript check also caught test-only return-type incompatibility and unsupported role-query options. Those were corrected without weakening the assertions; the subsequent full forced check passed.

The legacy fallback intentionally advances the revisions of siblings whose stored sort keys it repairs. If an already-open editor holds one of those pre-repair revisions, its next save can receive a recoverable CAS conflict. This protects repaired ordering and content from stale whole-document writes. Migration 0002 repairs normal upgrades, and new concurrent creates cannot introduce the duplicates again. This bounded legacy-state residual is retained; it does not affect the ordinary current-page move/save regression now covered above.

### Fresh final-fix verification

After all production/test changes, the following fresh commands each exited 0:

```text
CI=true TURBO_FORCE=true corepack pnpm exec turbo run check --force
Tasks: 5 successful, 5 total; Cached: 0 cached, 5 total

CI=true TURBO_FORCE=true corepack pnpm exec turbo run test --force
Tasks: 5 successful, 5 total; Cached: 0 cached, 5 total

CI=true TURBO_FORCE=true corepack pnpm exec turbo run build --force
Tasks: 4 successful, 4 total; Cached: 0 cached, 4 total
```

| Final-fix package/check | Fresh result |
| --- | --- |
| Editor | 4 files / 30 passed |
| API client | 1 file / 5 passed |
| API non-integration | 18 passed files, 1 skipped file / 132 passed, 7 original environment-gated authentication tests skipped |
| API production Node artifact | 1 passed, 0 failed; served liveness |
| Web | 23 files / 164 passed |
| Shared | No test files; configured `--passWithNoTests`, exit 0 |
| Executed tests reported by runners | 332 passed, 7 skipped |
| OpenAPI generation and drift | `corepack pnpm --filter @dontskb/api openapi:generate` and `git diff --exit-code -- packages/api-client/openapi.json packages/api-client/src/schema.d.ts`: exit 0; both files byte-identical to the review base |
| Browser collection | `corepack pnpm --filter @dontskb/web exec playwright test --list`: 2 tests in 2 files |
| E2E strict typecheck | Both specs pass separate `tsc --noEmit --strict` with the repository's strict flags and installed Node type root; Web's regular tsconfig still excludes E2E files |
| PostgreSQL collection | `corepack pnpm --filter @dontskb/api exec vitest list --config vitest.integration.config.ts --experimental.preParse`: exit 0, 6 suites / 20 tests |
| Patch hygiene | `git diff --check` passed; changes are limited to the six findings, their regression tests, and this report |

The updated PostgreSQL collector adds `document-tree-migration.integration.test.ts` (1 upgrade test) and `drizzle-document-tree-concurrency.integration.test.ts` (2 tests: concurrent creates and opposite moves) to the previous 4 suites / 17 tests. Collection and TypeScript compilation are not PostgreSQL execution.

Existing React `act(...)` warnings in the two direct-query Router tests, Dexie disposal notices in three draft tests, jsdom setup advisories, and the Vite chunk-size advisory remained visible. Final Web output: CSS 24.21 kB (gzip 4.65 kB), JS 1,278.04 kB (gzip 393.33 kB); API bundle: 876.2 kB. No thresholds were raised and no dependency manifest or lockfile was changed.

### Runtime boundary after the fixes

`DATABASE_URL` was absent in the final-fix environment. No PostgreSQL integration test, migration, database provisioning/reset, Docker lifecycle command, smoke run, or business browser E2E was executed in this round. The prior real-stack failures remain unresolved runtime evidence; this commit does not claim Phase 2 runtime acceptance.

The isolated headless Chromium probe rendered one paragraph and loaded the project's actual `workspace.css`, with no React application, API, database, or Docker. Same-frame class remove/add reused the running animation (`250.7 ms → 260.2 ms`, same animation object); forcing layout between removal and addition produced a new animation (`260.9 ms → 0 ms`). Its first sandbox launch failed at the macOS MachPort rendezvous permission check; the ordinary escalated launch succeeded. This proves the CSS restart mechanism only. Actual Router navigation composition is covered by the in-process Router tests, and the full business flow still requires its real-stack run.

Next runtime acceptance remains: apply migrations 0000–0005 to an explicitly disposable PostgreSQL database, run all **20** integration tests, bootstrap the isolated test owner, run smoke, and execute both unchanged business Playwright specs. Previously ledgered Minor items and Phase 3 features remain outside this fix round. No branch was merged or pushed, and no worktree was removed.

## Final review fix round 2

Date: 2026-09-05. Follow-up base: `d933f7e20b0ef76bd7907d27835d7f0a57b85f95` (the preceding six-finding fix, based on `5871061db4d725494c8ae9cd0bbc344a350090f3`). Commit message: `fix: preserve document revision snapshots`.

The follow-up review accepted five original findings but found that the move/save correction was incomplete for a non-current page. It also identified a P1 stale-body overwrite caused by attaching a move revision to an older cached body. This section supersedes the preceding round's move/save completeness claim; its other corrections and runtime limitations remain unchanged. Resolve this section's introducing immutable commit with:

```bash
git log -1 --format=%H -G '^## Final review fix round 2$' -- docs/superpowers/reports/2026-09-05-phase-2-knowledge-organization.md
```

### Reproduction and corrections

The new composition tests use the actual generated API client and response mapping, actual Router and DocumentPage, editor and SaveController, query caches, and IndexedDB DraftStore under React StrictMode. Only the HTTP transport and session check are injected; IndexedDB uses the existing in-process test implementation. These are not deployed-stack or native-browser persistence tests.

| Finding | Reliable RED | Minimal correction and GREEN |
| --- | --- | --- |
| P1 — inconsistent cached snapshot | With B cached at body v1/revision 1, server and tree at body v2/revision 2, move acknowledgement 3 followed by opening B and changing only its title sent body v1 at base revision 3. The CAS succeeded, reproducing silent loss of body v2. A separate generated-client contract test also failed because move mapping omitted content and updatedAt. | Move mapping carries the complete canonical document snapshot together with tree fields. The acknowledgement atomically replaces the document cache, never grafting its revision onto an old body. A numeric revision guard compares complete snapshots and preserves a newer completed save. The title-only save now retains body v2 and advances revision 3 → 4. Temporarily disabling the guard made the delayed-response test fail by replacing the newer saved body/title/revision 4 with the older move snapshot at revision 3; restoring the guard returned it to GREEN. |
| Important — opening a non-current page while its move is pending | While A was open and B's move request was held, sidebar, search-result, and backlink navigation initialized B's old editor or started its old GET before the acknowledgement. Cached and uncached sidebar cases both failed. | A QueryClient-scoped, document-keyed coordinator synchronously registers pending moves and serializes same-document operations. All new DocumentPage entries gate their query and controller initialization until completion. The move cancels an older in-flight document GET before publishing the complete acknowledgement; failure rolls back and releases the gate. Release does not wait on tree refetch. An already committed current-page controller stays mounted and retains its draft, using the existing flush-before-move revision boundary. A's independent edits and saves remain usable while B moves. |

The first reliable combined RED had **6 failed / 1 passed** at 17:44:52; the already-existing newer-revision guard explained the initially passing delayed-response case. An earlier incorrect backlinks response envelope was a test-fixture error and was corrected before counting the application RED. The first focused typecheck subsequently caught a test-only Map key inference mismatch; its explicit string key type was corrected without weakening any assertion.

The final **10 composition cases** pass: stale-cache body preservation; cached and uncached sidebar entry; search and backlink entry; revisiting a previously mounted B; failed-move gate release; older move response after a newer complete saved snapshot; cancellation of a late old GET; and preserving the current page's exact editor instance and IndexedDB draft through its own move. They check first-save base revisions, server contents, and draft acknowledgement/cleanup. The focused composition + DocumentPage + SaveController run passed **54 tests**; the final StrictMode composition run passed **10 tests** and Web typecheck. A separate read-only audit found no remaining substantive issue in these two fixes.

### Fresh forced verification after round 2

All production and test changes were complete before this fresh gate. Each command exited 0:

```text
CI=true TURBO_FORCE=true corepack pnpm exec turbo run check --force
Tasks: 5 successful, 5 total; Cached: 0 cached, 5 total

CI=true TURBO_FORCE=true corepack pnpm exec turbo run test --force
Tasks: 5 successful, 5 total; Cached: 0 cached, 5 total

CI=true TURBO_FORCE=true corepack pnpm exec turbo run build --force
Tasks: 4 successful, 4 total; Cached: 0 cached, 4 total
```

| Round 2 package/check | Fresh result |
| --- | --- |
| Editor | 4 files / 30 passed |
| API client | 1 file / 5 passed |
| API non-integration | 18 passed files, 1 skipped file / 132 passed, 7 existing environment-gated authentication tests skipped |
| API production Node artifact | 1 passed, 0 failed; built the production artifact and served liveness |
| Web | 24 files / 174 passed |
| Shared | No tests; configured `--passWithNoTests`, exit 0 |
| Executed total | **342 passed, 7 skipped**: the preceding 332 tests plus 10 new composition tests |
| OpenAPI/client drift | Regeneration and `git diff --exit-code -- packages/api-client/openapi.json packages/api-client/src/schema.d.ts` passed; both files remain byte-identical to the original review base |
| Browser contracts | Playwright collection: 2 tests in 2 files; both unchanged E2E specs pass their separate strict `tsc --noEmit` invocation with the installed Node type root |
| PostgreSQL collector | 6 suites / 20 tests collected, exit 0; runtime **NOT RUN** |
| Patch scope | `git diff --check` passed; only the two root-related Web fixes, their tests/fixture type updates, and this report changed |

Tool versions remained Node 22.23.1, pnpm 11.25.0, Turbo 2.10.12, Vitest 5.0.0, and Vite 8.2.2. The API bundle is 876.2 kB. Web transformed 4,997 modules, producing CSS 24.21 kB (gzip 4.65 kB) and JS 1,279.22 kB (gzip 393.71 kB). The existing Vite chunk-size advisory, jsdom setup advisory, and three Dexie disposal notices remained visible. React `act(...)` diagnostics were emitted by the two existing direct-query Router tests and by several new asynchronous move/navigation composition cases; they were not filtered or silenced. No assertions were weakened, warning thresholds raised, or dependency manifests/lockfiles changed to obtain a passing result.

`DATABASE_URL` is still absent. This follow-up made **no** PostgreSQL connection or integration execution, migration/DB lifecycle operation, Docker command, smoke run, or business Playwright run. Collection, in-process HTTP/Router/IndexedDB composition, and artifact liveness do not establish real PostgreSQL or deployed-stack acceptance. The disposable-database and two business-browser acceptance runs described above remain required. Deferred Minor findings, Phase 3, the plan, progress, and SDD controller files were not touched. No branch was merged or pushed, and no worktree was removed.

## Native runtime acceptance

Date: 2026-09-05. Starting commit: `bf0afe55f62f37644e84278d3012cd05807384b0`.

Docker Desktop still did not answer a bounded `docker info` probe. A disposable native PostgreSQL 17.9 cluster was initialized in a new temporary directory and bound only to `127.0.0.1:55439`. Its binaries came from `@embedded-postgres/darwin-arm64@17.9.0-beta.16`; they are validation tooling, not a project dependency. Existing Docker containers, volumes and user databases were not changed.

The following checks now have real PostgreSQL execution evidence, superseding the NOT RUN status in earlier historical sections:

- `db:migrate` applied all six migrations, 0000–0005, to an empty database; the Drizzle ledger contains six entries.
- `test:integration`: **6 suites / 20 tests passed**. This includes legacy sort-key upgrade, concurrent creation/reparenting, constraint-backed rollback, tag isolation, and English/Chinese/fuzzy search with cursor pagination.
- The previously gated `auth.e2e.test.ts`: **7 tests passed** against the disposable database, including actual cookie authentication and server-side workspace mapping.
- A separate empty browser database was migrated and bootstrapped with the test-only owner. The built API (`node dist/server.mjs`) served database-backed readiness successfully. Web was served on `http://localhost:5173`, matching `APP_ORIGIN`.

The first actual browser run reached login, creation, editing and HTTP PATCH 200, then both specs failed because the UI remained at `保存中`. StrictMode replay exposed an asynchronous cleanup race: `SaveController.dispose({ flush: true })` cleared listeners after awaiting its flush, removing the replacement mount's subscription. Clearing disposal-time subscriptions before the await preserves new subscriptions. A StrictMode DocumentPage regression first failed and then passed, along with the related document/controller/navigation tests. The original browser assertions remain unchanged for the rerun.

Final native acceptance after that fix:

- Focused DocumentPage, SaveController and document-move/navigation regression suites: **55 passed**; Web typecheck and `git diff --check` passed. A scoped independent review approved the two-file fix.
- Vite development server + built API + fresh PostgreSQL database: **both Chromium E2E specs passed (26.4 s)**.
- `pnpm --filter @dontskb/web build`: passed. The bundle-size warning remains (main JavaScript approximately 1.28 MB / 394 KB gzip); this is not an input-latency measurement.
- Vite preview serving the production Web build + built API + another fresh PostgreSQL database: **both Chromium E2E specs passed (15.5 s)**.
- These unchanged acceptance specs exercised login, creation, continuous editing, save/reload, page-tree persistence and drag reparenting, tags, internal links, backlinks, title/tag/Chinese-body search with block scrolling/highlighting, and responsive layouts at desktop, 768 px and 375 px.

Native production-artifact acceptance is now verified. Docker Compose/Caddy startup and deployment restore are still unverified because Docker did not respond; native acceptance does not substitute for those checks. Safari/physical Chinese IME and a long-document performance budget are also not established by these two Chromium specs.
