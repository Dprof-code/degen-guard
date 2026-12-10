# DegenGuard — production deployment (Task 6.3)

Status: **drafted, not yet run.** Nothing here has been executed on the VPS. Every step marked
_(owner)_ needs credentials or access that only the owner has (CLAUDE.md §9).

Targets: API, worker, Postgres and Redis on the shared VPS; web on Vercel; Telegram by polling.

## 1. Sharing the VPS safely

The VPS already runs other products. From their deployment guides (not from the server itself):

| Product | How it runs | Host resources it holds |
| --- | --- | --- |
| LeadScout | Docker project `leadscout-prod` | Published Postgres port 5432, `/home/deploy/leadscout`, backup cron |
| JobScout | Docker project `jobscout-prod` | Published Postgres port 5433, `/home/deploy/jobscout` |
| TIPs | Host Nginx, PHP-FPM, Supervisor (queue and ffmpeg workers), possibly Cloudflare-only 80/443 | Ports 80 and 443, `/var/www/tips`, the `tips-api` Nginx site |

DegenGuard takes none of those. What it uses instead:

| Resource | DegenGuard | Why it cannot clash |
| --- | --- | --- |
| Compose project | `degenguard-prod` | Containers, networks and volumes are all prefixed with it |
| Postgres, Redis | No published ports, internal network | Nothing to collide with 5432/5433 or a host Redis |
| API port | `127.0.0.1:4010` | Loopback only, so Docker's ufw bypass cannot expose it |
| Public HTTP | One new Nginx site file | Existing site files are never edited; reload, not restart |
| Directory | `/home/deploy/degenguard` | Separate from the other two |
| Memory | api 384 MB, worker 512 MB, Postgres 512 MB, Redis 160 MB | About 1.6 GB at the cap. A runaway container stops itself |
| Deploy key | Its own SSH key, forced to one script | The other products' keys are not reused |
| Cleanup | None | The scripts never prune images, volumes or networks |

### Check before deploying _(owner, read-only)_

Run on the VPS and keep the output for review. None of it prints a secret.

```bash
free -m; df -h /; nproc
docker ps --format '{{.Names}}  {{.Ports}}'
sudo ss -ltnp
sudo ufw status
ls /etc/nginx/sites-enabled
```

Stop and re-plan if any of these is true:

- `free -m` shows under about 2 GB **available** while the other products are running. Drop the
  worker to 384 MB and Postgres to 384 MB in `compose.yml`, or use a separate small VPS.
- `df -h /` shows under 5 GB free (images, Postgres data, 7 days of backups).
- Port 4010 is already listening. Set `API_PORT` in `.env` to a free port and use it in the Nginx file.
- There is no Nginx or other proxy on 80/443. Then use the `standalone` Caddy profile.

## 2. What the stack needs from outside

| Input | Where it is used | Needed for |
| --- | --- | --- |
| `COINGECKO_API_KEY` (Analyst) | VPS `.env` | Live mode |
| `SOLANA_RPC_URL`, `JUPITER_API_KEY` | VPS `.env` | Mint checks and exit quotes |
| `RESEND_API_KEY`, `EMAIL_FROM` | VPS `.env` | **The API refuses to start in production without them.** Sign-in is by emailed code |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | VPS `.env`, and the username on Vercel | Telegram alerts and the Login Widget |
| `ANTHROPIC_API_KEY` | VPS `.env` (optional) | AI explanations. Without it the app shows the structured evidence only |
| `SESSION_SECRET`, `POSTGRES_PASSWORD` | VPS `.env` | Generate: `openssl rand -hex 32` |
| `ADMIN_EMAILS` | VPS `.env` | Who can start a production replay for the demo |
| API hostname `degenguard-api.prodevxsolutions.com` | DNS A record to the VPS | HTTPS for the Vercel rewrite |
| SSH access for `deploy` | GitHub secrets | CI deploys |

Never paste these into chat or commit them. They go in the VPS `.env` (mode 600) and GitHub or
Vercel secret stores.

## 3. One-time VPS setup _(owner)_

### 3.1 Directory and clone

