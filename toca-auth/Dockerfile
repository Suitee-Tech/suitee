# Build stage
FROM golang:1.27.5-alpine3.24@sha256:73ccbb50bd7aee45389a12248d61e76f144a841429551fd6208201b535b09868 AS builder

WORKDIR /app

# Install git (required for go mod operations)
RUN apk add --no-cache git

# Copy dependencies first (better layer caching)
COPY pkg/go.mod pkg/go.sum* ./pkg/
COPY toca-auth/go.mod ./toca-auth/
COPY toca-auth/go.sum* ./toca-auth/

# Download dependencies
WORKDIR /app/toca-auth
RUN --mount=type=cache,target=/go/pkg/mod \
    GOWORK=off GOFLAGS=-mod=readonly go mod download

# Copy source code
WORKDIR /app
COPY pkg/ ./pkg/
COPY toca-auth/ ./toca-auth/

# Build with optimizations
WORKDIR /app/toca-auth
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    GOWORK=off CGO_ENABLED=0 GOOS=linux go build -mod=readonly \
    -ldflags="-w -s" \
    -o /server ./cmd/server

# Runtime stage
FROM alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf

WORKDIR /app

RUN apk --no-cache add ca-certificates tzdata && addgroup -S app && adduser -S -G app app && mkdir -p /uploads && chown -R app:app /uploads

COPY --from=builder /server ./server
COPY --from=builder /app/toca-auth/migrations ./migrations

EXPOSE 8081

USER app

ENTRYPOINT ["/app/server"]
