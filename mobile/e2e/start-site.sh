#!/usr/bin/env bash
# Starts the built website with an empty test database on port 3100, and fills it. Run from the main folder.
set -euo pipefail
PORT=3100 nohup npx tsx tests/e2e/server.ts > /tmp/site.log 2>&1 &
curl --fail --silent --show-error --retry 60 --retry-all-errors --retry-delay 1 http://localhost:3100/api/health
npx tsx tests/e2e/prepare-app.ts
