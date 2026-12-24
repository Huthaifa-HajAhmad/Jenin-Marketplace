#!/usr/bin/env bash
# Switches the server to a new version, and goes back to the old one if it does not start.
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
