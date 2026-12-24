#!/usr/bin/env bash
# Takes a checked copy of the database and photos and uploads it to Cloud Storage.
set -euo pipefail
cd "${APP_DIR:-/srv/jenin}"
exec 9<.
flock -w 600 9 # Wait for a running restore or release.

# Remove copies left behind by a backup that was killed.
rm -rf data/backup-*
name="backup-$(date -u +%Y%m%dT%H%M%SZ)"
work=$(mktemp -d)
archive="$work/jenin-$name.tar.gz"
trap 'rm -rf "data/$name" "$work"' EXIT

docker compose exec -T app node_modules/.bin/tsx src/server/backup-cli.ts backup "/data/$name"
tar -C "data/$name" -czf "$archive" jenin.db manifest.json uploads
rm -rf "data/$name"
gcloud storage cp "$archive" "gs://$(cat backup-bucket)/"

# The admin page shows this as the time of the last backup.
date -u +%Y-%m-%dT%H:%M:%S.000Z >data/.last-backup-at
if [ "$(id -u)" = 0 ]; then chown 1000:1000 data/.last-backup-at; fi
