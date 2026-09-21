# Incidente: "Não foi possível carregar as conversas" no portal (500 em `/client-portal/channels`)

**Data:** 2026-09-19 (relatado pelo usuário com screenshot do portal + console).
**Sintoma:** a tela **Mensagens** do portal do cliente mostra erro; no console,
`GET /api/v1/client-portal/channels → 500`, além de `GET /api/v1/auth/me → 401`.

## Causa raiz

O log do `toca-comm` (com o `request_id` do ClientError) mostrou o erro real,
que o sanitizador do M17 escondia do cliente — de propósito:

```
{"level":"ERROR","msg":"http.internal_error","error":"ERROR: operator does not exist: uuid = text (SQLSTATE 42883)",
 "path":"/api/v1/comm/internal/channels","method":"GET"}
```

A consulta da listagem de canais (endurecida no P1/A3) usava um parâmetro de
texto comparado direto com a coluna `uuid`:

```sql
AND ($1 = '' OR tenant_id = $1)      -- tenant_id é UUID em produção
```

O pool do `pkg/database` roda em `QueryExecModeExec`: o `string` de Go é enviado
com OID **text**, e o Postgres não tem operador `=` entre `uuid` e `text` — o erro
acontece no *planejamento* da query, independentemente do valor. Ou seja: a
listagem de canais do portal estava quebrada para qualquer cliente, com tenant
vazio ou preenchido (o caminho do toca-deal passa o tenant do negócio; o
caminho do JWT passa vazio).

O harness de QA escondia o problema: `channel_tenant_scope_p1_test.go` criava
`tenant_id TEXT` no banco descartável, então a comparação texto×texto passava.
Em produção a coluna é `uuid`.

## Correção

```sql
AND ($1 = '' OR tenant_id = NULLIF($1, '')::uuid)
```

O cast explícito resolve os dois casos: com tenant vazio o `NULLIF` produz NULL
(nenhum erro de cast, sem recorte) e com tenant preenchido compara uuid×uuid.
Também foi corrigido o **harness**, que agora recria as tabelas com os tipos de
produção (`tenant_id UUID` em `comm.channels`, `crm.leads`, `crm.brokers`).

## Testes que falham antes e passam depois

`toca-comm/internal/repository/channel_tenant_scope_p1_test.go`
(`TestCommP1ChannelTenantScope`, banco descartável `toca_review_qa_comm_p1`):

| Subteste | Antes (SQL antigo) | Depois |
| --- | --- | --- |
| listagem por participante **com** tenant (caminho do toca-deal) | `42883 uuid = text` | 1 canal, sem vazamento |
| listagem por participante **sem** tenant (caminho do cliente do portal) | `42883 uuid = text` | 2 canais (por participação) |

Prova por mutação: removendo o cast, o teste volta a falhar com o erro exato de
produção; restaurando, fica verde.

## Verificação de runtime

Container do `toca-comm` reconstruído; a mesma rota que respondia 500 responde
200 com dados reais:

```
docker exec toca-toca-comm-1 wget -qO- --header="X-Internal-Key: …" \
  "http://127.0.0.1:8086/api/v1/comm/internal/channels?tenant_id=<tenant real>&participant=<participante real>"
→ HTTP/1.1 200 OK  {"success":true,"message":"Channels retrieved successfully", …}
```

## Sobre o `401` em `/auth/me`

É o estado de sessão do navegador (token expirado sem refresh válido) e não tinha
relação com o 500 — mas levou a um refinamento do M18: o *hint* de sessão do
portal **não pode** decidir se a sessão é restaurável, porque ele não existia
antes da mudança (sessão antiga/aba nova → cookie válido e hint ausente → o
cliente ficava na tela de login). O hint virou apenas marcador; quem manda é o
cookie HttpOnly, tentado uma vez por 401 em rota protegida
(`shouldRefreshPortalRequest`, exportado e testado).
