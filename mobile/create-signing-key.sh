#!/usr/bin/env bash
# Makes the key that signs the Android app, once, and shows how to send it to GitHub. Needs only openssl.
# It never shows the key itself, so that nobody copies it into a chat by accident.
# Android updates an app only when the new version has the same key, so a second run keeps the key.
set -euo pipefail
cd "$(dirname "$0")"
file=signing-key.txt
umask 077
if [ ! -s "$file" ]; then
  key=$(openssl genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_bits:4096)
  certificate=$(openssl req -x509 -new -key <(echo "$key") -sha256 -days 18250 -subj "/CN=IIMS/O=Inveon")
  printf '%s\n%s\n' "$key" "$certificate" | openssl base64 -A > "$file"
fi
fingerprint=$(openssl base64 -d -A -in "$file" | openssl x509 -noout -fingerprint -sha256 | cut -d= -f2)
cat << END

The key is in $PWD/$file. Never open, paste or send that file: whoever has it can
make a false IIMS app. If it is lost, everyone must remove the app and install it again, so
keep a copy of the file somewhere safe outside this server.

1. Sign in to GitHub. It shows a short code to enter at https://github.com/login/device
   apt-get install -y gh && gh auth login --hostname github.com --git-protocol https --web

2. Send the key straight to GitHub, build the app, and sign out again
   gh secret set APP_SIGNING_KEY --repo Inveon-Technologies/iims < $PWD/$file
   gh workflow run apk.yml --repo Inveon-Technologies/iims
   gh auth logout --hostname github.com

3. To let links to the site open in the app, put this line in deploy/.env, then start the site again
   ANDROID_CERTIFICATES=$fingerprint
END
