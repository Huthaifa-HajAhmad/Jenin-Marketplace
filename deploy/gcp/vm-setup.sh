#!/usr/bin/env bash
# Startup script of the server. It runs on every boot, so each step can repeat safely.
set -euo pipefail

metadata() {
  curl -fsS -H 'Metadata-Flavor: Google' \
    "http://metadata.google.internal/computeMetadata/v1/instance/attributes/$1"
}

# Swap is disk space used as extra memory. The server has only 1 GB of memory.
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi
swapon -a

command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh

# The account GitHub uses to deploy. Membership of "docker" gives it full control of the server.
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deploy
usermod -aG docker deploy
install -d -o deploy -g deploy -m 700 /home/deploy/.ssh
# Read into a variable first: a failed request must not empty the file that is already there.
deploy_key=$(metadata deploy-key)
install -o deploy -g deploy -m 600 /dev/stdin /home/deploy/.ssh/authorized_keys <<<"$deploy_key"

# The app runs as user 1000 inside its container and owns the data folder.
install -d -o deploy -g deploy /srv/jenin
install -d -o 1000 -g 1000 -m 700 /srv/jenin/data
bucket=$(metadata backup-bucket)
echo "$bucket" >/srv/jenin/backup-bucket

cat >/etc/systemd/system/jenin-backup.service <<'UNIT'
[Unit]
Description=Jenin Marketplace backup to Cloud Storage
[Service]
Type=oneshot
ExecStart=/bin/bash /srv/jenin/backup.sh
UNIT
cat >/etc/systemd/system/jenin-backup.timer <<'UNIT'
[Unit]
Description=Daily Jenin Marketplace backup
[Timer]
OnCalendar=daily
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now jenin-backup.timer
