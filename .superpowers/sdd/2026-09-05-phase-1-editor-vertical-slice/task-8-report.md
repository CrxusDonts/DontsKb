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

---

## Fix round 1 (2026-09-05)

### Status

Resolved all three Important review findings: post-login redirects now reject browser URL parsing ambiguities, Vite development requests reach Nest through a same-origin `/api` proxy, and production authentication startup requires a valid absolute HTTP(S) `APP_ORIGIN`.

### RED evidence

Each boundary was reproduced before its implementation changed:

```text
redirect RED: 1 file; 4 failed / 3 passed
redirect normalization follow-up RED: 1 failed / 7 passed
Vite proxy RED: 1 file; 1 failed (`server.proxy` was undefined)
APP_ORIGIN RED: 1 file; 3 failed / 1 passed, plus 2 Better Auth unhandled rejections
```

- The existing prefix check returned `/\\evil.example`, a NUL-containing path, and a newline/backslash authority candidate unchanged; it also returned an unnormalized `..` path. The follow-up mutation check proved `/safe/..//evil.example` could become `//evil.example` after otherwise same-origin normalization.
- The config assertion observed no `/api` development proxy.
- Production without `APP_ORIGIN` created an auth instance using localhost, while malformed and non-HTTP values were rejected only later by Better Auth's asynchronous initialization rather than synchronously at startup.

### GREEN implementation

- The login redirect boundary first requires an original site-absolute path: one leading slash, no second leading slash, no backslash, and no ASCII control characters. It then parses with `new URL(value, window.location.origin)`, requires the parsed origin to equal the current origin, and returns only normalized `pathname + search + hash`. Parse failures fall back to `/`.
- Vite now proxies browser-facing same-origin `/api` requests to `http://localhost:3000` with no path rewrite. Better Auth cookies remain browser same-origin. `.env.example` records that Task 9 Caddy will own the equivalent production same-origin proxy.
- `createAuth` now resolves `APP_ORIGIN` synchronously. Production requires it; supplied values in every environment must parse as absolute `http:` or `https:` URLs; non-production alone defaults to `http://localhost:3000`. The canonical URL origin is passed to Better Auth for `baseURL` and `trustedOrigins`.

### Final verification

```text
real-PG API focused:  6 files passed, 26 tests passed
Web auth/config/route: 3 files passed, 11 tests passed
full workspace check: 5 successful tasks, 0 failed
full workspace test:  5 successful tasks; API 19 passed / 7 DB-gated skipped; Web 61 passed
full workspace build: 4 successful tasks, 0 failed; Web transformed 4,978 modules
git diff --check:     exit 0
```

The seven database-gated auth E2E cases were independently executed in the real-PostgreSQL focused run above. Full build-created untracked TypeScript build-info files were removed after verification and are not part of the commit.

### Self-review and concerns

- Hostile redirect coverage includes backslash authority parsing, embedded control characters, newline normalization, authority exposed by dot-segment normalization, and canonical path/query/hash output. Mutating either path guard, the origin comparison, or the normalized return would fail these tests.
- The Vite assertion imports the executable config object and verifies the browser `/api` contract and Nest target; it does not rely on grepping config source.
- The environment tests exercise the actual `createAuth` startup boundary and restore all mutated process environment values after every case.
- The previously noted concurrent two-process bootstrap singleton race remains deferred as a Minor finding, per review scope. Public registration remains disabled and ordinary bootstrap reruns remain idempotent.
- The existing Vite large-chunk warning remains: approximately `1,189.91 kB` minified / `366.84 kB` gzip.

### Commit

Commit message: `fix(identity): harden auth configuration boundaries`

The immutable fix-round SHA is reported in the task handoff.

---

## Fix round 2 (2026-09-05)

### Status

Closed the two remaining test-contract gaps without expanding authentication behavior: the Vite contract now forbids a future `/api` path rewrite, and auth origin resolution is a first-party pure function with observable production validation, canonicalization, and the exact development fallback.

### RED / mutation evidence

The Vite test first gained an explicit `rewrite` absence assertion. A temporary production-config mutation added a rewrite that stripped `/api`; the focused test failed exactly on:

```text
expected proxy object not to have property "rewrite"
received [Function rewrite]
```

The temporary mutation was then removed. This proves the contract catches the regression that the former `toMatchObject` assertion allowed.

The auth tests next imported the wished-for pure `resolveAuthOrigin(environment)` boundary and asserted production relative/non-HTTP rejection, the literal development fallback, and configured-origin canonicalization. Before implementation, the focused run reported `4 failed / 1 passed` because `resolveAuthOrigin is not a function`.

### GREEN implementation and verification

- `resolveAuthOrigin` accepts only the two first-party inputs it needs (`nodeEnv` and `appOrigin`), returns canonical `URL.origin`, keeps the exact non-production fallback `http://localhost:3000`, and preserves the existing production errors.
- `createAuth` now passes its process environment through that resolver, so production and development use the same tested boundary. Tests do not inspect Better Auth private fields.
- The Vite assertion still verifies target and `changeOrigin`, and now separately requires that the `/api` proxy object has no `rewrite` property.

Final evidence:

```text
API auth-origin focused: 1 file passed, 5 tests passed
Web Vite focused:        1 file passed, 1 test passed
API real-PG package:     6 files passed, 27 tests passed
Web package:             12 files passed, 61 tests passed
API check:               tsc --noEmit, exit 0
Web check:               tsc --noEmit, exit 0
git diff --check:        exit 0
```

### Self-review and concerns

- The proxy mutation check exercises the executable Vite config object, not source text, and fails only when the browser `/api` path could be rewritten before reaching Nest.
- Production missing-origin coverage still exercises `createAuth` directly; relative and non-HTTP production values plus the exact development fallback exercise the shared resolver. The source wiring is a single direct call from `createAuth`.
- The concurrent bootstrap singleton race remains the intentionally deferred Minor finding. The existing Vite large-chunk warning is unchanged.

### Commit

Commit message: `test(identity): close auth configuration coverage gaps`

The immutable fix-round SHA is reported in the task handoff.
