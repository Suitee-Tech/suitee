# Build stage
FROM golang:1.27.5-alpine3.24@sha256:73ccbb50bd7aee45389a12248d61e76f144a841429551fd6208201b535b09868 AS builder

WORKDIR /app

RUN apk add --no-cache git

COPY pkg/go.mod pkg/go.sum* ./pkg/
WORKDIR /app/toca-ai
COPY toca-ai/go.mod ./go.mod
COPY toca-ai/go.sum* ./go.sum

RUN --mount=type=cache,target=/go/pkg/mod \
    GOWORK=off GOFLAGS=-mod=readonly go mod download

WORKDIR /app
COPY pkg/ ./pkg/
COPY toca-ai/ ./toca-ai/

RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    cd /app/toca-ai && \
    GOWORK=off CGO_ENABLED=0 GOOS=linux go build -mod=readonly \
    -ldflags="-w -s" \
    -o /server ./cmd/toca-ai

FROM alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf

WORKDIR /app

RUN apk --no-cache add ca-certificates tzdata && addgroup -S app && adduser -S -G app app

COPY --from=builder /server ./server

EXPOSE 8092

HEALTHCHECK --interval=15s --timeout=5s --retries=3 --start-period=15s \
    CMD wget --quiet --tries=1 --spider "http://127.0.0.1:8092/ready" || exit 1

USER app

ENTRYPOINT ["/app/server"]
