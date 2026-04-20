# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Install git (required for go mod operations)
RUN apk add --no-cache git

# Copy dependencies first (better layer caching)
COPY pkg/go.mod pkg/go.sum ./pkg/
COPY toca-comm/go.mod ./toca-comm/
COPY toca-comm/go.sum* ./toca-comm/

# Download dependencies
WORKDIR /app/toca-comm
RUN --mount=type=cache,target=/go/pkg/mod go mod download

# Copy source code
WORKDIR /app
COPY pkg/ ../pkg/
COPY toca-comm/ .

# Build with optimizations
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go mod tidy && \
    CGO_ENABLED=0 GOOS=linux go build \
    -ldflags="-w -s" \
    -o /server ./cmd/server

# Runtime stage - minimal scratch image
FROM alpine:latest

WORKDIR /app

COPY --from=builder /server ./server
COPY --from=builder /app/migrations ./migrations

EXPOSE 8086

ENTRYPOINT ["/app/server"]
