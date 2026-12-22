#!/usr/bin/env bash
# Fails unless a sitemap lists at least one blog post. Tries for up to about
# two minutes, because a new deploy can take a moment to answer.
#
#   bash infra/check-sitemap.sh https://mykavo.app/sitemap.xml
#
# WAIT_SECONDS (default 15) and ATTEMPTS (default 8) can be set for testing.
set -uo pipefail

url="${1:?usage: check-sitemap.sh <sitemap url>}"
attempts="${ATTEMPTS:-8}"
wait_seconds="${WAIT_SECONDS:-15}"
posts=0
total=0

for ((attempt = 1; attempt <= attempts; attempt++)); do
  body=$(curl -fsS --max-time 30 "$url" || true)
  locs=$(grep -oE "<loc>[^<]+</loc>" <<<"$body" || true)
  total=$(grep -c "<loc>" <<<"$locs" || true)
  # /blog/<slug> only: not /blog itself, and not /blog/author/<slug>.
  posts=$(grep -E "<loc>https?://[^/<]+/blog/[^/<]+</loc>" <<<"$locs" | grep -cvE "/blog/author</loc>" || true)
  if [ "$posts" -gt 0 ]; then
    echo "Sitemap is complete: $total URLs, $posts of them blog posts."
    exit 0
  fi
  echo "Attempt $attempt of $attempts: $total URLs, no blog posts yet."
  if [ "$attempt" -lt "$attempts" ]; then sleep "$wait_seconds"; fi
done

echo "::error::$url lists no blog posts ($total URLs). Search engines would drop them. Check the database connection of the live site."
exit 1
