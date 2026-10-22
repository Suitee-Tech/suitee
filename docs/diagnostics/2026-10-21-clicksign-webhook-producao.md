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

## Ação externa pendente

O código não consegue reativar o hook: a ativação é uma ação de administrador no
painel da Clicksign.

1. Abrir `https://app.clicksign.com/accounts/1312908/api_settings`.
2. Recomendado: trocar o endpoint para
   `https://api.suitee.com.br/webhooks/clicksign` (canônico). A URL atual
   `https://app.suitee.com.br/webhooks/clicksign` também funciona após esta
   release.
3. Conferir se o **HMAC secret** do hook é o mesmo configurado no ambiente/
   credencial do tenant.
4. Clicar em **Ativar**.
5. Enviar um evento de teste e conferir no `toca-signature`:
   - `clicksign webhook received ... hmac_present=true`;
   - ausência de `hmac rejected` e de `source ip not allowed`.

Se após reativar aparecer `hmac rejected`, o próximo passo é rotacionar o
`CLICKSIGN_WEBHOOK_SECRET` para o secret exibido no painel da Clicksign.

## Validação local

- `bash -n scripts/deployment/smoke-production.sh`.
- Smoke real em produção: `clicksign-webhook HTTP 403` (esperado para requisição
  sem HMAC vinda de IP fora da allowlist).
- `make test-deployment`: passou.
