# Task 8 Report: Single-User Authentication Boundary

## Status

Implemented the single-user boundary end to end. Better Auth 1.7.2 owns `/api/auth/*`, document routes require a persisted cookie session, `ActorContext` is derived from the session user plus a server-side membership lookup, and the production fixed actor has been removed. A local bootstrap command creates the sole owner and personal workspace without exposing public registration. Web now has an accessible quiet login page and preserves the protected document return path.

## RED evidence

The authentication tests were written before the production wiring. The first run of:

```text
DATABASE_URL=postgresql://dontskb:dontskb@localhost:54329/dontskb \
  corepack pnpm --filter @dontskb/api test -- auth.e2e.test.ts
```

failed on the intended boundaries:

- an unauthenticated document request returned `404` through the old fixed actor instead of `401`;
- an authenticated create returned the old fixed workspace UUID instead of the bootstrap user's workspace;
- the bootstrap cases failed because `user:bootstrap` did not exist.

The Web login behavior tests initially failed to resolve `login-page`; after adding only the empty component shell, all three behavioral assertions remained red for missing labels/focus, loading state, and error handling. The route test then failed because `createAppRouter` did not exist. A final CLI regression was observed red when a production-mode `--password-env E2E_PASSWORD` run reached Better Auth rather than being rejected at the command boundary.

## GREEN evidence

Real PostgreSQL authentication and controller verification:

```text
DATABASE_URL=postgresql://dontskb:dontskb@localhost:54329/dontskb \
  corepack pnpm --filter @dontskb/api test -- auth.e2e.test.ts document.controller.e2e.test.ts
# 5 files passed, 22 tests passed, exit 0
```

These tests cover unauthenticated `401`, a real Better Auth sign-in request and cookie, the server-owned workspace mapping despite a forged workspace header, distinct actors across sequential requests, disabled public sign-up, rejection of plaintext CLI passwords, test-only restriction of `--password-env`, and idempotent owner/workspace bootstrap.

Web verification:

```text
corepack pnpm --filter @dontskb/web test -- login-page.test.tsx auth-routing.test.ts
# 11 files passed, 55 tests passed, exit 0

corepack pnpm --filter @dontskb/web check
# tsc --noEmit, exit 0

corepack pnpm --filter @dontskb/web build
# TypeScript passed; Vite transformed 4,978 modules and built successfully
```

Workspace verification without a database environment:

```text
env -u DATABASE_URL corepack pnpm test
# 5 successful Turbo tasks; API 15 passed / 7 auth E2E skipped; Web 55 passed
```

The auth E2E suite deliberately skips when `DATABASE_URL` is absent; the preceding focused command is its required real-PostgreSQL run.

## Migration / real database verification

- Added the Better Auth `user`, `session`, `account`, and `verification` tables plus `workspaces` and `workspace_members` to the existing Drizzle schema.
- Generated `0001_create_auth_tables` and retained the existing `0000_create_documents` entry in the same `drizzle.__drizzle_migrations` ledger. The generated duplicate document DDL was removed because the older migration predates its missing snapshot; the ledger timestamp was corrected so `0001` follows `0000`.
- Created the task-only empty database `dontskb_auth_verify_task8_20260905`, ran `db:migrate`, and verified seven public tables, ten relevant primary/unique/lookup indexes, and ledger IDs `1` and `2` with timestamps `1788573600000` and `1788573600001`.
- Ran `db:generate` against the final snapshot: Drizzle reported seven tables and `No schema changes, nothing to migrate`.
- Dropped only the task-created verification database after inspection. The Compose PostgreSQL volume and the normal `dontskb` database were not removed.

## Implemented boundary

- Nest starts with `bodyParser: false`; the Express 5 route `/api/auth/*splat` mounts `toNodeHandler(auth)` before `express.json()`. The successful real HTTP sign-in proves Better Auth receives the request body before Nest parsing.
- Better Auth uses its official Drizzle PostgreSQL adapter, base path `/api/auth`, `APP_ORIGIN` as its trusted origin, disabled normal sign-up, UUID database IDs, and production secure/httpOnly/same-site `lax` cookies. Production refuses to start without `BETTER_AUTH_SECRET`.
- The auth middleware resolves the cookie session with Better Auth, then queries `workspace_members` using only `session.user.id`. It writes a new actor object onto the current Express request. The request-scoped actor provider rejects missing context, and the two-session test demonstrates no cross-request leakage.
- `KnowledgeModule` now imports the identity boundary and contains no fixed actor or duplicate database client. Existing controller tests continue to override `ACTOR_CONTEXT` explicitly.
- `user:bootstrap --email <email>` reads its normal password from a raw TTY without echo. There is no plaintext password option. Only `NODE_ENV=test --password-env E2E_PASSWORD` is accepted for automated E2E. A same-email rerun reuses the one membership/workspace; a different existing owner prevents bootstrap registration.
- The Web page has explicit labels, `email` / `current-password` autocomplete, initial email focus, disabled loading state, an announced generic error, and password focus restoration. Protected document navigation checks the session and redirects to `/login?redirect=...`; the returned path is constrained to an internal URL.

## Self-review

- Checked the final schema against Better Auth 1.7.2's installed types/runtime table model, including the required account `issuer`, token uniqueness, user/account/session relations, and lookup indexes.
- Confirmed no OAuth, invitations, roles engine, PAT, client-selected workspace, or generalized policy framework was added.
- Confirmed the bootstrap command does not enable public sign-up: its one-time `allowSignUp` instance is created only inside the local process after the database user check, while the production auth instance and HTTP route reject sign-up.
- Confirmed importing the HTTP configuration in E2E no longer starts a second Nest listener; the executable entrypoint is guarded by `import.meta.url`.
- `git diff --check`, API/Web type checks, API/Web builds, focused real-PG tests, and the full workspace suite are included in the final pre-commit verification.

## Concerns

- Vite retains the existing large-chunk warning: the final Web entry is approximately `1,189.65 kB` minified / `366.82 kB` gzip. Authentication did not add route-level code splitting because it is outside this boundary.
- Production deployment must provide the actual public `APP_ORIGIN` and a strong `BETTER_AUTH_SECRET`; the checked-in values are examples only.

## Commit

Commit message: `feat(identity): protect the workspace with single-user auth`

The immutable SHA is reported in the task handoff because a commit cannot contain its own hash.
