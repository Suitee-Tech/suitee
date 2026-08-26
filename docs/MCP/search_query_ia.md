# Plano: Expansão de Search-by-Field via MCP para Suitee Intelligence

## Context

Hoje o MCP (`toca-mcp/main.go`) expõe 44 tools, mas só `search_leads` e `search_properties` permitem busca por campos. Brokers, deals, financeiro, calendário e outros domínios oferecem apenas `list` (sem filtros) ou `get_by_id`. Isso impede a Suitee Intelligence de responder pedidos como “buscar corretor João Silva”, “negócio com valor entre 500k e 1M”, “imóvel na Av. Paulista, bairro Pinheiros”, “cobranças em atraso do cliente X”, “agendamentos da próxima semana com o corretor Y”.

O backend já segue padrão consistente (Postgres + JSONB + ILIKE + dynamic WHERE), com RBAC via `pkg/auth/permission_catalog.go` e tenant scoping por `tenant_id`. Faltam endpoints de busca rica e tools MCP especializadas. O objetivo é fechar essas lacunas em todos os microsserviços, criar índices funcionais para acelerar as queries e atualizar o prompt da Suitee para que ela use as ferramentas corretas.

**Decisões de arquitetura (confirmadas com o usuário):**
- Estratégia DB: ILIKE + indexes funcionais em JSONB (sem pg_trgm)
- MCP: tools especializadas por entidade (sem `search_anything` unificado)
- Cobertura: brokers, deals, leads, properties, financeiro (charges/transactions/transfers/invoices), calendário (appointments) e tudo já exposto no MCP
- Permissões: reaproveitar `permission_catalog.go` (cada novo `?search=` herda a permissão `*:read` da rota base)

---

## Phase 1 — Backend: Endpoints de Search

### 1.1 toca-crm — Brokers (gap mais crítico)
**Arquivos:**
- [toca-crm/internal/repository/broker_postgres.go](toca-crm/internal/repository/broker_postgres.go) — adicionar `Search()` ao lado do `List` atual (linha 75)
- [toca-crm/internal/api/v1/handlers/broker_handler.go](toca-crm/internal/api/v1/handlers/broker_handler.go) — alterar `List` (linha 107) para aceitar query params
- [toca-crm/internal/domain/broker/broker.go](toca-crm/internal/domain/broker/broker.go) — adicionar `BrokerFilter` struct e estender interface `Repository`

**Filtros novos no `GET /api/v1/brokers`:**
`search` (Name|Email ILIKE), `specialty` (array contains), `region` (array contains), `active` (bool), `paused` (bool), `role` (string), `is_priority` (bool), `limit`, `offset`. Retornar paginado `{data, total, page, page_size}` (igual aos outros).

### 1.2 toca-deal — Deals
**Arquivos:**
- [toca-deal/internal/repositories/deal_postgres.go](toca-deal/internal/repositories/deal_postgres.go) — refatorar `list()` (linha 56) para aceitar `DealFilter`; reutilizar lógica de `FindBySignerEmail`/`FindByPartyLeadID` (linhas 96, 250) como filtros
- [toca-deal/internal/api/v1/handlers/deal_handler.go](toca-deal/internal/api/v1/handlers/deal_handler.go) — estender `List` (linha 281) para ler novos query params
- [toca-deal/internal/services/deal_service.go](toca-deal/internal/services/deal_service.go) — adicionar `Search` (consome filtro)

**Filtros novos no `GET /api/v1/deals`:**
`status`, `type` (sale/rent), `min_value` / `max_value` (numeric em `metadata->>'value'`), `property_id`, `property_address` (ILIKE em `metadata#>>'{property,address,full}'`), `party_name` (ILIKE em `metadata->'parties'` via expansão), `party_email` (já existe `FindBySignerEmail`), `lead_id` (já existe `FindByPartyLeadID`), `broker_id`, `created_from` / `created_to` (date range em `created_at`), `search` (busca livre em property address + party name).

### 1.3 toca-crm — Leads (cobertura completa do modelo Lead)

O modelo `Lead` é o mais rico do sistema (ver [toca-crm/internal/domain/lead/lead.go](toca-crm/internal/domain/lead/lead.go) e [lead_property.go](toca-crm/internal/domain/lead/lead_property.go)). A busca atual cobre só Name/Email/Phone/Status/Role/IsClient/Broker. Cobertura nova precisa expor TODOS os campos pertinentes.

