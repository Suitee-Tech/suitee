# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Copy service definition (go.sum may not exist in all services)
COPY gateway/go.mod ./gateway/
COPY gateway/go.sum* ./gateway/

# Download dependencies
WORKDIR /app/gateway
RUN --mount=type=cache,target=/go/pkg/mod go mod download

# Copy source code
COPY gateway/ .

# Build with optimizations (static binary, no cgo)
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go mod tidy && \
    CGO_ENABLED=0 GOOS=linux go build \
    -ldflags="-w -s" \
    -o /server ./cmd/server

# Runtime stage - minimal scratch image for true minimal size
FROM alpine:latest

COPY --from=builder /server /server

EXPOSE 8080

ENTRYPOINT ["/server"]
