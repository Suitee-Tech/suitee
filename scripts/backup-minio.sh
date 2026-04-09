#!/bin/bash
set -e

BACKUP_DIR="/backup/minio/$(date +%F)"
MINIO_ENDPOINT=${1:-"http://minio:9000"}
MINIO_ACCESS_KEY=${2:-"minioadmin"}
MINIO_SECRET_KEY=${3:-"minioadmin"}

echo "Starting MinIO backup to $BACKUP_DIR..."
mkdir -p "$BACKUP_DIR"

docker run --rm --name mc-backup \
  --network toca-network \
  -v "$BACKUP_DIR":/backup \
  minio/mc sh -c "
    mc alias set myminio $MINIO_ENDPOINT $MINIO_ACCESS_KEY $MINIO_SECRET_KEY && \
    mc mirror myminio/ /backup/
  "

echo "MinIO backup completed successfully to $BACKUP_DIR."

# Keep 7 daily backups
find /backup/minio/* -type d -mtime +7 -exec rm -rf {} +