**Arquivos:**
- [toca-crm/internal/repository/lead_postgres.go](toca-crm/internal/repository/lead_postgres.go) — refatorar `List` (linha 184) para aceitar `LeadFilter` struct ao invés de N params soltos (a assinatura atual já está difícil)
- [toca-crm/internal/api/v1/handlers/lead_handler.go](toca-crm/internal/api/v1/handlers/lead_handler.go) — adicionar leitura dos novos params
- [toca-crm/internal/domain/lead/repository.go](toca-crm/internal/domain/lead/repository.go) — definir `LeadFilter` struct e atualizar interface

**Filtros novos no `GET /api/v1/leads`** (todos opcionais, com paginação):

**Identificação e contato:**
- `display_id` — ID amigável (`metadata->>'DisplayID'`), exact match
- `email` — exact match acelerado por index
- `phone` — exact match
- `account_id` — `metadata->>'AccountID'`
- `contract_id` — `metadata->>'ContractID'`

**Status e segmentação:**
- `status_in` — múltiplos statuses CSV (ex.: `NEW,CONTACTED,QUALIFIED`)
- `source` / `source_in` — `metadata->>'Source'` (WEBSITE, REFERRAL, ZAP_IMOVEIS, etc.)
- `tag` — busca em tags derivadas (`DeriveTags()` em [lead_tags.go](toca-crm/internal/domain/lead/lead_tags.go) — calculadas server-side; manter cache opcional ou recomputar via subquery)
- `qualified` — bool atalho para `Status IN (QUALIFIED, VISIT_SCHEDULED, PROPOSAL, NEGOTIATION)`

**Atribuição e SLA:**
- `assigned_broker_id` — já no repo, expor no handler
- `unassigned` — bool atalho para `AssignedBrokerID IS NULL OR ''`
- `assigned_from` / `assigned_to` — range em `metadata->>'AssignedAt'`
- `expires_before` / `expires_after` — range em `metadata->>'ExpiresAt'` (leads SLA-críticos)
- `escalation_level_min` — `(metadata->>'EscalationLevel')::int >= X`
- `roulette_retries_min` — `(metadata->>'RouletteRetries')::int >= X`
- `tier_id` — leads em retry de uma tier específica (chave em `metadata->'SLARetries'`)

**Datas:**
- `created_from` / `created_to` — range em `created_at`
- `updated_from` / `updated_to` — range em `updated_at`
- `last_interaction_from` / `last_interaction_to` — range em `metadata->>'LastInteraction'`
- `stale_days` — atalho: `LastInteraction < NOW() - INTERVAL 'N days'` (ex.: leads sem contato há 7+ dias)

**Imóvel e captação:**
- `property_id` — busca em `metadata->'PropertyIDs'` via `@> jsonb_build_array($1)` (lead vinculado a determinado imóvel)
- `captacao_property_id` — `metadata->>'CaptacaoPropertyID'` (lead captado a partir de um imóvel)
- `owner_lead_id` — `metadata->>'OwnerLeadID'`
- `is_captacao` — bool atalho `CaptacaoPropertyID != ''`

**Interesse de imóvel (PropertyInterest sub-objeto):**
- `interest_type` — `metadata#>>'{PropertyInterest,Type}'` (APARTMENT, HOUSE, LAND, COMMERCIAL)
- `interest_location` — ILIKE em `metadata#>>'{PropertyInterest,PreferredLocation}'`
- `interest_min_price` / `interest_max_price` — range numérico em `metadata#>>'{PropertyInterest,PriceRange,Min/Max}'`
- `interest_bedrooms_min` / `interest_bathrooms_min` / `interest_parking_min` — `metadata#>>'{PropertyInterest,Features,Bedrooms}'` etc.
- `interest_area_min` / `interest_area_max`

**Conteúdo (notes/history):**
- `note_search` — ILIKE em qualquer entrada de `metadata->'History'->>'Details'` (usar `jsonb_path_exists` ou `EXISTS (SELECT FROM jsonb_array_elements ...)` no WHERE)
- `last_action` — última ação registrada em History (mais raro, opcional para v2)

