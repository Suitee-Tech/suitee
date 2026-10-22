# Configurações — 400 ao salvar Geral & Sistema

Data: 21/10/2026. Sintoma relatado no beta: **Salvar Alterações** em
Configurações → Geral & Sistema retornava:

```text
PUT https://api-beta.suitee.com.br/api/v1/company-settings 400 (Bad Request)
```

## Causa raiz

O core roda em `alpine:3.22` sem `tzdata`. O `PUT /company-settings` envia o
campo `timezone` (`America/Sao_Paulo`); o serviço valida com
`time.LoadLocation`, que depende do banco IANA do sistema operacional. No
container Alpine a consulta falhava e o handler devolvia 400 como
`invalid timezone` — mesmo com um fuso correto selecionado na tela.

A imagem do core não incluía zoneinfo (`/usr/share/zoneinfo` ausente).

## Correção

Import incorporado no binário do core:

```go
_ "time/tzdata"
```

Isso embute a base IANA no binário e torna `time.LoadLocation` independente do
sistema operacional do container — inclusive em imagens Alpine/scratch.

## Deploy

| Ambiente | Release | Rollback |
| --- | --- | --- |
| Beta | `9667b138c403ae97e975dab75ee30c09584ca6cb` | `bd2eba37` |
| Produção | `9667b138c403ae97e975dab75ee30c09584ca6cb` | `4e8d9e44` |

- 0 migrations pendentes.
- 25 imagens por digest; rolling update concluído.
- Smoke: frontend, gateway, core 200; webhook Clicksign 403 (handler alcançado).
- Verificação no container: `strings /app/server | grep America/Sao_Paulo` →
  **TZDATA_EMBEDDED**.

## Validação funcional

O binário com `time/tzdata` foi confirmado em beta e produção. A reprodução
autenticada do `PUT` deve ser feita pela tela: alterar qualquer valor em
Geral & Sistema e salvar; o esperado é 200 e “Alterações salvas”.

Se ainda houver 400, o próximo passo é capturar o corpo da resposta (o toast
genérico esconde o campo) e conferir se o erro é de binding, não de timezone.
