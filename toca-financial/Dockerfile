# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Copy shared packages definition
COPY pkg/go.mod pkg/go.sum ./pkg/

# Copy service definition
COPY toca-financial/go.mod toca-financial/go.sum ./toca-financial/

# Download dependencies
WORKDIR /app/toca-financial
RUN --mount=type=cache,target=/go/pkg/mod go mod download

# Copy source code
COPY pkg/ ../pkg/
COPY toca-financial/ .

# Build
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 GOOS=linux go build -o /server ./cmd/server

# Run stage
FROM alpine:latest

RUN apk --no-cache add ca-certificates tzdata wget

WORKDIR /app
COPY --from=builder /server .

# Download AWS RDS CA bundle for DocumentDB TLS
RUN wget -qO /app/rds-combined-ca-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem

EXPOSE 8083

CMD ["./server"]