**Texto livre estendido (`search`):**
Hoje cobre Name|Email|Phone. Estender para também cobrir `DisplayID` e `PropertyInterest.PreferredLocation` no mesmo OR.

**Get-by-field específicos** (atalhos diretos, fora do search genérico):
- `GET /api/v1/leads/by-email/:email`
- `GET /api/v1/leads/by-phone/:phone`
- `GET /api/v1/leads/by-display-id/:display_id`
Esses três são lookups frequentes e merecem rota dedicada (404 ou objeto único). Cada um expostos como tool MCP `get_lead_by_email`, `get_lead_by_phone`, `get_lead_by_display_id`.

### 1.4 toca-core — Properties (estender)
**Arquivos:**
- [toca-core/internal/repository/property_postgres.go](toca-core/internal/repository/property_postgres.go) — estender `GetAll` (linha 126); o filtro `Query` hoje só toca `metadata->>'title'` (linha 149)
- [toca-core/internal/domain/property/property.go](toca-core/internal/domain/property/property.go) — adicionar campos em `PropertyFilter`

**Filtros novos:** `address` (ILIKE em `metadata#>>'{address,street}'`), `neighborhood` (`metadata#>>'{address,neighborhood}'`), `city` (`metadata#>>'{address,city}'`), `state`, `zip_code`, `min_bedrooms`, `min_bathrooms`, `min_area`, `max_area`. Estender também o `q` para casar com title + address juntos (OR).

### 1.5 toca-financial — Search
**Arquivos:**
- [toca-financial/internal/api/v1/routes/routes.go](toca-financial/internal/api/v1/routes/routes.go) — endpoints já existem para `/charges`, `/transactions`, `/transfers`, `/invoices`; estender filtros nos handlers e repos correspondentes em `toca-financial/internal/api/v1/handlers/` e `toca-financial/internal/repository/`

**Filtros novos:**
- `GET /api/v1/charges`: `customer_id`, `customer_name` (ILIKE), `deal_id`, `status` (paid/overdue/pending), `min_amount`/`max_amount`, `due_from`/`due_to`, `paid_from`/`paid_to`, `payment_method`
- `GET /api/v1/transactions`: `category`, `type` (income/expense), `min_amount`/`max_amount`, `date_from`/`date_to`, `status`, `description` (ILIKE)
- `GET /api/v1/transfers`: `broker_id`, `status`, `min_amount`/`max_amount`, `date_from`/`date_to`
- `GET /api/v1/invoices`: `customer_id`, `customer_name`, `status`, `min_amount`/`max_amount`, `issued_from`/`issued_to`

### 1.6 toca-calendar — Appointments (search)
**Arquivos:**
- [toca-calendar/internal/api/v1/handlers/appointment_handler.go](toca-calendar/internal/api/v1/handlers/appointment_handler.go) — handler já lê `agent_id`, `property_id`, `lead_id`, `start_date`, `end_date`, `status`, `type` (linha 236+)
- [toca-calendar/internal/repository/](toca-calendar/internal/repository/) — adicionar filtros faltantes no `ListFilters`

**Filtros adicionais:** `client_name` (ILIKE em `metadata#>>'{client,name}'`), `agent_name` (ILIKE em `metadata#>>'{agent,name}'`), `priority`, `search` (livre em title + client.name). Os básicos já existem; só formalizar e expor.

---

## Phase 2 — Supabase Migration: Indexes Funcionais

**Arquivo novo:** `supabase/migrations/20260429120000_search_indexes.sql`

Padronizar índices B-tree funcionais sobre os campos JSONB mais consultados. Sem `pg_trgm` (decisão do usuário) — ILIKE com `text_pattern_ops` para prefix-match acelerado em filtros como `Name ILIKE 'João%'`.

