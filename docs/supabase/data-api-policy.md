# Política da Data API (PostgREST) e GraphQL — decisão P2-09

**Decisão (03/10/2026): desabilitar a Data API (PostgREST/REST) e o GraphQL
no projeto hospedado.** Nenhum consumidor usa essas superfícies: todo o
tráfego da aplicação passa pelo gateway (`api-*.suitee.com.br`), o frontend
não carrega supabase-js (`check-frontend-env` trava isso) e o schema
`public` não contém tabelas de negócio.

## Por que desabilitar em vez de permitir schemas explícitos

1. **Superfície zero > superfície mínima.** Os grants explícitos do
   changelog de 30/10/2026 protegem tabelas novas em `public`, mas o
   PostgREST continua respondendo em `/rest/v1/` e o GraphQL em
   `/graphql/v1` — endpoints sem consumidor são superfície de ataque e de
   ruído de auditoria.
2. **As tabelas de negócio vivem em schemas próprios** (`core`, `crm`,
   `deal`, `financial`, `signature`…) que nunca entraram em `api.schemas`.
   Permitir schemas explícitos exigiria manter uma allowlist viva e
   sincronizada com cada schema novo — custo sem benefício.
3. **Reversível em minutos.** Reabilitar é um toggle no Dashboard; o
   custo de reverter a decisão é desprezível se um consumidor legítimo
   (ex.: BI via PostgREST com service_role) surgir no futuro.

## Estado verificado no projeto hospedado do beta (03/10/2026)

| Superfície | Probe | Resultado |
|---|---|---|
| REST `/rest/v1/` (service_role) | `GET /rest/v1/` | `200` — PostgREST **ativo** |
| REST `/rest/v1/` (anon) | `GET /rest/v1/` | `401` "Invalid API key" (root exige service_role) |
| GraphQL `/graphql/v1` | `POST {__typename}` | `200` — GraphQL **ativo** |

## Ação no projeto hospedado (manual — exige Dashboard)

1. Supabase Dashboard → **Project Settings → API**.
2. Em **API Settings**: desmarcar **"Enable Data API"** (PostgREST) e
   desmarcar **"Enable GraphQL"** (pg_graphql), se exposto.
3. Salvar.

> Sem token da Management API no host do beta (mesma limitação do P1-15),
> o toggle é um passo de Dashboard documentado aqui; o estado atual foi
> capturado em `docs/operations/evidence/supabase-data-api-2026-10-03.md`.

## Verificação (deve falhar fechado)

```bash
# REST: com a Data API desligada o endpoint não responde mais 200
curl -s -o /dev/null -w "%{http_code}\n" "$SUPABASE_URL/rest/v1/" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"
# Esperado: 404 (rota removida) — não 200

# GraphQL: idem
curl -s -o /dev/null -w "%{http_code}\n" -X POST "$SUPABASE_URL/graphql/v1" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Content-Type: application/json" \
  -d '{"query":"{__typename}"}'
# Esperado: 404 — não 200
```

## Não-regressão (deve continuar funcionando)

- Login, registro, convites e OTP (toca-auth via gateway).
- Migrations e acesso direto por conexão (`SUPABASE_DB_URL`,
  `DATABASE_URI`) — o changelog e este toggle não afetam conexões diretas.

## Config local

`supabase/config.toml` → `[api] enabled = false` (ambiente local alinhado
com a decisão; nada no app lê o PostgREST local).

## Rollback

Reabilitar os toggles no Dashboard (reversível em minutos). Se um
consumidor legítimo aparecer, reavaliar com allowlist de schemas
explícitos — registrar a justificativa neste documento antes de reabrir.

## Prazo

A mudança de comportamento do Supabase alcança projetos existentes em
**30/10/2026** ([changelog 45329](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)).
A decisão registrada aqui cobre o prazo; o toggle do Dashboard pode ser
feito a qualquer momento antes ou depois, sem exposição adicional (não há
tabelas de negócio em `public`).
