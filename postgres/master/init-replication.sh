#!/usr/bin/env bash
# Runs once, on the primary's first start (empty data volume).
# Creates the streaming-replication role and a physical slot for the replica.
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v repl_user="$REPLICATION_USER" \
  -v repl_pass="$REPLICATION_PASSWORD" \
  -v repl_slot="$REPLICATION_SLOT" <<'EOSQL'
CREATE ROLE :"repl_user" WITH REPLICATION LOGIN PASSWORD :'repl_pass';
SELECT pg_create_physical_replication_slot(:'repl_slot');
EOSQL