```sql
-- Brokers: name, email, active
CREATE INDEX IF NOT EXISTS idx_brokers_name_lower ON crm.brokers ((LOWER(metadata->>'Name')) text_pattern_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_brokers_email_lower ON crm.brokers ((LOWER(metadata->>'Email')) text_pattern_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_brokers_active ON crm.brokers ((metadata->>'Active')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_brokers_specialties_gin ON crm.brokers USING GIN ((metadata->'Specialties')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_brokers_regions_gin ON crm.brokers USING GIN ((metadata->'Regions')) WHERE deleted_at IS NULL;

-- Leads: cobertura ampla (identificação, status, SLA, datas, interesse, captação)
CREATE INDEX IF NOT EXISTS idx_leads_name_lower ON crm.leads ((LOWER(metadata->>'Name')) text_pattern_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_email_lower ON crm.leads ((LOWER(metadata->>'Email')) text_pattern_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_phone ON crm.leads ((metadata->>'Phone')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_display_id ON crm.leads ((metadata->>'DisplayID')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_account_id ON crm.leads ((metadata->>'AccountID')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_status ON crm.leads ((metadata->>'Status')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_role ON crm.leads ((metadata->>'Role')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_is_client ON crm.leads ((metadata->>'IsClient')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_broker ON crm.leads ((metadata->>'AssignedBrokerID')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_source ON crm.leads ((metadata->>'Source')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_last_interaction ON crm.leads (((metadata->>'LastInteraction')::timestamptz)) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_expires_at ON crm.leads (((metadata->>'ExpiresAt')::timestamptz)) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_assigned_at ON crm.leads (((metadata->>'AssignedAt')::timestamptz)) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_captacao ON crm.leads ((metadata->>'CaptacaoPropertyID')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_property_ids_gin ON crm.leads USING GIN ((metadata->'PropertyIDs')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_interest_type ON crm.leads ((metadata#>>'{PropertyInterest,Type}')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_interest_location ON crm.leads ((LOWER(metadata#>>'{PropertyInterest,PreferredLocation}')) text_pattern_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_interest_price_max ON crm.leads (((metadata#>>'{PropertyInterest,PriceRange,Max}')::numeric)) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_history_gin ON crm.leads USING GIN ((metadata->'History')) WHERE deleted_at IS NULL;

-- Deals: status, type, value, broker, lead
CREATE INDEX IF NOT EXISTS idx_deals_status ON deal.deals ((metadata->>'status')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deals_type ON deal.deals ((metadata->>'type')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deals_value ON deal.deals (((metadata->>'value')::numeric)) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deals_broker ON deal.deals ((metadata->>'broker_id')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deals_property ON deal.deals ((metadata->>'property_id')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deals_signers_gin ON deal.deals USING GIN ((metadata->'signers')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deals_parties_gin ON deal.deals USING GIN ((metadata->'parties')) WHERE deleted_at IS NULL;

-- Properties: status, type, listing_type, address, owner
CREATE INDEX IF NOT EXISTS idx_properties_title_lower ON core.properties ((LOWER(metadata->>'title')) text_pattern_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_properties_neighborhood ON core.properties ((LOWER(metadata#>>'{address,neighborhood}')) text_pattern_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_properties_city ON core.properties ((LOWER(metadata#>>'{address,city}')) text_pattern_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_properties_status ON core.properties ((metadata->>'status')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_properties_listing_type ON core.properties ((metadata->>'listing_type')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_properties_owners_gin ON core.properties USING GIN ((metadata->'owners')) WHERE deleted_at IS NULL;

-- Financial: charges
CREATE INDEX IF NOT EXISTS idx_charges_status ON financial.charges ((metadata->>'status')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_charges_customer ON financial.charges ((metadata->>'customer_id')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_charges_deal ON financial.charges ((metadata->>'deal_id')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_charges_due_date ON financial.charges (((metadata->>'due_date')::timestamptz)) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_charges_amount ON financial.charges (((metadata->>'amount')::numeric)) WHERE deleted_at IS NULL;

-- Calendar: appointments
CREATE INDEX IF NOT EXISTS idx_appointments_agent ON calendar.appointments ((metadata->>'agent_id')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_appointments_lead ON calendar.appointments ((metadata->>'lead_id')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_appointments_property ON calendar.appointments ((metadata->>'property_id')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_appointments_status ON calendar.appointments ((metadata->>'status')) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_appointments_date ON calendar.appointments (((metadata->>'date')::timestamptz)) WHERE deleted_at IS NULL;
```

Sem alterações em RLS — políticas atuais (`tenant_id = auth.jwt()->'app_metadata'->>'tenant_id'`) já cobrem essas queries.

---

## Phase 3 — MCP: Novas Tools Especializadas

