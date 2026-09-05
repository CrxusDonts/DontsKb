#!/usr/bin/env bash
set -euo pipefail

curl --fail --silent http://localhost:8080/health/live >/dev/null
curl --fail --silent http://localhost:8080/health/ready >/dev/null
curl --fail --silent http://localhost:8080/ >/dev/null
