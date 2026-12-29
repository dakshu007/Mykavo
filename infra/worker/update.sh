#!/usr/bin/env bash
# Auto-deploy: follow the worker-release branch and rebuild ONLY when the
# commit actually changed.
#
# worker-release, not main: CI moves worker-release to a commit only after
# every test passes (.github/workflows/deploy-web.yml, job release-worker), so
# a push that breaks the tests never reaches the worker, the same gate the
# website has.
#
# Run it from cron every few minutes to get the same behaviour the website
# already has - push to main, and the server updates itself. That removes the
# manual rsync-and-restart dance that previously made every worker fix a
# half-hour of copy-pasting.
#
#   */5 * * * * /home/ubuntu/mykavo/infra/worker/update.sh >> /home/ubuntu/mykavo-update.log 2>&1
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/mykavo}"
cd "$APP_DIR"

if ! git fetch origin worker-release --quiet 2>/dev/null; then
  # No tested release yet: keep running what is here rather than deploy
  # untested code.
  echo "[$(date -u +%FT%TZ)] no worker-release branch yet, staying on $(git rev-parse --short HEAD)"
  exit 0
fi
LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse FETCH_HEAD)

if [ "$LOCAL" = "$REMOTE" ]; then
  exit 0   # nothing new - stay quiet so the cron log stays readable
fi

echo "[$(date -u +%FT%TZ)] updating ${LOCAL:0:7} -> ${REMOTE:0:7}"
git reset --hard "$REMOTE" --quiet
docker compose -f infra/worker/compose.yml up -d --build
docker image prune -f --filter "dangling=true" >/dev/null   # reclaim disk
# Build cache grows with every deploy and is never cleaned on its own: by
# October 2026 it had reached 28 GB of a 44 GB disk. Every code change writes a
# fresh copy of the whole app layer, so a busy week (64 deploys before
# December 28, 2026) fills it again. This runs right after a build, so the
# layers just reused count as used now and stay: the next build is as fast.
docker builder prune -f --filter "until=24h" >/dev/null || true
echo "[$(date -u +%FT%TZ)] worker now on ${REMOTE:0:7}"
