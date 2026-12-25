#!/usr/bin/env bash
# Switches the server to a new version, and goes back to the old one, with its database, if it does not start.
# The deploy job copies the new files to /srv/jenin/next, then runs:
#   printf '%s\n%s\n' <image-tag> <site-address> | bash /srv/jenin/next/release.sh
set -euo pipefail
cd "${APP_DIR:-/srv/jenin}"
exec 9<.
flock -w 600 9 # Wait for a running backup or restore.

read -r tag
read -r site
if ! [[ $tag =~ ^[A-Za-z0-9._-]+$ && $site =~ ^[A-Za-z0-9.-]+$ ]]; then
  echo "Bad image tag or site address." >&2
  exit 1
fi

# Check the new web server settings before touching the running ones.
docker run --rm -e "SITE_ADDRESS=$site" -v "$PWD/next/Caddyfile:/etc/caddy/Caddyfile:ro" \
  caddy:2 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile

rm -rf previous && mkdir previous
for file in .env compose.yaml Caddyfile; do
  if [ -f "$file" ]; then cp -p "$file" previous/; fi
done

# The data folder belongs to the app's user, so the database is copied and put back inside a container.
in_app() {
  docker compose run --rm --no-deps -T app node -e "$1"
}

# A new version may change the database when it starts, and the old version may not understand the result.
if [ -f previous/.env ]; then
  in_app "
    const fs = require('fs'), Database = require('better-sqlite3');
    process.chdir(process.env.DATA_DIR);
    fs.rmSync('before-release.db', { force: true });
    if (fs.existsSync('jenin.db')) new Database('jenin.db').exec(\"VACUUM INTO 'before-release.db'\");
  " || { echo "Could not copy the database, so nothing was changed." >&2; exit 1; }
fi

start() {
  docker compose up -d --wait &&
    docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile
}

rollback() {
  echo "The new version did not start. Going back to the previous one." >&2
  if [ -f previous/.env ]; then
    # Written in place, so the running Caddy container sees the old Caddyfile again.
    cp previous/.env previous/compose.yaml .
    cat previous/Caddyfile >Caddyfile
    # Put the copy back only if the new version changed the structure of the database. The changed
    # file is kept as failed-release.db, because it may hold orders from the last minute.
    docker compose stop app && in_app "
      const fs = require('fs'), Database = require('better-sqlite3');
      process.chdir(process.env.DATA_DIR);
      const version = file => {
        const db = new Database(file);
        const found = db.prepare('SELECT max(version) FROM schema_migrations').pluck().get();
        db.close();
        return found;
      };
      if (fs.existsSync('before-release.db') && version('jenin.db') !== version('before-release.db')) {
        fs.copyFileSync('before-release.db', 'returning.db'); // Fails here if the disk is full, before anything moved.
        // SQLite may keep the newest changes in a -wal file, so it moves together with its database.
        for (const end of ['', '-wal', '-shm']) {
          fs.rmSync('failed-release.db' + end, { force: true });
          if (fs.existsSync('jenin.db' + end)) fs.renameSync('jenin.db' + end, 'failed-release.db' + end);
        }
        fs.renameSync('returning.db', 'jenin.db');
      }
    " || echo "Could not put the database copy back. The old version starts with the changed database." >&2
    start
  fi
  exit 1
}

# Scripts are renamed into place, so a script that is running keeps its old copy.
mv next/backup.sh next/restore.sh .
cp next/compose.yaml compose.yaml
cat next/Caddyfile >Caddyfile
printf 'TAG=%s\nSITE_ADDRESS=%s\n' "$tag" "$site" >.env
start || rollback

# Keep the running image and the two newest others. A failed cleanup is not a failed release.
docker images jenin-marketplace --format '{{.Tag}}' |
  grep -vxF -e '<none>' -e "$tag" | tail -n +3 |
  xargs -r -I{} docker rmi "jenin-marketplace:{}" || true
