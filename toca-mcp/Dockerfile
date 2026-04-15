# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Install git (required for go mod operations)
RUN apk add --no-cache git

# Copy dependencies first (better layer caching)
COPY pkg/go.mod pkg/go.sum* ./pkg/
COPY toca-mcp/go.mod ./toca-mcp/
COPY toca-mcp/go.sum* ./toca-mcp/

# Download dependencies
WORKDIR /app/toca-mcp
RUN --mount=type=cache,target=/go/pkg/mod go mod download

# Copy source code
WORKDIR /app
COPY pkg/ ./pkg/
COPY toca-mcp/ ./toca-mcp/

# Build with optimizations
WORKDIR /app/toca-mcp
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go mod tidy && \
    CGO_ENABLED=0 GOOS=linux go build \
    -ldflags="-w -s" \
    -o /server main.go

# Runtime stage
FROM alpine:latest

RUN apk --no-cache add ca-certificates tzdata

COPY --from=builder /server /server

ENV PORT=8090
ENV GATEWAY_URL=http://toca-gateway:8080

EXPOSE ${PORT}

ENTRYPOINT ["/server"]
