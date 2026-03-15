# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Copy service definition
COPY gateway/go.mod gateway/go.sum ./gateway/

# Download dependencies
WORKDIR /app/gateway
RUN go mod download

# Copy source code
COPY gateway/ .

# Build
RUN CGO_ENABLED=0 GOOS=linux go build -o /server ./cmd/server

# Run stage
FROM alpine:latest

WORKDIR /app
COPY --from=builder /server .

EXPOSE 8080

CMD ["./server"]
