# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Install git (required for go mod operations)
RUN apk add --no-cache git

# Copy dependencies first (better layer caching)
COPY pkg/go.mod pkg/go.sum* ./pkg/
COPY gateway/go.mod ./gateway/
COPY gateway/go.sum* ./gateway/

# Download dependencies
WORKDIR /app/gateway
RUN go mod edit -require=github.com/oginoino/toca/pkg@v0.0.0-00010101000000-000000000000
RUN go mod edit -replace=github.com/oginoino/toca/pkg=../pkg
RUN --mount=type=cache,target=/go/pkg/mod go mod download

# Copy source code
WORKDIR /app
COPY pkg/ ./pkg/
COPY gateway/ ./gateway/

WORKDIR /app/gateway

# Build with optimizations (static binary, no cgo)
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go mod edit -require=github.com/oginoino/toca/pkg@v0.0.0-00010101000000-000000000000 && \
    go mod edit -replace=github.com/oginoino/toca/pkg=../pkg && \
    go mod tidy && \
    CGO_ENABLED=0 GOOS=linux go build \
    -ldflags="-w -s" \
    -o /server ./cmd/server

# Runtime stage - minimal scratch image for true minimal size
FROM alpine:latest

COPY --from=builder /server /server

EXPOSE 8080

ENTRYPOINT ["/server"]
