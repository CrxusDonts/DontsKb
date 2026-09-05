# Task 4 report — production deployment and recoverable backups

Status: DONE_WITH_CONCERNS (implementation and native restore proof complete; Docker daemon runtime proof not available)

Base: `cd7bdaaa92521271eab8004e6deaeff062741977`

## Implemented

- Added Node built-in backup/restore tooling:
  - `scripts/backup.mjs` writes a new directory containing a PostgreSQL custom-format dump, immutable assets, and a version 1 manifest.
  - `scripts/restore.mjs` verifies every manifest file/path/size/SHA-256 before restore, rejects nonempty PostgreSQL and asset targets, stages assets, uses `pg_restore` without clean/drop behavior, verifies the restored migration ledger, and only then moves assets into place.
  - `scripts/backup-format.mjs` contains argument parsing, PostgreSQL environment construction, credential-redacted subprocess handling, migration-ledger access, manifest creation/verification, hashing, safe traversal, and empty-target guards.
  - PostgreSQL URLs are parsed into `PG*` environment variables. Passwords are neither logged nor placed in child-process argument arrays.
- Added `scripts/restore-smoke.mjs`, which seeds and verifies documents, an internal link, tag/search projections, an immutable asset and reference, and two history versions across real `pg_dump`/`pg_restore`. It compares exact database JSON snapshots, migration ledgers, and file hashes, then proves a second restore is refused.
- Added production HTTPS deployment:
  - `compose.production.yaml` requires database/auth/origin/site/backup configuration; publishes only Caddy 80/443; persists PostgreSQL, assets, and Caddy state; has restart policies and health checks.
  - PostgreSQL and the operations profile use an internal-only backend network. PostgreSQL has no host port.
  - `ops/backup.Dockerfile` provides Node 22 plus PostgreSQL 17 clients and runs the same repository scripts against mounted asset and backup directories.
  - `ops/Caddyfile.production` provides the HTTPS edge topology.
  - API image initializes `/data/assets` for its non-root runtime user.
- Corrected local-only HTTP Compose to run its built API with `NODE_ENV=development`, while the production Compose file explicitly retains `NODE_ENV=production` and HTTPS/Secure cookies. Local assets now use a persistent volume.
- Added `.env.production.example`, deployment/recovery/maintenance instructions in `docs/operations.md`, and concise README entry points. The docs explicitly stop API writers while PostgreSQL remains available, forbid GC/migrations/bootstrap during backup, and start restore with only empty PostgreSQL/asset volumes.
- Did not edit the root-owned Phase 3 acceptance report; evidence was sent to the root controller for its update.

## TDD evidence

### RED — backup format and safety behavior

Command:

```text
PATH=/Users/donts/.nvm/versions/node/v22.23.1/bin:$PATH node --test scripts/backup.test.mjs
```

Expected failure before implementation:

```text
Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../scripts/backup-format.mjs'
tests 1, pass 0, fail 1
```

The test named the missing behavior: versioned manifest creation, exact size/checksum verification, missing/extra files, path traversal, unknown format, CLI arguments, nonempty destinations, and credential-redacted subprocess failures.

### RED — executable smoke entry point

Command:

```text
PATH=/Users/donts/.nvm/versions/node/v22.23.1/bin:$PATH node scripts/restore-smoke.mjs
```

Expected failure before implementation:

```text
Error: Cannot find module '.../scripts/restore-smoke.mjs'
code: 'MODULE_NOT_FOUND'
```

### GREEN — focused unit tests

Command:

```text
PATH=/Users/donts/.nvm/versions/node/v22.23.1/bin:$PATH node --test scripts/backup.test.mjs
```

Result: 7/7 passed, 0 failed. This uses real temporary files/directories and a real failing Node subprocess; only the external PostgreSQL response boundary is represented by a tiny executable test double for the nonempty-database branch.

## Real PostgreSQL restore smoke

Server: PostgreSQL 17.9 on `127.0.0.1:55439`.

Clients: PostgreSQL 17.11 from:

```text
PG_BIN_DIR=/private/tmp/dontskb-pg-tools.xrG1Fc/libpq@17/17.11/bin
DYLD_LIBRARY_PATH=/private/tmp/dontskb-pg-tools.xrG1Fc/libpq@17/17.11/lib:/private/tmp/dontskb-pg-tools.xrG1Fc/krb5/1.22.2/lib:/opt/homebrew/opt/openssl@3/lib
```

Disposable resources (created new; never dropped/reset):

- source database: `dontskb_ops4_src_96b1a7c2`
- destination database: `dontskb_ops4_dst_96b1a7c2`
- independent root-check empty database prepared: `dontskb_ops4_rootcheck_96b1a7c2`
- source assets: `/private/tmp/dontskb-ops4-smoke-96b1a7c2/source-assets`
- restored assets: `/private/tmp/dontskb-ops4-smoke-96b1a7c2/destination-assets`
- backup: `/private/tmp/dontskb-ops4-smoke-96b1a7c2/backup`

