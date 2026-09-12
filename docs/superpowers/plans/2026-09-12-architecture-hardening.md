# DontsKb Architecture Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Repair the reviewed Agent contracts and strengthen application, database, Web cache, SDK, CI, and documentation boundaries without changing DontsKb's product model.

**Architecture:** Keep the modular monolith and public REST API. Move protocol mapping to HTTP adapters, database composition to a dedicated module, and UI coordination into explicit reducers and key factories while preserving the existing content and recovery invariants.

**Tech Stack:** TypeScript 5.9, NestJS 12, Drizzle/PostgreSQL, React 19, TanStack Query, Vitest, Biome, OpenAPI.

**Spec:** `docs/superpowers/specs/2026-09-12-architecture-hardening-design.md`

## Global Constraints

- Versioned Tiptap JSON remains the authoritative body representation.
- Agent writes still require immutable preview confirmation and revision checks.
- Bearer JWT and opaque refresh credential behavior does not change.
- No existing migration is rewritten; schema changes use a new incremental migration.
- Tests are written and observed failing before behavior code is changed.

---

### Task 1: Agent decision idempotency and HTTP contract

**Files:**
- Create: `apps/api/src/modules/agent/application/agent-errors.ts`
- Create: `apps/api/src/modules/agent/interfaces/http/agent-problem-details.filter.ts`
- Modify: `apps/api/src/modules/agent/application/agent-service.ts`
- Modify: `apps/api/src/modules/agent/interfaces/http/agent.controller.ts`
- Modify: `apps/api/src/modules/agent/interfaces/http/agent.dto.ts`
- Modify: `apps/api/src/modules/agent/domain/agent-state.ts`
- Modify: `apps/api/src/modules/agent/infrastructure/agent-relational-state.ts`
- Modify: `apps/api/src/modules/agent/infrastructure/drizzle-agent-store.ts`
- Modify: `apps/api/src/db/schema.ts`
- Create: `apps/api/src/db/migrations/0009_agent_decision_idempotency.sql`
- Test: `apps/api/tests/unit/modules/agent/application/agent-service.test.ts`
- Test: `apps/api/tests/http/modules/agent/interfaces/http/agent.controller.test.ts`
- Test: `apps/api/tests/http/openapi.contract.test.ts`

**Interfaces:**
- `decide(actor, sessionId, proposalId, digest, accept, clientOperationId)` consumes the public operation ID.
- Agent application errors expose a stable `code`, HTTP adapters map them to Problem Details.

- [ ] Add a failing unit test that repeats rejection with the same operation ID and receives the stored rejected proposal.
- [ ] Add a failing test that reuses an operation ID with a different action or digest and receives a conflict.
- [ ] Add failing HTTP/OpenAPI tests for Agent Problem Details responses.
- [ ] Persist the decision binding and implement replay semantics.
- [ ] Replace Agent NestJS exceptions with plain application errors and add the HTTP filter.
- [ ] Regenerate OpenAPI and run focused Agent tests.

### Task 2: Agent use-case and persistence boundaries

**Files:**
- Create: `apps/api/src/modules/agent/application/agent-conversation-service.ts`
- Create: `apps/api/src/modules/agent/application/agent-proposal-service.ts`
- Modify: `apps/api/src/modules/agent/application/agent-service.ts`
- Modify: `apps/api/src/modules/agent/application/agent-store.ts`
- Modify: `apps/api/src/modules/agent/interfaces/http/agent.controller.ts`
- Modify: `apps/api/src/modules/agent/agent.module.ts`
- Test: `apps/api/tests/unit/modules/agent/application/agent-conversation-service.test.ts`
- Test: `apps/api/tests/unit/modules/agent/application/agent-proposal-service.test.ts`

**Interfaces:**
- `AgentConversationService` provides list/create/snapshot/update/remove/messagePage/events/authorize.
- `AgentProposalService` provides confirm/reject decision execution.
- `AgentStore` exposes explicit abstract persistence operations only.

- [ ] Add failing service tests proving controllers need no public Store escape hatch.
- [ ] Extract conversation use cases and route controller methods through them.
- [ ] Extract proposal decision execution from the run coordinator.
- [ ] Remove Store compatibility defaults and update the test fake.
- [ ] Run Agent unit, HTTP, integration type, and OpenAPI checks.

### Task 3: Database module ownership and dependency enforcement

