#!/usr/bin/env bash
# Replaces the live data with a backup archive. The old data folder is kept.
#   bash restore.sh /path/to/backup.tar.gz
# The site keeps running until the backup has been unpacked and checked.
set -euo pipefail
archive=$(realpath "${1:?Give the backup .tar.gz file}")
cd "${APP_DIR:-/srv/jenin}"
exec 9<.
flock -w 600 9 # Wait for a running backup or release.

stamp=$(date -u +%Y%m%dT%H%M%SZ)
stage=$(mktemp -d "$PWD/restore.XXXXXX") # Readable only by its owner.
trap 'rm -rf "$stage"' EXIT

# Accept only plain files and folders that stay inside the target folder.
if tar -tzvf "$archive" | grep -qv '^[-d]' || tar -tzf "$archive" | grep -qE '^/|(^|/)\.\.(/|$)'; then
  echo "This archive contains links or unsafe paths." >&2
  exit 1
fi
mkdir "$stage/in"
tar -xzf "$archive" -C "$stage/in" --no-same-owner --no-same-permissions
# The app container runs as user 1000.
if [ "$(id -u)" = 0 ]; then chown -R 1000:1000 "$stage"; fi
docker compose run --rm --no-deps -v "$stage:/restore" app \
  node_modules/.bin/tsx src/server/backup-cli.ts restore /restore/in /restore/out

previous="data.before-$stamp"
put_back() {
  echo "The restore failed. Putting the previous data back." >&2
  docker compose stop app
  if [ -d "$previous" ]; then
    if [ -d data ]; then mv data "data.failed-$stamp"; fi
    mv "$previous" data
  fi
  docker compose up -d --wait
  exit 1
}

docker compose stop app
mv data "$previous" || put_back
mv "$stage/out" data || put_back
docker compose up -d --wait || put_back
echo "Restored. The old data is in $previous. Delete it after checking the site."
