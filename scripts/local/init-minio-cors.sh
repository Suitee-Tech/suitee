#!/bin/sh
# init-minio-cors.sh — Configures S3 CORS on LocalStack at startup
# Run after the minio container is healthy.
# Called by the minio-init service in docker-compose.yml.
set -e

ENDPOINT="${S3_ENDPOINT_URL:-http://localhost:4566}"
REGION="${AWS_DEFAULT_REGION:-us-east-1}"
BUCKET="${S3_BUCKET:-toca-documents}"

echo "[minio-init] Waiting for LocalStack to be ready at $ENDPOINT..."
until curl -sf "$ENDPOINT/_localstack/health" > /dev/null; do
  sleep 2
done
echo "[minio-init] LocalStack ready."

# Create bucket if it doesn't exist
aws --endpoint-url="$ENDPOINT" s3 mb "s3://$BUCKET" 2>/dev/null || true
echo "[minio-init] Bucket $BUCKET ensured."

# Apply CORS configuration
aws --endpoint-url="$ENDPOINT" s3api put-bucket-cors \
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
  }'

echo "[minio-init] CORS applied to bucket $BUCKET."

# Verify
aws --endpoint-url="$ENDPOINT" s3api get-bucket-cors --bucket "$BUCKET" 2>/dev/null && \
  echo "[minio-init] CORS verified OK." || \
  echo "[minio-init] WARNING: CORS verification failed."
