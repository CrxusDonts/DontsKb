# JWT Authentication Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Replace browser Cookie authentication with revocable JWT access and persistent rotating refresh credentials, then merge the verified branch to local main.

**Architecture:** Identity owns credential validation, session lifecycle and signing behind domain/application ports. Web owns persistence, cross-tab coordination and authenticated fetch; business services still receive ActorContext. Retain account data and use additive migrations.

**Tech Stack:** Node >=22.22, pnpm 11.25.0, NestJS, Drizzle/PostgreSQL 17, jose 6.2.10, Better Auth password compatibility, React, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-09-06-jwt-authentication-design.md`

**Status (2026-09-06):** Tasks 1–3, independent whole-branch review and scoped final-fix review are complete. The browser-history defect found by Task 3 was fixed and independently reviewed in `1655f2fc`; final implementation `bfca1b91` is merged into local main with user changes preserved. Post-merge forced test/check/build (531 tests), artifact2, backup7 and tooling17 passed. No remote push; Docker runtime remains unverified. See the release report for full evidence and limits.

## Global Constraints

- Access JWT: HS256, 900 seconds, memory only. Refresh: random 32-byte opaque credential, SHA-256 digest at rest, fixed 30 days from login, rotating and revocable.
- Public protocol: POST `/api/v1/auth/login` JSON email/password; POST `/api/v1/auth/refresh` and `/logout` Bearer refresh credential; GET `/api/v1/auth/me` Bearer access JWT.
- TokenPair = `{ tokenType: 'Bearer', accessToken: string, expiresIn: 900, refreshToken: string, refreshExpiresAt: string }`.
- Claims: sub, sid, jti UUIDs, iat, exp, iss=APP_ORIGIN, aud=`dontskb-api`, header typ=`at+jwt`; clock tolerance 5 seconds. Explicit JWT_SECRET >=32 bytes.
- Current-user response: `{ userId: string, workspaceId: string }`; workspace derived from server membership, never caller headers.
- Cookie-only requests cannot authenticate. No auth Cookie responses, no token URLs/logging, auth responses no-store. Do not enable public registration.
- Keep existing users/passwords/workspaces/documents/assets; additive migrations only. Legacy Cookie users log in once after upgrade.
- All tests/helpers/fixtures outside business src. Preserve the already reviewed test/environment hygiene changes.
- Work only in `/Users/donts/Desktop/DontsKb/.worktrees/test-environment-hygiene`. Do not edit another worktree or main until final integration. No Docker restart, data deletion, remote push or subagent spawning by implementers.
- Use PATH `/Users/donts/.nvm/versions/node/v22.23.1/bin:$PATH` for package commands. No global dependency changes. Commit only task-owned paths.

## Task 1: Backend identity lifecycle and HTTP boundary

**Files:**
- Create `apps/api/src/modules/identity/domain/auth-session.ts` (expiry/state/errors), `application/auth-ports.ts`, `application/auth-service.ts` (use cases).
- Create `infrastructure/jwt-access-tokens.ts`, `infrastructure/drizzle-auth-session-repository.ts`, `infrastructure/password-credentials.ts`, `infrastructure/login-throttle.ts` under that identity module; focused responsibilities.
- Create `interfaces/http/auth.controller.ts`, `interfaces/http/auth.dto.ts` and auth error filter if needed. Modify existing identity module/middleware, `apps/api/src/app.module.ts`, `apps/api/src/main.ts`.
- Modify `apps/api/src/db/schema.ts`; generate additive `0009_*` migration + journal/snapshot. Keep legacy tables. Modify internal `auth.ts` only as necessary for bootstrap compatibility; remove obsolete Cookie runtime assertions.
- Modify `apps/api/package.json`, `pnpm-lock.yaml` to declare jose 6.2.10; API OpenAPI generation and generated `packages/api-client/openapi.json`/`src/schema.d.ts`.
- Modify `.env.example`, `.env.test.example`, `.env.production.example`, `compose.yaml`, `turbo.json`, `apps/web/tests/unit/config/turbo-dev-env.test.ts`, `tests/tooling/compose-config.test.mjs`, `apps/api/tests/artifact/production-artifact.test.mjs` for explicit JWT_SECRET.
- Tests: `apps/api/tests/unit/modules/identity/{auth-service,jwt-access-tokens,login-throttle}.test.ts`, `tests/integration/modules/identity/{auth-session-repository.integration.test.ts,interfaces/http/auth.e2e.test.ts}`, existing `tests/http/main.test.ts`.

**Interfaces:** Produces the global HTTP protocol. Internal ports use `AuthSession { id, userId, createdAt, expiresAt, revokedAt }`, `CredentialVerifier.verify(email,password): Promise<string|null>`, session repository atomic create/rotate/revoke/find-active operations, access signer `sign({userId,sessionId},now)` / `verify(token,now)`. Use-case public methods `login(email,password)`, `refresh(refreshToken)`, `logout(refreshToken)`, `authenticate(accessToken)`; middleware adds current membership. Exact repository type signatures may be adjusted within this task and reported; public protocol cannot drift.

- [x] Write RED tests using actual jose signatures and application fakes only at I/O boundaries. Include expired/wrong alg/audience/issuer/type/claims, 30-day limit, revoke and reuse. HTTP test starts actual Nest and PostgreSQL: login no cookies, use JWT, old Cookie only rejected, registration unavailable, original bootstrap compatibility retained.

```ts
const login = await request(app.getHttpServer()).post('/api/v1/auth/login').send(identity).expect(200);
expect(login.headers['set-cookie']).toBeUndefined();
expect(login.headers['cache-control']).toContain('no-store');
await request(app.getHttpServer()).get('/api/v1/auth/me').set('Authorization', `Bearer ${login.body.accessToken}`).expect(200);
await request(app.getHttpServer()).post('/api/v1/auth/logout').set('Authorization', `Bearer ${login.body.refreshToken}`).expect(204);
await request(app.getHttpServer()).get('/api/v1/auth/me').set('Authorization', `Bearer ${login.body.accessToken}`).expect(401);
```

- [x] Run the focused files, record expected RED before implementation. Root supplies fresh native test DB URL; never use production DB.
- [x] Implement signing with `new SignJWT({sid}).setProtectedHeader({alg:'HS256',typ:'at+jwt'}).setSubject(userId).setJti(randomUUID()).setIssuedAt(iat).setExpirationTime(iat+900).setIssuer(origin).setAudience('dontskb-api').sign(key)`. Verify required claims and active server session; derive workspace server-side. Reject missing explicit configuration at runtime; no schema-generation-only secret leaks into production.
- [x] Implement transaction lock and rotate: load token digest -> lock session -> reread token -> if consumed, persist session revocation and return an invalid result outside the transaction; otherwise consume and insert new digest. Reuse revocation must survive the 401 result. Logout supports current or consumed same-family credentials. Concurrent refresh/revoke and two refreshes need real PG coverage.
- [x] Use existing `better-auth/crypto` verifyPassword for account provider `credential`; preserve bootstrap. Perform dummy-hash verification for unknown users. Bound throttle state, throttle by normalized account AND trusted connection source, do not trust forwarded headers by default; 400/401/429/5xx sanitize error surfaces. Keep DB outages distinct from invalid credentials.
- [x] Remove public Better Auth handler, register public login/refresh/logout and protect me/business. Keep health anonymous. Generate OpenAPI auth bearer scheme/token DTO contracts. Ensure production artifact boots with explicit test config, and migration bootstrap remains functional.
- [x] Run API unit/http/check/build, native integration/auth, Compose config tests; self-review and commit owned files. Report concrete TDD results plus exact route/security behavior.

## Task 2: Persistent Web authentication and protected media

**Files:**
- Create `apps/web/src/features/auth/auth-session.ts` (injectable manager), `auth-storage.ts` (refresh storage), `authenticated-fetch.ts` (request handling), `logout-button.tsx` (UI), and focused helpers if separating browser lock/subscription is needed.
- Modify `auth-client.ts`, `apps/web/src/app/providers.tsx`, `apps/web/src/app/app.tsx` and existing workspace/document shell props only where required to integrate logout with departure guards. Do not redesign the editor.
- Modify `apps/web/src/features/assets/asset-node-view.tsx`; add `asset-content.ts` for authenticated Blob lifecycle. Keep multipart upload through common API client.
- Modify `packages/api-client/src/client.ts` only if needed for a storage-independent injectable fetch; existing factory already accepts custom fetch. Add tests under package `tests/unit`, Web `tests/unit/features/auth`, `tests/unit/features/assets`, and app tests. Remove unused Web better-auth dependency only after all imports removed (update lock).

**Interfaces:** Consumes Task 1 global protocol. Export production `authSession` singleton and `authenticatedFetch: typeof fetch` via `auth-client.ts`; keep `loginPageAuth.signIn` and `hasAuthenticatedSession` interface for existing UI. Manager supports login, hasSession/getAccessToken, logout, subscribe. Storage key `dontskb:auth:refresh:v1` stores `{ refreshToken, refreshExpiresAt }`; lock name `dontskb:auth:refresh:v1`; no access JWT in storage. Logout returns a result distinguishing confirmed remote revoke from local-only logout failure.

- [x] Write tests first for fresh manager restoration from persisted refresh without cookies, one-page concurrent refresh, cross-tab serialization, one replay after 401, no refresh on 403/5xx, preserve refresh on network error, no resurrection after logout, foreign-origin non-disclosure, body/signal preservation and abort. Use injected fetch/clock/storage/lock ports to exercise actual manager logic, not only mock assertions.

```ts
const first = createAuthSession(dependencies);
await first.signIn('owner@example.test', 'password');
const reopened = createAuthSession(dependencies); // shares refresh storage, no in-memory access JWT
expect(await reopened.hasSession()).toBe(true);
expect(JSON.parse(storage.getItem('dontskb:auth:refresh:v1')!)).not.toHaveProperty('accessToken');
```

- [x] Capture RED then implement manager. Fetch auth endpoints with `credentials:'omit'`, refresh credential only on refresh/logout, JWT only for trusted API source. Use single-flight + Web Locks; reread storage inside lock. Keep generation counter for logout/login races; propagate cross-tab logout without clearing another newer login. Fix nonterminal network errors without deleting credentials or drafts.
- [x] Wire common API fetch and page restoration. Add visible quiet logout control respecting unsaved work/upload guards, clear private queries and media on confirmed/local logout, keep draft data. Surface local-only revoke failure accurately. Older unsupported lock environments get explicit actionable failure, not unsafe fallback.
- [x] Write actual rendered node-view tests for protected image fetch to Blob URL, retry/error, cleanup/abort, attachment download filename+bytes; update expectations from raw API src/href to controlled Blob behavior. Capture RED then implement fetch+objectURL disposal. Clicking download cannot navigate away or leak tokens.
- [x] Run Web tests/check/build + client tests/check; inspect changed UI with browser as available (root performs native full-app acceptance in Task 3). Self-review and commit only owned files; report exported integration APIs and known risks.

## Task 3: Real service acceptance and release integration

**Files:**
- Modify `apps/web/tests/e2e/{editor-flow,knowledge-organization,assets-flow,version-history,recovery-flow,long-document}.spec.ts` login route waits to new endpoint; add `auth-persistence.spec.ts` and shared E2E helper only where repetition warrants it.
- Modify `docs/operations.md`, `docs/testing-and-environments.md`, `README.md`, report `docs/superpowers/reports/2026-09-06-jwt-authentication.md`; update stale plan/spec status and hygiene checkpoint as chronology.
- Documentation-only cleanup from Task 1 review: `apps/api/scripts/generate-openapi.ts` and generated `packages/api-client/openapi.json` refresh security scheme must say `bearerFormat: 'opaque'`, not Swagger's JWT default. Regenerate and check both access/refresh scheme metadata; runtime credential format stays unchanged.
- Review-driven diagnostic safety: disable network-bearing traces in `apps/web/playwright.config.ts`, cover resolved engine configurations in `tests/tooling/playwright-config.test.mjs`, and document credential-free failure diagnostics; authenticated JWTs must not be retained in trace/HAR artifacts.
- If acceptance discovers a product defect, return to the owning implementer for a focused fix and re-review; do not paper over failures in E2E.

**Interfaces:** Uses finalized routes, `dontskb:auth:refresh:v1` persistence and logout UI. No Cookie seed. Test user through existing native/Compose bootstrap workflow with explicit secret config.

- [x] Update browser route-wait contract and add reopen proof. Start new context using ONLY captured localStorage origins, assert no cookies and no access JWT stored, close old context, visit saved document in new context and verify auto-refresh. Assert logout invalidates old JWT and reopened context remains logged out.
- [x] Consolidate repeated E2E UI login into a shared helper as needed. Keep the standard full-suite command usable with production login throttling: a bounded retry may honor an actual login 429 `Retry-After`, with explicit test timeout budget and visible test-step evidence. Never disable/increase production limits, retry wrong-password errors, or retry arbitrary business writes. Test-only scheduling is not product request retry behavior.

```ts
const state = await context.storageState();
expect(state.cookies).toEqual([]);
const reopened = await browser.newContext({ storageState: { cookies: [], origins: state.origins } });
await reopened.newPage().then(page => page.goto(privatePageUrl));
```

- [x] Verify protected image and attachment download in actual browser with Authorization headers, preserved bytes, historical preview, and normal edit/save/reload. Run Chromium and WebKit against separate fresh databases/workspaces, not old acceptance fixtures.
- [x] Replace E2E `page.request` calls that previously inherited cookies with explicit ephemeral Bearer headers from the test login response or observed authorized requests; never expose production auth manager/token globals for tests or persist JWTs. Existing history E2E covers text only: add real protected image/attachment preview and restored-resource verification, and update download-role expectations to the actual semantic control.
- [x] Root provisions native isolated service/DB/assets when Docker engine remains unavailable; no Docker-wide restart without user approval. `config` alone never means Docker deployment passed. Use bounded waits and preserve unrelated runtime sessions.
- [x] Run `corepack pnpm exec turbo run test check build --force`, root artifact/backup/tooling, explicit native integration/auth and browser suites. Resolve regressions and independently review whole branch. Record warnings and actual Docker limitation separately.
- [ ] Commit final documentation and verified changes. Preserve main user's dirty README with a recoverable path-scoped stash/backup if needed, merge local branch without overwriting user edits, reapply and resolve preserving content, verify merged tree. No push; no branch/worktree/data deletion.

## Preflight/self-review

Task 1/2 share the HTTP protocol and generated api-client schema but not edit paths; Task 1 completes schema before Task 2 begins. Task 2/3 share login/logout/media expectations; Task 3 changes only E2E/docs unless fixing findings through the owner. Root runtime work uses distinct ports and test databases, keeping current editor runtime untouched. Auth source design is authoritative if an implementation detail above needs a scoped correction; record that ruling in the ledger.
