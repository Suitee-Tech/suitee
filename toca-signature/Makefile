.PHONY: build run swagger test test-documenso lint

build:
	go build -o bin/server cmd/server/main.go

run:
	go run cmd/server/main.go

swagger:
	$(shell go env GOPATH)/bin/swag init --parseDependency --parseInternal -g cmd/server/main.go --dir ./,./internal

## Roda todos os testes unitários do módulo toca-signature.
test:
	@printf '[signature] Rodando todos os testes...\n'
	@GOWORK=off go test ./... -count=1 -timeout 120s && printf '[signature] ✅ Todos os testes passaram\n'

## Roda apenas os testes do pacote documenso (webhook, tipos, mapping).
test-documenso:
	@printf '[signature] Rodando testes documenso...\n'
	@GOWORK=off go test ./internal/documenso/... -v -count=1 -timeout 60s && printf '[signature] ✅ documenso OK\n'

lint:
	@GOWORK=off golangci-lint run ./... --timeout=5m

