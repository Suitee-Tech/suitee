# Testes e Validação na Suitee Platform

**Estado verificado em 17/07/2026:** 14 módulos Go passaram em `go test ./...`; 43 arquivos e 375 testes Vitest passaram; lint TypeScript/fronteiras, build Vite e budget do bundle passaram; 48 migrações e 60 tabelas multi-tenant passaram no checker de RLS.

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

O workflow de PR usa `toka/playwright.ci.config.ts`: constrói o artefato,
serve-o com Vite Preview e executa 174 testes em 11 specs de login, recuperação,
cadastro, onboarding, dashboard, CRM e smoke sem `pageerror`. A API local tem
seed fixo e bloqueia por padrão toda chamada não interceptada. A classificação
e os limites atuais das suítes estão em
[toka/e2e/README.md](../../toka/e2e/README.md).

## 4. Importante: Artefatos de Teste
Artefatos como relatórios e caches (`playwright-report/`, `test-results/`, `coverage/`, etc.) **NÃO devem ser comitados**. Eles já estão adicionados aos arquivos `.gitignore` para garantir a limpeza do repositório.

## 5. O que o CI garante hoje

- PR: testes/lint/coverage gate dos 14 módulos Go, testes/lint/build/budget frontend, checker de RLS, validação documental/Prometheus, smoke da stack e Playwright determinístico.
- Push em `main`: repete testes/lint/build antes de publicar imagens e fazer deploy.
- Cobertura é publicada como artefato e cada módulo precisa manter seu próprio baseline; médias globais não escondem regressões.
- Traces e screenshots Playwright são publicados somente quando o gate falha.

As oito antigas specs UI instáveis tiveram o bootstrap estabilizado e agora
fazem parte do gate obrigatório. Apenas as cinco specs full-stack permanecem
explicitamente fora até existir uma composição Supabase efêmera completa; elas
não são apresentadas como testes isolados aprovados.

## 6. Validação completa recomendada

```bash
make check-rls
make test-coverage-gate
cd toka && pnpm lint && pnpm test && pnpm build:ci
E2E_BROWSER_CHANNEL=chrome E2E_SEED=suitee-ci-v1 \
  pnpm exec playwright test --config=playwright.ci.config.ts
```

O último comando exige Chrome local (como acima) ou Chromium instalado pelo
Playwright. Ele valida o gate determinístico; as cinco specs full-stack ainda
exigem ambiente efêmero, Docker e configuração próprios.
