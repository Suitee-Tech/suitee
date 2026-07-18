# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

RUN apk add --no-cache git

COPY pkg/go.mod pkg/go.sum* ./pkg/
WORKDIR /app/toca-ai
COPY toca-ai/go.mod ./go.mod
COPY toca-ai/go.sum* ./go.sum

RUN --mount=type=cache,target=/go/pkg/mod go mod download

WORKDIR /app
COPY pkg/ ./pkg/
COPY toca-ai/ ./toca-ai/

RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    cd /app/toca-ai && \
    CGO_ENABLED=0 GOOS=linux go build \
    -ldflags="-w -s" \
    -o /server ./cmd/toca-ai

FROM alpine:latest

WORKDIR /app

COPY --from=builder /server ./server

EXPOSE 8092

HEALTHCHECK --interval=15s --timeout=5s --retries=3 --start-period=15s \
    CMD wget --quiet --tries=1 --spider "http://127.0.0.1:8092/ready" || exit 1

ENTRYPOINT ["/app/server"]
