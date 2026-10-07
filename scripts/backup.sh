#!/usr/bin/env bash
# Backs up everything ClassDeck stores (database + lesson files) into one .tar.gz.
# Safe to run while the app is running. Usage: scripts/backup.sh [backup-dir] [keep-count]
set -euo pipefail
cd "$(dirname "$0")/.."

BACKUP_DIR="${1:-./backups}"
KEEP="${2:-14}"
DATA_DIR="./data"
STAMP="$(date +%Y%m%d-%H%M%S)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$BACKUP_DIR"

# 1. Consistent SQLite snapshot (copying the live .db file directly could catch it mid-write).
if [ -n "$(docker compose ps -q --status running classdeck 2>/dev/null)" ]; then
  docker compose exec -T classdeck node dist/cli/snapshot.js /data/.snapshot.db >/dev/null
  cp "$DATA_DIR/.snapshot.db" "$WORK/classdeck.db"
  docker compose exec -T classdeck rm -f /data/.snapshot.db
else
  (cd server && DATA_DIR="../$DATA_DIR" node dist/cli/snapshot.js "$WORK/classdeck.db" >/dev/null)
fi

# 2. Everything else in data/ (lesson files are write-once, so a plain copy is consistent).
tar -C "$DATA_DIR" --exclude='./classdeck.db*' --exclude='./.snapshot.db' -cf "$WORK/files.tar" .
tar -C "$WORK" -czf "$BACKUP_DIR/classdeck-$STAMP.tar.gz" classdeck.db files.tar
echo "Backup written: $BACKUP_DIR/classdeck-$STAMP.tar.gz"

# 3. Keep only the newest $KEEP backups.
ls -1t "$BACKUP_DIR"/classdeck-*.tar.gz 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm --
