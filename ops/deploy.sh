#!/usr/bin/env bash
# Local Compose release. Only a failed web rollout is reverted. Never reset the database.
set -euo pipefail
cd "$(dirname "$0")/.."
export RELAY_IMAGE="relay-web:$(git rev-parse --short=12 HEAD)"
previous="$(docker compose ps -q web)"
rollback=""
if [[ -n "$previous" ]]; then
  rollback="relay-web:prior-${previous:0:12}"
  docker image tag "$(docker inspect --format '{{.Image}}' "$previous")" "$rollback"
fi
docker compose build web
docker compose up --wait --wait-timeout 90 db
if docker compose up --no-build --wait --wait-timeout 120 web && python ops/smoke.py; then
  echo "Verified $RELAY_IMAGE"
  exit 0
fi
echo "Web deployment failed." >&2
if [[ -n "$rollback" ]]; then
  echo "Restoring previous image $rollback" >&2
  RELAY_IMAGE="$rollback" docker compose up --no-build --wait --wait-timeout 90 web
fi
exit 1
