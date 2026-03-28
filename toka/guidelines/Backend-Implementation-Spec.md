# Especificação de Implementação Backend - Projeto suitee

## 1. Visão Geral e Arquitetura

Este documento detalha o plano de implementação para integrar o frontend `suitee` com os microserviços `toca-*`, estabelecendo uma arquitetura robusta, escalável e orientada a eventos.

### 1.1 Princípios Arquiteturais
*   **API Gateway Pattern**: O serviço `gateway` atua como ponto único de entrada, gerenciando roteamento, rate limiting e autenticação preliminar.
*   **Database-per-Service**: Cada microserviço possui seu próprio banco de dados (MongoDB para documentos flexíveis, PostgreSQL para dados relacionais estritos se necessário), garantindo desacoplamento.
*   **Comunicação Híbrida**:
    *   **Síncrona (Frontend → Backend)**: REST sobre HTTP/JSON.
    *   **Assíncrona (Backend ↔ Backend)**: Event-Driven Architecture (RabbitMQ/NATS) para consistência eventual e processos em background.
*   **Statelessness**: Serviços não mantêm estado de sessão local; todo estado é persistido em DB ou cache distribuído (Redis).

---

## 2. Mapeamento de Funcionalidades e APIs

### 2.1 Autenticação e Identidade (`toca-auth`)
**Responsabilidade**: Gestão de usuários, contas, empresas e sessões.

| Funcionalidade Frontend | Endpoint (Rota) | Método | Status | Requisitos de Implementação |
| :--- | :--- | :--- | :--- | :--- |
| **Login** | `/auth/login` | `POST` | ✅ Pronto | Validar credenciais, retornar JWT (Access + Refresh). |
| **Registro** | `/auth/register` | `POST` | ✅ Pronto | Criar User e Account inicial. |
| **Recuperar Senha** | `/auth/forgot-password` | `POST` | ❌ Pendente | Gerar token temporário e enviar e-mail. |
| **Redefinir Senha** | `/auth/reset-password` | `POST` | ❌ Pendente | Validar token e atualizar senha. |
| **Trocar Empresa** | `/auth/switch-company` | `POST` | ✅ Pronto | Emitir novo JWT com `company_id` no payload. |
| **Listar Empresas** | `/users/me/companies` | `GET` | ✅ Pronto | Retornar lista de empresas vinculadas ao usuário. |
| **Criar Empresa** | `/companies` | `POST` | ✅ Pronto | Fluxo de Onboarding. |
| **Convidar Membro** | `/companies/:id/invites` | `POST` | ✅ Pronto | Enviar e-mail com link de convite. |

### 2.2 CRM e Leads (`toca-crm`)
**Responsabilidade**: Gestão do ciclo de vida de leads e clientes.

| Funcionalidade Frontend | Endpoint (Rota) | Método | Status | Requisitos de Implementação |
| :--- | :--- | :--- | :--- | :--- |
| **Listar Leads** | `/leads` | `GET` | ✅ Pronto | Suportar filtros: status, origem, data, corretor. Paginação. |
| **Detalhe do Lead** | `/leads/:id` | `GET` | ✅ Pronto | Retornar dados cadastrais e preferências. |
| **Criar Lead** | `/leads` | `POST` | ✅ Pronto | Validação de duplicidade (e-mail/telefone). |
| **Atualizar Lead** | `/leads/:id` | `PUT` | ✅ Pronto | Atualizar dados e status do funil. |
| **Histórico** | `/leads/:id/history` | `GET` | ✅ Pronto | Logs de alterações, notas e eventos de sistema. |
| **Roleta de Leads** | `/distribution/rules` | `PUT` | ❌ Pendente | Configurar regras de distribuição (Round-Robin). |
| **Dashboard KPIs** | `/stats/leads` | `GET` | ⚠️ Parcial | Agregação: Novos hoje, Taxa de Conversão, Origens. |

### 2.3 Imóveis (`toca-core`)
**Responsabilidade**: Catálogo de propriedades e dados mestres.

| Funcionalidade Frontend | Endpoint (Rota) | Método | Status | Requisitos de Implementação |
| :--- | :--- | :--- | :--- | :--- |
| **Listar Imóveis** | `/properties` | `GET` | ✅ Pronto | Filtros avançados: preço, área, quartos, bairro. |
| **Detalhe Imóvel** | `/properties/:id` | `GET` | ✅ Pronto | Dados completos, incluindo galeria de mídia. |
| **Criar Imóvel** | `/properties` | `POST` | ✅ Pronto | Upload de imagens deve ser feito em etapa separada ou via presigned URL. |
| **Editar Imóvel** | `/properties/:id` | `PUT` | ✅ Pronto | Atualização de campos e status (Ativo/Vendido). |
| **Upload Mídia** | `/properties/:id/media` | `POST` | ⚠️ Parcial | Integração com S3/MinIO para armazenamento. |

