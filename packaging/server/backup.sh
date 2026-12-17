#!/bin/sh
# Non-destructive logical PostgreSQL dump. Keep the matching .env separately.
set -eu
umask 077
cd "$(dirname "$0")"
if [ ! -f .env ] || [ -L .env ] || ! grep -qx 'CXY_STORAGE=local' .env; then
  echo 'Only for bundled PostgreSQL. Use provider snapshots for external storage.' >&2
  exit 1
fi
test ! -L backups || { echo 'Use a private directory for backups.' >&2; exit 1; }
mkdir -p backups
chmod 700 backups
case "$(grep '^COMPOSE_FILE=' .env)" in
  COMPOSE_FILE=compose.yaml:compose.data.yaml|COMPOSE_FILE=compose.yaml:compose.data.yaml:compose.single.yaml)
    export COMPOSE_FILE="$(sed -n 's/^COMPOSE_FILE=//p' .env)" ;;
  *) echo 'Unexpected compose configuration.' >&2; exit 1 ;;
esac
tmp=$(mktemp ./backups/.backup.XXXXXX)
trap 'rm -f "$tmp"' EXIT
docker compose --env-file .env exec -T postgres pg_dump -U cxy -d chaoxinyun --format=custom --no-owner --no-acl > "$tmp"
docker compose --env-file .env exec -T postgres pg_restore --list < "$tmp" >/dev/null
dest="./backups/chaoxinyun-$(date -u +%Y%m%dT%H%M%SZ)-${tmp##*.}.dump"
ln "$tmp" "$dest"
echo "Verified archive index: $dest"
echo 'Store an encrypted off-host copy of this file and a separate backup of .env.'
