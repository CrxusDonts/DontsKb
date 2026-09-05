# DontsKb

DontsKb is a self-hosted, single-user knowledge workspace. It connects the editor to a persistent page tree, tags, internal links, backlinks, PostgreSQL search, authenticated assets, and recoverable document history. Canonical content is versioned Tiptap JSON; Web accesses it through the generated HTTP/OpenAPI client.

## Organize a knowledge workspace

- Create a root page with **Create new page** at `/`. Once a page is open, the same button creates a child of that page. Rename it in the title field and write in the editor; wait for **已保存** before checking a reload. Open pages from the left page tree, and use the caret beside a parent to fold its children.
- Move a page with the six-dot handle at the right of its tree row. Drag onto another row to change order, and move horizontally to change nesting; drag left to lift a child to the root. An unsuccessful move restores the tree and shows an error.
- Open **Page context → Properties** to add tags. Type a name and press Enter or comma, or choose a suggestion with the arrow keys and Enter. Remove a tag with its × button. Each page supports 20 tags of up to 64 characters; normalized duplicates are merged. Tags save separately from the editor; wait for **正在保存标签…** to disappear.
- Type `[[` in the editor, continue typing an existing page title, and press Enter to insert the selected internal link. Arrow keys change the selection; Escape closes the menu. The closing `]]` is not needed. Click the link to open its target.
- On the target page, open **Page context → Backlinks**. Select a source page to return to the block containing its reference.
- Click **Search** or press Cmd/Ctrl+K to search titles, tags, or body text, including Chinese. Use arrow keys and Enter, or click a result; Escape closes the palette. A result with a source block opens that block, scrolls it into view, and briefly highlights it. A result without a source block opens the page. Search text lives in the URL as `q`; block destinations use `block`.

On narrower screens, **Expand page context** opens the right panel. Below 720 px, **Expand pages** also reveals the left panel; only one side panel is shown at a time.

## Requirements

- Node.js 22.22 or newer
- Corepack
- PostgreSQL 17 for native local development, or Docker with Compose

## Install

```bash
corepack pnpm install
```

## Local development

The development override is intentional: it is the only Compose configuration that publishes PostgreSQL on host port `54329`.

```bash
docker compose -f compose.yaml -f compose.dev.yaml up -d postgres
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api db:migrate
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
DATABASE_URL=postgres://dontskb:dontskb@localhost:54329/dontskb APP_ORIGIN=http://localhost:5173 BETTER_AUTH_SECRET=dontskb-local-development-only-secret-2026 corepack pnpm dev
```

The normal bootstrap command prompts for the password interactively and does not echo it. Open `http://localhost:5173` after both development servers start. `APP_ORIGIN` must match that browser origin; Vite proxies `/api` to the local API on port 3000. Set `DATABASE_URL` for each database-backed command and API process.

Migrations `0000`–`0005` are additive and include the page tree, links, tags, and search projection. Migration `0005` enables `pg_trgm`, so the database role must be allowed to create that extension. It backfills existing text for page-level search; existing pages gain exact block destinations on their next editor save. Re-running the migration command applies only pending migrations. Do not reset a data volume to apply an upgrade.

### Native PostgreSQL alternative

An existing native PostgreSQL 17 installation also works. Create a dedicated empty database, then set its connection URL and the browser origin in the shell used for the API:

```bash
export DATABASE_URL=postgres://dontskb:dontskb@127.0.0.1:5432/dontskb
export APP_ORIGIN=http://localhost:5173
export BETTER_AUTH_SECRET=dontskb-local-development-only-secret-2026
corepack pnpm --filter @dontskb/api db:migrate
corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
corepack pnpm dev
```

For acceptance, use a separate disposable database and the test-only bootstrap described below. Run `test:integration` against that database; run the browser specs with `E2E_BASE_URL=http://localhost:5173` when using the native API and Vite entry. Native acceptance verifies the application and PostgreSQL, while Compose startup and Caddy still require their own deployment smoke check.

## Checks and tests

```bash
corepack pnpm check
corepack pnpm test
corepack pnpm build
```

For the release gate, force all tasks to execute without cache:

```bash
CI=true TURBO_FORCE=true corepack pnpm exec turbo run check --force
CI=true TURBO_FORCE=true corepack pnpm exec turbo run test --force
CI=true TURBO_FORCE=true corepack pnpm exec turbo run build --force
```

Run PostgreSQL integration tests on an empty disposable database. The six suites cover repository/tree behavior, legacy tree migration, concurrent tree writes, atomic writes/backlinks, tags, and search; they insert fixtures and must not target a daily-use database. For example, start a separate PostgreSQL 17 instance on an unused port:

