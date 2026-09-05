# Task 9 Report: Production-Shaped Runtime and Browser Acceptance

## Status

Implemented the runnable vertical slice: production-shaped API and Web images, a baked Caddy same-origin gateway, PostgreSQL plus a one-shot migration service, root liveness/readiness endpoints, a test-only owner bootstrap path, and a real Chromium acceptance flow. The UI now has the previously missing real new-page route and editable title, and title/content changes share the existing durable draft, autosave, revision, and reload-persistence path.

The repository configuration and images are verified, and the live components were exercised together on `http://localhost:8080`. The exact standard `docker compose up -d --build` invocation is **not proven** on this host; the concrete Docker Desktop and approval limitation is recorded below rather than treating the component-level runtime verification as a successful standard Compose startup.

## Changed files

Runtime and documentation:

- `.dockerignore`, `.gitignore`
- `compose.yaml`, `compose.dev.yaml`
- `apps/api/Dockerfile`
- `apps/web/Dockerfile`, `apps/web/Caddyfile`
- `ops/Dockerfile`, `ops/Caddyfile`
- `scripts/smoke.sh`
- `README.md`
- root and package `package.json` files plus `pnpm-lock.yaml`

API runtime boundary:

- `apps/api/src/health.controller.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/main.ts`
- `apps/api/src/modules/identity/interfaces/http/auth.middleware.ts`

Web browser flow:

- `apps/web/playwright.config.ts`
- `apps/web/e2e/editor-flow.spec.ts`
- `apps/web/vite.config.ts`
- `apps/web/src/app/app.tsx`, `apps/web/src/app/app.test.tsx`
- `apps/web/src/features/documents/document-page.tsx`
- `apps/web/src/features/documents/draft-store.ts`
- `apps/web/src/features/documents/save-controller.ts`
- `apps/web/src/features/documents/use-document.ts`
- `apps/web/src/features/workspace/page-tree.tsx`
- `apps/web/src/features/workspace/workspace-shell.tsx`
- `apps/web/src/styles/workspace.css`

## RED evidence

The Playwright contract was added before the production-shaped runtime and UI wiring. After installing the pinned Chromium browser, the first real browser run failed at the intended runtime boundary:

```text
E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test \
  corepack pnpm --filter @dontskb/web exec playwright test e2e/editor-flow.spec.ts

page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:8080/login
1 failed
```

This was a genuine browser/runtime failure with no mocked API, authentication, or database.

The first live-stack run then exposed two application-level runtime faults without weakening selectors:

- `/health/ready` returned `503`; the logged exception was `TypeError: Cannot read properties of undefined (reading 'db')` in `HealthController.ready`.
- After that fix, login succeeded but real page creation showed `Unable to create a new page`; the API logged the same undefined dependency in `AuthMiddleware.use`, and Playwright timed out waiting for the accessible `页面标题` textbox.

Both came from relying on implicit constructor metadata under the production `tsx` runtime. The minimal fix was explicit `@Inject(DatabaseConnection)` at both Nest injection sites, matching the explicit tokens already used elsewhere. Direct PostgreSQL and Drizzle `select 1` probes had succeeded before this change, excluding database reachability as the cause.

## GREEN evidence

Focused browser/runtime verification after the last behavior change:

```text
bash scripts/smoke.sh
# /health/live, DB-backed /health/ready and / all returned success; exit 0

docker exec -e NODE_ENV=test -e E2E_PASSWORD=dontskb-local-test \
  phase-1-editor-slice-api-1 corepack pnpm --filter @dontskb/api \
  user:bootstrap --email owner@dontskb.local --password-env E2E_PASSWORD
# Bootstrap already complete for personal workspace ...; exit 0

E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test \
  corepack pnpm --filter @dontskb/web exec playwright test e2e/editor-flow.spec.ts
# 1 passed; flow 1.6s, total 2.0s; exit 0
```

The passing test performs real sign-in, document creation, title editing, `/code` entry and keyboard selection, code text entry, visible `已保存`, reload persistence of title/content, and page-sidebar collapse through Caddy to the real API and PostgreSQL.

