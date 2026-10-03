# Evidência: Data API e GraphQL no projeto hospedado do beta (2026-10-03)

Projeto: `ubmfdrpghhfepziroxow.supabase.co`.

Probes executados do host do beta (`root@177.7.63.203`), com as chaves do
`.env.beta` (nunca trafegadas para fora do host):

| Probe | Resultado |
|---|---|
| `GET /rest/v1/` com service_role | **200** — PostgREST ativo |
| `GET /rest/v1/` com anon | 401 "Invalid API key" (root exige service_role) |
| `POST /graphql/v1` `{__typename}` com anon | **200** — GraphQL ativo |

**Decisão P2-09:** desabilitar ambos (PostgREST e GraphQL) no Dashboard
(Project Settings → API) — procedimento e racional em
[`docs/supabase/data-api-policy.md`](../../supabase/data-api-policy.md).

O toggle do Dashboard é manual (o host não tem token da Management API —
mesma limitação do P1-15). Após o toggle, repetir os probes acima e
esperar **404** em ambos.
