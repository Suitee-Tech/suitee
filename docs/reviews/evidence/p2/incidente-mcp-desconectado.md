# Incidente: "Servidor MCP desconectado" no painel de IA

**Data:** 2026-09-19 (relatado pelo usuário com screenshot da tela inicial do CRM).
**Sintoma:** o painel *Suitee Intelligence* mostra **Ferramentas do sistema** com o
aviso "O servidor de ferramentas (MCP) não está acessível agora. O chat funciona,
mas ações com dados do sistema estão indisponíveis." e nenhuma ferramenta
listada. No log do `toca-ai`: `GET /api/v1/ai/tools → 503`.
**Módulo tocado:** configuração do stack (`docker-compose.yml`, serviço `toca-mcp`).

## 1. Causa raiz

```
toca-ai  →  GET /api/v1/ai/tools
            └─ mcp.Connect(...)  Authorization: Bearer <JWT do usuário>
                 → toca-mcp:8090/mcp/sse  → 401 "authorization required"
"mcp connect failed after 3 attempts: authorization required"
```

O `toca-mcp` **não tinha** `SUPABASE_URL` (nem `SUPABASE_JWKS_URL`) no stack local.
Como `jwksURLFromEnv()` deriva o JWKS de `SUPABASE_URL` e o `/mcp` passou a usar o
mesmo `pkgAuth.Middleware` dos outros serviços no endurecimento do **P0/C7** desta
revisão, o `pkgAuth.InitJWKS("")` falhava e o grupo `/mcp/*` respondia **401 a
toda** requisição autenticada: a lista de ferramentas ficava vazia e o painel
anunciava "desconectado".

É uma **regressão de ambiente causada pelo próprio endurecimento**: o
`docker-compose.prod.yml` já passava `SUPABASE_URL` para o `toca-mcp` (produção
nunca quebrou); o `docker-compose.yml` local, não. O `toca-mcp` era o **único**
serviço do stack local que inicializa JWKS sem receber a configuração do Supabase
— a auditoria dos 27 serviços do compose confirma os demais com `SUPABASE_URL`
(`gateway` e `toca-ocr` não usam JWKS).

## 2. Correção

```yaml
  toca-mcp:
    environment:
      - GATEWAY_URL=http://gateway:8080
      # As rotas /mcp/* validam o JWT com o middleware dos outros serviços (P0/C7):
      # sem a URL do Supabase o InitJWKS falha e o grupo inteiro responde 401.
      - SUPABASE_URL=${SUPABASE_URL:?SUPABASE_URL_required}
```

Container recriado; boot passa a registrar `JWKS initialized successfully`
(`http://host.docker.internal:54321/auth/v1/.well-known/jwks.json`) e
`instrumentando ferramentas: 56`.

## 3. Verificação de runtime

`scripts/review/incidente_mcp_desconectado_probe.sh` (identidade descartável com o
mesmo account/tenant/perfil do usuário; transcrição:
`incidente-mcp-probe.txt`):

| Requisição | Antes | Depois |
| --- | --- | --- |
| `GET :8090/mcp/sse` sem token | 401 | **401** (falha fechada preservada) |
| `GET :8090/mcp/sse` com token | 401 | **200** `text/event-stream` |
| `GET /api/v1/ai/tools` (gateway) | **503** `mcp_connected:false`, `error:"authorization required"` | **200** `mcp_connected:true`, **56 ferramentas** |

O usuário de probe foi removido ao fim. O painel volta a listar as ferramentas ao
reabrir (o frontend consulta `/ai/tools` quando o painel abre) — **não** exige
reload da página nem rebuild do frontend.

## 4. Prova no protocolo MCP (listar não é executar)

`scripts/review/incidente_mcp_tool_probe.sh` faz o handshake completo que o
`toca-ai` faz por mensagem — `initialize` → `tools/list` → `tools/call` — direto
no `toca-mcp` (transcrição: `incidente-mcp-tool-probe.txt`):

| Passo | Resultado |
| --- | --- |
| `GET /mcp/sse` com token | sessão `e4966cf1-…` |
| `initialize` | `serverInfo: {name: toca-mcp, version: 1.0.0}` |
| `tools/list` | **56 ferramentas** (com `_meta.x-domain` / `x-min-role` por ferramenta) |
| `tools/call get_brokers` | `{"success":true,"message":"Brokers retrieved successfully","data":[{"id":"8caad438…","name":"Juliana Cabral", …}]}` |

Ou seja: a sessão autentica, a listagem chega completa **e a ferramenta executa
de verdade** (o resultado vem do gateway, com dados do tenant). O erro anterior
("authorization required") acontecia antes de qualquer chamada de ferramenta.

## 5. Invariante de CI (o defeito não volta pelo mesmo caminho)

`scripts/check-jwks-service-env` (ligado ao `make check` como `check-jwks-env`):
para **cada serviço cujo código Go chama `InitJWKS`**, o bloco de mesmo nome no
`docker-compose.yml` precisa definir `SUPABASE_URL` ou `SUPABASE_JWKS_URL`
(direto ou herdado por âncora YAML). Hoje: `ok (12 serviços inicializam JWKS,
todos com configuração do Supabase)`.

Prova por mutação (`incidente-mcp-invariante.txt`): removendo o
`SUPABASE_URL` do `toca-mcp` — exatamente a configuração do incidente — o checker
falha apontando o serviço; restaurado, volta a `ok`.

## 6. Ruído de log que escondia a queda real

Com o MCP de pé, cada fim de request do painel gerava
`ERROR mcp stream sse caiu: context canceled` no `toca-ai`: o SDK reporta o
**fechamento que nós mesmos pedimos** (`defer session.Close()` no handler) pelo
mesmo hook da queda real, e o log tratava os dois como falha. Corrigido com um
marcador de fechamento intencional na sessão
(`streamLossIsAnAlarm`, `toca-ai/internal/services/mcp_client.go`):

| Situação | Antes | Depois |
| --- | --- | --- |
| Fim de request fecha a sessão | `ERROR mcp stream sse caiu: context canceled` | `INFO mcp sessão encerrada pelo handler` |
| Queda real do stream | `ERROR mcp stream sse caiu` | `ERROR mcp stream sse caiu` (inalterado) |

Teste: `TestMCPSessionCloseIsNotTreatedAsStreamLoss`; verificado também no
runtime (log do `toca-ai` após o probe). Suíte do `toca-ai` verde.

## 7. Continuação registrada

O **rate limit do gateway** (`/ai/*`, janela de 60s por IP) fez a segunda
execução do probe responder 429; não é defeito — o probe foi repetido após a
janela. Vale um teste de contrato do próprio limite, que hoje não existe.
