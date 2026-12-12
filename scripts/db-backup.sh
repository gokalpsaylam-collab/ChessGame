#!/usr/bin/env bash
# Backs up the online server's database (PostgreSQL custom format) and checks the file can be read back.
#
#   DATABASE_URL=postgres://user:pass@host:5432/chess scripts/db-backup.sh [file.dump]
#
# What only lives while processes run is left out (open sockets, spectators, the pairing queue,
# rate-limit buckets): after a restore every player simply reconnects. The process list is kept: its
# last heartbeat tells the first server started on the restored database how long the clocks pause.
# Keep the dump as secret as the database: it holds session token hashes and match records.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is not set}"
out="${1:-chess-$(date -u +%Y%m%dT%H%M%SZ).dump}"
pg_dump --format=custom --no-owner --no-privileges \
  --exclude-table-data=player_sockets --exclude-table-data=spectators \
  --exclude-table-data=match_queue --exclude-table-data=rate_buckets \
  --file="$out" "$DATABASE_URL"
# a dump that cannot be listed is no backup
pg_restore --list "$out" > /dev/null
echo "$out"
