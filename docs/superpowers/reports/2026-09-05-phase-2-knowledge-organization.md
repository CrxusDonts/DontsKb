# Phase 2 knowledge organization checkpoint

Date: 2026-09-05 (Asia/Shanghai)

Status: implementation and package gates complete; real-stack acceptance remains unverified because Docker Desktop and the Compose origin were unavailable. This is a reviewable code checkpoint, not a claim that PostgreSQL migrations or the browser knowledge loop passed.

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
