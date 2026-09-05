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
