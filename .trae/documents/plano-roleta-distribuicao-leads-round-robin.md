# Plano — Revisão e correção da Roleta (Round-robin) de Leads

## Summary
Este plano cobre a **análise e revisão ponta a ponta** da roleta **round-robin** de distribuição de leads entre corretores, garantindo:

1) **Configuração** correta (pools por etapa, ponteiro/índices, simulação persistente).  
2) **Algoritmo** correto (elegibilidade, fairness, concorrência e fallback).  
3) **Permissões** coerentes (quem pode configurar/simular/auditar) e mitigação de risco do *internal key*.  

Escopo: branch `develop`, entradas múltiplas (CRM/UI, API interna, forms/webhooks via portal).

---

## Current State Analysis

### Fluxos de entrada (múltiplos)
- CRM/UI cria lead via `POST /api/v1/leads` no toca-crm:  
  - [toca-crm/internal/api/v1/handlers/lead_handler.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/api/v1/handlers/lead_handler.go)
- Integrações internas (service-to-service) chamam endpoints via *internal key*:  
  - [pkg/auth/middleware.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/pkg/auth/middleware.go)
- Forms/webhooks chegam via toca-portal e são “convertidos” em lead no CRM:  
  - [toca-portal/internal/api/v1/handlers/webhook_handler.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-portal/internal/api/v1/handlers/webhook_handler.go)  
  - [toca-portal/internal/service/webhook_service.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-portal/internal/service/webhook_service.go)

### Distribuição (roleta) atual
1. `LeadService.Create` publica `lead.created`.  
2. O próprio toca-crm consome `lead.created` e tenta atribuir corretor se o lead ainda estiver sem `AssignedBrokerID`.  
3. O serviço escolhe um corretor elegível e tenta atribuir de forma idempotente.  

Arquivos principais:
- Serviço (algoritmo + elegibilidade + simulação + assign):  
  - [toca-crm/internal/service/lead_roulette_service.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/service/lead_roulette_service.go)
- Persistência/config (ponteiro CAS no Postgres):  
  - [toca-crm/internal/repository/roulette_postgres.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/repository/roulette_postgres.go)
- Atribuição condicional (idempotência):  
  - [toca-crm/internal/repository/lead_postgres.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/repository/lead_postgres.go)

Documentação existente (confirma expectativa de “simulate persist” avançar ponteiro):
- [docs/domain/leads-roulette.md](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/docs/domain/leads-roulette.md)

### Configurações e permissões
- Config da roleta em `crm.roulette_configs` (JSONB metadata) e histórico/auditoria via tabelas dedicadas:  
  - [supabase/migrations/20231026000000_init_jsonb_pilot.sql](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/supabase/migrations/20231026000000_init_jsonb_pilot.sql)  
  - [supabase/migrations/20260421120000_finalize_jsonb_rls.sql](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/supabase/migrations/20260421120000_finalize_jsonb_rls.sql)
- Rotas e guardas de permissão (GET/PUT/simulate/history/audit):  
  - [toca-crm/internal/api/v1/routes/routes.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/api/v1/routes/routes.go)
- Catálogo de permissões:  
  - [pkg/auth/permission_catalog.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/pkg/auth/permission_catalog.go)

### Principais gaps identificados (impacto funcional/segurança)
1) **Simulação persistente pode não avançar o ponteiro** (CAS com `expected` incorreto) ⇒ “persist=true” aparenta funcionar mas não efetiva mudança.  
2) **Chaves de estágio** (`stage_broker_pools`) dependem de `ToUpper` no lookup, mas não são normalizadas ao salvar ⇒ pools por etapa podem “falhar” e cair no fallback (`active_brokers`).  
3) **Fallback em falha de CAS** pode ignorar elegibilidade (paused/capacidade/horário/region/specialty) ⇒ atribuições incorretas.  
4) **Fairness** em `load_balance` (empates) pode favorecer sempre os primeiros corretores.  
5) Repo de config pode mascarar erro de DB retornando defaults em qualquer erro ⇒ desliga roleta “silenciosamente”.  
6) *Internal key* injeta permissão “admin” ⇒ blast-radius alto caso a chave vaze.

---

## Proposed Changes

> Abaixo, mudanças **decisão-completa** (o executor não precisa escolher alternativas durante a implementação).

### 1) Corrigir `SimulateRoulette(... persist=true)` para avançar ponteiro corretamente
**Objetivo:** alinhar com a doc (“persistente avança ponteiro”) e garantir consistência com CAS no DB.  
**Arquivo:**  
- [toca-crm/internal/service/lead_roulette_service.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/service/lead_roulette_service.go)

**Como:**
- No loop de simulação, capturar `expectedBefore := currentIndex(cfg, stage)` **antes** de alterar índices localmente.
- Chamar `SetIndexCAS(tenantID, stage, expectedBefore, idx)` com `expectedBefore`.
- Atualizar o `cfg.StageLastIndex[stage]` local **somente quando** o CAS retornar `ok=true` (para o retorno refletir o estado persistido).
- Se CAS falhar, fazer `refetch` da config e recalcular o próximo candidato (mantendo semântica de “persist” real).

### 2) Normalizar chaves de estágio na atualização da configuração
**Objetivo:** evitar erro por `stage_broker_pools` chegar como `"new"` e o lookup esperar `"NEW"`.  
**Arquivos:**
- [toca-crm/internal/service/lead_roulette_service.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/service/lead_roulette_service.go)