**Arquivo único:** [toca-mcp/main.go](toca-mcp/main.go) — adicionar tools no bloco `READ TOOLS` (linha 264+) seguindo o padrão `toolWithMeta(...)` (linha 185).

Reutilizar helpers existentes: `makeGatewayRequest` (linha 36), `applyDryRun` (linha 108), `requireMinRole` (linha 137), `toolWithMeta` (linha 185).

**Novas tools (read-only, `minRole="user"`, propagam JWT/tenant via `makeGatewayRequest`):**

| Tool | Domain | Endpoint | Params principais |
|---|---|---|---|
| `search_brokers` | crm | `GET /api/v1/brokers?search=...` | search, specialty, region, active, paused, role, is_priority, limit, offset |
| `get_broker_by_id` | crm | `GET /api/v1/brokers/{id}` | id |
| `get_lead_by_email` | crm | `GET /api/v1/leads/by-email/{email}` | email |
| `get_lead_by_phone` | crm | `GET /api/v1/leads/by-phone/{phone}` | phone |
| `get_lead_by_display_id` | crm | `GET /api/v1/leads/by-display-id/{display_id}` | display_id |
| `search_deals` | deals | `GET /api/v1/deals?...` | status, type, min_value, max_value, property_id, property_address, party_name, party_email, lead_id, broker_id, created_from, created_to, search, limit, offset |
| `search_charges` | finance | `GET /api/v1/charges?...` | customer_id, customer_name, deal_id, status, min_amount, max_amount, due_from, due_to, payment_method, limit, offset |
| `search_transactions` | finance | `GET /api/v1/transactions?...` | category, type, min_amount, max_amount, date_from, date_to, status, description, limit, offset |
| `search_transfers` | finance | `GET /api/v1/transfers?...` | broker_id, status, min_amount, max_amount, date_from, date_to, limit, offset |
| `search_invoices` | finance | `GET /api/v1/invoices?...` | customer_id, customer_name, status, min_amount, max_amount, issued_from, issued_to, limit, offset |
| `search_appointments` | calendar | `GET /api/v1/appointments?...` | agent_id, lead_id, property_id, status, type, priority, client_name, agent_name, start_date, end_date, search, limit, offset |
| `get_appointment_by_id` | calendar | `GET /api/v1/appointments/{id}` | id |

**Atualizar tools existentes (adicionar parâmetros):**
- `search_leads` (linha 274): adicionar **todos** os filtros novos da seção 1.3 — `display_id`, `email`, `phone`, `account_id`, `contract_id`, `source`, `status_in`, `tag`, `qualified`, `assigned_broker_id`, `unassigned`, `assigned_from/to`, `expires_before/after`, `escalation_level_min`, `roulette_retries_min`, `tier_id`, `created_from/to`, `updated_from/to`, `last_interaction_from/to`, `stale_days`, `property_id`, `captacao_property_id`, `owner_lead_id`, `is_captacao`, `interest_type`, `interest_location`, `interest_min_price`, `interest_max_price`, `interest_bedrooms_min`, `interest_bathrooms_min`, `interest_parking_min`, `interest_area_min`, `interest_area_max`, `note_search`. Manter `limit`/`offset`.
- `search_properties` (linha 316): adicionar `neighborhood`, `city`, `state`, `zip_code`, `address`, `owner_id`, `interested_lead_id`, `capturing_broker_id`, `min_bedrooms`, `min_bathrooms`, `min_area`, `max_area`, `available_for`
- `get_brokers` (linha 603): manter como atalho de listagem; adicionar nota na descrição apontando para `search_brokers`

**Não criar tools novas para `search_anything`** (decisão do usuário).

---

## Phase 4 — Suitee Intelligence: Atualização de Prompt

**Arquivo:** [toca-ai/internal/service/prompt_builder.go](toca-ai/internal/service/prompt_builder.go) — função `SystemPrompt` (linha 31)

A lista de tools já é injetada dinamicamente (linhas 45-58 — `Ferramentas disponíveis nesta sessão`) e `summarizeToolsByDomain` (linha 138) já agrupa por domínio. As novas tools aparecerão automaticamente lá. **Adicionar 3 ajustes pontuais:**

