# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Copy service definition
COPY toca-auth/go.mod toca-auth/go.sum ./toca-auth/

# Download dependencies
WORKDIR /app/toca-auth
RUN go mod download

# Copy source code
COPY toca-auth/ .

# Build
RUN CGO_ENABLED=0 GOOS=linux go build -o /server ./cmd/server

# Run stage
FROM alpine:latest

WORKDIR /app
COPY --from=builder /server .

EXPOSE 8081

CMD ["./server"]
