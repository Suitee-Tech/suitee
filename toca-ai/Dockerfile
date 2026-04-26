# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

RUN apk add --no-cache git

COPY pkg/go.mod pkg/go.sum ./pkg/
COPY toca-ai/go.mod ./toca-ai/
COPY toca-ai/go.sum* ./toca-ai/

WORKDIR /app/toca-ai
RUN --mount=type=cache,target=/go/pkg/mod go mod download

WORKDIR /app
COPY pkg/ ../pkg/
COPY toca-ai/ .

RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go mod tidy && \
    CGO_ENABLED=0 GOOS=linux go build \
    -ldflags="-w -s" \
    -o /server ./cmd/server

FROM alpine:latest

WORKDIR /app

COPY --from=builder /server ./server

EXPOSE 8092

ENTRYPOINT ["/app/server"]

