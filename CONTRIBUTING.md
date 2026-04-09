# Contribuindo com a TOCA Platform

Obrigado pelo seu interesse em contribuir com a TOCA Platform (Suitee)! Este repositório utiliza uma arquitetura de microsserviços em Go (Golang) com frontend em React/Vite, estruturados em um monorepo.

## 📚 Documentação
Antes de iniciar qualquer desenvolvimento, familiarize-se com a nossa arquitetura lendo a documentação central:
👉 **[Acessar Índice da Documentação](./docs/README.md)**

Lá você encontrará:
- Visão geral dos 11 microsserviços
- Arquitetura de banco de dados e storage
- Fluxos de deploy na Hostinger
- Guias de criação de novos microsserviços e padrões de testes

## 🛠️ Stack Principal
- **Backend**: Go 1.22+, Gin Framework, MongoDB, RabbitMQ, Redis, MinIO/S3
- **Frontend**: React 18+, Vite, Tailwind CSS (v4), TypeScript, Shadcn UI
- **Infra**: Docker Compose, GitHub Actions, Traefik

## 📝 Regras de Commits
Adotamos o padrão **Conventional Commits**. Exemplos:
- `feat: adiciona roleta de leads no CRM`
- `fix: corrige overflow no dropdown de notificações`
- `docs: atualiza arquitetura de banco de dados`
- `refactor: otimiza chamadas do dashboard`
- `style: melhora layout mobile da página de empresas`

## 🚀 Como Desenvolver
1. Clone o repositório.
2. Certifique-se de que o Docker está rodando.
3. Copie o arquivo `.env.example` para `.env` e preencha as variáveis.
4. Execute `make build` e depois `make run` para levantar a stack inteira localmente.
5. Para o frontend, acesse a pasta `toka/`, rode `pnpm install` e `pnpm dev`.
6. Nunca versione arquivos compilados (`/server`), dados de teste (`playwright-report/`) ou informações sensíveis. Nosso `.gitignore` já está configurado para preveni-los.

## ✅ Testes
Escreva testes para as novas funcionalidades implementadas:
- Backend: Testes unitários do Go (`go test ./...`) na mesma pasta dos arquivos fonte.
- Frontend: Testes unitários com Vitest (`pnpm test`).
- E2E: Playwright (`make test-e2e`).