Source migration command:

```text
env PATH=/Users/donts/.nvm/versions/node/v22.23.1/bin:$PATH DATABASE_URL=postgresql://dontskb@127.0.0.1:55439/dontskb_ops4_src_96b1a7c2 corepack pnpm --filter @dontskb/api db:migrate
```

Smoke command:

```text
env PATH=/Users/donts/.nvm/versions/node/v22.23.1/bin:$PATH DYLD_LIBRARY_PATH=/private/tmp/dontskb-pg-tools.xrG1Fc/libpq@17/17.11/lib:/private/tmp/dontskb-pg-tools.xrG1Fc/krb5/1.22.2/lib:/opt/homebrew/opt/openssl@3/lib PG_BIN_DIR=/private/tmp/dontskb-pg-tools.xrG1Fc/libpq@17/17.11/bin SMOKE_SOURCE_DATABASE_URL=postgresql://dontskb@127.0.0.1:55439/dontskb_ops4_src_96b1a7c2 SMOKE_DESTINATION_DATABASE_URL=postgresql://dontskb@127.0.0.1:55439/dontskb_ops4_dst_96b1a7c2 SMOKE_SOURCE_ASSET_STORAGE_PATH=/private/tmp/dontskb-ops4-smoke-96b1a7c2/source-assets SMOKE_DESTINATION_ASSET_STORAGE_PATH=/private/tmp/dontskb-ops4-smoke-96b1a7c2/destination-assets SMOKE_BACKUP_PATH=/private/tmp/dontskb-ops4-smoke-96b1a7c2/backup node scripts/restore-smoke.mjs
```

Result:

```text
migrations=8 files=2 documents=2 links=1 tags=1 searchRows=2
assets=1 assetReferences=1 versions=2 nonemptyRestoreRefused=true
assetSha256=4640cfd419742798893a897d68f035553f675c9d13335e49bf5b1fec98239edf
```

The root controller independently restored a full browser-generated fixture after stopping API writers. It reported exact row-count and row-SHA equality across all 15 public/Drizzle tables: documents 8, versions 13, assets 2, asset references 2, links 1, tags 2, search rows 8; both uploaded files matched exact size/SHA. That proof used the same scripts and a different restored asset directory. It was not rerun here.

The controller then started the actual production API against that restored database and asset directory. HTTPS login returned 200; all 8 documents matched exact content; all 13 history snapshot reads succeeded; tree, tags, backlinks, and search returned 200; and both authenticated attachment downloads matched exact size/SHA. This verifies the restored state through the public application boundary, not only direct SQL/file comparisons.

## Deployment/config verification

Commands:

```text
docker compose --env-file .env.production.example -f compose.production.yaml config --quiet
docker compose -f compose.yaml -f compose.dev.yaml config --quiet
```

Result: both configuration parses succeeded. The resolved production services are `web`, `postgres`, `migrate`, `api`, `caddy`, and the on-demand `operations` service.

Required-variable negative check:

```text
env -u POSTGRES_PASSWORD -u DATABASE_URL -u APP_ORIGIN -u SITE_ADDRESS -u BETTER_AUTH_SECRET -u BACKUP_DIRECTORY docker compose -f compose.production.yaml config --quiet
```

Expected result: refused configuration because `POSTGRES_PASSWORD` was missing.

All four production scripts passed Node syntax checks. `git diff --check` passed.

## Docker limitation

One bounded daemon probe was attempted with a four-second alarm around `docker info --format '{{.ServerVersion}}'`. It produced no server-version text, consistent with the controller's repeated earlier socket timeouts. No Docker image build, container start, volume deletion, or Docker Desktop restart was attempted. Therefore Compose/Caddy/operations-image runtime is **NOT RUN**; successful YAML parsing is not claimed as runtime proof. A healthy Docker daemon remains the release gate for building `ops/backup.Dockerfile` and exercising the production stack under a uniquely named disposable Compose project.

## Self-review

- Verified there is no `--clean`, `DROP`, database reset, host database port, cloud service, Kubernetes, GC, or retention framework.
- Verified restore checks the database before invoking `pg_restore`, and checks the asset destination both before staging and immediately before its final move.
- Verified backup cleanup targets only the new output directory created by that invocation.
- Verified production-only secrets/origin use required Compose interpolation and local HTTP behavior is isolated to `compose.yaml`.
- Kept the implementation to Node built-ins and PostgreSQL tools; no dependency or lockfile change.

Concern: Docker runtime and automatic certificate behavior remain unexecuted in this host state. Native backup/restore correctness, including full application data and asset integrity, has independent real PostgreSQL proof.

## Files changed

