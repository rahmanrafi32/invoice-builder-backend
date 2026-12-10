#!/usr/bin/env bash
# Entry point for the read replica: clones the primary on first start,
# then runs as a hot standby streaming from the primary's replication slot.
set -euo pipefail

: "${PRIMARY_HOST:=postgres}"
: "${PRIMARY_PORT:=5432}"
: "${REPLICATION_USER:?REPLICATION_USER is required}"
: "${REPLICATION_PASSWORD:?REPLICATION_PASSWORD is required}"
: "${REPLICATION_SLOT:?REPLICATION_SLOT is required}"

until pg_isready -h "$PRIMARY_HOST" -p "$PRIMARY_PORT" -q; do
  echo "Waiting for primary at $PRIMARY_HOST:$PRIMARY_PORT..."
  sleep 2
done

if [ ! -s "$PGDATA/PG_VERSION" ]; then
  echo "Taking base backup from primary..."
  PGPASSWORD="$REPLICATION_PASSWORD" pg_basebackup \
    -h "$PRIMARY_HOST" \
    -p "$PRIMARY_PORT" \
    -U "$REPLICATION_USER" \
    -D "$PGDATA" \
    -S "$REPLICATION_SLOT" \
    -Fp -Xs -R -P
  echo "Base backup completed."
else
  echo "Replica already initialized."
fi

chmod 0700 "$PGDATA"

echo "Starting standby..."
exec postgres
