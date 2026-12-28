# 🤝 Contribuindo com a Suitee Platform

Obrigado pelo seu interesse em contribuir com a **Suitee Platform**! 
Este repositório utiliza uma arquitetura de microsserviços escrita em **Go (Golang)**, com o frontend construído em **React/Vite**, tudo estruturado em um monorepo.

---

## 📚 Documentação

Antes de iniciar qualquer desenvolvimento, é fundamental que você se familiarize com a nossa arquitetura lendo a documentação central:

👉 **[Acessar o Índice da Documentação](./docs/README.md)**

Lá você encontrará informações valiosas, como:
- Visão geral da arquitetura de microsserviços.
- Modelagem de banco de dados (Postgres/Supabase) e storage (Supabase Storage / MinIO em dev).
- Fluxos de CI/CD e deploy na Hostinger.
- Guias práticos para criar novos serviços e escrever testes.

---

## 🛠️ Stack Tecnológico Principal

- **Backend**: Go 1.27.5+, Gin Framework, Postgres (Supabase), RabbitMQ, Redis.
- **Frontend**: React 19, Vite, Tailwind CSS, TypeScript, Radix UI + Tailwind 4.
- **Infraestrutura**: Docker, Docker Compose, Nginx/Gateway.

---

## 📝 Padrão de Commits

Adotamos o padrão **Conventional Commits** para manter o histórico do repositório organizado e facilitar a geração de changelogs.

**Exemplos:**
- `feat: adiciona roleta de leads no CRM`
- `fix: corrige overflow no dropdown de notificações`
- `docs: atualiza arquitetura de banco de dados`
- `refactor: otimiza chamadas do dashboard`
- `style: melhora layout mobile da página de empresas`
- `chore: atualiza dependências do frontend`

---

## 🚀 Como Desenvolver Localmente

Siga os passos abaixo para configurar seu ambiente:

1. **Clone o repositório**:
   ```bash
   git clone https://github.com/seu-usuario/toca.git
   cd toca
   ```

2. **Configure as Variáveis de Ambiente**:
   Copie o arquivo de exemplo e ajuste conforme necessário.
   ```bash
   cp .env.example .env
   ```

3. **Suba a Infraestrutura (Backend + Bancos)**:
   Certifique-se de que o Docker e o Docker Compose estão instalados e rodando.
   ```bash
   make doctor ENV=local
   make up ENV=local
   ```

4. **Inicie o Frontend (Toka)**:
   Em outro terminal, instale as dependências e inicie o servidor de desenvolvimento.
   ```bash
   cd toka
   pnpm install --frozen-lockfile
   pnpm dev
   ```

> **Aviso de Segurança**: Nunca versione arquivos compilados, bancos de dados locais, relatórios de testes (`playwright-report/`) ou informações sensíveis. Nosso `.gitignore` já está configurado para evitar isso.

---

## ✅ Testes e Qualidade

Nós levamos a qualidade de código a sério. Ao adicionar novas funcionalidades ou corrigir bugs, lembre-se de escrever os testes correspondentes:

- **Backend (Go)**: Escreva testes unitários e de integração (`*_test.go`). Execute com `go test ./...`.
- **Frontend (Vitest/Playwright)**: Testes E2E com Playwright ficam na pasta `toka/e2e/`. Execute com `make test-e2e` na raiz, ou `pnpm test:e2e` dentro da pasta `toka/`.

Sempre verifique se a suite de testes passa antes de abrir um Pull Request!
