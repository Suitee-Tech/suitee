.PHONY: all run build test clean deps swagger help

# Application configuration
APP_NAME=toca-mcp
MAIN_FILE=cmd/toca-mcp/main.go
BIN_DIR=bin

all: build

help:
	@echo "Available commands:"
	@echo "  make run       - Run the application locally (loads .env if present)"
	@echo "  make build     - Build the application binary"
	@echo "  make test      - Run tests"
	@echo "  make clean     - Remove build artifacts"
	@echo "  make deps      - Download Go dependencies"
	@echo "  make swagger   - Generate Swagger docs (not applicable for this service)"
	@echo "  make init-env  - Initialize .env file from example"

run:
	@if [ -f .env ]; then \
		echo "Loading environment from .env"; \
		export $$(grep -v '^#' .env | xargs) 2>/dev/null; \
		go run $(MAIN_FILE); \
	else \
		echo "No .env file found, using defaults"; \
		go run $(MAIN_FILE); \
	fi

build:
	@mkdir -p $(BIN_DIR)
	go build -o $(BIN_DIR)/$(APP_NAME) $(MAIN_FILE)

test:
	go test -v ./...

clean:
	rm -rf $(BIN_DIR)

deps:
	go mod download
	go mod tidy

swagger:
	@echo "Swagger generation is not applicable for this MCP service."

init-env:
	@if [ ! -f .env ]; then cp env.example .env; echo ".env criado."; else echo ".env já existe."; fi