Repository verification:

```text
corepack pnpm check
# 5 successful tasks; exit 0

corepack pnpm test
# 5 successful tasks; API 20 passed / 7 expected DB-gated skipped;
# Web 61 passed; Editor 9 passed; API client 1 passed; exit 0

corepack pnpm build
# 4 successful tasks; exit 0

git diff --check
# exit 0
```

Focused Web controller/page/shell/app verification was also green before the full suite: four files, 25 tests passed.

## Compose, images, and live component evidence

Configuration and image construction are proven independently:

```text
DOCKER_CONFIG=/private/tmp/dontskb-docker-config \
  /Applications/Docker.app/Contents/Resources/cli-plugins/docker-compose config
# exit 0; services are postgres, migrate, api, web and caddy;
# only caddy publishes host port 8080; APP_ORIGIN is http://localhost:8080

DOCKER_CONFIG=/private/tmp/dontskb-docker-config \
  /Applications/Docker.app/Contents/Resources/cli-plugins/docker-compose build
# API, migrate, Web and baked Caddy images built successfully; exit 0

docker compose -f compose.yaml -f compose.dev.yaml config
# explicit development override publishes only PostgreSQL host port 54329
```

The live acceptance stack used the Compose-built images and configuration equivalents on an internal Docker network: PostgreSQL was healthy, the one-shot migration exited `0`, API and Web were running, the baked Caddy gateway published `8080`, smoke passed, the test-only bootstrap was idempotent, and the real Playwright flow passed twice after the runtime fixes.

The exact command below remains unproved:

```text
docker compose up -d --build
```

- The non-escalated attempt failed before startup because Docker Buildx tried to update `/Users/donts/.docker/buildx/activity` outside the workspace sandbox.
- The required escalated retry was rejected by the safety reviewer because it could recreate the shared `dontskb` stack and run migrations against its persistent volume.
- Separately, Docker Desktop's Engine API intermittently stalled on the first container-start request. Bounded diagnostics showed the same behavior on minimal Caddy port probes and on containers without published ports; a second bounded Engine start returned `204`. Docker Desktop was not restarted because that could disrupt unrelated user containers.

Accordingly, `compose config`, all image builds, migration, component networking, port 8080, root health routes, smoke, bootstrap, and browser behavior are verified, but a normal all-services Compose orchestration from the exact command is not claimed as green.

## Implemented behavior

- Default Compose has five services: internal PostgreSQL, one-shot migrate, API, Web, and Caddy. Only Caddy publishes a host port (`8080`). `compose.dev.yaml` is the explicit opt-in host mapping for PostgreSQL `54329`.
- API and Web build from pinned Node 22 Alpine; Web assets are served by an internal Caddy image. The gateway Caddyfile is baked into its image, routes `/api/*` and `/health/*` to Nest, and proxies all other paths to Web.
- `/health/live` is a root liveness endpoint. `/health/ready` executes `select 1` through the application Drizzle database connection and returns a generic `503` while logging the internal error if PostgreSQL is unavailable.
- Compose sets `APP_ORIGIN=http://localhost:8080` and a nontrivial, explicitly local-only Better Auth secret.
- `/` is now an authenticated workspace route with a working `Create new page` action. The editable `页面标题` control is accessible and stable.
- Title edits participate in the same IndexedDB draft and revisioned autosave request as canonical editor content; conflict-copy and recovery paths preserve the draft title.
- The Playwright suite is excluded from Vitest discovery, uses one pinned Chromium worker, and requires explicit E2E credentials. It does not mock the API, authentication, database, or storage path.
- README distinguishes normal interactive-password bootstrap from the `NODE_ENV=test --password-env E2E_PASSWORD` automation boundary and gives exact install, development, migration, bootstrap, check, test, build, Compose, smoke, and E2E commands.

## Self-review

