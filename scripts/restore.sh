#!/usr/bin/env bash
# Restores a backup made by backup.sh. Stops the app and replaces ./data (the old folder is kept aside).
# Usage: scripts/restore.sh backups/classdeck-YYYYmmdd-HHMMSS.tar.gz
set -euo pipefail
cd "$(dirname "$0")/.."
ARCHIVE="${1:?Usage: scripts/restore.sh <backup.tar.gz>}"
[ -f "$ARCHIVE" ] || { echo "Not found: $ARCHIVE"; exit 1; }

read -r -p "This stops ClassDeck and replaces ./data with $ARCHIVE. Continue? [y/N] " ok
[ "$ok" = "y" ] || [ "$ok" = "Y" ] || { echo "Cancelled."; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
tar -C "$WORK" -xzf "$ARCHIVE"
[ -f "$WORK/classdeck.db" ] && [ -f "$WORK/files.tar" ] || { echo "This does not look like a ClassDeck backup."; exit 1; }

docker compose stop classdeck 2>/dev/null || true
if [ -d data ]; then
  OLD="data.before-restore-$(date +%Y%m%d-%H%M%S)"
  mv data "$OLD"
  echo "Previous data moved to ./$OLD (delete it once you have checked the restore)."
fi
mkdir -p data
tar -C data -xf "$WORK/files.tar"
cp "$WORK/classdeck.db" data/classdeck.db
# The container runs as uid 1000 (user "node") and must own its data.
chown -R 1000:1000 data
docker compose up -d
echo "Restore complete."
