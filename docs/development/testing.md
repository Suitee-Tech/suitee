# Testes e Validação na Suitee Platform

**Estado revalidado em 18/07/2026:** a última rodada consolidada dos 14
módulos Go passou em `go test ./...`; 43 arquivos e 378 testes Vitest passam,
assim como as fronteiras de features, o build Vite e o budget do bundle. O
typecheck completo está vermelho porque
`toka/src/shared/pages/Messages/ConversationThread.tsx` contém uma extração
JSX truncada. O checker de RLS passa sobre 57 migrations: 60 tabelas
multi-tenant cobertas, duas exceções service-only e uma tabela removida.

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

O workflow de PR foi configurado para usar `toka/playwright.ci.config.ts`: constrói o artefato,
serve-o com Vite Preview e executa 174 testes em 11 specs de login, recuperação,
cadastro, onboarding, dashboard, CRM e smoke sem `pageerror`. A API local tem
seed fixo e bloqueia por padrão toda chamada não interceptada. A classificação
e os limites atuais das suítes estão em
[toka/e2e/README.md](../../toka/e2e/README.md).

## 4. Importante: Artefatos de Teste
Artefatos como relatórios e caches (`playwright-report/`, `test-results/`, `coverage/`, etc.) **NÃO devem ser comitados**. Eles já estão adicionados aos arquivos `.gitignore` para garantir a limpeza do repositório.

## 5. Gates versionados e estado operacional do CI

- PR: os workflows definem testes/lint/coverage gate dos 14 módulos Go, testes/lint/build/budget frontend, checker de RLS, validação documental/Prometheus, smoke da stack e Playwright determinístico.
- Push em `main`: o workflow versionado repete testes/lint/build e possui o caminho legado de publicação/deploy.
- Cobertura é publicada como artefato e cada módulo precisa manter seu próprio baseline; médias globais não escondem regressões.
- Traces e screenshots Playwright são publicados somente quando o gate falha.

Em 18/07/2026, as execuções recentes do GitHub Actions terminam em
`startup_failure` antes de iniciar os jobs; a causa ainda não foi confirmada.
Portanto, a presença do workflow não é evidência de execução verde. Antes de
mergear, execute localmente os gates aplicáveis e registre o resultado.
Produção usa o pipeline direto Hostinger por SSH/rsync, independente do
Actions; esse pipeline não aplica migrations de banco.

As oito antigas specs UI instáveis tiveram o bootstrap estabilizado e agora
fazem parte do gate obrigatório. Apenas as cinco specs full-stack permanecem
explicitamente fora até existir uma composição Supabase efêmera completa; elas
não são apresentadas como testes isolados aprovados.

## 6. Validação completa recomendada

```bash
make check-rls
make test-coverage-gate
cd toka && pnpm lint:types && pnpm lint:boundaries && pnpm test && pnpm build:ci
E2E_BROWSER_CHANNEL=chrome E2E_SEED=suitee-ci-v1 \
  pnpm exec playwright test --config=playwright.ci.config.ts
```

No estado de 18/07/2026, a etapa `tsc --build --noEmit` acima falha em
`Messages/ConversationThread.tsx`; não omita essa falha do handoff apenas porque
o Vite elimina o arquivo não importado e consegue gerar o bundle.

O último comando exige Chrome local (como acima) ou Chromium instalado pelo
Playwright. Ele valida o gate determinístico; as cinco specs full-stack ainda
exigem ambiente efêmero, Docker e configuração próprios.
