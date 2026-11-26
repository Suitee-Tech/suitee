.PHONY: all build test lint fmt tidy swagger run help

# Configuração da aplicação
APP_NAME=gateway
MAIN_PKG=./cmd/gateway/...
BIN_DIR=bin
GOWORK=off

all: build

help:
	@echo "Comandos disponíveis:"
	@echo "  make build    - Compila o binário do gateway"
	@echo "  make test     - Executa os testes"
	@echo "  make lint     - Executa o linter (golangci-lint)"
	@echo "  make fmt      - Formata o código com gofmt"
	@echo "  make tidy     - Arruma dependências (go mod tidy)"
	@echo "  make swagger  - Gera a documentação Swagger"
	@echo "  make run      - Inicia o gateway localmente"

build:
	@mkdir -p $(BIN_DIR)
	GOWORK=$(GOWORK) go build -o $(BIN_DIR)/$(APP_NAME) $(MAIN_PKG)

test:
	GOWORK=$(GOWORK) go test -v ./...

lint:
	GOWORK=$(GOWORK) golangci-lint run ./...

fmt:
	gofmt -w .

tidy:
	GOWORK=$(GOWORK) go mod tidy

swagger:
	$(shell go env GOPATH)/bin/swag init -g cmd/gateway/router.go --output docs/swagger

run:
	@if [ -f .env ]; then \
		echo "Carregando variáveis de ambiente de .env"; \
		export $$(grep -v '^#' .env | xargs) 2>/dev/null; \
		GOWORK=$(GOWORK) go run $(MAIN_PKG); \
	else \
		echo "Arquivo .env não encontrado, usando valores padrão"; \
		GOWORK=$(GOWORK) go run $(MAIN_PKG); \
	fi