- Confirmed default rendered Compose publishes exactly one host port and the dev override is the sole checked-in `54329` mapping.
- Confirmed root health routes bypass authentication and the `/api/v1` prefix while document and auth routes remain unchanged behind same-origin Caddy routing.
- Confirmed the real browser failure reached both the auth membership query and document POST before passing; no API route interception or fake session is present in the E2E.
- Confirmed title persistence is not local-only: the E2E observes a successful document PATCH, waits for the saved state, reloads from the server, and checks both title and code text.
- Confirmed selectors use labels and roles already exposed to users (`Email`, `Password`, `Sign in`, `Create new page`, `页面标题`, `Document editor`, `Code block`, and sidebar controls).
- Confirmed no search implementation, attachments, backup automation, telemetry, provider deployment configuration, or generalized orchestration framework was added.
- Confirmed generated Playwright results and TypeScript build-info files are ignored and the task ledger was not modified.

## Concerns

- Standard `docker compose up -d --build` is not verified for the reasons above. A clean low-impact rerun on a Docker Desktop session where Compose start requests complete, or explicit approval to recreate this local `dontskb` project, is still required before claiming that exact orchestration command passes.
- The plan's manual Chrome inspection at narrow widths and live macOS IME composition was not independently completed in this run. The real Chromium E2E proves the desktop keyboard/save/reload/sidebar path; existing Web tests cover narrow mutually exclusive overlays, Chinese composition handling, block controls, and the selection toolbar, but those specific interactions remain unit/jsdom evidence rather than a second manual-browser proof.
- Vite retains the existing large-chunk warning: the main production asset is approximately `1,191.72 kB` minified / `367.38 kB` gzip. Route-level splitting is outside this task.

## Commit

Commit message: `feat: ship runnable editor vertical slice`

The immutable SHA is reported in the task handoff because a commit cannot contain its own hash.

## Code review fix round 1

All four Important findings were reproduced and fixed without weakening the browser contract. The review's Minor dialog focus-trap finding is intentionally deferred from this round.

### Production API artifact

RED:

```text
corepack pnpm --filter @dontskb/api build
node apps/api/dist/main.js
# Error [ERR_MODULE_NOT_FOUND]: Cannot find module .../dist/app.module

node --test apps/api/scripts/production-artifact.test.mjs
# ENOENT: no such file or directory, access .../dist/server.mjs
```

The production build now runs `tsc` first, preserving Nest decorator metadata, then bundles the emitted entry as Node ESM with esbuild. Local emitted modules and the runtime workspace editor/shared code are bundled; installed third-party packages remain external. The final multi-stage API image contains production dependencies plus `dist/server.mjs`, runs as `node`, and has no `tsx`, esbuild, Drizzle Kit, or application source. The dedicated `migrate` target retains the migration tooling used by the one-shot Compose service and bootstrap command.

GREEN:

```text
corepack pnpm --filter @dontskb/api test:artifact
# 1 Node contract test passed; Node started dist/server.mjs and /health/live returned 200

docker image inspect dontskb-api --format '{{json .Config.Cmd}} {{.Config.User}}'
# ["node","dist/server.mjs"] node

docker top <latest-api-container>
# node dist/server.mjs

docker exec <artifact-container> node -e '<fetch /health/live contract>'
# 200 {"status":"ok"}

docker exec <artifact-container> sh -c '<production dependency assertions>'
# production-dependencies-only
```

### Root development environment

RED:

```text
corepack pnpm --filter @dontskb/web exec vitest run src/config/turbo-dev-env.test.ts
# expected strict Turbo dev tasks to receive the three required variables;
# passThroughEnv was null
```

`turbo.json` now explicitly passes `DATABASE_URL`, `APP_ORIGIN`, and `BETTER_AUTH_SECRET` through the persistent root `dev` task. The regression test executes Turbo's real strict-mode dry run with marker values and validates all three keys on every dev task.

GREEN:

```text
corepack pnpm --filter @dontskb/web exec vitest run src/config/turbo-dev-env.test.ts
# 1 passed
```

### Medium-width context panel

RED:

```text
corepack pnpm --filter @dontskb/web exec vitest run \
  src/features/workspace/workspace-shell.test.tsx
# the 1280px contract found Page context present before an explicit reveal
```

