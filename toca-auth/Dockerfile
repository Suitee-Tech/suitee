# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Install git (required for go mod operations)
RUN apk add --no-cache git

# Copy dependencies first (better layer caching)
COPY pkg/go.mod pkg/go.sum* ./pkg/
COPY toca-auth/go.mod ./toca-auth/
COPY toca-auth/go.sum* ./toca-auth/

# Download dependencies
WORKDIR /app/toca-auth
RUN --mount=type=cache,target=/go/pkg/mod go mod download

# Copy source code
WORKDIR /app
COPY pkg/ ../pkg/
COPY toca-auth/ .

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

EXPOSE 8081

ENTRYPOINT ["/app/server"]
