# Documentação de Arquitetura da Suitee Platform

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
- **Banco de Dados:** Postgres (Supabase) com JSONB + RLS (isolamento multi-tenant)
- **Mensageria/Eventos:** RabbitMQ (Comunicação assíncrona entre serviços)
- **Cache & Sessão:** Redis
- **Storage (Arquivos):** Supabase Storage (MinIO opcional em dev/local)
- **Formatos:** JSON (HTTP) e JSONB (Postgres)

### Infraestrutura & Deploy
- **Orquestração:** Docker & Docker Compose
- **Ambiente Principal:** Hostinger VPS (Ubuntu/Linux)
- **CI/CD:** GitHub Actions (Build, Test, Push to Registry, Deploy on VPS)

---

## 3. Mapa de Microsserviços

O ecossistema backend é fragmentado em 11 serviços especialistas e um Gateway, divididos por contexto de negócio (Domain-Driven Design).

| Serviço | Porta Interna | Responsabilidade Principal |
|---------|---------------|----------------------------|
| **Gateway** | `:8080` | Proxy Reverso, Rate Limiting, Roteamento, Validação de CORS e Centralização de Logs. |
| **toca-auth** | `:8081` | Autenticação (JWT, Refresh Tokens), Gestão de Usuários, Tenants (Whitelabel), Configurações e RBAC. |
| **toca-core** | `:8082` | Catálogo de Imóveis (Estoque), Integrações de portais, Empresas parceiras. |
| **toca-financial** | `:8083` | Gestão financeira, faturamento, repasses, comissões, boletos, PIX e histórico de transações. |
| **toca-crm** | `:8084` | Gestão de Leads, Funil de Vendas (Kanban), Roleta de Distribuição, Histórico de interações. |
| **toca-deal** | `:8085` | Propostas, Contratos (Locação/Venda), Assinaturas Digitais, Documentos (Checklists). |
| **toca-comm** | `:8086` | Comunicações omnicanal, Mensagens internas, Notificações, Disparos de E-mail (Resend) e SMS. |
| **toca-ops** | `:8087` | Operações de manutenção, Tickets de reparo, Laudos de Vistoria (Entrada/Saída). |
| **toca-calendar**| `:8088` | Agendamento de visitas, Compromissos, Gestão de Agenda e Integração com calendários externos. |
| **toca-portal** | `:8089` | Backend específico para a visão do "Portal do Cliente" (Inquilinos/Proprietários). |
| **toca-mcp** | `:8090` | Model Context Protocol (Integrações com IA, automações e agentes). |

---

## 4. Padrões de Comunicação e Fluxo de Dados

### 4.1. Comunicação Síncrona (Frontend -> Gateway -> Serviços)
- Todas as chamadas do cliente web batem no **Gateway** (`/api/v1/*`).
- O Gateway repassa a requisição ao serviço correspondente baseado na rota (Ex: `/api/v1/leads` -> `toca-crm`).
- **Autenticação:** O Gateway (ou os middlewares dos serviços) validam o JWT no header `Authorization`. Tokens de renovação trafegam em cookies `HttpOnly`.

### 4.2. Comunicação Assíncrona (Serviço <-> Serviço)
- Quando um serviço precisa notificar outro sem travar a requisição, ele publica um evento no **RabbitMQ**.
  - *Exemplo:* Quando um "Contrato é Assinado" no `toca-deal`, ele publica o evento `contract.signed`. O `toca-financial` escuta este evento para gerar as cobranças e comissões automaticamente, e o `toca-comm` escuta para enviar um email de confirmação.

### 4.3. Upload de Arquivos (Storage)
- O upload de imagens, avatares e PDFs vai do Frontend (Multipart/Form-Data) pelo Gateway até o serviço de destino (Ex: `toca-auth` para avatares, `toca-deal` para documentos).
- O serviço valida a integridade/tipo do arquivo e o envia ao provider configurado (`STORAGE_PROVIDER=supabase`), persistindo apenas a referência no Postgres (JSONB).

---

## 5. Arquitetura de Banco de Dados

- **Fonte de verdade:** Postgres (Supabase). Cada domínio usa schemas (ex.: `auth`, `core`, `crm`, `deal`, `financial`) com tabelas padronizadas em JSONB.
- **Multitenancy (Multi-Inquilino):** O SaaS atende múltiplas imobiliárias. O isolamento é aplicado via RLS (Row Level Security) no Supabase e reforçado pelo middleware, que injeta `tenant_id` no contexto da requisição.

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

---

## 8. Diretrizes para Novos Desenvolvimentos

- **Frontend:** Ao criar novos componentes visuais, sempre use o `button.tsx` e padrões Shadcn. As cores primárias (`bg-primary`, `text-primary-600`) são processadas em runtime pelo `ThemeContext.tsx` para se adaptar ao Whitelabel do tenant atual. Não injete "cores fixas" (ex: `bg-green-600`) se o elemento for parte do Whitelabel.
- **Backend (Novas Rotas):** 
  1. Declare o endpoint no serviço apropriado (`internal/api/routes/routes.go`).
  2. Implemente o manipulador (`handlers`), passando a lógica complexa para a camada de `service`.
  3. Insira as regras de acesso via Middleware de Permissão (`auth.RequirePermission(permissionRepo, "recurso:acao")`).
  4. Certifique-se de rotear no `gateway/main.go` para que o frontend consiga alcançar o endpoint.
