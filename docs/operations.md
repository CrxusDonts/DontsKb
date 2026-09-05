# Production operations

This guide covers the self-hosted HTTPS Compose topology and the matching native and containerized backup/restore commands. The backup is one coordinated PostgreSQL-and-files snapshot; it is not a workspace export format.

## Production HTTPS deployment

Requirements:

- Docker Engine with Compose
- A DNS name pointing to the host
- inbound TCP 80/443 and UDP 443 for Caddy
- a host directory for backups
- enough free space for PostgreSQL, immutable assets, Caddy state, and backups

Copy `.env.production.example` to an untracked `.env.production`, replace every placeholder, and restrict the file to its owner. `APP_ORIGIN` must be the public HTTPS origin for `SITE_ADDRESS`. URL-encode special characters in `POSTGRES_PASSWORD` when placing the same password in `DATABASE_URL`.

```bash
cp .env.production.example .env.production
chmod 600 .env.production
docker compose --env-file .env.production -f compose.production.yaml config --quiet
docker compose --env-file .env.production -f compose.production.yaml up -d --build
docker compose --env-file .env.production -f compose.production.yaml ps
```

The production file publishes only Caddy on 80/443. PostgreSQL has no host port. PostgreSQL and the on-demand operations container share an internal-only network; API bridges that network to the edge network. PostgreSQL data, uploaded assets, and Caddy certificates/configuration use separate persistent volumes. The API runs with `NODE_ENV=production`, so authentication cookies remain Secure. Caddy obtains and renews HTTPS certificates for the configured site address.

Bootstrap the single owner only after the first successful migration and API startup. The command prompts for the password without echoing it:

```bash
docker compose --env-file .env.production -f compose.production.yaml run --rm migrate \
  corepack pnpm --filter @dontskb/api user:bootstrap --email owner@example.com
```

The default `compose.yaml` is deliberately different: it is a local HTTP stack and runs the built API with `NODE_ENV=development` so WebKit can retain the non-Secure local session cookie. `compose.production.yaml` never inherits that setting.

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
docker compose --env-file .env.production -f compose.production.yaml stop api
docker compose --env-file .env.production -f compose.production.yaml --profile operations run --rm operations \
  node scripts/backup.mjs --output "/backups/$backup_name"
docker compose --env-file .env.production -f compose.production.yaml start api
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
docker compose --env-file .env.production -p "$recovery_project" -f compose.production.yaml up -d postgres
docker compose --env-file .env.production -p "$recovery_project" -f compose.production.yaml --profile operations run --rm operations \
  node scripts/restore.mjs --input /backups/dontskb-2026-09-05T011000Z
```

Only after restore succeeds should you start migrations/API/Web/Caddy for that recovery project. The restored migration ledger makes already-applied migrations no-ops; any newer application migrations can then run normally.

```bash
docker compose --env-file .env.production -p "$recovery_project" -f compose.production.yaml up -d migrate api web caddy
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
