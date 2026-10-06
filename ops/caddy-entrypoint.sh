#!/bin/sh
set -eu
# APP_ORIGIN is validated by the API. Derive the same hostname without adding
# another independently configured application-domain variable.
APP_HOST=$(printf '%s' "${APP_ORIGIN:-http://localhost}" | sed -E 's#^https?://(\[[^]]+\]|[^/:]+).*$#\1#; s/^\[//; s/\]$//')
export APP_HOST
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
