#!/bin/sh
# init-minio-cors.sh — Ensures the S3 bucket exists and CORS is configured at startup
# Run after the minio container is healthy.
# Called manually or aligned with the minio-init service in docker-compose.yml.
set -e

ENDPOINT="${S3_ENDPOINT_URL:-http://localhost:4566}"
REGION="${AWS_DEFAULT_REGION:-us-east-1}"
BUCKET="${S3_BUCKET:-toca-documents}"

echo "[minio-init] Waiting for S3/MinIO to be ready at $ENDPOINT..."
until curl -sf "$ENDPOINT/minio/health/live" > /dev/null || curl -sf "$ENDPOINT/_localstack/health" > /dev/null; do
  sleep 2
done
echo "[minio-init] Storage ready."

# Create bucket if it doesn't exist
aws --endpoint-url="$ENDPOINT" s3 mb "s3://$BUCKET" 2>/dev/null || true
echo "[minio-init] Bucket $BUCKET ensured."

# Apply CORS configuration when supported by the backend (MinIO handles CORS via MINIO_API_CORS_ALLOW_ORIGIN)
if aws --endpoint-url="$ENDPOINT" s3api put-bucket-cors \
  --bucket "$BUCKET" \
  --cors-configuration '{
    "CORSRules": [
      {
        "AllowedHeaders": ["*"],
        "AllowedMethods": ["GET", "PUT", "POST", "DELETE", "HEAD"],
        "AllowedOrigins": ["*"],
        "ExposeHeaders": ["ETag", "Content-Length", "Content-Type"],
        "MaxAgeSeconds": 3600
      }
    ]
  }' 2>/dev/null; then
  echo "[minio-init] CORS applied to bucket $BUCKET."
  aws --endpoint-url="$ENDPOINT" s3api get-bucket-cors --bucket "$BUCKET" 2>/dev/null && \
    echo "[minio-init] CORS verified OK." || true
else
  echo "[minio-init] CORS enforced via server configuration (MINIO_API_CORS_ALLOW_ORIGIN)."
fi
