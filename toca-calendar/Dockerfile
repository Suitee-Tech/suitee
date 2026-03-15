# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Copy shared packages definition
COPY pkg/go.mod pkg/go.sum ./pkg/

# Copy service definition
COPY toca-calendar/go.mod toca-calendar/go.sum ./toca-calendar/

# Download dependencies
WORKDIR /app/toca-calendar
RUN go mod download

# Copy source code
COPY pkg/ ../pkg/
COPY toca-calendar/ .

# Build
RUN CGO_ENABLED=0 GOOS=linux go build -o /server ./cmd/server

# Run stage
FROM alpine:latest

WORKDIR /app
COPY --from=builder /server .

EXPOSE 8088

CMD ["./server"]