```bash
sudo -u deploy -i
git clone <repo-url> /home/deploy/degenguard    # read-only deploy key if the repo is private
cd /home/deploy/degenguard
install -m 600 /dev/null .env
```

### 3.2 `.env` (live mode)

Start from `.env.example`. Production values that differ from local:

```
DATA_MODE=live
NODE_ENV=production          # set by the images; listed for clarity
APP_URL=https://<vercel-domain>
TELEGRAM_MODE=polling
GHCR_OWNER=<github-owner-in-lowercase>
API_PORT=4010
LOG_LEVEL=info
# plus the keys from section 2
```

`APP_URL` must be the exact web origin: the API checks the `Origin` header of state-changing
requests against it.

### 3.3 Registry login

Images are private by default. Create a classic token with `read:packages` and log in once:

```bash
echo "$GHCR_READ_TOKEN" | docker login ghcr.io -u <github-user> --password-stdin
```

### 3.4 CI key, forced to one script

```bash
ssh-keygen -t ed25519 -f degenguard-ci -C degenguard-ci -N ''
```

Append to `/home/deploy/.ssh/authorized_keys` (one line):

```
command="/home/deploy/degenguard/infrastructure/host/remote-deploy.sh",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding <contents of degenguard-ci.pub>
```

Put the private half in the GitHub secret `VPS_SSH_KEY`, then delete the local copy. Also add
`VPS_HOST`, `VPS_USER` (`deploy`) and `VPS_KNOWN_HOSTS` (`ssh-keyscan -t ed25519 <host>`).

### 3.5 Public HTTPS (through Cloudflare)

The hostname is proxied by Cloudflare. The VPS firewall already allows 80/443 from Cloudflare's
ranges (seen in `ufw status`), so no firewall change is needed.

A single-level name is deliberate: Cloudflare's free edge certificate covers `*.prodevxsolutions.com` but not a two-level name such as `api.degenguard.…`, which fails the TLS handshake.

1. Cloudflare DNS: an `A` record `degenguard-api` pointing to the VPS IP, proxy on (orange cloud).
2. Cloudflare SSL/TLS: create an Origin Certificate for `degenguard-api.prodevxsolutions.com`.
   Save it on the VPS as `/etc/ssl/degenguard/origin.pem` and `origin.key` (key mode 600, owned
   by root). Set SSL mode to Full (strict) for this host. Do not use Flexible.
3. Install the one new Nginx site and reload (never restart):

```bash
sudo mkdir -p /etc/ssl/degenguard      # place origin.pem and origin.key here first
sudo cp infrastructure/host/nginx-degenguard-api.conf /etc/nginx/sites-available/degenguard-api
sudo ln -s /etc/nginx/sites-available/degenguard-api /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

If `nginx -t` fails, delete the symlink: nothing else has changed. The `standalone` Caddy
profile is for a host with free 80/443 and is not used here.

Caveat: the site trusts Cloudflare's `CF-Connecting-IP` header for per-IP rate limits. Port 443
is also open to the internet (the I-Flier rule), so someone who finds the VPS address could send
that header themselves and dodge the limits. It does not expose data. A stricter fix is to
allow only Cloudflare ranges for this one `server` block; say if you want it.

### 3.6 Backups

```bash
crontab -e   # as deploy
17 3 * * * /home/deploy/degenguard/infrastructure/host/backup.sh >> /home/deploy/degenguard/backup.log 2>&1
```

Keeps 7 days in `/home/deploy/degenguard/backups`. Offsite copies are not part of this setup.

### 3.7 Firewall

Do not change ufw rules. Nothing new listens on a public interface: the API is on loopback and
Nginx already owns 80/443.

## 4. Deploy

GitHub → Actions → **deploy** → Run workflow (on `main`, after CI is green). It builds three
images tagged with the 12-character commit SHA, pushes them to GHCR, and sends that SHA to the VPS.
On the VPS, `remote-deploy.sh` checks out that SHA, pulls the images, runs migrations and the
settings seed (the one-shot `migrate` service), starts api and worker, waits for both health
checks, and returns to the previous SHA if they do not turn healthy. Database migrations are
not reversed by a rollback, so keep them backward compatible.

### Changing `.env` later

Containers read `.env` only when they are created. After editing it, recreate **both** api and
worker (the worker uses `APP_URL` for the links in its Telegram replies, the API for its Origin
check), and leave the other products alone:

```bash
cd /home/deploy/degenguard
docker compose --project-name degenguard-prod --env-file .env \
  -f infrastructure/docker/compose.yml up -d --force-recreate api worker
