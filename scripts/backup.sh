#!/usr/bin/env bash
#
# Nightly PostgreSQL backup. See DEPLOYMENT.md, "Backups".
#
# Cron (crontab -e):
#   0 2 * * * $HOME/invoice-builder-backend/current/scripts/backup.sh >> $HOME/backups/backup.log 2>&1
#
# - Reads the database URL from ~/invoice-builder-backend/.env (no password in the crontab).
# - Writes a compressed custom-format dump (restore with pg_restore).
# - Only keeps a dump that pg_restore can read and that contains tables.
# - Deletes old dumps only after today's dump was verified, so failed nights never
#   remove good backups. Any failure exits non-zero and is logged.

set -euo pipefail

APP_ROOT="${APP_ROOT:-$HOME/invoice-builder-backend}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"

main() {
  local url final tmp tables
  url="$(grep -m1 '^DATABASE_URL_MASTER=' "$APP_ROOT/.env" | cut -d= -f2- || true)"
  [[ -n "$url" ]] || fail "DATABASE_URL_MASTER not found in $APP_ROOT/.env"

  mkdir -p "$BACKUP_DIR"
  final="$BACKUP_DIR/invoice_db_$(date +%F_%H%M%S).dump"
  tmp="$final.partial"
  trap 'rm -f "$tmp"' EXIT

  log "Backing up to $final"
  pg_dump --format=custom --no-owner --dbname="$url" --file="$tmp" \
    || fail "pg_dump failed; old backups were kept"

  tables="$(pg_restore --list "$tmp" | grep -c ' TABLE ' || true)"
  (( tables > 0 )) || fail "Dump contains no tables; old backups were kept"

  mv "$tmp" "$final"
  trap - EXIT
  log "OK: $(du -h "$final" | cut -f1)"

  # Only reached after a verified backup.
  find "$BACKUP_DIR" -maxdepth 1 -name 'invoice_db_*.dump' -mtime +"$KEEP_DAYS" -print -delete
}

log() { echo "$(date '+%F %T') $*"; }
fail() { log "FAILED: $*" >&2; exit 1; }

main "$@"
