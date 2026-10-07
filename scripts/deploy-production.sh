#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

if [[ $# != 1 || ! $1 =~ ^[0-9a-f]{40}$ ]]; then
  echo 'Expected one 40-character commit SHA.' >&2
  exit 2
fi
revision=$1
export APP_RELEASE="$revision"
root=${DEPLOY_ROOT:-/home/ubuntu/dontskb}
app="$root/app"
compose="$root/compose"
[[ -d "$app" && -f "$root/.env.prod" && -x "$compose" ]] || {
  echo 'Provision the checkout, private environment and Compose wrapper first.' >&2
  exit 2
}

# A server-side lock also protects against a simultaneous manual deployment.
exec 9>"$root/deploy.lock"
flock -n 9 || { echo 'Another deployment is running.' >&2; exit 75; }
git -C "$app" diff --quiet
git -C "$app" diff --cached --quiet
[[ -z $(git -C "$app" ls-files --others --exclude-standard) ]] || {
  echo 'The server checkout contains untracked files; review them before deploying.' >&2
  exit 1
}
git -C "$app" fetch --no-tags origin main
git -C "$app" cat-file -e "$revision^{commit}"
git -C "$app" merge-base --is-ancestor "$revision" origin/main
git -C "$app" merge-base --is-ancestor HEAD "$revision"
previous_revision=$(git -C "$app" rev-parse HEAD)
if [[ -f "$root/deployed-commit" ]]; then
  previous_revision=$(cat "$root/deployed-commit")
  [[ $previous_revision =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid deployed revision record.' >&2; exit 1; }
fi
# Compare with the last successfully deployed release, not a failed checkout.
backup_required=false
case ${DEPLOY_BACKUP:-auto} in
  always) backup_required=true ;;
  auto)
    if git -C "$app" diff --quiet "$previous_revision" "$revision" -- apps/api/src/db apps/api/drizzle.config.ts; then
      :
    else
      result=$?
      [[ $result == 1 ]] || exit "$result"
      backup_required=true
    fi ;;
  *) echo 'DEPLOY_BACKUP must be auto or always.' >&2; exit 2 ;;
esac
previous_api=$("$compose" ps -q api)
[[ -n "$previous_api" ]] || {
  echo 'The existing production API is not running. Inspect the environment before deploying.' >&2
  exit 1
}
api_stopped=false
migration_started=false

finish() {
  result=$?
  trap - EXIT
  if (( result != 0 )); then
    if [[ $api_stopped == true && $migration_started == false ]]; then
      # The running container still has its original image and configuration.
      docker start "$previous_api" >/dev/null || true
    fi
    echo 'Deployment failed. Preserve the database and backup; inspect the failed stage before retrying.' >&2
  fi
  exit "$result"
}
trap finish EXIT

git -C "$app" merge --ff-only "$revision"
export COMPOSE_PARALLEL_LIMIT=1
# Older Compose versions do not apply COMPOSE_PROFILES from --env-file.
configured_profiles=$(awk -F= '$1 == "COMPOSE_PROFILES" { print substr($0, index($0, "=") + 1); exit }' "$root/.env.prod" | tr -d "\"'")
export COMPOSE_PROFILES="${COMPOSE_PROFILES:-$configured_profiles}"
configured_services=$("$compose" config --services)
blog_enabled=false
if grep -q '^blog$' <<< "$configured_services"; then
  blog_enabled=true
fi
build_services=(migrate api web caddy)
if [[ $blog_enabled == true ]]; then build_services+=(blog); fi
"$compose" build "${build_services[@]}"
# Fail before stopping writers if the newly built migration tools cannot start.
"$compose" run --rm --no-deps migrate \
  corepack pnpm --filter @dontskb/api exec drizzle-kit --version
"$compose" run --rm --no-deps migrate \
  corepack pnpm --filter @dontskb/api exec tsx scripts/preflight-database.ts

# Build operations while the API is serving when no backup needs the old image.
if [[ $backup_required == false ]]; then
  "$compose" --profile operations build operations
fi
# Keep the existing operations image until its backup is complete.
"$compose" stop api
api_stopped=true
if [[ $backup_required == true ]]; then
  backup="before-${previous_revision:0:12}-to-${revision:0:12}-$(date -u +%Y%m%dT%H%M%SZ)"
  "$compose" --profile operations run --rm --no-deps operations \
    node scripts/backup.mjs --output "/backups/$backup"
  "$compose" --profile operations build operations
else
  echo 'No database changes: deployment backup skipped.'
fi

# Migration may partially advance the schema. Never restart the previous API
# automatically or attempt a database rollback after crossing this boundary.
migration_started=true
"$compose" run --rm --no-deps migrate
"$compose" up -d --no-build --wait --wait-timeout 180
health_origin=${DEPLOY_HEALTH_ORIGIN:-http://127.0.0.1:80}
configured_origin=$(awk -F= '$1 == "APP_ORIGIN" { print substr($0, index($0, "=") + 1); exit }' "$root/.env.prod")
configured_origin=${configured_origin:-${APP_ORIGIN:-http://localhost}}
health_host=$(printf '%s' "$configured_origin" | tr -d "\"'" | sed -E 's#^https?://(\[[^]]+\]|[^/:]+).*$#\1#; s/^\[//; s/\]$//')
for path in /health/live /health/ready /; do
  curl --fail --silent --show-error --max-time 15 -H "Host: $health_host" "$health_origin$path" >/dev/null
done
if [[ $blog_enabled == true ]]; then
  configured_blog_origin=$(awk -F= '$1 == "BLOG_ORIGIN" { print substr($0, index($0, "=") + 1); exit }' "$root/.env.prod" | tr -d "\"'")
  [[ $configured_blog_origin =~ ^https://[a-zA-Z0-9][a-zA-Z0-9.-]*(:[0-9]+)?$ ]] || {
    echo 'Enabled blog requires a valid public HTTPS origin.' >&2
    exit 1
  }
  blog_health_host=$(printf '%s' "$configured_blog_origin" | sed -E 's#^https://([^/:]+).*$#\1#')
  check_blog_readiness() {
    curl --fail --silent --show-error --max-time 15 "$@" | python3 -c '
import json, sys
try:
    value = json.loads(sys.stdin.read(4097))
except (ValueError, UnicodeError):
    raise SystemExit("Invalid blog readiness response")
if not isinstance(value, dict) or value.get("status") != "ready" or value.get("rendererVersion") != 1 or value.get("release") != sys.argv[1]:
    raise SystemExit("Blog readiness version does not match deployment")
' "$revision"
  }
  check_blog_readiness -H "Host: $blog_health_host" "$health_origin/health"
  # Verify DNS, HTTPS, Tunnel routing and the exact deployed release.
  check_blog_readiness --retry 3 --retry-delay 3 "$configured_blog_origin/health"
fi
# Keep failed deployments available for inspection; remove only the stopped
# Compose migration container after all local health checks have passed.
"$compose" rm --force migrate
# Only prune after a new successful backup and a healthy deployment.
if [[ $backup_required == true ]]; then
  "$compose" --profile operations run --rm --no-deps operations \
    node scripts/prune-backups.mjs --root /backups --execute
fi
printf '%s\n' "$revision" > "$root/deployed-commit.tmp"
mv "$root/deployed-commit.tmp" "$root/deployed-commit"
printf 'Production deployment verified: %s\n' "$revision"

# Reclaim obsolete layers only after recording a healthy release, under the
# deployment lock. Never prune tagged images, containers or volumes.
if ! docker image prune --force; then
  echo 'WARNING: Docker image cleanup failed; inspect disk usage before the next deployment.' >&2
fi
if ! docker builder prune --keep-storage 4GB --force; then
  echo 'WARNING: Docker build cache cleanup failed; inspect disk usage before the next deployment.' >&2
fi
