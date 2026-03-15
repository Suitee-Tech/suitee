# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Copy shared packages definition
COPY pkg/go.mod pkg/go.sum ./pkg/

# Copy service definition
COPY toca-crm/go.mod toca-crm/go.sum ./toca-crm/

# Download dependencies
WORKDIR /app/toca-crm
RUN go mod download

# Copy source code
COPY pkg/ ../pkg/
COPY toca-crm/ .

# Build
RUN CGO_ENABLED=0 GOOS=linux go build -o /server ./cmd/server

# Run stage
FROM alpine:latest

WORKDIR /app
COPY --from=builder /server .

EXPOSE 8084

CMD ["./server"]
