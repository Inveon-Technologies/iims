#!/usr/bin/env bash
# Writes deploy/.env with new random passwords. Usage: deploy/setup.sh iims.example.com
set -euo pipefail
domain="${1:?Give the address of the site, such as iims.example.com}"
file="$(dirname "$0")/.env"
if [ -e "$file" ]; then
  echo "$file exists already. New passwords would lock you out of the database, so nothing was changed." >&2
  exit 1
fi
umask 077
secret() { openssl rand -hex 24; }
cat > "$file" <<ENV
DOMAIN=$domain

# "web" serves the site on ports 80 and 443. Empty when another web server passes the address on to APP_ADDRESS and APP_PORT.
COMPOSE_PROFILES=${COMPOSE_PROFILES-web}
APP_ADDRESS=${APP_ADDRESS:-127.0.0.1}
APP_PORT=${APP_PORT:-3000}

# GitHub sets the version with every deploy. "local" means the site is built on this server.
IIMS_IMAGE=${IIMS_IMAGE:-ghcr.io/inveon-technologies/iims}
IIMS_VERSION=local

# Made for this server. Keep a copy in a password manager.
# After losing AUTH_SECRET, institutes have to enter their WhatsApp, Facebook and Razorpay secrets again.
AUTH_SECRET=$(openssl rand -hex 32)
DB_ADMIN_PASSWORD=$(secret)
DB_OWNER_PASSWORD=$(secret)
DB_APP_PASSWORD=$(secret)
DB_AUTH_PASSWORD=$(secret)

# Fill these in. Write % and @ inside the user name or password as %25 and %40.
SMTP_URL=${SMTP_URL:-}
MAIL_FROM="${MAIL_FROM:-IIMS <no-reply@$domain>}"

# Optional. See .env.example for what each one does.
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
ANTHROPIC_API_KEY=
AI_CHECKS_PER_MONTH=500
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
ERROR_WEBHOOK_URL=
ENV
echo "Wrote $file. Fill in SMTP_URL and MAIL_FROM, then run: docker compose -f deploy/compose.yaml up -d --build"