At 720–1439px the fixed context overlay is now closed by default and opens only from `Expand page context`. The existing docked behavior at 1440px and mutually exclusive mobile behavior at 719px remain covered.

GREEN:

```text
corepack pnpm --filter @dontskb/web exec vitest run \
  src/features/workspace/workspace-shell.test.tsx
# 4 passed
```

### Strengthened real browser contract

The Playwright viewport is fixed at 1280x800. The contract now asserts the entered text is in `pre > code` before and after reload, and checks that the saved indicator's center is the topmost hit-test target rather than accepting DOM visibility alone.

RED against the pre-fix running Web image:

```text
E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test \
  corepack pnpm --filter @dontskb/web exec playwright test e2e/editor-flow.spec.ts
# expected the saved-status center to be unobstructed; received false
```

GREEN after rebuilding and replacing the Web component:

```text
E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test \
  corepack pnpm --filter @dontskb/web exec playwright test e2e/editor-flow.spec.ts
# 1 passed; flow 1.8s, total 2.2s
```

### Fix-round verification

```text
corepack pnpm check
# 5 successful tasks

corepack pnpm test
# 5 successful tasks; API 20 passed / 7 expected DB-gated skipped;
# API production artifact 1 passed; Web 63 passed; Editor 9 passed;
# API client 1 passed

corepack pnpm build
# 4 successful tasks; API Node bundle and Web production assets built

DOCKER_CONFIG=/private/tmp/dontskb-docker-config \
  /Applications/Docker.app/Contents/Resources/cli-plugins/docker-compose config
# exit 0; five services, migrate target selected, only Caddy publishes 8080

DOCKER_CONFIG=/private/tmp/dontskb-docker-config \
  /Applications/Docker.app/Contents/Resources/cli-plugins/docker-compose build
# exit 0; api, migrate, web, and caddy images built

bash scripts/smoke.sh
# exit 0 against the refreshed component acceptance stack

# test-only bootstrap through the latest migrate image
# exit 0; existing personal workspace bootstrap detected idempotently

E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test \
  corepack pnpm --filter @dontskb/web exec playwright test e2e/editor-flow.spec.ts
# 1 passed

git diff --check
# exit 0
```

The first full-suite attempt produced one transient API controller response of 403 where 200 was expected. The exact test file immediately passed 5/5, and the complete suite then passed. No controller or authentication behavior was changed in this fix round.

The exact `docker compose up -d --build` command remains unproved under the same host limitation recorded above: Docker Desktop's first Engine start request can time out, and the escalated Compose recreation was not approved. Docker Desktop was not restarted. Compose configuration, every affected image, production process shape, migration/bootstrap boundary, component networking, smoke, and the real browser flow were separately verified on the refreshed running acceptance stack; this is not represented as proof of the exact orchestration command.

### Fix-round self-review and remaining concerns

- Confirmed the final API command is Node running the built artifact, not `tsx`, TypeScript source, or a development dependency.
- Confirmed the one-shot `migrate` service and documented bootstrap commands use the dedicated tooling image, while the API runtime remains production-only.
- Confirmed the root development environment allowlist contains only the three application variables required by the README command.
- Confirmed the medium overlay is absent by default at 1280px and remains explicitly revealable, while the 1440px and 719px contracts remain green.
- Confirmed Playwright uses the real same-origin API/auth/database path and asserts persisted code-block structure plus geometric non-occlusion.
- Confirmed the task ledger is untouched.
- Deferred by explicit review-round scope: the Minor dialog focus-trap improvement.
- Existing Vite large-chunk warning remains (about 1.19 MB minified / 367 kB gzip); route-level splitting remains outside Task 9.
- Exact standard Compose startup remains an environment-limited verification gap, not a claimed product pass.

## Code review fix round 2

This round addresses only the remaining Important responsive overlap and its browser-test gap. No API, database, bootstrap, Compose, or editor behavior changed.

### RED

