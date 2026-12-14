#!/usr/bin/env bash
set -euo pipefail

# ClientSphere PostgreSQL Backup & Restore Utility
# Usage:
#   ./infra/backup-restore.sh backup
#   ./infra/backup-restore.sh restore backups/clientsphere_20261214.sql.gz

ACTION="${1:-backup}"
BACKUP_DIR="./backups"
mkdir -p "$BACKUP_DIR"

if [ "$ACTION" = "backup" ]; then
  STAMP=$(date +%Y%m%d_%H%M%S)
  OUT="$BACKUP_DIR/clientsphere_${STAMP}.sql.gz"
  docker exec clientsphere-postgres pg_dump -U "${POSTGRES_USER:-clientsphere}" "${POSTGRES_DB:-clientsphere}" | gzip > "$OUT"
  echo "Backup written to $OUT"
elif [ "$ACTION" = "restore" ]; then
  FILE="${2:?Provide backup .sql.gz path}"
  gunzip -c "$FILE" | docker exec -i clientsphere-postgres psql -U "${POSTGRES_USER:-clientsphere}" -d "${POSTGRES_DB:-clientsphere}"
  echo "Restored database from $FILE"
else
  echo "Unknown action: $ACTION"
  exit 1
fi
