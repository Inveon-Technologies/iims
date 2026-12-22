#!/usr/bin/env bash
# Installs the whole site on a new Ubuntu 24.04 server. Run it again later to update the site.
# As root: bash <(curl -fsSL https://raw.githubusercontent.com/Inveon-Technologies/lms/main/deploy/install.sh)
set -euo pipefail
repository="${LMS_REPOSITORY:-https://github.com/Inveon-Technologies/lms.git}"
folder=/opt/lms
say() { printf '\n%s\n' "$*"; }
stop() { say "$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || stop "Run this as root."

# Uses the setting when it is given already, and asks for it otherwise.
ask() { # name, question, default
  local value="${!1:-}"
  while [ -z "$value" ]; do
    read -rp "$2${3:+ [$3]}: " value || stop "No answer was given for: $2"
    value="${value:-${3:-}}"
  done
  printf -v "$1" %s "$value"
}

say "Installing what the server needs…"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -qy git curl openssl jq ufw
docker compose version > /dev/null 2>&1 || apt-get install -qy docker.io docker-compose-v2 docker-buildx

# Keeps the way in open that is in use now, whatever its port is.
ufw allow "$(awk '{ print $4 }' <<< "${SSH_CONNECTION:-- - - 22}")/tcp"
ufw allow 80/tcp && ufw allow 443
ufw --force enable

if [ -d "$folder/.git" ]; then
  git -C "$folder" pull --ff-only
else
  git clone -q "$repository" "$folder"
fi

settings="$folder/deploy/.env"
if [ ! -e "$settings" ]; then
  say "A few questions. Press Enter to take the answer in [brackets]."
  ask DOMAIN "Web address of the site" "$(hostname -f)"
  [[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || stop "Write only the address, such as lms.example.com."
  # A new server often lists its own name under a local address, which is fine too.
  here="$(hostname -I | tr ' ' '\n' | grep .)"
  if ! getent ahostsv4 "$DOMAIN" | awk '{ print $1 }' | grep -qxF -e 127.0.0.1 -e 127.0.1.1 -e "$here"; then
    stop "$DOMAIN does not lead to this server yet. Point it at $(head -n 1 <<< "$here"), wait a few minutes, then run this again."
  fi
  ask SMTP_HOST "Email server" smtp-relay.brevo.com
  ask SMTP_PORT "Email port" 587
  ask SMTP_USER "Email login"
  if [ -z "${SMTP_PASSWORD:-}" ]; then
    read -rsp "Email password (it stays hidden while you type): " SMTP_PASSWORD
    echo
  fi
  ask MAIL_ADDRESS "Address that emails come from"
  [[ "$MAIL_ADDRESS" =~ ^[^[:space:]\"\<\>\$]+@[^[:space:]\"\<\>\$]+$ ]] || stop "$MAIL_ADDRESS is not an email address."
  encode() { jq -rn --arg text "$1" '$text | @uri'; }
  SMTP_URL="smtp://$(encode "$SMTP_USER"):$(encode "$SMTP_PASSWORD")@$SMTP_HOST:$SMTP_PORT" \
    MAIL_FROM="Inveon LMS <$MAIL_ADDRESS>" "$folder/deploy/setup.sh" "$DOMAIN" > /dev/null
fi

say "Building and starting the site. This takes about five minutes…"
site=(docker compose -f "$folder/deploy/compose.yaml")
"${site[@]}" up -d --build
docker image prune -f > /dev/null

say "Checking the email login…"
"${site[@]}" run --rm -T migrate node -e 'require("nodemailer").createTransport(process.env.SMTP_URL).verify().then(() => console.log("Email works."), (error) => { console.error(error.message); process.exit(1); })' ||
  say "The email login does not work, so nobody can sign up yet. Correct SMTP_URL in $settings, then run this again."

address="https://$(sed -n 's/^DOMAIN=//p' "$settings")"
say "The site is at $address. The first opening can take a minute, while it gets its certificate.
1. Copy $settings to a password manager.
2. Sign up on the site and confirm your email.
3. Make yourself Inveon staff:
   ${site[*]} run --rm migrate npm run inveon:staff -- add you@example.com"