```

## 5. Vercel _(owner)_

- Import the repo; root directory `apps/web`; framework Next.js.
- Environment variables: `API_ORIGIN=https://degenguard-api.prodevxsolutions.com`,
  `NEXT_PUBLIC_APP_URL=https://<vercel-domain>`,
  `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME=<bot username>`. No secret goes here.
- BotFather: `/setdomain` for the bot with the Vercel domain (Login Widget).

## 6. Telegram

`TELEGRAM_MODE=polling` (D-233). The worker long-polls Telegram, so no public webhook route,
webhook secret or `setWebhook` call is needed. Make sure no webhook is set on the bot
(`https://api.telegram.org/bot<TOKEN>/deleteWebhook`, run by the owner so the token stays out of logs).

## 7. Production smoke test (acceptance)

| Check | How | Expected |
| --- | --- | --- |
| Health | `curl -s https://degenguard-api.prodevxsolutions.com/api/v1/health` | `ok:true`, `db:true`, `redis:true`, `workerHeartbeatAgeS` under 60 |
| Docs off | `curl -s -o /dev/null -w '%{http_code}' https://degenguard-api.prodevxsolutions.com/api/docs` | 404 |
| Guest analyze | Paste a real mint on the Vercel site | Scores with a source and an "as of" time |
| Sign in | Email code arrives through Resend | Overview loads |
| Telegram link | Settings → Connect Telegram | Linked status, confirmation message in Telegram |
| Replay alert | Admin → start `liquidity-drain-demo` | `[SIMULATION]` alert in the app and in Telegram, never in live feeds |
| Backup | `backup.sh` once by hand | A `.sql.gz` over 1 KB in `backups/` |
| No secrets in web | `curl -s https://<vercel-domain>/ | grep -c -i "sk-\|api_key\|token"` plus a look at the built JS | No provider key present |
| Neighbours | `docker ps` and the other products' health pages | Unchanged |

## 8. What has been checked in production (2026-12-10)

Checked: the GitHub Actions image build and SSH deploy, the GHCR pull, the Cloudflare and Nginx
route, health through Vercel, `/api/docs` hidden, a guest analysis on live data, no secrets in the
web bundle, email sign-in, the Telegram link, and a manual backup.

Not yet checked: a `[SIMULATION]` alert delivered in production (needs section 9), the nightly
cron firing on its own, and the other products' health after a long run.

## 9. Showing a simulation alert in production (D-234)

A live worker cannot play a replay, and the API refuses to start one in live mode. To show a
labelled `[SIMULATION]` alert on the real site, switch the whole stack to replay for a short
while, then switch back. While in replay mode:

- Live tokens are **not refreshed**. Scores and prices on the site go stale until you switch back.
- Nothing calls CoinGecko, Jupiter or the RPC. Telegram and email still work for real.
- Simulated rows are labelled and never appear in the live feeds.

Switch to replay:

```bash
cd /home/deploy/degenguard
cp .env .env.live.bak                 # keep the live settings
sed -i 's/^DATA_MODE=.*/DATA_MODE=replay/' .env
docker compose --project-name degenguard-prod --env-file .env \
  -f infrastructure/docker/compose.yml up -d --force-recreate api worker
```

Run `liquidity-drain-demo` from Admin → Replay with a token on your watchlist, check the app and
Telegram, then stop the run and switch back:

```bash
cd /home/deploy/degenguard
sed -i 's/^DATA_MODE=.*/DATA_MODE=live/' .env
docker compose --project-name degenguard-prod --env-file .env \
  -f infrastructure/docker/compose.yml up -d --force-recreate api worker
grep '^DATA_MODE=' .env               # must print DATA_MODE=live
```

Delete `.env.live.bak` afterwards: it holds the same secrets as `.env`.
