# Hosting on Google Cloud

One small server (`e2-micro`) runs two containers: the app, and Caddy, which provides HTTPS.
The database and photos live in `/srv/jenin/data` on the server's disk.

## Web address

Use `souqjenin.dpdns.org` for `SITE_ADDRESS`. DigitalPlat delegates the domain to the
`souqjenin` public zone in Google Cloud DNS. Its root A record points to `34.139.53.39`.
Caddy also serves the IP address for existing links. Keep both HTTPS origins in
`TRUSTED_ORIGINS`, separated by a comma. If the server IP changes, update the DNS
record, both IP entries in the Caddyfile, the trusted origins and `GCP_HOST`.

## Optional Google sign-in

1. Confirm the domain in the registrar dashboard. For DigitalPlat, assign the nameservers
   provided by your DNS host. Create an A record for the root name pointing at the server IP.
   Check the address from a phone and follow the HTTPS steps above.
2. Create a [Google web client](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
   Add the exact HTTPS origin, without a path, to Authorized JavaScript origins.
3. Put the public client ID in `GOOGLE_CLIENT_ID` in `app.env`. No client secret is needed.
   Recreate the app with `docker compose up -d --no-deps --wait app` in `/srv/jenin`.
4. Use an invitation to verify a member by phone. Link Google in حسابي, sign out,
   and sign in with the same Google account. Check that phone sign-in still works.
   Admins and staff continue to use their existing sign-in methods.

Omit the setting and recreate the app to disable Google. Existing links remain stored.

## Free Trial limits

- The trial ends on March 25, 2027. Google then stops every resource, and deletes them after
  30 more days unless the billing account is upgraded.
- The backup bucket is in the same account, so it is deleted too. Before the trial ends, download a
  backup from `/admin` and keep it outside Google.
- Decide by March 20, 2027: upgrade, or download the data and shut down.

## First setup

1. Choose a domain name. Make a deploy key on your computer:
   `ssh-keygen -t ed25519 -N "" -f jenin-deploy`
2. Open [Cloud Shell](https://shell.cloud.google.com), upload `create-vm.sh`, `vm-setup.sh` and
   `jenin-deploy.pub`, then run `bash create-vm.sh <project-id> jenin-deploy.pub`.
3. Point the domain's `A` record at the printed address. With Cloudflare, set SSL/TLS to
   "Full (strict)".
4. After about three minutes, copy the settings to the server:
   `scp -i jenin-deploy app.env deploy@<address>:/srv/jenin/app.env`
   Start from `app.env.example`. Then make it private:
   `ssh -i jenin-deploy deploy@<address> chmod 600 /srv/jenin/app.env`
5. In the GitHub repository settings add:

   | Kind | Name | Value |
   | --- | --- | --- |
   | Secret | `GCP_SSH_KEY` | contents of `jenin-deploy` |
   | Secret | `GCP_KNOWN_HOSTS` | output of `ssh-keyscan <address>` |
   | Variable | `GCP_HOST` | the server address |
   | Variable | `SITE_ADDRESS` | the domain name, without `https://` |
   | Variable | `GCP_DEPLOY` | `true` |

6. Run the "Marketplace checks" workflow on `main`. It deploys after all checks pass.

## Main admin

`ADMIN_PHONE` in `app.env` is the main admin's number. Set the password once, and again if nobody can
sign in. Over SSH, type the password after `Password:`; it is not shown:

```bash
cd /srv/jenin
IFS= read -rsp 'Password: ' PASSWORD && printf '%s' "$PASSWORD" | docker compose exec -T app node --import tsx src/server/admin-password-cli.ts; unset PASSWORD
```

It needs at least 10 characters and must not contain the phone number. To use another number, change
`ADMIN_PHONE`, run `docker compose up -d --wait app`, and set the password again. The old number stays
an admin until you remove it in `/admin`.

Keep an old `ADMIN_BOOTSTRAP_TOKEN` line in `app.env` for now: versions from before password sign-in do
not start without it, so a rollback to one of them needs it. Newer versions ignore it.

## Move the data from Railway

1. Ask testers to stop using the site: anything added after the backup is lost.
2. Sign in to the Railway site as the administrator and download a backup from `/admin`.
3. Copy it over: `scp -i jenin-deploy <backup>.tar.gz deploy@<address>:/tmp/backup.tar.gz`
4. Over SSH: `bash /srv/jenin/restore.sh /tmp/backup.tar.gz`. If the archive is bad, the site keeps
   its current data. After a good restore, run `rm /tmp/backup.tar.gz`.
5. Check sign-in, listings and photos on the new address. Restart the server and check again.
6. Only then switch Railway off.

## Releases

`release.sh` copies the database to `data/before-release.db` before it starts a new version. If the new
version does not start, the old one comes back by itself. If the new version had already changed the
structure of the database, the copy comes back too, and the changed file is kept as
`data/failed-release.db`: check it for orders from that minute, then delete it.

To go back to the copy by hand after a release that did start, everything since the release is lost:
stop the app (`docker compose stop app`), replace `data/jenin.db` with `data/before-release.db`, delete
`data/jenin.db-wal` and `data/jenin.db-shm`, and deploy the older commit.

## Backups

A backup runs daily and is kept for 30 days. `/admin` shows the time of the last one, so an old time
there means backups are failing. Delete `/srv/jenin/data.before-*` folders once a restore is checked. To run one now and check the result:
`sudo systemctl start jenin-backup && sudo journalctl -u jenin-backup -n 20`