**Files:**
- Create: `apps/api/src/db/database.tokens.ts`
- Move/Create: `apps/api/src/db/database-connection.ts`
- Create: `apps/api/src/db/database.module.ts`
- Modify: `apps/api/src/app.module.ts`
- Modify: API feature modules and imports using `DatabaseConnection` or `DATABASE_CLIENT`
- Modify: `biome.json`
- Test: `apps/api/tests/unit/db/database-module.test.ts`
- Test: `tests/tooling/architecture-boundaries.test.mjs`

**Interfaces:**
- `DatabaseModule` exports `DatabaseConnection` and `DATABASE_CLIENT`.
- Application/domain source cannot import NestJS, Express, Drizzle, PostgreSQL, or environment access.

- [ ] Add failing architecture tests for current misplaced database ownership and Agent framework imports.
- [ ] Move database lifecycle providers and update module imports.
- [ ] Add Biome restrictions for application code while allowing composition roots.
- [ ] Run API lifecycle, lint, tooling, and type checks.

### Task 4: Web query keys, errors, and workspace state

**Files:**
- Create: `apps/web/src/app/query-keys.ts`
- Create: `apps/web/src/features/workspace/workspace-panel-state.ts`
- Modify: Web hooks and dialogs that use raw query-key arrays
- Modify: `apps/web/src/features/agent/use-agent-conversation.ts`
- Modify: `apps/web/src/features/workspace/workspace-shell.tsx`
- Modify: `apps/web/src/features/documents/use-document.ts`
- Test: relevant Web query, Agent, workspace, and document tests

**Interfaces:**
- `queryKeys` returns readonly keys for every shared cache family.
- `workspacePanelReducer(state, action)` owns mutually dependent panel transitions.
- `agentProblem(result)` preserves server `detail` and stable error code.

- [ ] Add failing tests for typed Agent errors and shared query-key invalidation.
- [ ] Add reducer tests for mobile navigation, assistant, search, outline, and context transitions.
- [ ] Introduce the key factory and explicit document stale period.
- [ ] Replace coupled WorkspaceShell state transitions with the reducer.
- [ ] Run focused Web tests and the complete Web unit suite without unexpected stderr.

### Task 5: SDK exhaustiveness and CLI dependency surface

**Files:**
- Create: `packages/editor/src/markdown/index.ts`
- Modify: `packages/editor/package.json`
- Modify: `apps/cli/src/commands/docs.ts`
- Modify: `packages/sdk/src/changes.ts`
- Test: `packages/sdk/tests/unit/changes.test.ts`
- Test: `apps/cli/tests/unit/commands.test.ts`

**Interfaces:**
- `@dontskb/editor/markdown` exports the Markdown codec types and functions.
- The SDK operation field map satisfies every generated operation discriminant.

- [ ] Add a compile-time fixture that fails when an operation type is omitted.
- [ ] Make runtime validation exhaustive without adding a second network dependency.
- [ ] Switch CLI Markdown imports to the narrow export and compare behavior/bundle metadata.
- [ ] Run SDK, editor, and CLI tests and checks.

### Task 6: CI gates and current documentation

**Files:**
- Modify: `.github/workflows/deploy-production.yml`
- Modify: `package.json`
- Modify: `docs/product.md`
- Modify: `docs/architecture.md`
- Modify: `packages/sdk/README.md`
- Modify: relevant testing documentation
- Test: `tests/tooling/production-deploy.test.mjs`
- Test: `tests/tooling/test-selection.test.mjs`

**Interfaces:**
- Production verify runs lint and format checks before tests.
- All root pnpm subprocesses enter through Corepack or the repository wrapper.

- [ ] Add failing tooling assertions for lint/format gates and Corepack E2E commands.
- [ ] Update workflow/scripts and make tooling tests pass.
- [ ] Align CLI and architecture documentation with current code.
- [ ] Validate documentation links, shell snippets, and `git diff --check`.

### Task 7: Final architectural review and verification

**Files:**
- Modify only files required by findings from the final diff review.

- [ ] Review the complete diff for transport, persistence, content, auth, and UI boundary regressions.
- [ ] Run `corepack pnpm format` and verify `corepack pnpm format:check`.
- [ ] Run `corepack pnpm verify` from a clean build state.
- [ ] Run available database integration and browser tests, reporting unavailable environments separately.
- [ ] Confirm generated OpenAPI and schema types are committed and `git diff --check` is clean.
- [ ] Commit cohesive changes using Conventional Commits and prepare the branch for integration.