- `.gitignore`
- `.env.production.example`
- `README.md`
- `apps/api/Dockerfile`
- `compose.yaml`
- `compose.production.yaml`
- `docs/operations.md`
- `ops/Caddyfile.production`
- `ops/backup.Dockerfile`
- `scripts/backup-format.mjs`
- `scripts/backup.mjs`
- `scripts/backup.test.mjs`
- `scripts/backup-postgres.test.mjs`
- `scripts/restore.mjs`
- `scripts/restore-smoke.mjs`
- `.superpowers/sdd/2026-09-05-phase-3-assets-and-operations/task-4-report.md`

## Fix round 1 — named-volume restore and complete empty-database guard

Review base: `8d84d210`. Fix base/branch HEAD before edits: root docs commit `69abc60f`; that separate report commit is excluded from this fix.

### Finding 1: replaceable asset directory inside the named volume

Root cause: production API and operations mounted `asset-data` directly at `/data/assets` and also set `RESTORE_ASSET_STORAGE_PATH=/data/assets`. Restore stages beside and atomically replaces its asset destination, so a non-root operations process could neither stage in the mount's parent nor remove/rename the mounted root (`EACCES`/`EBUSY`).

RED command:

```text
PATH=/Users/donts/.nvm/versions/node/v22.23.1/bin:$PATH node --test scripts/backup.test.mjs
```

Expected targeted failure:

```text
Subtest: production API and operations use a replaceable child inside the same asset volume
Expected "actual" to be strictly unequal to: '/data/assets'
tests 8, pass 7, fail 1
```

Fix: retain `/data/assets` as the named-volume mount, but consistently use its ordinary child `/data/assets/files` as `ASSET_STORAGE_PATH` and `RESTORE_ASSET_STORAGE_PATH`. Both API and operations images create the child and make the volume root/child writable by their `node` runtime user. Restore can now stage `/data/assets/.files.restore-*` and atomically replace `/data/assets/files` without removing the mount point.

GREEN result: the same focused command passed 8/8. Its Compose regression consumes `docker compose ... config --format json` and verifies API/operations share one volume target, all live/restore paths match, the live path is not the mount target, and its parent is exactly the mount target.

### Finding 2: user-defined objects without relations

Root cause: the original guard inspected only `pg_class` relation kinds. A destination containing only a schema, enum/type, or function therefore appeared empty even though `pg_restore` could collide with existing user objects.

RED disposable database: `dontskb_ops4_guard_enum_3c2d9f71` (new; never dropped/reset).

RED command:

```text
env PATH=/Users/donts/.nvm/versions/node/v22.23.1/bin:$PATH DYLD_LIBRARY_PATH=/private/tmp/dontskb-pg-tools.xrG1Fc/libpq@17/17.11/lib:/private/tmp/dontskb-pg-tools.xrG1Fc/krb5/1.22.2/lib:/opt/homebrew/opt/openssl@3/lib PG_BIN_DIR=/private/tmp/dontskb-pg-tools.xrG1Fc/libpq@17/17.11/bin BACKUP_TEST_DATABASE_URL=postgresql://dontskb@127.0.0.1:55439/dontskb_ops4_guard_enum_3c2d9f71 node --test scripts/backup-postgres.test.mjs
```

Expected targeted failure after creating only a public enum: `Missing expected rejection` (0/1 passed).

Fix: the empty guard still allows the normal empty catalog and default `public` schema, but now rejects custom user schemas plus relations, user-defined types/enums, and functions in non-system namespaces.

GREEN disposable database: `dontskb_ops4_guard_enum_7e4a19b3` (new; never dropped/reset). The same command with that URL passed 1/1: it first accepted the genuinely empty database, created only an enum, then rejected it as nonempty.

### Fresh restore proof for the corrected volume layout

Disposable resources (all new; never dropped/reset):

- source database: `dontskb_ops4_fix_src_4f8c2a91`
- destination database: `dontskb_ops4_fix_dst_4f8c2a91`
- mounted-parent analogue: `/private/tmp/dontskb-ops4-fix-4f8c2a91/source-volume` and `destination-volume`
- live asset children: `source-volume/files` and `destination-volume/files`
- backup: `/private/tmp/dontskb-ops4-fix-4f8c2a91/backup`

After migrating only the source, `scripts/restore-smoke.mjs` passed with migrations 8, files 2, documents 2, links 1, tags 1, search rows 2, assets 1, references 1, versions 2, exact asset SHA `4640cfd419742798893a897d68f035553f675c9d13335e49bf5b1fec98239edf`, and second-restore refusal `true`.

### Docker status

A fresh bounded `docker version --format '{{.Server.Version}}'` probe returned no output for five seconds and was interrupted (`exit 130`). No container/image/volume operation was attempted. Docker restore remains **NOT RUN**; the Compose regression is configuration evidence, not container runtime proof.