1. **Bloco de orientação para descoberta de entidades** (entre as regras existentes, antes de “Não invente números”): listar a regra-chave de quando usar search vs. get_by_id:
   > “Quando o usuário citar nome, email, telefone, valor, endereço, bairro, cidade ou outro campo de domínio, use a tool `search_*` correspondente; só use `get_*_by_id` se já tiver o ID exato vindo de chamada anterior.”

2. **Mapping explícito de intenções** (poucas linhas, em tabela markdown no prompt):
   - “buscar/encontrar/achar corretor por nome/região/especialidade” → `search_brokers`
   - “lead por nome/email/telefone/origem/tag” → `search_leads`
   - “lead com email/telefone/ID exato” → `get_lead_by_email` / `get_lead_by_phone` / `get_lead_by_display_id`
   - “lead sem contato há X dias / com SLA estourado / sem corretor” → `search_leads` (`stale_days`, `expires_before`, `unassigned`)
   - “lead que quer apartamento em Pinheiros até 800k” → `search_leads` (`interest_type`, `interest_location`, `interest_max_price`)
   - “lead de captação / vinculado a imóvel X” → `search_leads` (`is_captacao`, `property_id`)
   - “lead com nota mencionando Y” → `search_leads` (`note_search`)
   - “negócio com valor X / negócio do lead Y / negócio na rua Z” → `search_deals`
   - “imóvel em bairro/cidade/rua/com proprietário” → `search_properties`
   - “cobrança em atraso / fatura do cliente / repasse do corretor” → `search_charges`/`search_invoices`/`search_transfers`
   - “agenda do corretor / visita do lead na data” → `search_appointments`

3. **Política de paginação** (1 linha): “Search tools retornam até 10 resultados por padrão; aumente `limit` (até 50) quando o usuário pedir lista ampla; nunca exponha IDs internos no texto final.”

Manter as regras atuais de `suitee_action` (write tools) e formato de cards intactas.

**Logging de tool calls:** A tabela `ai.tool_invocations` (em `supabase/migrations/20260426120000_create_ai_tool_invocations.sql`) já registra args/result/duration — sem mudanças.

---

## Phase 5 — Permissões

**Arquivo:** [pkg/auth/permission_catalog.go](pkg/auth/permission_catalog.go)

Os endpoints novos são extensões de rotas já catalogadas — **não há permissão nova a criar**. A propagação atual já cobre:
- `search_brokers` → `brokers:read` (admin, gestor, operacoes)
- `search_deals` → `deals:read` (admin, gestor, corretor, operacoes)
- `search_leads` → `leads:read` (admin, gestor, corretor, marketing)
- `search_properties` → `properties:read` (admin, gestor, corretor, operacoes, marketing)
- `search_charges`/`search_invoices`/`search_transfers`/`search_transactions` → `charges:read` / `transactions:read` etc. (já existentes)
- `search_appointments` → `calendar:read` ou equivalente já existente

No MCP (`toolWithMeta`), todas as novas tools entram com `minRole="user"`, `readOnly=true`, `destructive=false`. O `OnAfterListTools` hook (linha 226) já filtra por `x-min-role`. RBAC fino acontece downstream no gateway via `auth.RequirePermission`.

---

## Files Críticos (resumo)

**Backend (Go):**
- `toca-crm/internal/repository/broker_postgres.go` — adicionar `Search`
- `toca-crm/internal/api/v1/handlers/broker_handler.go` — estender `List`
- `toca-crm/internal/domain/broker/broker.go` — `BrokerFilter`
- `toca-crm/internal/repository/lead_postgres.go` — refatorar `List` para `LeadFilter` + adicionar `GetByEmail`, `GetByPhone`, `GetByDisplayID`
- `toca-crm/internal/api/v1/handlers/lead_handler.go` — handlers para `/by-email/`, `/by-phone/`, `/by-display-id/` + leitura de novos params
- `toca-crm/internal/domain/lead/repository.go` — `LeadFilter` struct + interface
- `toca-crm/internal/api/v1/routes/routes.go` — novas rotas `/leads/by-*`
- `toca-deal/internal/repositories/deal_postgres.go` — refatorar `list()` com filtros
- `toca-deal/internal/api/v1/handlers/deal_handler.go`
- `toca-deal/internal/services/deal_service.go`
- `toca-core/internal/repository/property_postgres.go` — estender `GetAll`
- `toca-core/internal/domain/property/property.go` — campos novos em `PropertyFilter`
- `toca-financial/internal/repository/*.go` — `charge_postgres.go`, `transaction_postgres.go`, `transfer_postgres.go`, `invoice_postgres.go`
- `toca-financial/internal/api/v1/handlers/*_handler.go` — estender `List`
- `toca-calendar/internal/api/v1/handlers/appointment_handler.go` — formalizar params extras
- `toca-calendar/internal/repository/appointment_postgres.go`