```bash
validation_db="dontskb-validation-$(date +%Y%m%d%H%M%S)"
docker run -d --name "$validation_db" --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=dontskb -e POSTGRES_PASSWORD=dontskb -e POSTGRES_DB=dontskb -p 127.0.0.1:54330:5432 postgres:17-alpine
docker exec "$validation_db" pg_isready -U dontskb -d dontskb
DATABASE_URL=postgres://dontskb:dontskb@localhost:54330/dontskb corepack pnpm --filter @dontskb/api db:migrate
DATABASE_URL=postgres://dontskb:dontskb@localhost:54330/dontskb corepack pnpm --filter @dontskb/api test:integration
```

Wait for `pg_isready` to report accepting connections before migrating. This instance stores only disposable test data in memory and loses it when stopped; existing Compose volumes are unaffected.

## Production-shaped local stack

The default stack publishes only Caddy on `http://localhost:8080`; PostgreSQL, migrations, API, and Web stay on the internal Compose network. Caddy serves the same-origin Web, `/api/*`, and `/health/*` entry, so Better Auth cookies and API requests use the browser's origin. Compose waits for PostgreSQL health and successful migrations before starting the API. This local HTTP stack explicitly uses development cookie behavior; the separate production topology remains HTTPS-only with Secure cookies.

```bash
docker compose up -d --build
bash scripts/smoke.sh
docker compose run --rm migrate corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
```

The Compose secret is deliberately local-only. Replace it before adapting this configuration for a shared or internet-facing environment.

## Real-stack browser acceptance

Use a fresh disposable Compose project for browser acceptance, with port 8080 available. Both specs create fixed-name pages and deliberately reject ambiguous duplicates; use a new project name for another complete run. Playwright does not start the services. The test-only password below is for this isolated local owner.

```bash
acceptance_project="dontskb-acceptance-$(date +%Y%m%d%H%M%S)"
docker compose -p "$acceptance_project" up -d --build
bash scripts/smoke.sh
docker compose -p "$acceptance_project" run --rm -e NODE_ENV=test -e E2E_PASSWORD=dontskb-local-test migrate corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local --password-env E2E_PASSWORD
E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test corepack pnpm --filter @dontskb/web test:e2e
```

The environment-backed password path requires `NODE_ENV=test`; normal setup uses the interactive command. Bootstrap is idempotent for the same email and workspace, but does not change an existing password. It refuses a different owner after initialization. When using an existing test owner, supply its original password.

The editor spec covers code-block editing, saved-content reload, page-tree reopening, and non-overlapping responsive controls. The knowledge-organization spec uses real Better Auth login and UI-only page creation, nesting, pointer drag, tags, `[[` insertion, backlinks, and title/tag/Chinese-body search. It checks persisted block IDs, HTTP save/move success, tree indentation/order after reload, and block scrolling/highlighting, plus tablet/mobile controls. No business data is seeded through APIs.

To select just the Phase 2 contract:

```bash
E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test corepack pnpm --filter @dontskb/web exec playwright test e2e/knowledge-organization.spec.ts
```

`E2E_BASE_URL` can override the default `http://localhost:8080` entry. The [Phase 2 checkpoint report](docs/superpowers/reports/2026-09-05-phase-2-knowledge-organization.md) distinguishes verified package checks from real PostgreSQL/browser/deployment evidence and any environment limitations.

## Production and recovery

Use `compose.production.yaml` for the HTTPS deployment. It requires an explicit public origin, site address, database credentials, authentication secret, and host backup directory; publishes only Caddy; keeps PostgreSQL and the on-demand operations container on an internal network; and persists PostgreSQL, uploaded assets, and Caddy state.

Backups use the same Node scripts natively or through the Compose `operations` profile:

```bash
node scripts/backup.mjs --output /new/backup/directory
node scripts/restore.mjs --input /existing/backup/directory
node --test scripts/backup.test.mjs
```

Backup requires `DATABASE_URL` and `ASSET_STORAGE_PATH`. Restore requires `RESTORE_DATABASE_URL` and `RESTORE_ASSET_STORAGE_PATH`; it accepts only an empty destination and never drops or overwrites user data. `PG_BIN_DIR` may point to compatible PostgreSQL 17 client tools. See [Production operations](docs/operations.md) for HTTPS deployment, the coordinated maintenance window, container commands, empty-destination recovery, and the executable real-PostgreSQL restore smoke test.
