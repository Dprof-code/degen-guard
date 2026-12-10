#!/usr/bin/env bash
# Forced command for the DegenGuard CI key. $APP_DIR is a git clone of the repo with
# the real .env at its root (git-ignored). Pin the CI key to this script in authorized_keys:
#   command="/home/deploy/degenguard/infrastructure/host/remote-deploy.sh",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 AAAA... degenguard-ci
# CI sends only the image tag (a git SHA) as the SSH command. Nothing else is accepted.
#
# This script touches only the degenguard-prod compose project. It never runs
# `docker system prune`, `docker compose down`, or --remove-orphans, so the other
# products on this host are not affected.
set -euo pipefail

APP_DIR="${APP_DIR:-/home/deploy/degenguard}"
COMPOSE=(docker compose --project-name degenguard-prod --env-file "$APP_DIR/.env" -f "$APP_DIR/infrastructure/docker/compose.yml")

tag="${SSH_ORIGINAL_COMMAND:-${1:-}}"
if [[ ! "$tag" =~ ^[0-9a-f]{7,40}$ ]]; then
  echo "refusing: expected a git SHA as the image tag" >&2
  exit 2
fi

# Check out the compose file that belongs to this SHA, then run the new copy of this script
# (bash reads a script as it goes, so it must not be replaced while it is running).
if [ -z "${DG_REEXEC:-}" ]; then
  git -C "$APP_DIR" fetch --quiet origin
  git -C "$APP_DIR" checkout --quiet --detach "$tag"
  DG_REEXEC=1 SSH_ORIGINAL_COMMAND="$tag" exec bash "$APP_DIR/infrastructure/host/remote-deploy.sh"
fi

export IMAGE_TAG="$tag"
cd "$APP_DIR"
echo "deploying $IMAGE_TAG"

# Remember the running tag so a failed deploy can go back to it.
previous="$(cat "$APP_DIR/.deployed-tag" 2>/dev/null || true)"

"${COMPOSE[@]}" pull api worker migrate
"${COMPOSE[@]}" up -d postgres redis
# Compose runs the one-shot migrate service to completion before api and worker start.
"${COMPOSE[@]}" up -d api worker

health() { docker inspect -f '{{.State.Health.Status}}' "$1" 2>/dev/null || true; }

healthy() {
  for _ in $(seq 1 30); do
    if [ "$(health degenguard-prod-api-1)" = "healthy" ] && [ "$(health degenguard-prod-worker-1)" = "healthy" ]; then
      return 0
    fi
    sleep 5
  done
  return 1
}

if healthy; then
  echo "$IMAGE_TAG" > "$APP_DIR/.deployed-tag"
  echo "deployed $IMAGE_TAG"
  exit 0
fi

echo "api or worker did not become healthy" >&2
"${COMPOSE[@]}" logs --tail 40 api worker >&2 || true
if [ -n "$previous" ]; then
  # Code and compose file go back. Database migrations do not: keep them backward compatible.
  echo "rolling back to $previous" >&2
  git -C "$APP_DIR" checkout --quiet --detach "$previous"
  IMAGE_TAG="$previous" "${COMPOSE[@]}" up -d api worker
fi
exit 1
