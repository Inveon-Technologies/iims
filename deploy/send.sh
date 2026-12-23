#!/usr/bin/env bash
# GitHub runs this to put a version on the server. deploy/deploy.sh does the work there.
# Needs DEPLOY_KEY, which "deploy.sh key" prints, VERSION, and REGISTRY_PASSWORD when the images are private.
set -euo pipefail
: "${DEPLOY_KEY:?}" "${VERSION:?}"
umask 077
folder="$(mktemp -d)"
trap 'rm -rf "$folder"' EXIT

# Copying from a terminal can add empty lines or Windows line ends.
tr -d '\r' <<< "$DEPLOY_KEY" | sed '/^[[:space:]]*$/d' > "$folder/all"
read -r server port < "$folder/all"
sed -n 2p "$folder/all" > "$folder/known-hosts"
sed 1,2d "$folder/all" > "$folder/key"
if ! [[ "$port" =~ ^[0-9]+$ ]] || ! ssh-keygen -y -P '' -f "$folder/key" > /dev/null 2>&1; then
  echo "DEPLOY_KEY is not complete. Run deploy.sh on the server again and copy everything between the two lines." >&2
  exit 1
fi

printf '%s\n%s\n' "$VERSION" "${REGISTRY_PASSWORD:-}" |
  ssh -F none -T -i "$folder/key" -p "$port" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=20 \
    -o StrictHostKeyChecking=yes -o HostKeyAlias=iims -o UserKnownHostsFile="$folder/known-hosts" \
    -o ServerAliveInterval=30 "$server"
