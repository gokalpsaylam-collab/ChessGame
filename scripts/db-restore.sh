#!/usr/bin/env bash
# Restores a backup made by db-backup.sh into an EMPTY database, in one transaction.
#
#   DATABASE_URL=postgres://user:pass@host:5432/chess_new scripts/db-restore.sh file.dump
#
# Refuses a database that already has the game's tables (set FORCE=1 only if you really mean to
# load over them: pg_restore will then fail on the existing objects). Stop every server process
# first; start them again once this prints "restored". Live games go on from the backup's last saved
# move, with the clocks paused from the moment of the backup (see docs/online.md → Backup and restore).
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is not set}"
dump="${1:?usage: db-restore.sh file.dump}"
[ -r "$dump" ] || { echo "cannot read $dump" >&2; exit 1; }
existing=$(psql "$DATABASE_URL" -Atc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('matches', 'players', 'schema_migrations')")
if [ "$existing" != "0" ] && [ "${FORCE:-}" != "1" ]; then
  echo "the target database is not empty (it has the game's tables); restore into a new database" >&2
  exit 1
fi
pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$DATABASE_URL" "$dump"
# the processes in the backup are not running: mark them stopped, so the first server started here
# pauses the clocks from their last heartbeat (the backup's moment) instead of waiting for them
psql "$DATABASE_URL" -qAtc "UPDATE server_nodes SET heartbeat_at = '-infinity'" > /dev/null
echo "restored"
