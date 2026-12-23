#!/usr/bin/env bash
# Puts the whole site on an Ubuntu 24.04 server with Docker, and connects the server to GitHub.
# As root: bash <(curl -fsSL https://raw.githubusercontent.com/Inveon-Technologies/iims/main/deploy/deploy.sh)
# Run it again after a change in deploy/.env, or to see the key for GitHub again.
#
#   deploy.sh          installs the site, or starts it again with the settings in deploy/.env
#   deploy.sh email    asks for the email account again
#   deploy.sh key      shows the key for GitHub
#   deploy.sh new-key  makes another key, for when someone else has seen the old one
#   deploy.sh update   GitHub runs this for each new version. It reads the version and a registry password.
set -euo pipefail
repository="${IIMS_REPOSITORY:-https://github.com/Inveon-Technologies/iims.git}"
folder=/opt/iims
settings="$folder/deploy/.env"
key=/etc/iims/github-key
site=(docker compose -f "$folder/deploy/compose.yaml")
say() { printf '\n%s\n' "$*"; }
stop() { say "$*" >&2; exit 1; }

# Uses the setting when it is given already, and asks for it otherwise. Asks again after a wrong answer.
ask() { # name, question, default, pattern of a right answer, what to say about a wrong one
  local value="${!1:-}"
  while true; do
    if [ -n "$value" ]; then
      [[ "$value" =~ ${4:-.} ]] && break
      say "$value: $5"
    fi
    read -rp "$2${3:+ [$3]}: " value || stop "No answer was given for: $2"
    value="${value:-${3:-}}"
  done
  printf -v "$1" %s "$value"
}

setting() { sed -n "s/^$1=//p" "$settings"; }

port_used() { [ -n "$(ss -Hltn "sport = :$1")" ]; }

own_address() {
  curl -4fsS --max-time 10 https://checkip.amazonaws.com 2> /dev/null || hostname -I | awk '{ print $1 }'
}

ssh_ports() { sshd -T | awk '$1 == "port" { print $2 }'; }

# Building needs room. A small server gets extra memory from its disk.
check_room() {
  local disk memory
  disk="$(df -BG --output=avail / | tail -n 1 | tr -dc 0-9)"
  [ "$disk" -ge 12 ] || stop "Only $disk GB of disk is free, and the site needs 12 GB. Make the disk of the server larger (30 GB is good), restart the server, then run this again."
  memory="$(free -m | awk '/^(Mem|Swap):/ { sum += $2 } END { print sum }')"
  if [ "$memory" -lt 3500 ] && [ ! -e /swapfile ]; then
    say "This server has little memory, so 4 GB of the disk is used as extra memory…"
    fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile > /dev/null && swapon /swapfile
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
}

install_tools() {
  say "Installing what the server needs…"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q
  apt-get install -qy git curl openssl jq ufw sudo openssh-server
  docker compose version > /dev/null 2>&1 || apt-get install -qy docker.io docker-compose-v2 docker-buildx
}

ask_email() {
  local login_address=''
  ask SMTP_HOST "Email server" smtp-relay.brevo.com '^[A-Za-z0-9.-]+$' "write only the server, such as smtp.gmail.com."
  ask SMTP_PORT "Email port" 587 '^[0-9]+$' "the port is a number, such as 587."
  ask SMTP_USER "Email login"
  if [ "$SMTP_HOST" = smtp.gmail.com ] && [ -z "${SMTP_PASSWORD:-}" ]; then
    say "Google needs an App Password here, not the normal password: https://myaccount.google.com/apppasswords"
  fi
  while [ -z "${SMTP_PASSWORD:-}" ]; do
    read -rsp "Email password (it stays hidden while you type): " SMTP_PASSWORD || stop "No email password was given."
    echo
  done
  # Google shows an App Password with spaces that are not part of it.
  if [ "$SMTP_HOST" = smtp.gmail.com ]; then SMTP_PASSWORD="${SMTP_PASSWORD// /}"; fi
  [[ "$SMTP_USER" != *@* ]] || login_address="$SMTP_USER"
  ask MAIL_ADDRESS "Address that emails come from" "$login_address" '^[^[:space:]"<>$@]+@[^[:space:]"<>$@]+$' \
    "this is not an email address. Write one such as support@example.com."
  encode() { jq -rn --arg text "$1" '$text | @uri'; }
  SMTP_URL="smtp://$(encode "$SMTP_USER"):$(encode "$SMTP_PASSWORD")@$SMTP_HOST:$SMTP_PORT"
  MAIL_FROM="IIMS <$MAIL_ADDRESS>"
}

