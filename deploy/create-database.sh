#!/usr/bin/env bash
# Runs once, when the database is empty.
set -euo pipefail
psql --username=postgres --set=ON_ERROR_STOP=1 --set=password="$OWNER_PASSWORD" <<'SQL'
create role lms_owner login createrole password :'password';
create database lms owner lms_owner;
SQL