**MCP (Go):**
- `toca-mcp/main.go` — adicionar 12 tools novas (search_brokers, get_broker_by_id, get_lead_by_email, get_lead_by_phone, get_lead_by_display_id, search_deals, search_charges, search_transactions, search_transfers, search_invoices, search_appointments, get_appointment_by_id) + estender 2 (search_leads, search_properties)

**SQL:**
- `supabase/migrations/20260429120000_search_indexes.sql` — novo

**Prompt:**
- `toca-ai/internal/service/prompt_builder.go` — 3 ajustes na função `SystemPrompt`

---

## Verificação (end-to-end)

1. **Build & migration**
   ```bash
   make build              # build dos serviços
   supabase db reset       # ou apply migration nova localmente
   docker-compose up -d
   ```

2. **Smoke tests dos endpoints novos** (cada serviço respondendo via gateway):
   ```bash
   # Brokers — busca por nome
   curl -H "Authorization: Bearer $JWT" -H "X-Tenant-Id: $TENANT" \
     "http://localhost:8080/api/v1/brokers?search=Joao&active=true&limit=5"

   # Deals — valor entre 500k e 1M
   curl -H "Authorization: Bearer $JWT" -H "X-Tenant-Id: $TENANT" \
     "http://localhost:8080/api/v1/deals?min_value=500000&max_value=1000000&status=NEGOTIATION"

   # Properties — bairro Pinheiros
   curl -H "Authorization: Bearer $JWT" -H "X-Tenant-Id: $TENANT" \
     "http://localhost:8080/api/v1/properties?neighborhood=Pinheiros&city=Sao+Paulo"

   # Charges — atrasadas do cliente X
   curl -H "Authorization: Bearer $JWT" -H "X-Tenant-Id: $TENANT" \
     "http://localhost:8080/api/v1/charges?customer_name=Silva&status=overdue"
   ```

3. **MCP discovery** (verifica que as tools novas aparecem com `x-min-role` correto):
   ```bash
   curl -H "Authorization: Bearer $JWT" \
     http://localhost:8090/mcp/list-tools | jq '.tools[] | select(.name | startswith("search_"))'
   ```

4. **Index plan check** (confirmar que ILIKE usa o index funcional):
   ```sql
   EXPLAIN ANALYZE
   SELECT metadata FROM crm.brokers
   WHERE tenant_id = '...' AND deleted_at IS NULL
     AND LOWER(metadata->>'Name') LIKE 'joao%';
   ```
   Esperar `Index Scan using idx_brokers_name_lower`.

5. **Suitee end-to-end** via UI/API do toca-ai:
   - “Buscar corretor João Silva” → deve invocar `search_brokers`
   - “Lead com email maria@exemplo.com” → `get_lead_by_email`
   - “Leads sem contato há 7 dias e sem corretor” → `search_leads` (`stale_days=7`, `unassigned=true`)
   - “Lead querendo apartamento em Pinheiros até 800k” → `search_leads` (`interest_type=APARTMENT`, `interest_location=Pinheiros`, `interest_max_price=800000`)
   - “Leads do portal ZAP em negociação” → `search_leads` (`source=ZAP_IMOVEIS`, `status_in=NEGOTIATION,PROPOSAL`)
   - “Quais negócios entre 500k e 1M estão em negociação?” → `search_deals`
   - “Imóveis no bairro Pinheiros até 800k” → `search_properties`
   - “Cobranças em atraso da Maria Santos” → `search_charges`
   - “Visitas do corretor X na próxima semana” → `search_appointments`
   - Conferir em `ai.tool_invocations` que `tool_name`, `args` e `success` foram registrados.

6. **RBAC** — repetir uma das chamadas com JWT de role `cliente` (sem `brokers:read`); deve retornar 403 e a tool sumir do `list-tools`.