**Como:**
- No `UpdateConfig`, normalizar keys de:
  - `StageBrokerPools` para `strings.ToUpper(strings.TrimSpace(k))`
  - `StageLastIndex` para o mesmo padrão (para consistência).
- Na leitura (`GetConfig`), manter o comportamento de retornar as chaves já normalizadas (sem tentativa de “auto-migração” silenciosa).

### 3) Hardening de concorrência e fallback sem furar elegibilidade
**Objetivo:** nunca atribuir corretor não-elegível, mesmo sob concorrência/contensão.  
**Arquivos:**
- [toca-crm/internal/service/lead_roulette_service.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/service/lead_roulette_service.go)
- (se necessário) [toca-crm/internal/repository/roulette_postgres.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/repository/roulette_postgres.go)

**Como (decisão):**
- Remover o fallback que usa `rouletteRepo.NextBroker(...)` **sem revalidação**.
- Substituir por:
  1. `maxAttempts := 10`
  2. Para cada tentativa:
     - `cfg := GetConfig(tenantID)`
     - `candidate, idx := pickBroker(cfg, stage, brokers, loads, lead)`
     - se `candidate == ""` ⇒ registrar auditoria “no_eligible_brokers” e sair sem atribuir
     - `ok := SetIndexCAS(expectedBefore, idx)`; se `ok`, seguir com `AssignBrokerIfUnassigned`
  3. Se após `maxAttempts` não conseguiu CAS, registrar auditoria “cas_exhausted” e sair sem atribuir (não forçar assign).

### 4) Melhorar fairness no `load_balance` (tie-break por ponteiro)
**Objetivo:** quando cargas empatarem, rotacionar para reduzir viés para o “primeiro” broker do array.  
**Arquivo:**  
- [toca-crm/internal/service/lead_roulette_service.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/service/lead_roulette_service.go)

**Como:**
- Calcular `minLoad`.
- Percorrer candidatos em ordem circular a partir de `startIndex+1` e escolher o **primeiro** com `load == minLoad` que também seja elegível.

### 5) Parar de mascarar erros de banco como “defaults”
**Objetivo:** não esconder falhas operacionais e evitar comportamento fantasma.  
**Arquivo:**  
- [toca-crm/internal/repository/roulette_postgres.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/repository/roulette_postgres.go)

**Como:**
- Em `GetConfig`, tratar:
  - `sql.ErrNoRows` ⇒ retornar defaults
  - qualquer outro `err` ⇒ **propagar erro** para o serviço (que deve logar e abortar atribuição com auditoria adequada).

### 6) Revisar permissões e reduzir blast-radius do *internal key*
**Objetivo:** impedir que *internal key* tenha privilégios equivalentes a “admin” (principalmente para endpoints de roleta/auditoria).  
**Arquivos:**
- [pkg/auth/middleware.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/pkg/auth/middleware.go)
- [toca-crm/internal/api/v1/routes/routes.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/api/v1/routes/routes.go)

**Decisão (implementação):**
- *Internal key* deve autenticar como **role/service** (não admin).
- Rotas sensíveis:
  - `PUT /leads/roulette`, `POST /leads/roulette/simulate`, `GET /leads/roulette/audit` devem exigir **JWT com permissões** (não aceitar internal key).
- Rotas necessárias para integrações:
  - `POST /leads` pode aceitar internal key, mas somente com permissões mínimas (`leads:write`).

---

## Assumptions & Decisions
- A regra principal de distribuição desejada é **round-robin**.
- O escopo é **configuração + algoritmo**, com entradas múltiplas (CRM/UI + API interna + forms/webhooks).
- A simulação com `persist=true` **deve avançar o ponteiro** (conforme documentação em `docs/domain/leads-roulette.md`).
- Em caso de concorrência/contensão e impossibilidade de CAS após tentativas, a decisão é **não forçar atribuição** (preferir “unassigned + auditoria”), pois manter elegibilidade é requisito.
- Pools por etapa devem ser **case-insensitive** na entrada, mas **normalizados** internamente para maiúsculas.

---

## Verification (como validar que está correto)

### Testes automatizados (backend)
1. Rodar testes de serviço/integrados existentes e adicionar novos cobrindo:
   - `SimulateRoulette(persist=true)` avança `StageLastIndex` no DB.
   - Pools por etapa funcionam com keys `"new"` e `"NEW"`.
   - Fallback nunca atribui para broker `Paused` / fora do horário / acima da capacidade.
   - `load_balance` com empate não “gruda” sempre no primeiro broker.
2. Arquivo(s) de referência:
   - [toca-crm/internal/service/lead_roulette_integration_test.go](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toca-crm/internal/service/lead_roulette_integration_test.go)

### Testes E2E (frontend)
- Rodar o teste existente de pipeline da roleta:
  - [toka/e2e/roulette-pipeline.spec.ts](computer:///sessions/69eb1aa113bf1d23af6e6e1b/workspace/toka/e2e/roulette-pipeline.spec.ts)

### Verificações manuais (mínimas)
1. `PUT /api/v1/leads/roulette` com `stage_broker_pools` usando chaves minúsculas deve funcionar (pool por etapa aplicado).  
2. `POST /api/v1/leads/roulette/simulate` com `persist=true` deve mudar o ponteiro observado em `GET /api/v1/leads/roulette`.  
3. Chamar endpoints sensíveis com *internal key* deve falhar; com JWT + permissão correta deve passar.

