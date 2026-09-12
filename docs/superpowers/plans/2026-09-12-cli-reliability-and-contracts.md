# CLI Reliability and Machine Contracts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the DontsKb CLI reliable for external Agents by preserving known write outcomes, publishing an executable command contract, rejecting malformed invocations, and making local recovery state concurrency safe.

**Architecture:** Keep the existing External Agent -> CLI -> SDK -> public API boundary. Extend the CLI command registry into the single source for parsing and machine-readable contracts, expose the existing per-change journal through read-only recovery commands, and keep all local JSON state behind short file locks and atomic replacement.

**Tech Stack:** TypeScript, Node.js `parseArgs`, `proper-lockfile`, Vitest, generated OpenAPI schemas.

**Spec:** `docs/superpowers/specs/2026-09-10-cli-design.md`

## Global Constraints

- stdout remains one stable JSON success envelope; stderr remains one stable JSON error envelope outside interactive progress.
- A known successful write must never be reported as unknown or safe to resend.
- Prepared changes stay bound to server, user, workspace, document, revision, digest, and idempotency key.
- Public API and generated OpenAPI schemas remain authoritative.
- Existing uncommitted release packaging and unrelated plan files must be preserved.

---

### Task 1: Preserve journal write outcomes

**Files:**
- Modify: `apps/cli/src/errors.ts`
- Test: `apps/cli/tests/unit/errors.test.ts`

**Interfaces:**
- Consumes: SDK `ChangeJournalError.outcome` and optional `result`.
- Produces: CLI errors with `outcome`, compact `receipt`, correct retryability, and recovery guidance.

- [x] Add failing tests for `not_sent` and `succeeded` journal errors.
- [x] Verify the tests fail because the CLI collapses both errors into `unknown_outcome`.
- [x] Map `not_sent` to a retryable journal failure and `succeeded` to a non-retryable known-success result.
- [x] Run the focused error tests and confirm they pass.

### Task 2: Make command contracts executable

**Files:**
- Modify: `apps/cli/src/cli.ts`
- Modify: `apps/cli/src/commands/schema.ts`
- Modify: `apps/cli/src/intent-schema.generated.ts` generation input/output only if required to bundle referenced definitions
- Test: `apps/cli/tests/unit/schema.test.ts`
- Test: `apps/cli/tests/unit/cli.test.ts`

**Interfaces:**
- Produces: `CommandSpec` metadata for positional arity, required options, enum/range constraints, exclusive groups, side effects, retry semantics, and a standalone schema payload.

- [x] Add failing tests showing extra positionals are rejected and required/exclusive metadata is present.
- [x] Add a failing test proving `ContentBlockDto` references can be resolved from the schema payload.
- [x] Extend the command registry metadata and derive `parseArgs`, arity checks, usage, and schema output from it.
- [x] Bundle the referenced public component schemas without hand-copying content definitions.
- [x] Verify focused schema and CLI tests pass.

### Task 3: Expose durable change recovery

**Files:**
- Modify: `apps/cli/src/journal.ts`
- Modify: `apps/cli/src/commands/changes.ts`
- Modify: `apps/cli/src/cli.ts`
- Test: `apps/cli/tests/unit/journal.test.ts`
- Test: `apps/cli/tests/unit/commands.test.ts`

**Interfaces:**
- Produces: `changes pending`, `changes show <journal-id>`, and `changes resume <journal-id>` while retaining `changes resume --file` compatibility.

- [x] Add failing tests for listing pending journal entries, showing an entry, resuming by ID, and the actual receipt path.
- [x] Implement bounded journal listing and strict journal ID reads.
- [x] Resolve resume input from exactly one of journal ID or prepared file.
- [x] Replace the vacuous journal assertion with a real receipt assertion.
- [x] Verify journal and command tests pass.

### Task 4: Serialize local state and repair stale asset cache entries

**Files:**
- Modify: `apps/cli/src/session-store.ts`
- Modify: `apps/cli/src/config.ts`
- Modify: `apps/cli/src/commands/config.ts`
- Modify: `apps/cli/src/commands/auth.ts`
- Modify: `apps/cli/src/resources.ts`
- Test: `apps/cli/tests/unit/session-store.test.ts`
- Test: `apps/cli/tests/unit/config.test.ts`
- Test: `apps/cli/tests/unit/resources.test.ts`

**Interfaces:**
- Produces: locked config mutations, locked asset-cache mutations, correct lock error classification, and one-shot stale-cache eviction/re-upload.

- [x] Add failing tests for concurrent config/cache updates, non-contention lock errors, and stale cache recovery.
- [x] Add a reusable locked JSON mutation boundary using the existing lock implementation.
- [x] Retry only lock-contention failures; surface permission and filesystem errors immediately.
- [x] Validate cached assets on use and evict/re-upload once when the server reports that the asset no longer exists.
- [x] Verify focused state and resource tests pass.

### Task 5: Finish status, browser, documentation, and release validation

**Files:**
- Modify: `apps/cli/src/browser.ts`
- Modify: `apps/cli/src/commands/auth.ts`
- Modify: `apps/cli/src/cli.ts`
- Modify: `docs/cli.md`
- Modify: `docs/superpowers/specs/2026-09-10-cli-design.md`
- Test: corresponding CLI unit and process tests

**Interfaces:**
- Produces: truthful browser-open status and consistent `--format=text` errors. `auth status` retains the SDK's conservative recovery state because refresh-token rotation intentionally removes the original failure cause.

- [x] Add failing tests for asynchronous browser spawn failure and inline text format errors.
- [x] Implement the minimal browser and formatting corrections.
- [x] Update help and documentation to match the final recovery and schema contracts.
- [x] Run CLI tests, changed checks, `git diff --check`, and the repository verification required by the affected packages.
- [x] Review the final diff for architecture boundaries and unintended files.