write_settings() {
  say "A few questions. Press Enter to take the answer in [brackets]."
  # Suggests the server's own name only when it works on the internet. On Amazon it is an internal one.
  local name
  name="$(hostname -f 2> /dev/null || true)"
  case "$name" in
    *.internal | *.local | *.localdomain | localhost) name='' ;;
    *.*) ;;
    *) name='' ;;
  esac
  ask DOMAIN "Web address of the site, such as iims.example.com" "$name" '^[A-Za-z0-9.-]+$' \
    "write only the address, such as iims.example.com."
  [[ "$DOMAIN" != *.internal ]] || stop "$DOMAIN works only inside the hosting company. Give the address that people will open."

  # Another website on this server keeps ports 80 and 443, and passes this address on to the app.
  COMPOSE_PROFILES=web
  if port_used 80 || port_used 443; then COMPOSE_PROFILES=; fi
  APP_PORT=3000
  while port_used "$APP_PORT"; do APP_PORT=$((APP_PORT + 1)); done

  if [ "$COMPOSE_PROFILES" = web ]; then
    # A new server often lists its own name under a local address, which is fine too.
    local here
    here="$(own_address; hostname -I | tr ' ' '\n' | grep .)"
    if ! grep -qxF -e 127.0.0.1 -e 127.0.1.1 -e "$here" <<< "$(getent ahostsv4 "$DOMAIN" | awk '{ print $1 }')"; then
      stop "$DOMAIN does not lead to this server yet. Point it at $(head -n 1 <<< "$here"), wait a few minutes, then run this again."
    fi
  fi

  ask_email
  SMTP_URL="$SMTP_URL" MAIL_FROM="$MAIL_FROM" COMPOSE_PROFILES="$COMPOSE_PROFILES" APP_PORT="$APP_PORT" \
    "$folder/deploy/setup.sh" "$DOMAIN" > /dev/null
}

# Leaves the firewall alone on a server that has other websites, because they may need other ports.
close_ports() {
  [ "$(setting COMPOSE_PROFILES)" = web ] || return 0
  local port
  for port in $(ssh_ports); do ufw allow "$port/tcp"; done
  ufw allow 80/tcp && ufw allow 443
  ufw --force enable
}

# GitHub signs in as a user of its own, whose key can start an update and nothing else.
connect_github() {
  local user=iims-deploy
  id "$user" > /dev/null 2>&1 || useradd --create-home --shell /bin/bash --password '*' "$user"
  echo "$user ALL=(root) NOPASSWD: $folder/deploy/deploy.sh update" > /etc/sudoers.d/iims-deploy
  chmod 440 /etc/sudoers.d/iims-deploy
  if [ ! -e "$key" ]; then
    mkdir -p "$(dirname "$key")" && chmod 700 "$(dirname "$key")"
    ssh-keygen -q -t ed25519 -N '' -C "$user" -f "$key"
  fi
  install -d -m 700 -o "$user" -g "$user" "/home/$user/.ssh"
  echo "restrict,command=\"sudo $folder/deploy/deploy.sh update\" $(cat "$key.pub")" > "/home/$user/.ssh/authorized_keys"
  chown "$user:$user" "/home/$user/.ssh/authorized_keys" && chmod 600 "/home/$user/.ssh/authorized_keys"
}

# deploy/send.sh reads this on GitHub: where to sign in, how to recognise this server, and the key.
print_key() {
  echo "iims-deploy@${SERVER_ADDRESS:-$(own_address)} $(ssh_ports | head -n 1)"
  echo "iims $(cut -d ' ' -f 1,2 /etc/ssh/ssh_host_ed25519_key.pub)"
  cat "$key"
}

# The key goes to GitHub only. It leaves the screen afterwards, so that it is not copied along with other lines.
show_key() {
  say "Open https://github.com/Inveon-Technologies/iims/settings/secrets/actions/new
   Name:   DEPLOY_KEY
   Secret: everything between the two lines below. Never paste it in a chat or an email.
-------------------- copy from here --------------------"
  print_key
  echo "--------------------- to here --------------------------"
  if [ -t 0 ] && [ -t 1 ]; then
    read -rp "Press Enter when it is saved on GitHub. The key then leaves the screen. " || true
    printf '\033[H\033[2J\033[3J'
    say "To see the key again:             $folder/deploy/deploy.sh key
If someone else has seen the key: $folder/deploy/deploy.sh new-key"
  fi
}

# For when someone else has seen the key. The old one stops working at once.
replace_key() {
  [ -e "$settings" ] || stop "The site is not installed yet."
  rm -f "$key" "$key.pub"
  connect_github
  say "The old key no longer works. Save this new one over it."
  show_key
}

start_site() {
  if [ "$(setting IIMS_VERSION)" = local ]; then
    git -C "$folder" pull -q --ff-only || say "Could not fetch the newest version, so the one on this server is used."
    say "Building and starting the site. This takes about five minutes…"
    "${site[@]}" up -d --build
    docker image prune -f > /dev/null
  else
    say "Starting the site. GitHub brings the new versions, so nothing is built here…"
    "${site[@]}" up -d --no-build
  fi
}

