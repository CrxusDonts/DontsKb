# DontsKb Architecture Hardening Design

## Goal

Reduce the places where transport, persistence, UI coordination, and generated contracts leak into one another while preserving DontsKb's current single-user modular-monolith behavior.

## Scope

This change covers the concrete findings from the 2026-09-12 repository review:

- make Agent proposal decisions genuinely idempotent;
- give every Agent HTTP failure a typed Problem Details response and preserve it in the Web UI;
- stop Agent HTTP controllers from reaching through an application service into persistence;
- remove NestJS HTTP exceptions from Agent application and infrastructure code;
- move database lifecycle ownership out of the Knowledge and Identity modules;
- enforce those boundaries in CI;
- centralize Web query keys and reduce workspace panel state coupling;
- make SDK change validation exhaustive against the generated public type;
- align current documentation with the shipped CLI;
- keep the existing content authority, approval, recovery, and authentication guarantees.

The work does not change the public authentication model, editor JSON schema, document write transaction, CLI command surface, provider configuration, or production topology.

## Agent decision protocol

`clientOperationId` identifies one confirm or reject operation. The proposal stores the first decision's operation ID, request hash, and action before any document write begins. A retry with the same operation ID and the same digest/action returns or resumes the original result. Reusing the operation ID with different input is a conflict. A different operation ID cannot replace a settled decision.

Confirmation keeps the current unknown-outcome recovery: an `executing` proposal may replay its immutable document operation. Rejection becomes safely replayable and returns the already rejected proposal instead of a conflict.

## Agent boundaries and errors

Agent application code raises plain errors with stable codes. `AgentProblemDetailsFilter` is the sole HTTP mapping and documents 400, 401, 404, and 409 responses in OpenAPI. Web code reads the returned Problem Details `detail` and `code` rather than replacing every failure with a generic string.

`AgentConversationService` owns conversation CRUD, message pagination, event reads, and session authorization. `AgentService` keeps run orchestration. `AgentProposalService` owns decision persistence and document/page application. Controllers call these use cases and never access `AgentStore` directly. The Store remains one cohesive persistence port, but compatibility method bodies are removed; test stores must implement the same explicit contract as PostgreSQL.

Cross-module dependencies remain inside the modular monolith. Agent receives narrow knowledge, asset, settings, and search capabilities through constructors; it does not import HTTP types or Drizzle outside infrastructure.

## Database composition

A dedicated `DatabaseModule` creates and closes the Drizzle client and exports `DatabaseConnection`. Modules that use PostgreSQL import it explicitly. Identity continues to own request actor context and authentication services, but no longer acts as the application's database container. Database tokens live under `apps/api/src/db`.

## Web state and cache behavior

A query-key factory is the single source for document, tree, navigation, tag, backlink, settings, and device-session keys. Document queries use a short explicit stale period so revisiting a recently read page does not immediately request the same body again. Existing mutation serialization and conflict rules remain unchanged.

Workspace overlay state moves to a reducer with explicit actions for assistant, search, mobile navigation, outline, and context panels. `useDocumentEditingSession` remains the owner of drafts, autosave, conflict recovery, and external writes; pure cache/replacement helpers may be extracted, but policy is not distributed back into page components. Full editor reuse is deferred until profiling proves remounting is the dominant switch cost because remounting currently protects editor history and document identity.

## SDK and CLI

Prepared-change runtime validation remains local and offline. Its operation map is made compile-time exhaustive against the generated `DocumentChangeDto` union so adding a server operation cannot silently omit SDK validation. The CLI keeps using the shared Markdown codec for fidelity; a narrow editor Markdown export documents the dependency without changing output.

## Engineering gates and documentation

Production verification runs Biome lint and format checks before tests. E2E scripts always enter pnpm through Corepack. Boundary rules cover both domain and application layers. Current product and SDK documentation describe the released CLI rather than a future capability.

## Verification

Each behavior change starts with a failing focused test. Final verification includes lint, format check, all unit/HTTP tests, type checks, build, artifact tests, backup/tooling tests, OpenAPI regeneration, and `git diff --check`. Database integration, browser E2E, and real provider runs are added when their required environments are available and are reported separately.
