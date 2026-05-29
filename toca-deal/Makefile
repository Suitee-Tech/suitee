.PHONY: build run swagger

build:
	go build -o bin/server cmd/toca-deal/main.go

run:
	go run cmd/toca-deal/main.go

swagger:
	$(shell go env GOPATH)/bin/swag init --parseDependency -g cmd/toca-deal/main.go
