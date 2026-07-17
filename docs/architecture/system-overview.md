# Documentação de Arquitetura da Suitee Platform

**Estado verificado em 17/07/2026.** Fontes autoritativas: `docker-compose.yml`, `docker-compose.prod.yml`, rotas dos serviços, contratos em `pkg/events/contracts` e [diagnóstico consolidado](../ANALISE_DIAGNOSTICO.md).

Esta documentação descreve a arquitetura atualizada da plataforma **Suitee**, um SaaS B2B voltado para a gestão imobiliária end-to-end (CRM, Vendas, Locação, Financeiro e Portal do Cliente).

## 1. Visão Geral do Sistema
A plataforma adota um modelo de arquitetura em **Microsserviços**, permitindo escalabilidade horizontal, isolamento de domínios e facilidade de manutenção. A aplicação cliente é uma **Single Page Application (SPA)** hospedada separadamente, que se comunica com os microsserviços exclusivamente através de um **API Gateway**.

---

## 2. Stack Tecnológico

### Frontend (Aplicação `toka`)
- **Framework:** React 18+ (via Vite)
- **Linguagem:** TypeScript
- **Estilização:** Tailwind CSS (v4) + Variáveis CSS (Whitelabel/Dark Mode)
- **Componentes de UI:** Shadcn UI, Radix UI, Lucide Icons, Recharts
- **Gerenciamento de Estado & Requisições:** Context API, Axios, React Router

### Backend (Microsserviços)
- **Linguagem:** Go (Golang) 1.25+
- **Framework Web:** Gin Web Framework
- **Banco de Dados:** Postgres com JSONB + RLS (quando usando Supabase Postgres)
- **Mensageria/Eventos:** RabbitMQ (Comunicação assíncrona entre serviços)
- **Cache & Sessão:** Redis
- **Autenticação Gerenciada:** Supabase Auth (JWT/JWKS + Admin)
- **Storage (Arquivos):** Supabase Storage (opcional) ou MinIO (dev/local)
- **Formatos:** JSON (HTTP) e JSONB (Postgres)

### Infraestrutura & Deploy
- **Orquestração:** Docker & Docker Compose
- **Ambiente Principal:** Hostinger VPS (Ubuntu/Linux)
- **CI/CD:** GitHub Actions (Build, Test, Push to Registry, Deploy on VPS)

---

## 3. Mapa de Microsserviços

O ecossistema backend é fragmentado em serviços especialistas e um Gateway, divididos por contexto de negócio (Domain-Driven Design).

👉 Referência detalhada de papéis e relacionamentos: **[Microsserviços (Papéis e Relacionamentos)](./microservices.md)**

| Serviço | Porta Interna | Responsabilidade Principal |
|---------|---------------|----------------------------|
| **Gateway** | `:8080` | Proxy Reverso, Rate Limiting, Roteamento, Validação de CORS e Centralização de Logs. |
| **toca-auth** | `:8081` | Autenticação (JWT, Refresh Tokens), Gestão de Usuários, Tenants (Whitelabel), Configurações e RBAC. |
| **toca-core** | `:8082` | Catálogo de Imóveis (Estoque), Integrações de portais, Empresas parceiras. |
| **toca-financial** | `:8083` | Gestão financeira, faturamento, repasses, comissões, boletos, PIX e histórico de transações. |
| **toca-crm** | `:8084` | Gestão de Leads, Funil de Vendas (Kanban), Roleta de Distribuição, Histórico de interações. |
| **toca-deal** | `:8085` | Orquestrador (Saga) de Propostas/Contratos e eventos de downstream (financeiro, comunicação, agenda, assinatura). |
| **toca-comm** | `:8086` | Comunicações omnicanal, Mensagens internas, Notificações, Disparos de E-mail (Resend) e SMS. |
| **toca-ops** | `:8087` | Operações de manutenção, Tickets de reparo, Laudos de Vistoria (Entrada/Saída). |
| **toca-calendar**| `:8088` | Agendamento de visitas, Compromissos, Gestão de Agenda e Integração com calendários externos. |
| **toca-portal** | `:8089` | Backend específico para a visão do "Portal do Cliente" (Inquilinos/Proprietários). |
| **toca-mcp** | `:8090` | Model Context Protocol (Integrações com IA, automações e agentes). |
| **toca-ai** | `:8092` | Serviço de IA (LLM, contextos, automações) conectado ao MCP e ao Gateway. |
| **toca-signature** | `:8093` | Assinatura digital (integração Clicksign) e geração de PDF (Gotenberg). |
| **toca-ocr** | `:5001` (somente rede interna) | Extração de PDF/imagem via FastAPI + Docling, consumida sob demanda pelo `toca-ai`. Ainda precisa ser incluída no Compose/workflow de produção. |

---

## 4. Padrões de Comunicação e Fluxo de Dados

