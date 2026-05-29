# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Install git (required for go mod operations)
RUN apk add --no-cache git

# Copy dependencies first (better layer caching)
COPY pkg/go.mod pkg/go.sum ./pkg/
COPY toca-deal/go.mod ./toca-deal/
COPY toca-deal/go.sum* ./toca-deal/

# Download dependencies
WORKDIR /app/toca-deal
RUN --mount=type=cache,target=/go/pkg/mod go mod download

# Copy source code
WORKDIR /app
COPY pkg/ ./pkg/
COPY toca-deal/ ./toca-deal/

# Build with optimizations
WORKDIR /app/toca-deal
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go mod tidy && \
    CGO_ENABLED=0 GOOS=linux go build \
    -ldflags="-w -s" \
    -o /server ./cmd/toca-deal

# Runtime stage - minimal scratch image
FROM alpine:latest

WORKDIR /app

COPY --from=builder /server ./server
COPY --from=builder /app/toca-deal/migrations ./migrations

EXPOSE 8085

ENTRYPOINT ["/app/server"]
