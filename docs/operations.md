# Production operations

This guide covers the shared HTTP Compose topology for test and production and the matching native and containerized backup/restore commands. The backup is one coordinated PostgreSQL-and-files snapshot; it is not a workspace export format.

## 按操作选择入口

只读取与本次目标有关的小节；文档示例不构成生产执行或数据清理授权。既有主机的路径、wrapper 和连接模式先通过只读检查核实，不从历史验收推断当前状态。

| 操作 | 入口与完成条件 |
| --- | --- |
| 新环境初始化 | [Compose 初始化](#one-http-deployment-for-test-and-production)；确认空目标后迁移、启动与所有者初始化 |
| 既有主机日常发布 | [Actions 部署](#github-actions-production-deployment)；核对指定 SHA、Compose health 与公网 readiness |
| 数据库切换 | [External PostgreSQL](#external-postgresql)；使用旧连接联合备份，导入验证后切换配置 |
| S3 首次接入或协议变更 | [存储配置](#private-s3--r2-storage)与[真实 R2 验收](#real-r2-acceptance)；按实际改动验证协议边界 |
| 备份与灾难恢复 | [联合备份](#coordinated-production-backup)与[空目标恢复](#restore-into-an-empty-destination)；恢复验证后再切换路由 |
| 资源清理 | [过期上传](#explicit-expired-upload-cleanup)或[孤立附件](#已激活孤立附件清理)；核对目标及 dry-run，按当前授权执行 |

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

## External PostgreSQL

使用云 PG 时，复用 `compose.yaml`，最后叠加 `compose.external-db.yaml`（Docker Compose >= 2.24.4）。它只移除本地 `postgres` 服务、卷声明及服务依赖，并让迁移容器具有出站网络，不复制 API/Web 配置。API 仍须等迁移成功后启动。此覆盖文件不会删除已经存在的容器或卷。

私有生产环境文件中设置：

```dotenv
DATABASE_URL=postgresql://dontskb:replace-with-url-encoded-password@database-host:5432/dontskb
POSTGRES_MAJOR_VERSION=16
POSTGRES_PASSWORD=unused-for-external-db
```

`POSTGRES_PASSWORD` 只为兼容基础文件在合并前的必填插值，外部模式不会使用它。云库凭据只放在 `DATABASE_URL` 中；密码特殊字符需要 URL 编码，不打印 Compose 的完整解析结果。外部模式的主版本默认 16，自部署默认 17；目前备份镜像支持 16、17。`POSTGRES_MAJOR_VERSION` 同时约束预检和备份客户端，自部署时也选择服务器镜像。修改该变量不会转换已有数据卷，禁止把 PG 17 卷直接交给 PG 16 启动。独立的 `compose.dev.yaml` 使用 PG 16 和新的 `postgres16-data` 卷；已有 PG 17 开发数据需逻辑导入，旧卷不会自动删除。

账号需要对应用库的 `public` schema 有 USAGE/CREATE 权限、对应用表有所有权，并能访问和写入 `drizzle` 迁移账本。首次初始化需要创建 `drizzle` schema 的权限。`pg_trgm` 应安装在 `public`，或允许迁移账号自行安装。不要给运行测试的 CREATEDB 权限照搬到生产账号；真实数据库集成测试只在独立测试环境运行。

如启用 TLS，按实例保护的地址连接，使用 CA 校验，例如 URL 参数 `sslmode=verify-full&sslrootcert=/run/certs/postgres-ca.pem`。在主机覆盖文件中给 **api、migrate、operations 三个服务**挂载同一路径的 CA 文件，设置只读且确保容器内非 root 用户可读。驱动和备份脚本会读取 URL 中的 SSL 参数，不关闭证书校验来绕过连接失败。

通用的新环境准备命令（`.env.prod` 已填写，目标库已创建）：

```bash
docker compose --env-file .env.prod -f compose.yaml -f compose.external-db.yaml config --quiet
docker compose --env-file .env.prod -f compose.yaml -f compose.external-db.yaml build migrate api web caddy
docker compose --env-file .env.prod -f compose.yaml -f compose.external-db.yaml --profile operations build operations
docker compose --env-file .env.prod -f compose.yaml -f compose.external-db.yaml run --rm --no-deps migrate \
  corepack pnpm --filter @dontskb/api exec tsx scripts/preflight-database.ts
```

预检只读检查连接、主版本、基本迁移权限和扩展前提，连接和查询都有超时；输出不包含驱动原始错误、密码或连接 URL。它不能提前证明每一条未来迁移都能执行，正式迁移仍保留失败保护。

- **从空库开始**：预检通过后执行 `up -d --no-build --wait`，由一次性迁移服务建表，再交互初始化所有者。
- **导入已有 SQL/备份**：先向空目标库导入并验证，再执行预检、迁移与启动；不要在导入前建表或初始化所有者。保留导入的迁移账本，后续只应用尚未执行的增量迁移。已导入账号无需重新 bootstrap。
- **R2 保持原样**：导入原数据库时沿用原 `S3_*` 配置和对象前缀，否则已有附件引用无法读取；不会自动复制或删除 R2 对象。

### Existing host cutover

对下文 `/home/ubuntu/dontskb` 主机，先保留旧 `.env.prod`、Compose wrapper 和旧 PG 数据。切换窗口内停止所有 API 写入，使用**旧连接和旧备份镜像**完成最终备份/导出；已导出的 SQL 只代表导出时刻，之后的新编辑不会自动跟随切换。导入并检查新库后，才替换生产 `DATABASE_URL` 和主版本。

主机 wrapper 的最终合并顺序改为：

```sh
#!/bin/sh
set -eu
cd /home/ubuntu/dontskb/app
exec docker compose --env-file /home/ubuntu/dontskb/.env.prod \
  -f compose.yaml -f /home/ubuntu/dontskb/compose.host.yaml \
  -f compose.external-db.yaml "$@"
```

外部覆盖文件必须放最后，使旧 `compose.host.yaml` 中的 PG bind mount 不会重新引入本地 PG。为新库重新构建 `operations` 镜像，运行上述数据库预检，然后用 wrapper 执行 `run --rm --no-deps migrate` 和 `up -d --no-build --wait --wait-timeout 180`。检查 `/health/ready`、登录、保存、搜索、历史和附件，以及一次新库备份。旧 PG 容器可能作为 orphan 继续运行，不使用 `--remove-orphans`、`down -v` 或清理命令；待切换验证与清理授权后再处理。

这次更换数据库属于一次性切换，不能只改 `DATABASE_URL` 然后直接运行日常部署脚本：脚本的备份目标跟随该变量，可能备份新库而遗漏仍在写入的旧库。切换完成且新的 operations 镜像已就绪后，GitHub Actions 继续使用同一个 wrapper，无需把云库密码放进 Actions。

备份与恢复工具应与源/目标主版本配套。对 PG 16 新备份使用 PG 16 客户端；已有 PG 17 备份转入 PG 16 是单独的逻辑迁移，不能通过修改镜像版本视为已经完成。需要恢复时遵循本手册的空目标与独立 R2 恢复前缀要求。

## GitHub Actions production deployment

`.github/workflows/deploy-production.yml` verifies pushes to `main` and then deploys
the exact verified commit over SSH. Manual runs are also restricted to `main`.
GitHub concurrency and the server's `flock` serialize deployments; running
deployments are not cancelled by subsequent pushes. The workflow pins its actions
to commit SHAs and uses the repository's Corepack/pnpm version.

The root package.json `verify` script remains the complete local gate. CI uses
`scripts/ci-verify.mjs` to compare the current commit with the most recent successful
run of this workflow on `main` whose SHA is an ancestor of the current commit.
Failed/intervening commits remain in scope. Missing or inaccessible baselines and
global configuration, lockfile, CI or unclassified root changes fall back to the
complete gate; manual runs default to `full_verify=true`. Turbo selects affected
packages and consumers using its native Git/dependency graph. Documentation-only
and client-only changes do not start an unrelated production deployment.

CI keeps separately timed lint, formatting, affected Web deprecation checks,
tests, type checks, build, artifact, backup and tooling checks for diagnosis.
Web bundles after the type-check step without a second `tsc`; standalone Web
`build` retains its type check. API/SDK artifact checks run for selected packages,
and backup safeguards run for API/operations/Compose changes or full verification.
Client-specific tooling runs for the affected client, changes to tooling tests,
or the complete gate. CLI/extension release workflows independently test and check
their clients and SDK/API client dependencies. See [the testing matrix](testing-and-environments.md#部署-ci-的增量验证).

Actions caches the pnpm
store (not `node_modules`) by OS, architecture, Node/pnpm versions, and lockfile;
installation always runs with `--frozen-lockfile`, including on cache hits.
Turbo build results in `.turbo/cache` use the same compatibility boundaries plus
the commit SHA, with prior commits under the same lockfile as restore candidates.
Turbo then checks each task's source/dependency hash before reusing its outputs;
the shared `tsconfig.base.json`, `NODE_ENV`, and `VITE_*` build variables participate
in hashing. Changes to other build-time inputs must be reflected in `turbo.json`.
Tests and type checks disable both cache reads and writes in the shared Turbo task
configuration; prerequisite build tasks may still reuse the local build cache.
The test task uses bounded package concurrency and does not run dependency-package
tests merely because a consumer is selected. Artifact checks execute
the API/SDK built or restored by the build step without another redundant build;
the standalone `test:artifact` command still builds first for local use.
Cold or missing caches run normally. The first successful run populates caches;
compare subsequent step timings to measure the benefit. These Actions caches do
not replace the server's Docker cache or skip backups, migrations, or health checks.

API/migration, Web and operations image builds use the `NPM_REGISTRY` build argument for both
Corepack's pinned pnpm download and every pnpm dependency operation, including
production dependency packing with `pnpm deploy`. It defaults to
`https://mirrors.cloud.tencent.com/npm`, verified reachable from the production host;
override it with `--build-arg NPM_REGISTRY=https://registry.npmjs.org` when building
against the official registry. Corepack signature and lockfile integrity checks
remain enabled. `PNPM_CONFIG_REGISTRY` and `PNPM_CONFIG_NETWORK_CONCURRENCY`
apply these settings to installation and later build/packing commands; pnpm 11
does not read the corresponding `npm_config_*` environment variables.
Builds limit pnpm registry request concurrency to 8 and retain
pnpm's native numeric fetch timeout. Do not pass the timeout through
`--config.fetch-timeout`: pnpm 11.25.0 treats that value as a string and package
downloads stall with `ERR_INVALID_ARG_TYPE`. If dependency downloads still fail,
inspect the registry/network error before retrying; a build failure occurs before
stopping API writers or migrating.

The currently provisioned Ubuntu host keeps this application under
`/home/ubuntu/dontskb`:

| Path | Purpose |
| --- | --- |
| `app/` | Git checkout, with a read-only repository deploy key |
| `.env.prod` | Private production configuration, mode `600`; never copied into Actions |
| `compose.host.yaml` | Host-specific bind mounts layered onto the shared `app/compose.yaml` |
| `compose` | Executable wrapper selecting the environment and both Compose files |
| `data/postgres/` | PostgreSQL data mounted at `/var/lib/postgresql/data` |
| `data/assets/` | Local asset volume mounted at `/data/assets`; production attachment bytes use private R2 |
| `data/web/`, `data/caddy/` | Caddy `/data` and `/config` directories |
| `backups/` | Coordinated database/R2 archives, mounted at `/backups` for operations |
| `credentials/` | Server's repository read-only SSH key and verified GitHub host keys |
| `incoming/`, `logs/` | Deployment scripts and local operational output |
| `deployed-commit` | Last commit whose local health checks succeeded |

For a self-hosted PostgreSQL topology, the wrapper is shown below. External PostgreSQL hosts must additionally select `compose.external-db.yaml` last, as shown in [Existing host cutover](#existing-host-cutover). Inspect the actual wrapper before a daily deployment; do not replace it from this example:

```sh
#!/bin/sh
set -eu
cd /home/ubuntu/dontskb/app
exec docker compose --env-file /home/ubuntu/dontskb/.env.prod \
  -f compose.yaml -f /home/ubuntu/dontskb/compose.host.yaml "$@"
```

The host override also passes `NODE_ENV=production`, `APP_ORIGIN`,
`BETTER_AUTH_SECRET` and `JWT_SECRET` to the migration service so interactive
owner initialization uses the production authentication configuration. Keep
`BACKUP_DIRECTORY=/home/ubuntu/dontskb/backups`,
`HTTP_BIND_ADDRESS=127.0.0.1` and `HTTP_PORT=80` in this deployment's environment.
The existing native cloudflared service routes `kb.ddonts.com` to
`http://127.0.0.1:80`. The API's `APP_ORIGIN` remains `https://kb.ddonts.com`.

Repository configuration for the workflow:

| GitHub setting | Purpose |
| --- | --- |
| Variable `DEPLOY_HOST` | Production SSH hostname/IP |
| Variable `DEPLOY_USER` | Existing authorized deployment user (`root` on this host) |
| Variable `DEPLOY_PORT` | SSH port |
| Secret `DEPLOY_SSH_PRIVATE_KEY` | Dedicated Actions-to-server private key |
| Secret `DEPLOY_SSH_KNOWN_HOSTS` | Verified production host keys; host checking stays enabled |

The Actions key has the deployment user's server permissions. The server's
separate GitHub deploy key grants read-only access to this repository. No GitHub
personal access token or application/R2 credentials are needed in the workflow.
Keys and environment files must remain outside the Git checkout. Initialize the
owner interactively once; automation never creates owners or changes passwords.

`scripts/deploy-production.sh <40-character-commit-sha>` requires a clean server
checkout, an already running production API, and a forward-only commit reachable
from `origin/main`. A stopped or missing API requires manual inspection instead
of allowing automation to skip the backup. It builds the
application images and checks that the non-root migration tools can start, and
that the configured database is reachable with the expected major, basic migration
permissions and `pg_trgm` prerequisites while the current API is running.
For deployments that do not require a backup, it also builds the operations image
while the existing API is still serving. It then stops the API.
When database files changed, it creates a coordinated backup with the **existing**
operations image before building its replacement; ordinary code deployments skip the backup. It then runs migrations and waits for the updated Compose services
and local HTTP health checks; Actions also checks the public Tunnel endpoint.
After the local checks pass, it removes the stopped Compose `migrate` container
without removing volumes or images. Failed migration, startup, or local health
checks skip this cleanup. The separate `compose run --rm` migration command
still removes its temporary container; its output remains in the deployment log.
The next `compose up` recreates the migration service as needed.

部署脚本使用 `umask 077` 保护环境与凭据文件。Web 和入口 Caddy 镜像复制公开配置时显式设置 `--chmod=644`，使非 root 用户能读取配置，不依赖服务器 checkout 的文件权限；不要放宽部署脚本的 umask。远端 Web 服务测试以 600 权限的源配置构建实际运行阶段，验证非 root 启动与缓存策略。

成功记录 `deployed-commit` 后，脚本在同一部署锁内执行 `docker image prune --force`
清理悬空旧镜像，再执行 `docker builder prune --keep-storage 4GB --force`，
将可回收构建缓存压至约 4GB。保留带标签的镜像、所有容器和数据卷，
不触碰数据库、附件或备份。这是服务器默认 Docker builder 的清理策略，
同一 Docker daemon 上的其他构建也会受影响；手动构建应遵守部署锁。
失败部署跳过清理，便于排查；清理本身失败会输出 WARNING，已验证的发布仍记为成功，
需在下次部署前检查磁盘。4GB 是清理后的缓存目标，不是 Docker 总占用的硬上限，
构建期间仍需预留空间。


A build, migration-tool or database preflight failure leaves the existing API running. A backup/operations-build
failure before migration restarts the previous API container. Once migration
starts, failures require inspection: automation neither rolls back the database
nor restarts old application code against a potentially changed schema. Completed
backups and production data are retained; the backup command removes its own
incomplete output on failure. Keep all other writers and manual operations
stopped during deployment; `flock` only coordinates callers of this script.

开发期默认使用 `DEPLOY_BACKUP=auto`：比较 `deployed-commit` 与目标提交的 `apps/api/src/db` 和 `apps/api/drizzle.config.ts`；这些文件有变更才备份，比较失败则中止部署。普通部署不新增备份。批量修改数据不可能从 Git 自动识别，操作前显式执行 `DEPLOY_BACKUP=always scripts/deploy-production.sh <完整 SHA>`，确认备份成功后再执行数据操作；也可按下文联合备份流程手动备份。

有新备份且本次部署健康检查通过后，自动校验归档文件大小及 SHA-256，只保留最近 3 份校验通过的完整备份。备份或部署失败不触发淘汰。含 `.keep` 文件的目录受保护，不计入这 3 份；未知、损坏、不完整及含符号链接的目录跳过并报告，不自动删除。此策略仅作用于备份副本，不清理云库、R2 正式附件或文档历史。

手动清理须持有同一部署锁、避免与备份/恢复并发：

```bash
# 主机操作；默认仅预览，核对后末尾加 --execute
flock /home/ubuntu/dontskb/deploy.lock /home/ubuntu/dontskb/compose \
  --profile operations run --rm --no-deps operations \
  node scripts/prune-backups.mjs --root /backups
```

手动备份成功后也可运行上述清理命令。 A failed deployment may advance the checkout without advancing
`deployed-commit`; use the latter plus container image IDs when investigating.

```bash
# From an SSH session on the production host:
/home/ubuntu/dontskb/compose ps -a
/home/ubuntu/dontskb/compose logs --tail 100 api migrate

# Manual retry of a reviewed, verified main-branch commit:
bash /home/ubuntu/dontskb/app/scripts/deploy-production.sh <full-commit-sha>
```

## Authentication lifecycle

Web and future clients authenticate business requests with `Authorization: Bearer <access JWT>`; authentication cookies do not authorize API access. Access JWTs live for 15 minutes and are kept only in browser memory. The browser persists the rotating refresh credential, its fixed 30-day expiry, and a local session identity marker (not an access token), then obtains a new access JWT when the page or browser starts. Logout revokes the current database-backed session, so its still-unexpired access JWTs stop authorizing requests immediately. A network failure during logout can only prove local sign-out; the UI reports that the server-side session may still need revocation.

Explicit login replaces the local session marker; refresh rotation keeps it stable. Other tabs treat a replaced marker as an identity boundary: cancel old requests, clear private caches and return to sign-in. Ordinary credential rotation does not clear the current workspace. Legacy credentials without a marker migrate under the storage lock to a SHA-256-derived marker; tabs observing the same original credential recognize that migration, while an explicit new login always receives a fresh marker.

Keep `BETTER_AUTH_SECRET` and `JWT_SECRET` separate and at least 32 bytes. `BETTER_AUTH_SECRET` remains part of owner credential/bootstrap compatibility; `JWT_SECRET` signs access tokens. Changing `JWT_SECRET` invalidates existing access JWTs, but a still-valid refresh session can issue a token under the new key. Refresh sessions and token digests are database data and are included in normal database backups; plaintext refresh credentials and deployment secrets are not in the backup, logs, URLs, or manifest. Preserve deployment secrets separately from backups.

All auth responses are `Cache-Control: no-store`. Do not configure a proxy to cache authentication responses or log request Authorization headers. Public TLS remains the responsibility of the configured Cloudflare/ingress path described above.

For a separate test stack, copy `.env.test.example` to `.env.test` and use the same commands with `--env-file .env.test`. Set an unused port and matching `APP_ORIGIN`. Distinct `COMPOSE_PROJECT_NAME` values isolate containers, networks and data volumes. Never reuse the production project name for a disposable test. Normal startup preserves persistent volumes. The explicitly approved pre-release local reset is not authorization to delete future production data or unrelated projects.

For native hot-reload development, use `corepack pnpm dev:infra` then `corepack pnpm dev`. The standalone `compose.dev.yaml` manages PostgreSQL and MinIO together under `dontskb-dev`; do not merge it with the deployment `compose.yaml`. Root `.env` supplies `POSTGRES_*` (matching `DATABASE_URL`), `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, optional local MinIO ports, bucket and CORS origins. Replace the two application signing secrets and the independent MinIO password before first use. PostgreSQL stays on `127.0.0.1:54329`; local MinIO defaults to S3 port 59020 and console port 59021, both loopback-only. The command waits for infrastructure health and checks/creates the private local bucket without resetting its objects or policy. It never initializes a remote application S3 endpoint.

`dev:infra:status` lists services; `dev:infra:stop` stops them without deleting volumes. `dev:db` remains a PostgreSQL-only compatibility entry. Keep project name `dontskb-dev` stable to preserve `dontskb-dev_postgres-data` and `dontskb-dev_minio-data`. Do not run `down -v` as routine cleanup. Infrastructure startup does not migrate/bootstrap the application, switch storage drivers, or migrate existing attachments. Initialize the application once, then use native API/Web hot reload. For a fresh S3 development environment, configure the local endpoint, `us-east-1`, the local bucket, an isolated prefix, path-style addressing and local MinIO credentials as described in the README; keep existing local data on its original driver until a guarded migration is complete.

The migration container is a one-shot job; a successful exit is expected. Its pinned package manager is cached at build time in `/opt/corepack`, readable by the non-root runtime user. It must not download tooling during deployment. After building, `MIGRATION_TEST_IMAGE=<your-migrate-image> corepack pnpm test:docker` checks this with networking disabled.

## Initial schema baseline

The pre-release migration chain `0000`–`0009` has been consolidated into `0000_init.sql`, which initializes the complete current schema and `pg_trgm`. Old development databases must be recreated; they and their backups are not upgrade-compatible with the new baseline. Only restore backups made from this baseline or its subsequent migrations. Future changes add incremental migrations without rewriting the published baseline. Re-running migrations on a current database preserves data. The initial-schema integration test creates and drops its own randomly named database and requires a test role with CREATEDB permission.

## Backup format

Each new backup directory contains:

- `database.dump`: PostgreSQL custom-format dump
- `assets/`: the complete immutable local asset tree, or exactly the active database asset inventory for S3 (including assets referenced only by historical snapshots)
- `manifest.json`: format version 1, UTC creation timestamp, Drizzle migration ledger, and SHA-256/byte size for the dump and every asset file

Restore verifies the manifest version, safe relative paths, complete file list, byte sizes, and every checksum before changing the destination. It rejects missing or extra asset files, symbolic links, a nonempty PostgreSQL target, and a nonempty asset directory or S3 prefix. It uses single-transaction `pg_restore` without `--clean` and never drops or overwrites user data. A failed database restore may leave a partially populated destination; create another empty destination instead of retrying against it.

## Portable workspace export

The workspace account menu provides **导出 Markdown 与附件**, backed by authenticated `GET /api/v1/exports/workspace`. The response is a `Cache-Control: no-store` ZIP containing current documents, referenced immutable attachment bytes, a readable index and a metadata/warnings manifest. It uses a read-only consistent document/tag snapshot, then checks attachment size and SHA-256 through the existing asset service. It does not pause API writes or modify document revisions and history.

Current-page export first flushes that page and refuses unresolved drafts, conflicts, pending uploads or failed saves. Other tabs' unsubmitted drafts are outside the server snapshot. The first version limits total uncompressed archive content to 256 MiB; oversized exports and missing/corrupt resources fail visibly rather than returning incomplete archives. Snapshot preflight can also reject an oversized source before materializing document JSON. Internal document/asset links use relative archive paths; unsupported formatting and block-addressing loss are recorded in the manifest.

This archive contains private user content; store it accordingly. It excludes authentication/session data, historical versions and unreferenced attachments. It is for reading/migration and is not accepted by `scripts/restore.mjs`. Continue using the coordinated PostgreSQL plus assets backup below for complete service recovery.

## Coordinated production backup

Use a maintenance window. Stop every API writer for this deployment while leaving PostgreSQL available, then snapshot the database and assets, and restart API. Web/CLI/mobile/Agent clients must not bypass the public API, so stopping the deployment's API provides the exclusive-writer boundary. Do not run migrations, bootstrap, asset cleanup, or garbage collection during the window. Binary asset files are immutable. For S3, also stop out-of-band bucket writers and keep the maintenance window exclusive: in-flight signed uploads can still create pending objects until expiry, but cannot overwrite active objects and are excluded from backup. Do not complete uploads during the window. Pending intents remain in the database dump; their bytes are deliberately omitted, so recovery never treats an unvalidated object as an active attachment.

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

Both local and S3 backups compare every active database asset (including history-only assets) with the archived file size and SHA-256 before publishing the manifest. A wrong local directory, missing file, or corrupt active file fails the backup and removes its incomplete output. Local archives may retain unreferenced files; those do not replace validation of active assets.

## Restore into an empty destination

Never run migrations or owner bootstrap in the destination before restore. For S3, explicitly configure every `RESTORE_S3_*` target field and `RESTORE_ASSET_STORAGE_DRIVER=s3`; restore never inherits the source bucket credentials or prefix. Use an empty recovery prefix, not a parent of the source/partial-failure prefix. Before starting the recovered API, set its normal `S3_*` values to that verified recovery target. Start only a fresh PostgreSQL database and prepare an absent or empty asset directory. Restore checks both targets and refuses to continue if either contains data.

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

Local restore also compares restored active database metadata with the manifest and staged file bytes before publishing the asset directory. The database and filesystem are not one transaction: a failed validation can leave a restored database even though the staged assets were not published. Investigate the failed target and retry with a fresh empty database and asset destination; do not clear daily data to retry.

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


## Private S3 / R2 storage

The native development `.env.example` selects `ASSET_STORAGE_DRIVER=s3` with local MinIO so daily uploads exercise S3. Set its S3 credentials to the same actual values as `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`; Node env files do not expand variable references. Credential-free regression can explicitly use `local`, which also remains the API fallback when no driver is configured. Selecting `s3` requires `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`; an incomplete configuration fails startup. For R2 use its account S3 API HTTPS origin and region `auto`. No Worker, public bucket, `r2.dev` access or public custom domain is required. Keep the bucket private and restrict service credentials to the intended bucket. Backups need object reads; restores additionally need prefix listing and conditional object creation; intentional cleanup needs exact-key deletion. Never give these service credentials to the browser.

`S3_PREFIX` is optional and contains safe relative segments (letters, numbers, `_`, `-`, and interior dots); one trailing slash is normalized. Empty prefix addresses the whole bucket and requires the whole target bucket empty for restore. Use separate prefixes for independent environments. Database `storage_key` values have the canonical form `workspaces/<workspaceId>/assets/<YYYY>/<MM>/<DD>/<assetId>/original.<ext>`. The date is UTC at upload initiation (or receipt for multipart); completion, copying blocks and history restoration never change the key. Extensions derive from validated MIME types, while original filenames remain metadata. S3 prepends `S3_PREFIX`; local storage creates the same nested tree beneath `ASSET_STORAGE_PATH`. Bucket/endpoint/prefix are never embedded in content or asset metadata. `S3_FORCE_PATH_STYLE` is exactly `true` or `false` (default false). HTTP endpoints are accepted only on loopback with explicit `NODE_ENV=test|development`; Compose production mode always requires HTTPS. Operations joins the outbound edge network as well as the private database network so it can reach S3; PostgreSQL remains internal.

Changing the driver or prefix does not migrate or delete existing local data. For a nonempty environment, use an explicit maintenance-window backup and restore into a new empty database/storage target, verify recovery, then change routing/configuration. Do not merely switch the driver on an existing database. Current version 1 archives remain portable between local and S3 when their asset keys use the canonical hierarchy. This development change does not support the former flat UUID keys: old assets are not automatically moved or deleted, and cannot be read through the new storage adapters. Existing development data requires a separately authorized reset or migration; changing the key scheme alone does neither. S3 restore rejects noncanonical keys before mutation.

Configure bucket CORS for the exact browser-facing `APP_ORIGIN`. A representative rule is:

```json
[
  {
    "AllowedOrigins": ["https://kb.example.com"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["Content-Type", "Content-Disposition", "If-None-Match"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 300
  }
]
```

Use the actual local browser origin in a separate local-S3 test environment. CORS is browser permission, not object authorization. PUT grants sign both `Content-Type` and `If-None-Match: *`; a repeat PUT must fail without replacing original bytes. The browser uses `credentials: omit` and never sends application JWT/refresh credentials or cookies to S3. Completion performs an additional backend HEAD/conditional GET and validates the actual bytes, content signature, UTF-8/JSON and server-computed SHA-256 before activation; this validation read is expected backend traffic.

Upload grants expire after `ASSET_UPLOAD_URL_TTL_SECONDS=600`; GET grants after `ASSET_READ_URL_TTL_SECONDS=86400` (24 hours). Upload TTL accepts integers 60–3600; read TTL accepts integers 60–86400. Already-issued GET grants can remain usable until expiry after logout; logout prevents new grants, cancels application fetches, removes private image elements and clears Blob URLs. Cross-origin S3 images use native anonymous image requests directly against signed URLs and require CORS for the Web origin. Local images, same-origin grants and attachment downloads retain controlled fetch/Blob handling. Do not persist grants in documents/database, diagnostics, analytics, screenshots of developer tools, trace or HAR. Log method, status, safe application error code and duration only; never full URL/query, Authorization or raw SDK/request errors.

## S3 backup and guarded recovery

The existing `node scripts/backup.mjs --output <new-directory>` uses normal `ASSET_STORAGE_DRIVER` / `S3_*`. The existing restore command uses `RESTORE_DATABASE_URL` and **independent** `RESTORE_ASSET_STORAGE_DRIVER` / `RESTORE_S3_ENDPOINT`, `RESTORE_S3_REGION`, `RESTORE_S3_BUCKET`, `RESTORE_S3_ACCESS_KEY_ID`, `RESTORE_S3_SECRET_ACCESS_KEY`, `RESTORE_S3_PREFIX`, `RESTORE_S3_FORCE_PATH_STYLE`. No `ASSET_STORAGE_PATH` is needed in S3 mode. Native commands require `corepack pnpm install` and PostgreSQL 17 clients; the operations image contains the pinned runtime SDK, the database clients and the standalone cleanup bundle, runs as the `node` user and downloads no dependencies at runtime.

For Compose recovery use a private recovery environment file and a fresh project/database. Set the normal S3 fields to the recovery target before starting its API, and set matching `RESTORE_S3_*` explicitly for the restore job. Compose maps that recovery file's `DATABASE_URL` to the restore process `RESTORE_DATABASE_URL`. Start only PostgreSQL, run restore, then start migrate/API/Web/Caddy after validation. Keep API writers and any bucket administration stopped throughout recovery.

S3 backup reads every active asset row, including assets whose only reference is immutable history, and validates each object's size and SHA-256 against metadata before publishing `manifest.json`. Pending and unrelated bucket objects are excluded. The portable version 1 manifest stores relative `assets/workspaces/<workspaceId>/assets/<YYYY>/<MM>/<DD>/<assetId>/original.<ext>` paths, byte sizes, hashes and the migration ledger. New S3 backups also include optional per-asset `mimeType` metadata to preserve Content-Type on restore; old archives without this field remain valid and S3 writes use `application/octet-stream` while database MIME metadata is preserved. The manifest stores no bucket identity or credentials.

Restore validates the complete archive before any writes, rejects a nonempty database or prefix, uploads each object with `If-None-Match: *`, reads it back to verify size/hash, restores PostgreSQL, and checks its migration ledger and active metadata against the archive. Database and S3 do not share a transaction. Any failed S3/database operation exits unsuccessfully and may retain partial objects/database state; no automatic cleanup or overwrite occurs. Keep the failed target for investigation and use a fresh empty database and prefix for the next attempt. The empty-prefix check is followed by conditional writes to protect against a race; exclusive maintenance still applies to unrelated concurrent writes. Never retry by enabling overwrite or deleting an unreviewed prefix.

## Explicit expired-upload cleanup

Cleanup is manual, not a scheduled background job. Native entry:

```bash
# Load the appropriate private environment yourself; this command does not read root .env automatically.
corepack pnpm --filter @dontskb/api assets:cleanup --dry-run
corepack pnpm --filter @dontskb/api assets:cleanup --execute
```

Operations-image entry:

```bash
docker compose --env-file .env.production -f compose.yaml --profile operations run --rm operations \
  node scripts/cleanup-uploads.mjs --dry-run
docker compose --env-file .env.production -f compose.yaml --profile operations run --rm operations \
  node scripts/cleanup-uploads.mjs --execute
```

No arguments also means dry-run. Preview returns the eligible count for one batch (maximum 100), not the total backlog or object URLs. Both local and S3 storage are supported; local execution must use the same `ASSET_STORAGE_PATH` as the API. Multipart uploads are registered before writing bytes, just like direct uploads.

Execution claims one intent at a time in a short `FOR UPDATE SKIP LOCKED` transaction, commits terminal `cleaning`, and performs exact-key DELETE outside the transaction. It selects expired intents only after the 60-second signature grace and skips live completion claims. Completion and cleanup claims last 120 seconds; expiry allows recovery, while token checks reject stale activation/finalization. A cleaning intent can never become active again, including after its cleanup lease expires. The S3 request timeout is 30 seconds including GET body consumption; a client timeout does not prove the remote operation never happened.

The result reports `processed` and `failed`: these are this batch's confirmed successful attempts and failed/unconfirmed attempts, not retired intent rows. Successful DELETE keeps the terminal registration and schedules its next eligible check 24 hours later, so a late PUT remains discoverable. Failed DELETE retries after one minute; interrupted workers become eligible after claim expiry. Tombstones are not automatically retired. The command processes at most 100 attempts and exits nonzero on failures; one failure does not roll back previous successful deletions. Repeat deliberate invocations as needed; no scheduler is installed. Completed/active uploads are excluded, and unknown activation COMMIT results never trigger unconditional byte deletion. Do not run cleanup during backup/recovery maintenance.

## S3 restore smoke

Use `node tests/operations/s3-restore-smoke.mjs` only against dedicated disposable environments. Required variables:

- `SMOKE_SOURCE_DATABASE_URL`: migrated database containing no business data.
- `SMOKE_DESTINATION_DATABASE_URL`: completely empty database, no migrations/bootstrap.
- `SMOKE_BACKUP_PATH`: new archive directory whose parent is writable.
- `SMOKE_CLEANUP_SCRIPT`: absolute path to the built cleanup bundle (`/app/scripts/cleanup-uploads.mjs` in the operations image).
- Explicit source `ASSET_STORAGE_DRIVER=s3` and `S3_*`, plus destination `RESTORE_ASSET_STORAGE_DRIVER=s3` and `RESTORE_S3_*` as above. Both prefixes must be empty and disjoint; the destination's sibling `-partial` prefix must also be empty.

The fixture creates active/current and history-only assets, pending/expired/unrelated objects, and one intentionally retained partial target. It runs the actual cleanup bundle in dry-run and execute modes with a concurrent PostgreSQL row lock, verifies conditional writes and exact bytes, and restores the database plus objects. It retains data for inspection; rerun in fresh dedicated databases and prefixes. Do not clear daily data to rerun it.

For an operations-image run, mount this test file read-only under `/app/tests/operations/s3-restore-smoke.mjs`, mount an isolated writable `/backups` directory, and pass a private `--env-file`. Container database hostnames must be reachable from that container. For HTTP local S3 only, keep `NODE_ENV=test` and a loopback endpoint; an isolated test-container loopback TCP relay can forward to the host. Do not weaken production endpoint validation to accommodate test networking.

## Real R2 acceptance

Local MinIO/PostgreSQL and browser evidence does not establish R2 deployment acceptance. For first-time R2 integration, verify the following with a private R2 bucket. For later storage protocol or recovery changes, rerun the affected boundaries; unrelated deployments do not require repeating this full suite: exact-origin CORS preflight; real signed raw PUT/GET; signed Content-Type and If-None-Match with altered/missing header rejection; second PUT refusal and original byte preservation; expired grants; completion byte/hash/content validation; no application credentials in object requests; historical download/restore; cleanup grace and locks; and a complete backup into an independently empty recovery prefix/database. Keep diagnostic artifacts signature-safe. Record the tested revision and environment in a dated acceptance report; this guide does not establish current credentials or deployment status.

### 附件引用投影升级

增量迁移 `0015_snapshot_asset_references.sql` 为历史版本与变更回执建立附件引用表，并为当前/历史/回执记录增加投影完成标记。迁移回填可识别的 1–7 版正文，不改写权威内容；未知形状、未来版本或缺失附件保留未完成标记，阻止该工作区清理。不要手工将标记置为完成来绕过保护。升级仍走既有联合备份、迁移与健康验证流程。

### 已激活孤立附件清理

`cleanup-uploads` 仍负责过期 pending 上传。已激活附件使用独立命令，默认只预览：

```bash
corepack pnpm --filter @dontskb/api assets:cleanup:orphans --dry-run
corepack pnpm --filter @dontskb/api assets:cleanup:orphans --execute
# 生产构建内的独立入口（需加载对应环境配置）
node dist/cleanup-assets.mjs --dry-run
# backup 工具镜像内
node scripts/cleanup-assets.mjs --dry-run
```

运行前显式提供目标 `DATABASE_URL` 与附件存储配置；local 路径相对命令工作目录，必须与 API 实际目录一致。命令不会自动加载根 `.env`。仅清理创建超过 24 小时的 active 孤立附件，每次最多处理 100 个；deleting 失败记录会重试。当前正文（包含回收站）、所有历史快照与成功变更回执中的正文引用、Agent 会话引用，以及正常/回收站卡片的 content/preview 附件引用均受保护；未知格式版本、损坏内容或未完成引用投影阻止对应工作区的新删除。当前、历史与成功回执引用在写入时维护，清理以引用索引的 `NOT EXISTS` 查询筛选候选，不再在工作区锁内全量解析正文。

执行时在文档、Agent 和卡片创建共用的工作区事务锁内重新检查引用，所有新增引用路径先获取该锁、再锁成员/实体/资源行；提交 deleting 标记后才删除存储字节，新引用必须验证 active 状态，不能重新引用 deleting 资源；删除成功后，在同一短事务内将对应 completed 上传登记转为永久 cleaning、清空 claim 并安排 24 小时后再次检查，再退休 active 元数据；旧 multipart 没有上传登记时，从仍持有的完整资产元数据补建相同 terminal 登记。晚到 PUT 仍可由上传清理命令发现，登记不自动退休。事务提交结果未知时，已提交的登记或未提交前的 deleting 资产仍保留恢复入口。存储失败保留 deleting 状态，重试安全。命令只输出计数，不输出对象 key、签名或凭据；出现失败或阻止时退出码为 1。它不清理历史版本，也不自动定时执行。首次运行先检查 dry-run，本文档不代表生产执行授权。

备份期间除暂停 API 写入外，也必须暂停 pending 与孤立资源清理命令，等待已启动的清理结束后再联合备份数据库和附件；字节删除发生在数据库事务之外。

## 内置助手的配置与备份

升级包含 `0005_internal_agent` 的版本时，按现有迁移流程运行即可。启用助手前在 API 环境中添加独立的 `SETTINGS_ENCRYPTION_KEY`；Compose 已传递此变量，缺少它不会影响普通知识库使用。供应商密钥之后可从账号菜单的设置页面管理，详见[内置助手](internal-agent.md)。

数据库备份包含加密后的供应商凭据、历史上下文和执行回执。加密主密钥应与备份文件分开安全保管，并在恢复到新实例时保持一致；不要把它打印进部署日志。仅恢复数据库无法恢复丢失的加密主密钥。助手引用的附件与普通附件采用相同联合备份流程；删除会话不回滚已经应用的文章修改。

## 收集卡片升级与运行

本次收集卡片包含增量迁移 `0010`–`0013`：卡片/关系/预览任务、hostname 投影、整理预览与过期清理索引。升级现有库前必须使用上文既有完整备份流程，停止所有 API 写入、联合备份 PostgreSQL 与 local/S3 字节，确认成功后才迁移。`DEPLOY_BACKUP=auto` 会因数据库文件变化进入备份路径，不能强制 skip；只保留最近 **3 份成功的完整备份**，不完整归档不能替代保留份数。

备份通过全库 `pg_dump` 保存 schema 与数据，没有卡片表白名单，自动包括新增五张表及迁移账本；附件仍由同次备份的 assets 清单与字节覆盖。恢复继续只允许空库和空附件目标/新 S3 前缀，先恢复再迁移，不预先 bootstrap。卡片浏览器草稿和扩展本机队列不在服务器备份中。

预览 runner 随 API 启停，无 Redis 或独立爬虫服务。API 需要到公开 HTTP(S)/DNS 的出站能力；出站被阻止时卡片保存仍成功，预览最终 unavailable。租约 60 秒，网络总超时 15 秒，重启后由持久 job 恢复；错误只记录稳定码，勿额外打印完整 URL 或授权头。尚未提交整理预览 30 天过期，机会清理每次至多 50 行，已提交回执不清理。不要通过删卡片/回执来修复预览。

部署完成后分别核对登录、卡片创建/回执重试、列表/搜索、图片读取、回收恢复和整理页面；正文预览覆盖率不是健康检查条件。沿用 deployed-commit、Compose health 和公网 readiness 的交付证明。本计划的本地验收不表示已经部署或发布浏览器商店。


### 页面链接索引重建

`corepack pnpm --filter @dontskb/api db:migrate` 在 Drizzle 增量迁移成功后先运行 `captures:upgrade-hostnames` 并校验无待处理行，再自动运行 `links:rebuild`，让已有正文中的本站普通超链接进入反向链接索引。Compose 的 migrate 服务与 API 使用同一 `APP_ORIGIN`；独立运行须显式传入目标 `DATABASE_URL` 和 `APP_ORIGIN`（命令不自动加载根 `.env`）。生产部署继续遵循停止写入、备份、迁移与健康验证的既有流程。

需要修复派生索引时可单独运行 `corepack pnpm --filter @dontskb/api links:rebuild`。程序按 100 个页面的游标批次读取，在每页的工作区事务锁内重读正文并替换该页索引；重复执行安全，正常及回收站正文都保留关系，查询仅展示正常来源页面。不修改正文、修订号、更新时间、历史或草稿，只输出处理数量。失败会返回非零状态，修复原因后可重跑；本文档不代表手动执行生产重建的授权。

## 可选个人博客

BLOG_ORIGIN、BLOG_HOST 与 COMPOSE_PROFILES=blog 开启独立站点。公共页面和媒体必须绕过 CDN 缓存；新增快照与引用表进入既有数据库 / 附件联合备份。域名、Host 分流、健康检查和上线验证见[个人博客](personal-blog.md#可选生产部署)。


### Hostname 投影与旧 Agent continuation 升级

`captures:upgrade-hostnames` 全库每批 100 行独立提交，用原始 URL 的 WHATWG 解析结果补齐 hostname；无效来源写入空字符串，不改变来源、回执、revision 或更新时间。中断后重跑 `db:migrate` 即从剩余 null 行继续；只有完整性校验通过才报告成功。API 的含卡片搜索和 `/health/ready` 共享一次成功校验缓存，校验期间或数据库失败不会放行部分搜索，失败后允许重试。`/health/live` 与监听端口仍可在数据库不可达时启动。升级及恢复期间先停所有旧写入端，再执行完整迁移后启动新 API；不得让不会维护 hostname 的旧进程混跑。

增量迁移 `0023_agent_task_latest_run` 将历史 continuation 的 Task 关联到同 conversation/task 内 sequence 最大的 Run，仅修正 `run_id`，保留原始 requestMessageId、目标、结果、验收、状态及时间。迁移后 latest-run guard 继续阻止旧 Run 的迟到 settlement，不引入运行时历史补偿查询。
