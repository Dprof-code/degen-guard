#!/usr/bin/env bash
# Nightly Postgres dump for DegenGuard. Cron (as the deploy user):
#   17 3 * * * /home/deploy/degenguard/backup.sh >> /home/deploy/degenguard/backup.log 2>&1
# Writes a gzip dump to /home/deploy/degenguard/backups and keeps the last 7 days.
# Uses `docker exec`, so Postgres needs no published port.
set -euo pipefail

DIR="${BACKUP_DIR:-/home/deploy/degenguard/backups}"
KEEP_DAYS="${KEEP_DAYS:-7}"
mkdir -p "$DIR"
umask 077

file="$DIR/degenguard-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
docker exec degenguard-prod-postgres-1 pg_dump -U degenguard -d degenguard --no-owner | gzip > "$file"

# An empty or tiny file means the dump failed quietly.
if [ "$(stat -c %s "$file")" -lt 1024 ]; then
  echo "backup too small, removing: $file" >&2
  rm -f "$file"
  exit 1
fi

find "$DIR" -name 'degenguard-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "backup ok: $file"
