# Production operations

This guide covers the shared HTTP Compose topology for test and production and the matching native and containerized backup/restore commands. The backup is one coordinated PostgreSQL-and-files snapshot; it is not a workspace export format.

## One HTTP deployment for test and production

Requirements:

- Docker Engine with Compose
- Your own Cloudflare public entry (DNS/proxy or Tunnel, configured outside this project)
- one HTTP origin port reachable by that entry
- a host directory for backups
- enough free space for PostgreSQL, immutable assets, and backups

Copy `.env.production.example` to an untracked `.env.production`, replace every placeholder, and restrict the file to its owner. `APP_ORIGIN` is the browser-facing origin (for example `https://kb.example.com`), not the internal HTTP address. URL-encode special characters in `POSTGRES_PASSWORD` when placing the same password in `DATABASE_URL`. Changing PostgreSQL user/database/password requires updating `DATABASE_URL` too. The separate `BETTER_AUTH_SECRET` and `JWT_SECRET`, database password/URL and public origin are required; missing or empty values fail before startup. PostgreSQL initialization credentials do not change users/passwords in an existing volume.

```bash
cp .env.production.example .env.production
chmod 600 .env.production
docker compose --env-file .env.production -f compose.yaml config --quiet
docker compose --env-file .env.production -f compose.yaml up -d --build
docker compose --env-file .env.production -f compose.yaml ps
```

`compose.yaml` publishes only Caddy's HTTP entry. The default binds `127.0.0.1:8080`; the production template chooses `0.0.0.0:80`. Choose the binding appropriate to your proxy/Tunnel and firewall. PostgreSQL has no host port; API and Web are also internal. PostgreSQL and operations share an internal network; API bridges it to the edge network. PostgreSQL and assets use independent persistent volumes. Both environments run the same images with `NODE_ENV=production`; the project does not acquire certificates, redirect to HTTPS, or expose port 443.

