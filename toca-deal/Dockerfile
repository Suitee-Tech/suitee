# Build stage
FROM golang:1.25.2-alpine3.22@sha256:06cdd34bd531b810650e47762c01e025eb9b1c7eadd191553b91c9f2d549fae8 AS builder

WORKDIR /app

# Install git (required for go mod operations)
RUN apk add --no-cache git

# Copy dependencies first (better layer caching)
COPY pkg/go.mod pkg/go.sum ./pkg/
COPY toca-deal/go.mod ./toca-deal/
COPY toca-deal/go.sum* ./toca-deal/

# Download dependencies
WORKDIR /app/toca-deal
RUN --mount=type=cache,target=/go/pkg/mod \
    GOWORK=off GOFLAGS=-mod=readonly go mod download

# Copy source code
WORKDIR /app
COPY pkg/ ./pkg/
COPY toca-deal/ ./toca-deal/

# Build with optimizations
WORKDIR /app/toca-deal
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    GOWORK=off CGO_ENABLED=0 GOOS=linux go build -mod=readonly \
    -ldflags="-w -s" \
    -o /server ./cmd/toca-deal

# Runtime stage - minimal scratch image
FROM alpine:3.22@sha256:14358309a308569c32bdc37e2e0e9694be33a9d99e68afb0f5ff33cc1f695dce

WORKDIR /app

COPY --from=builder /server ./server
COPY --from=builder /app/toca-deal/migrations ./migrations

EXPOSE 8085

ENTRYPOINT ["/app/server"]
