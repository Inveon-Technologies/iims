#!/usr/bin/env bash
# Writes small copies of the screenshots into the log, for readers who cannot download files. Run where the screenshots are.
set +x
find "$HOME/.maestro/tests" -name '*.png' -exec cp {} . \; 2> /dev/null || true
for file in *.png; do
  if command -v sips > /dev/null; then sips -Z 900 -s format jpeg -s formatOptions 50 "$file" --out small.jpg > /dev/null
  else convert "$file" -resize x900 -quality 50 small.jpg; fi
  echo "screen $file $(base64 < small.jpg | tr -d '\n')"
done