The browser contract now compares complete `DOMRect` values instead of sampling only the saved indicator's center. One real signed-in editor flow changes the viewport to 1280x800, 768x768, and 375x812, keeping runtime cost low while exercising the same saved document. At the mobile width it also checks the saved indicator against both fixed reveal controls.

Against the immutable round-2 base and its running Web image, 1280px passed and both narrower widths failed for the reported reason:

```text
E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test \
  corepack pnpm --filter @dontskb/web exec playwright test e2e/editor-flow.spec.ts

# 768x768
# save:    x=687.109375..748.8125, y=26..42
# context: x=724..756,             y=32..64
# expected non-overlapping rectangles; received false

# 375x812
# save:    x=297.296875..359, y=26..42
# context: x=331..363,        y=32..64
# expected non-overlapping rectangles; received false

# 1 failed
```

The initial non-escalated attempt could not launch Chromium because macOS denied its MachPort rendezvous. The approved browser launch outside that sandbox produced the application-level RED above; the sandbox error is not counted as RED evidence.

### GREEN

Root cause: below 1440px the context reveal is fixed into the top-right corner, but the topbar still laid out content across that same inline-end area. The minimal fix reserves `var(--space-10)` at the topbar's inline end for all overlay layouts. The existing mobile inline-start reservation continues to protect the pages reveal, and the rule does not apply to the 1440px docked layout.

```text
corepack pnpm --filter @dontskb/web exec vitest run \
  src/features/workspace/workspace-shell.test.tsx
# 4 passed: 1440 docked, 1280 reveal-only, and 719 mutually exclusive behavior retained

DOCKER_CONFIG=/private/tmp/dontskb-docker-config \
  /Applications/Docker.app/Contents/Resources/cli-plugins/docker-compose build web
# exit 0; rebuilt image sha256:5e7efa15d757...

bash scripts/smoke.sh
# exit 0 against the refreshed Web acceptance component

E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test \
  corepack pnpm --filter @dontskb/web exec playwright test e2e/editor-flow.spec.ts
# 1 passed; 1280/768/375 complete-rectangle checks, flow 1.7s, total 2.1s

corepack pnpm check
# 5 successful tasks

corepack pnpm exec turbo run test --force
# 5 successful tasks, 0 cached; API 20 passed / 7 expected DB-gated skipped;
# API artifact 1 passed; Web 63 passed; Editor 9 passed; API client 1 passed

corepack pnpm exec turbo run build --force
# 4 successful tasks, 0 cached

git diff --check
# exit 0
```

Bootstrap was not rerun because this round changes only Web CSS and the Playwright geometry contract; the API, auth, database, migration image, and bootstrap boundary are unchanged. Smoke and the real signed-in/authenticated flow still exercise the running backend and existing bootstrapped user.

Replacing the acceptance Web container removed only the prior recreatable Web container. Docker Desktop's first bounded start request again timed out with the replacement still in `created`; after terminating that request, one bounded Engine API retry returned `204`. The latest image is running on the existing acceptance network and was used for the passing smoke and Playwright runs. Docker Desktop was not restarted, the rest of the stack was not recreated, and the exact standard Compose startup limitation remains as previously recorded.

### Fix-round 2 self-review

- Confirmed the full-rectangle helper would fail if the inline-end reservation were removed; it recorded both real narrow-width failures before the CSS change.
- Confirmed the 375px contract checks the saved indicator against both visible fixed controls, not only the context reveal.
- Confirmed the 1280px assertion remains present, while 768px and 375px add the missing representative responsive evidence without extra logins or test projects.
- Confirmed both saved status and reveal controls remain rendered and accessible; the fix moves layout content rather than hiding or layering either control.
- Confirmed the existing 1440px docked, medium reveal-only, and mobile mutually exclusive component contracts remain green.
- Confirmed the task ledger remains untouched and no unrelated production file changed.
- Existing concerns are unchanged: exact `docker compose up -d --build` remains unproved on this Docker Desktop session, the Minor dialog focus trap remains deferred, and the existing Vite large-chunk warning remains outside Task 9.
