# Testes e Validação na Suitee Platform

A plataforma adota uma abordagem de testes focada em unitários (backend e frontend) e E2E (Playwright).

## 1. Testes Unitários no Backend (Go)
A estratégia idiomática de Go é utilizada, mantendo arquivos de teste (`*_test.go`) na mesma pasta do código.
Para rodar os testes de um microsserviço:
```bash
cd toca-financial && go test ./...
cd ../toca-deal && go test ./...
cd ../toca-crm && go test ./...
cd ../pkg && go test ./...
```

## 2. Testes Unitários no Frontend (Toka)
O frontend utiliza **Vitest** como framework de testes.
```bash
cd toka
pnpm test
```

## 3. Testes End-to-End (E2E) com Playwright
O Playwright é configurado para rodar os testes E2E simulando as interações de usuários reais através da interface e APIs.
Os testes podem ser executados através do `Makefile` na raiz do projeto:
```bash
# Rodar testes E2E com toda a stack
make test-e2e

# Rodar testes E2E em modo isolado
make test-e2e-isolated
```

## 4. Importante: Artefatos de Teste
Artefatos como relatórios e caches (`playwright-report/`, `test-results/`, `coverage/`, etc.) **NÃO devem ser comitados**. Eles já estão adicionados aos arquivos `.gitignore` para garantir a limpeza do repositório.