### 4.1. Comunicação Síncrona (HTTP/gRPC)
- Todas as chamadas do cliente web batem no **Gateway** (`/api/v1/*`).
- O Gateway repassa a requisição ao serviço correspondente baseado na rota (Ex: `/api/v1/leads` -> `toca-crm`).
- **Autenticação:** O Gateway (ou os middlewares dos serviços) validam o JWT no header `Authorization`. Tokens de renovação trafegam em cookies `HttpOnly`.
- Quando necessário, um serviço pode chamar outro de forma síncrona via HTTP interno (clientes tipados em `pkg/clients`), mas o padrão preferido para integrações entre domínios é eventos.

### 4.2. Comunicação Assíncrona (Eventos)
- Quando um serviço precisa notificar outro sem travar a requisição, ele publica um evento no **RabbitMQ**.
  - *Exemplo:* quando um "Contrato é Assinado" no `toca-deal` (orquestrador), ele publica `contract.signed`. O `toca-financial` consome para gerar cobranças e o `toca-comm` consome para notificar o cliente.

O barramento compartilhado implementa outbox transacional, retry/backoff, deduplicação por consumidor e DLQ com rotas administrativas. O catálogo detalhado está em [Integração por eventos](./integracao-eventos.md).

### 4.3. Upload de Arquivos (Storage)
- O upload de imagens, avatares e PDFs vai do Frontend (Multipart/Form-Data) pelo Gateway até o serviço de destino (Ex: `toca-auth` para avatares, `toca-deal` para documentos).
- O serviço valida a integridade/tipo do arquivo e o envia ao provider configurado (`STORAGE_PROVIDER=supabase|s3|local`), persistindo apenas a referência no Postgres (JSONB).

---

## 5. Arquitetura de Banco de Dados

- **Fonte de verdade:** Postgres. Cada domínio usa schemas (ex.: `auth`, `core`, `crm`, `deal`, `financial`) com tabelas padronizadas em JSONB.
- **Multitenancy (Multi-Inquilino):** o isolamento é aplicado via RLS (Row Level Security) quando usando Supabase Postgres, e reforçado pelo middleware (claim `app_metadata.tenant_id`) que propaga `tenant_id` no contexto da requisição.

---

## 6. Fluxo de Deploy (VPS Hostinger)

O projeto é hospedado em uma VPS baseada em Linux com os seguintes passos automatizados pelo **GitHub Actions**:
1. **Build Multi-Service:** Compila todos os serviços em Go estáticos (Alpine/Scratch) utilizando Docker Multi-stage builds (tamanho da imagem final otimizado, < 30MB por serviço).
2. **Build do Frontend:** Compila o Vite/React gerando os arquivos estáticos.
3. **Container Registry:** Envia as imagens Docker para o repositório remoto.
4. **Deploy Remoto:** Via SSH, a VPS faz um `docker-compose pull` e recria os containers atualizados sem downtime excessivo.
5. O Nginx/Traefik atua como ingress na frente da VPS, expondo os domínios (Ex: `app.suitee.com.br` apontando para o frontend, `api.suitee.com.br` apontando para o Gateway).

---

## 7. Auditoria de Consistência e Confiabilidade

Para uma análise atualizada das projeções cross-service, invariantes implícitas, idempotência dos handlers de eventos, cobertura de RLS por schema e riscos priorizados (P0/P1/P2) para hardening enterprise, consulte:

👉 **[Auditoria de Consistência e Confiabilidade](./data-consistency-audit.md)**

## 8. Estado operacional conhecido

- Compose local válido com 24 serviços/infra, incluindo Postgres opcional, Redis, RabbitMQ, MinIO, imgproxy, Gotenberg, Jaeger, Prometheus, Loki, Promtail e Grafana.
- Compose de produção usa Traefik e imagens GHCR; `toca-ocr` ainda não está incluído nesse caminho.
- CI de PR valida Go, frontend, RLS e smoke; cobertura bloqueante e Playwright no CI permanecem no [TODO](../TODO.md).
- O frontend é code-split, mas o build atual ainda alerta para chunks grandes, especialmente editor e bundle principal.

---

## 9. Diretrizes para Novos Desenvolvimentos

- **Frontend:** Ao criar novos componentes visuais, sempre use o `button.tsx` e padrões Shadcn. As cores primárias (`bg-primary`, `text-primary-600`) são processadas em runtime pelo `ThemeContext.tsx` para se adaptar ao Whitelabel do tenant atual. Não injete "cores fixas" (ex: `bg-green-600`) se o elemento for parte do Whitelabel.
- **Backend (Novas Rotas):** 
  1. Declare o endpoint no serviço apropriado (`internal/api/routes/routes.go`).
  2. Implemente o manipulador (`handlers`), passando a lógica complexa para a camada de `service`.
  3. Insira as regras de acesso via Middleware de Permissão (`auth.RequirePermission(permissionRepo, "recurso:acao")`).
  4. Certifique-se de rotear no `gateway/main.go` para que o frontend consiga alcançar o endpoint.
