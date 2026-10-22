# Incidente — webhook Clicksign desativado em produção

Data: 21/10/2026. Assinatura de contratos parada porque a Clicksign desativou o
hook após 10 dias de falhas de entrega.

## Diagnóstico

| Verificação | Resultado |
| --- | --- |
| URL configurada no painel | `https://app.suitee.com.br/webhooks/clicksign` |
| `POST` nessa URL, antes da correção | **405 Not Allowed** (nginx do frontend) |
| `POST` em `https://api.suitee.com.br/webhooks/clicksign` | Chega ao handler; **403** apenas por allowlist de IP do teste |
| Logs do `toca-signature` | Nenhuma entrega real da Clicksign; só os probes de diagnóstico |
| Allowlist de produção | `34.204.113.69` (Clicksign produção) e `3.232.199.65` (sandbox) — correta |

**Causa raiz:** o domínio do app serve o SPA e não tinha proxy para
`/webhooks/clicksign`. A Clicksign batia no nginx do frontend, recebia 405 e,
após 10 dias, desativou o canal. O endpoint canônico da API sempre esteve certo
(`https://api.suitee.com.br/webhooks/clicksign`), mas o painel apontava para o
domínio do app.

## Correção aplicada

- `toka/nginx.conf` ganhou um `location = /webhooks/clicksign` que encaminha
  para `gateway:8080`, preservando método, corpo, `Content-Hmac` e a cadeia de
  IP (`X-Real-IP`/`X-Forwarded-For`).
- O endpoint canônico da API foi mantido. Agora **as duas URLs chegam ao
  handler**; a URL histórica do painel não depende mais de reconfiguração para
  funcionar.
- O smoke de deploy passou a exigir que o webhook responda **400/401/403** —
  nunca 404/405. Sem HMAC, 401/403 prova que a rota chegou ao backend; 405 era
  exatamente o sintoma que passou despercebido.

## Deploy

| Item | Resultado |
| --- | --- |
| Release | `4e8d9e4470c92fd537a1b753d141208c8e58969c` |
| Rollback | `189358f91c0bb104298287d40657f863c3427392` |
| Migrations | 0 pendentes |
| Imagens | 25 por digest |
| Smoke | gateway 200, core 200, frontend 200; webhook **403** (handler alcançado) |
| Logs após o deploy | requisição em `app.suitee.com.br/webhooks/clicksign` registrada no `toca-signature` |

## Reativação aplicada

O hook foi corrigido e reativado via API da Clicksign, usando a credencial de
produção já configurada no `toca-signature`:

| Item | Antes | Depois |
| --- | --- | --- |
| Hook | `1615222b-5e6f-4798-bd6e-f1d5286c9ac5` | mesmo hook |
| Endpoint | `https://app.suitee.com.br/webhooks/clicksign` | `https://api.suitee.com.br/webhooks/clicksign` |
| Status | `inactive` | **`active`** |
| HMAC secret | — | confere com `CLICKSIGN_WEBHOOK_SECRET` do ambiente |

A URL do app continua aceita pelo proxy desta release, mas o endpoint canônico
da API é o recomendado. O secret **não** foi rotacionado.

### Validação

- `GET /api/v3/webhooks` retorna o hook com `status=active` e o endpoint da API.
- `POST https://app.suitee.com.br/webhooks/clicksign` passou de **405** para
  **403** (handler alcançado; IP do teste fora da allowlist).
- `POST https://api.suitee.com.br/webhooks/clicksign` chega ao handler.
- A allowlist contém o IP de produção da Clicksign (`34.204.113.69`); o smoke
  agora falha se a rota voltar a responder 404/405.

### Acompanhamento

O próximo evento real de assinatura deve aparecer no log do `toca-signature`
como `clicksign webhook received ... hmac_present=true`, sem `hmac rejected` e
sem `source ip not allowed`. Se isso não ocorrer, o caminho é conferir o
`Content-Hmac` e a entrega no painel da Clicksign; o endpoint e a allowlist já
estão corretos.
