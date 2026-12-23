#!/usr/bin/env bash
# Makes the key that signs the Android app, once, and shows what to copy into GitHub. Needs only openssl.
# Android updates an app only when the new version has the same key, so a second run shows the same key again.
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

1. In GitHub, open Settings, "Secrets and variables", Actions, "New repository secret".
   Name: APP_SIGNING_KEY
   Secret: everything on the next line

$(cat "$file")

2. Keep a copy of mobile/$file in a password manager. If the key is lost, everyone must remove
   the app and install it again. Never send it to anyone.
3. To let links to the site open in the app, put this line in deploy/.env on the server:
   ANDROID_CERTIFICATES=$fingerprint
END
