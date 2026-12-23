#!/usr/bin/env bash
# Saves the whole database to one file. Usage: scripts/backup.sh [folder]
# Needs DATABASE_OWNER_URL. Copy the file to storage outside this server afterwards.
set -euo pipefail

folder="${1:-backups}"
: "${DATABASE_OWNER_URL:?Set DATABASE_OWNER_URL first}"
umask 077
mkdir -p "$folder"
file="$folder/iims-$(date -u +%Y%m%dT%H%M%SZ).dump"

# Written under a temporary name so that a failed run never looks like a good backup.
trap 'rm -f "$file.partial"' EXIT
pg_dump --format=custom --dbname="$DATABASE_OWNER_URL" --file="$file.partial"
mv "$file.partial" "$file"
echo "$file"