### 2.4 Negócios e Contratos (`toca-deal`)
**Responsabilidade**: Gestão de propostas, pipeline de vendas e contratos.

| Funcionalidade Frontend | Endpoint (Rota) | Método | Status | Requisitos de Implementação |
| :--- | :--- | :--- | :--- | :--- |
| **Pipeline (Esteira)**| `/deals` | `GET` | ✅ Pronto | Retornar deals agrupados por estágio (Kanban). |
| **Mover Card** | `/deals/:id/stage` | `PATCH` | ✅ Pronto | Atualizar estágio e disparar eventos (ex: "Proposta Aceita"). |
| **Criar Contrato** | `/deals/:id/contracts` | `POST` | ❌ Pendente | Gerar minuta de contrato a partir de template. |
| **Detalhe Contrato** | `/contracts/:id` | `GET` | ❌ Pendente | Dados do contrato, partes envolvidas e status de assinatura. |
| **Assinatura** | `/contracts/:id/sign` | `POST` | ❌ Pendente | Integração com provedor de assinatura digital. |

### 2.5 Financeiro (`toca-financial`)
**Responsabilidade**: Faturamento, comissões e contas a pagar/receber.

| Funcionalidade Frontend | Endpoint (Rota) | Método | Status | Requisitos de Implementação |
| :--- | :--- | :--- | :--- | :--- |
| **Listar Comissões** | `/commissions` | `GET` | ✅ Pronto | Filtros por corretor, período e status de pagamento. |
| **Faturas (Receber)** | `/invoices` | `GET` | ❌ Pendente | Listagem de faturas geradas. |
| **Gerar Fatura** | `/invoices` | `POST` | ❌ Pendente | Criar fatura manual ou automática via evento de Deal. |
| **Baixar Fatura** | `/invoices/:id/pay` | `POST` | ❌ Pendente | Registrar pagamento e disparar liberação de comissão. |
| **Relatórios** | `/reports/financial` | `GET` | ❌ Pendente | DRE simplificado, Fluxo de Caixa previsto. |

### 2.6 Comunicação (`toca-comm`)
**Responsabilidade**: Central de notificações e mensageria.

| Funcionalidade Frontend | Endpoint (Rota) | Método | Status | Requisitos de Implementação |
| :--- | :--- | :--- | :--- | :--- |
| **Notificações** | `/notifications` | `GET` | ⚠️ Parcial | Listar notificações do usuário logado. |
| **Marcar Lida** | `/notifications/:id` | `PATCH` | ❌ Pendente | Atualizar status `read_at`. |
| **Enviar Email** | (Interno) | - | ✅ Pronto | Serviço de disparo via SMTP/SendGrid (consumidor de fila). |

---

## 3. Integração e Padrões de Comunicação

### 3.1 Eventos de Domínio (Assíncrono)
Utilizar RabbitMQ ou NATS para desacoplar serviços.

*   **`deal.closed`** (Publicado por `toca-deal`)
    *   → `toca-financial`: Gera fatura de cobrança e previsão de comissão.
    *   → `toca-crm`: Atualiza status do Lead para "Cliente Ativo".
    *   → `toca-comm`: Envia e-mail de agradecimento.
*   **`invoice.paid`** (Publicado por `toca-financial`)
    *   → `toca-financial`: Libera pagamento de comissão.
    *   → `toca-deal`: Atualiza status do contrato para "Vigente".

### 3.2 Tratamento de Erros e Resiliência
*   **Circuit Breaker**: Implementar no Gateway para chamadas aos microserviços. Se um serviço falhar X vezes, abrir circuito para evitar cascata.
*   **Retry com Exponential Backoff**: Para chamadas HTTP internas e processamento de mensagens da fila.
*   **Dead Letter Queue (DLQ)**: Mensagens que falharem após N retativas devem ser movidas para DLQ para análise manual.

### 3.3 Contratos de Interface
*   **Swagger/OpenAPI 3.0**: Obrigatório em todos os serviços.
*   **Frontend Client**: Gerar clientes TypeScript automaticamente a partir do JSON do Swagger (`openapi-generator`).

---

## 4. Estratégia de Testes

### 4.1 Níveis de Teste
*   **Unitários (Backend)**: Testar regras de negócio e services isolados (Mock de Repositories). Meta: 70% cobertura.
*   **Integração (Backend)**: Testar rotas API com banco de dados de teste (Docker container efêmero).
*   **End-to-End (Frontend + Backend)**: Cypress/Playwright simulando fluxos críticos do usuário (Login -> Criar Lead -> Mover Deal).

---

## 5. Novos Serviços Propostos

Para cobrir lacunas funcionais identificadas:

1.  **`toca-ops` (Operações)**:
    *   Gerenciar **Manutenções** (Tickets de reparo em imóveis).
    *   Gerenciar **Chaves** e **Vistorias**.
2.  **`toca-calendar` (Agenda)**:
    *   Centralizar agendamentos de visitas e compromissos.
    *   Integração com Google Calendar/Outlook (futuro).
