#!/bin/bash
set -e

# Run this script to migrate existing local uploads to MinIO.
# It creates a temporary minio/mc container attached to the existing volume.

MINIO_ENDPOINT=${1:-"http://minio:9000"}
MINIO_ACCESS_KEY=${2:-"minioadmin"}
MINIO_SECRET_KEY=${3:-"minioadmin"}
NETWORK_NAME=${4:-$(docker network ls --filter label=com.docker.compose.network=toca-network --format '{{.Name}}' | head -n 1)}
VOLUME_NAME=${5:-$(docker volume ls --filter label=com.docker.compose.volume=uploads_data --format '{{.Name}}' | head -n 1)}

NETWORK_NAME=${NETWORK_NAME:-toca-network}
VOLUME_NAME=${VOLUME_NAME:-toca_uploads_data}

echo "Starting migration to MinIO at $MINIO_ENDPOINT..."

docker run -it --rm --name mc-migration \
  --network "$NETWORK_NAME" \
  -v "$VOLUME_NAME":/uploads:ro \
  minio/mc sh -c "
    mc alias set myminio $MINIO_ENDPOINT $MINIO_ACCESS_KEY $MINIO_SECRET_KEY && \
    mc mirror /uploads/avatars/ myminio/toca-avatars/ || true && \
    mc mirror /uploads/logos/ myminio/toca-logos/ || true && \
    mc mirror /uploads/documents/ myminio/toca-documents/ || true && \
    mc mirror /uploads/attachments/ myminio/toca-message-attachments/ || true
    echo 'Migration completed successfully.'
  "
