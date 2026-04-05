FROM golang:1.23-alpine AS builder

WORKDIR /app

# Cache dependencies
COPY go.mod ./
# RUN go mod download # We'll run go mod tidy instead if no go.sum exists
RUN go mod tidy

# Copy source
COPY . .

# Build binary
RUN CGO_ENABLED=0 GOOS=linux go build -o toca-mcp main.go

# Production stage
FROM alpine:latest

WORKDIR /app

RUN apk --no-cache add ca-certificates tzdata

COPY --from=builder /app/toca-mcp /app/toca-mcp

ENV PORT=8090
ENV GATEWAY_URL=http://toca-gateway:8080

EXPOSE ${PORT}

CMD ["/app/toca-mcp"]