Cloudflare terminates public HTTPS. An HTTP connection from Cloudflare to a publicly reachable origin is not encrypted: secure that leg with your existing tunnel/private transport or another trusted ingress arrangement. Do not expose an unprotected origin or assume public HTTPS encrypts the origin leg. This repository does not configure your Cloudflare account. See [Cloudflare's origin transport explanation](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/flexible/).

Bootstrap the single owner only after the first successful migration and API startup. The command prompts for the password without echoing it:

```bash
docker compose --env-file .env.production -f compose.yaml run --rm migrate \
  corepack pnpm --filter @dontskb/api user:bootstrap --email owner@example.com
```

## Authentication lifecycle

Web and future clients authenticate business requests with `Authorization: Bearer <access JWT>`; authentication cookies do not authorize API access. Access JWTs live for 15 minutes and are kept only in browser memory. The browser persists only the rotating refresh credential and its fixed 30-day expiry, then obtains a new access JWT when the page or browser starts. Logout revokes the current database-backed session, so its still-unexpired access JWTs stop authorizing requests immediately. A network failure during logout can only prove local sign-out; the UI reports that the server-side session may still need revocation.

Keep `BETTER_AUTH_SECRET` and `JWT_SECRET` separate and at least 32 bytes. `BETTER_AUTH_SECRET` remains part of owner credential/bootstrap compatibility; `JWT_SECRET` signs access tokens. Changing `JWT_SECRET` invalidates existing access JWTs, but a still-valid refresh session can issue a token under the new key. Refresh sessions and token digests are database data and are included in normal database backups; plaintext refresh credentials and deployment secrets are not in the backup, logs, URLs, or manifest. Preserve deployment secrets separately from backups.

All auth responses are `Cache-Control: no-store`. Do not configure a proxy to cache authentication responses or log request Authorization headers. Public TLS remains the responsibility of the configured Cloudflare/ingress path described above.

For a separate test stack, copy `.env.test.example` to `.env.test` and use the same commands with `--env-file .env.test`. Set an unused port and matching `APP_ORIGIN`. Distinct `COMPOSE_PROJECT_NAME` values isolate containers, networks and data volumes. Never reuse the production project name for a disposable test. Normal startup preserves persistent volumes. The explicitly approved pre-release local reset is not authorization to delete future production data or unrelated projects.

For native hot-reload development, run `corepack pnpm dev:db`: it uses the separate `dontskb-dev` project and only starts PostgreSQL at `127.0.0.1:54329`. Copy `.env.example` to `.env`, replace both independent secrets, migrate/bootstrap once, then run `corepack pnpm dev`. This reads the root environment file and starts native API/Web hot reload; assets default to ignored `.data/assets`. Only the development overlay makes the database network non-internal for host access. Do not use that overlay in production.

The migration container is a one-shot job; a successful exit is expected. Its pinned package manager is cached at build time in `/opt/corepack`, readable by the non-root runtime user. It must not download tooling during deployment. After building, `MIGRATION_TEST_IMAGE=<your-migrate-image> corepack pnpm test:docker` checks this with networking disabled.

## Initial schema baseline

The pre-release migration chain `0000`–`0009` has been consolidated into `0000_init.sql`, which initializes the complete current schema and `pg_trgm`. Old development databases must be recreated; they and their backups are not upgrade-compatible with the new baseline. Only restore backups made from this baseline or its subsequent migrations. Future changes add incremental migrations without rewriting the published baseline. Re-running migrations on a current database preserves data. The initial-schema integration test creates and drops its own randomly named database and requires a test role with CREATEDB permission.

## Backup format

Each new backup directory contains:

- `database.dump`: PostgreSQL custom-format dump
- `assets/`: the complete immutable asset tree
- `manifest.json`: format version 1, UTC creation timestamp, Drizzle migration ledger, and SHA-256/byte size for the dump and every asset file

Restore verifies the manifest version, safe relative paths, complete file list, byte sizes, and every checksum before changing the destination. It rejects missing or extra asset files, symbolic links, a nonempty PostgreSQL target, and a nonempty asset target. It uses `pg_restore` without `--clean` and never drops or overwrites user data. A failed database restore may leave a partially populated destination; create another empty destination instead of retrying against it.

## Coordinated production backup

Use a maintenance window. Stop every API writer for this deployment while leaving PostgreSQL available, then snapshot the database and assets, and restart API. Web/CLI/mobile/Agent clients must not bypass the public API, so stopping the deployment's API provides the exclusive-writer boundary. Do not run migrations, bootstrap, asset cleanup, or garbage collection during the window. Binary asset files are immutable in this release.

Create the host backup directory configured by `BACKUP_DIRECTORY` before the first run. Choose a new backup name; the command refuses an existing output directory.

```bash
backup_name=dontskb-2026-09-05T011000Z
docker compose --env-file .env.production -f compose.yaml stop api
docker compose --env-file .env.production -f compose.yaml --profile operations run --rm operations \
  node scripts/backup.mjs --output "/backups/$backup_name"
docker compose --env-file .env.production -f compose.yaml start api
```

If backup fails, keep the failed diagnostic, restart API explicitly, and investigate before opening another maintenance window. Connection credentials are passed to PostgreSQL tools through their process environment; scripts do not print the connection URL or place its password in child-process arguments.

## Native backup

Use Node.js 22 and PostgreSQL 17 client tools compatible with the PostgreSQL 17 server. `PG_BIN_DIR` is optional when `psql` and `pg_dump` are already on `PATH`.

```bash
export DATABASE_URL='postgresql://dontskb:password@127.0.0.1:5432/dontskb'
export ASSET_STORAGE_PATH='/srv/dontskb/assets'
export PG_BIN_DIR='/path/to/postgresql-17/bin'
node scripts/backup.mjs --output '/srv/dontskb/backups/dontskb-2026-09-05T011000Z'
```

Apply the same maintenance window to native deployment: stop the API writers, keep PostgreSQL running, execute the command, and restart API.

## Restore into an empty destination

Never run migrations or owner bootstrap in the destination before restore. Start only a fresh PostgreSQL database and prepare an absent or empty asset directory. Restore checks both targets and refuses to continue if either contains data.

For a Compose disaster-recovery rehearsal, use a new project name so it receives fresh PostgreSQL and asset volumes. The recovery environment file must point `DATABASE_URL` at that project's `postgres` service and may otherwise be copied from the production template.

```bash
recovery_project=dontskb-recovery-20260905
docker compose --env-file .env.production -p "$recovery_project" -f compose.yaml up -d postgres
docker compose --env-file .env.production -p "$recovery_project" -f compose.yaml --profile operations run --rm operations \
  node scripts/restore.mjs --input /backups/dontskb-2026-09-05T011000Z
```

Only after restore succeeds should you start migrations/API/Web/Caddy for that recovery project. Choose a free `HTTP_PORT` and matching browser-facing `APP_ORIGIN` before starting Caddy, so the recovery stack does not collide with production. The restored migration ledger makes already-applied migrations no-ops; any newer application migrations can then run normally.

```bash
docker compose --env-file .env.production -p "$recovery_project" -f compose.yaml up -d migrate api web caddy
```

For a native restore, create a new empty database and leave the asset target absent or empty. Do not point this command at the active database or asset directory.

```bash
export RESTORE_DATABASE_URL='postgresql://dontskb:password@127.0.0.1:5432/dontskb_recovery'
export RESTORE_ASSET_STORAGE_PATH='/srv/dontskb/recovery-assets'
export PG_BIN_DIR='/path/to/postgresql-17/bin'
node scripts/restore.mjs --input '/srv/dontskb/backups/dontskb-2026-09-05T011000Z'
```

After restore, verify login, representative documents, internal links, tags/search results, version history, and asset downloads before routing users to the recovered stack. Keep the source backup unchanged until the recovered deployment has passed those checks.

## Executable restore smoke test

The repository smoke test uses two uniquely named disposable databases: a migrated but otherwise empty source and a completely empty destination. It seeds documents, an internal link, a tag, search projections, one asset/reference, and two history versions; runs the actual `pg_dump`/`pg_restore`; then compares exact database snapshots, migration ledgers, and asset hashes. It also proves a second restore into the now-nonempty target is refused.

Set the five required `SMOKE_*` values to new disposable paths and databases. Migrate only the source database before running it. Never use a daily-use database.

```bash
export PG_BIN_DIR='/path/to/postgresql-17/bin'
export SMOKE_SOURCE_DATABASE_URL='postgresql://dontskb:password@127.0.0.1:5432/dontskb_backup_source_unique'
export SMOKE_DESTINATION_DATABASE_URL='postgresql://dontskb:password@127.0.0.1:5432/dontskb_restore_destination_unique'
export SMOKE_SOURCE_ASSET_STORAGE_PATH='/tmp/dontskb-backup-smoke/source-assets'
export SMOKE_DESTINATION_ASSET_STORAGE_PATH='/tmp/dontskb-backup-smoke/destination-assets'
export SMOKE_BACKUP_PATH='/tmp/dontskb-backup-smoke/backup'
DATABASE_URL="$SMOKE_SOURCE_DATABASE_URL" corepack pnpm --filter @dontskb/api db:migrate
node scripts/restore-smoke.mjs
```

The smoke test does not create or delete databases. This makes its destructive boundary explicit and leaves failed fixtures available for diagnosis.