check_email() {
  say "Checking the email login…"
  "${site[@]}" run --rm -T migrate node -e 'require("nodemailer").createTransport(process.env.SMTP_URL).verify().then(() => console.log("Email works."), (error) => { console.error(error.message); process.exit(1); })' ||
    say "The email login does not work, so nobody can sign up yet. Enter it again with: $folder/deploy/deploy.sh email"
}

# Asks only for the email account again.
change_email() {
  [ -e "$settings" ] || stop "The site is not installed yet."
  ask_email
  local new
  new="$(sed -e '/^SMTP_URL=/d' -e '/^MAIL_FROM=/d' "$settings"; printf 'SMTP_URL=%s\nMAIL_FROM="%s"\n' "$SMTP_URL" "$MAIL_FROM")"
  (umask 077 && printf '%s\n' "$new" > "$settings")
  "${site[@]}" up -d --no-build
  check_email
}

install_site() {
  [ -e "$settings" ] || check_room
  install_tools
  [ -d "$folder/.git" ] || git clone -q "$repository" "$folder"
  [ -e "$settings" ] || write_settings
  close_ports
  start_site
  connect_github

  check_email

  local domain address
  domain="$(setting DOMAIN)"
  address="https://$domain"
  if [ "$(setting COMPOSE_PROFILES)" != web ]; then
    say "Another website uses ports 80 and 443 here, so it has to pass $domain on to IIMS.
With nginx, save this as /etc/nginx/conf.d/iims.conf, then run: nginx -t && systemctl reload nginx && certbot --nginx -d $domain

server {
  listen 80;
  server_name $domain;
  client_max_body_size 50m;
  location / {
    proxy_pass http://127.0.0.1:$(setting APP_PORT);
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header X-Forwarded-For \$remote_addr;
  }
}"
  fi

  say "The site is at $address. The first opening can take a minute, while it gets its certificate.
1. Copy $settings to a password manager.
2. Sign up on the site and confirm your email.
3. Make yourself Inveon staff:
   ${site[*]} run --rm migrate npm run inveon:staff -- add you@example.com
4. For the Android app, open https://github.com/Inveon-Technologies/iims/settings/variables/actions/new
   Name:   SITE_URL
   Value:  $address
5. Let GitHub update this site after every change, with the key below."
  show_key
}

set_version() { sed -i "s/^IIMS_VERSION=.*/IIMS_VERSION=$1/" "$settings"; }

# The database is saved before it changes. The site keeps running until the new images are here.
switch_to() { # commit, version
  git -C "$folder" checkout -q --detach "$1" && set_version "$2" &&
    "${site[@]}" pull -q app migrate &&
    "${site[@]}" run --rm -T --no-deps backup bash /backup.sh /backups &&
    "${site[@]}" up -d --no-build --wait --wait-timeout 300
}

update_site() {
  local version password='' old_version old_commit image
  read -r version
  read -r password || true
  [[ "$version" =~ ^[0-9a-f]{40}$ ]] || stop "This is not a version: $version"
  exec 9> /run/lock/iims-update
  flock 9

  # The password works only during this deploy, so it is not kept on the server.
  DOCKER_CONFIG="$(mktemp -d)"
  export DOCKER_CONFIG
  trap 'rm -rf "$DOCKER_CONFIG"' EXIT
  image="$(setting IIMS_IMAGE)"
  if [ -n "$password" ]; then
    docker login "${image%%/*}" --username github --password-stdin <<< "$password" > /dev/null 2>&1 ||
      stop "GitHub did not let this server fetch the images."
  fi

  old_version="$(setting IIMS_VERSION)"
  old_commit="$(git -C "$folder" rev-parse HEAD)"
  git -C "$folder" fetch -q origin "$version"
  if ! switch_to "$version" "$version"; then
    "${site[@]}" logs --tail 50 migrate app >&2 || true
    say "The new version did not start. Going back to the one before…" >&2
    git -C "$folder" checkout -q --detach "$old_commit" && set_version "$old_version"
    "${site[@]}" up -d --no-build --wait --wait-timeout 300 || stop "The version before did not start either. Look at the server."
    stop "The site runs the version before. Its database was saved in $folder/deploy/backups."
  fi

  # Keeps this version and the one before.
  docker image ls --format '{{.Repository}}:{{.Tag}}' |
    { grep -F -e "$image-app:" -e "$image-migrate:" || true; } |
    { grep -vF -e ":$version" -e ":$old_version" || true; } | xargs -r docker image rm > /dev/null || true
  say "The site runs version ${version:0:7}."
}

[ "$(id -u)" = 0 ] || stop "Run this as root: type sudo -i, press Enter, then run the same line again."
case "${1:-}" in
  '') install_site ;;
  email) change_email ;;
  key) if [ -t 1 ]; then show_key; else print_key; fi ;;
  new-key) replace_key ;;
  update) update_site ;;
  *) stop "Usage: deploy.sh [email | key | new-key | update]" ;;
esac
