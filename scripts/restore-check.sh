#!/usr/bin/env bash
# Proves that a backup can be restored: loads it into an empty database, then compares
# every table's row count with the live database and checks the access rules came back.
# Usage: scripts/restore-check.sh <backup file>
# Needs DATABASE_OWNER_URL (live) and RESTORE_URL (an EMPTY database on a server that
# already has the lms_app and lms_auth users). It never writes to the live database.
set -euo pipefail

file="${1:?Give the backup file}"
: "${DATABASE_OWNER_URL:?Set DATABASE_OWNER_URL first}"
: "${RESTORE_URL:?Set RESTORE_URL to an empty database}"

query() { psql --no-psqlrc --quiet --tuples-only --no-align --set=ON_ERROR_STOP=1 --dbname="$1" --command="$2"; }

tables_query="select format('%I.%I', schemaname, tablename) from pg_tables
  where schemaname in ('public', 'auth', 'migrations') order by 1"
policies_query="select count(*) from pg_policies"

if [[ -z "$(query "$DATABASE_OWNER_URL" "$tables_query")" ]]; then
  echo "The live database has no tables, so there is nothing to compare." >&2
  exit 1
fi
if [[ -n "$(query "$RESTORE_URL" "$tables_query")" ]]; then
  echo "RESTORE_URL is not empty. Stopping so that nothing is overwritten." >&2
  exit 1
fi

pg_restore --exit-on-error --no-owner --dbname="$RESTORE_URL" "$file"

count_rows() {
  local table
  while read -r table; do
    echo "$table $(query "$1" "select count(*) from $table")"
  done < <(query "$1" "$tables_query")
  echo "policies $(query "$1" "$policies_query")"
}

if ! diff <(count_rows "$DATABASE_OWNER_URL") <(count_rows "$RESTORE_URL"); then
  echo "The restored copy differs from the live database (< live, > restored)." >&2
  echo "Small differences are expected if people used the system after the backup." >&2
  exit 1
fi
echo "Restore check passed: every table and access rule matches."
