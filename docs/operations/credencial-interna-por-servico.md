# Credencial interna por serviço (`INTERNAL_CALLER_KEY`)

Como sair da chave interna compartilhada sem janela de indisponibilidade e sem
big-bang. Referência de código: [`pkg/auth/service_identity.go`](../../pkg/auth/service_identity.go)
(receptores) e [`pkg/clients/client.go`](../../pkg/clients/client.go) (chamadores).

## O problema

Toda a frota compartilha uma `INTERNAL_API_KEY`, aceita por qualquer receptor
como identidade `legacy`. Quem tem essa chave chama qualquer rota interna de
qualquer tenant — e o receptor não consegue dizer **qual** serviço chamou.

Existem duas variáveis com papéis distintos:

| Variável | Lado | Efeito |
|---|---|---|
| `INTERNAL_API_KEY` | receptor (legacy) e chamador (fallback) | chave compartilhada; aceita como identidade `legacy` |
| `INTERNAL_SERVICE_KEYS` | receptor | `nome:chave[:tenantA\|tenantB],nome2:chave2` — chaves **nomeadas**, com allowlist opcional de tenant |
| `INTERNAL_CALLER_KEY_<SERVICO>` | chamador (via compose) | chave que **este** serviço apresenta; vazio = usa a compartilhada |

Sem `INTERNAL_CALLER_KEY`, nada muda: é o que torna a migração incremental.

## Estado da migração no beta (2026-10-03)

- **Etapa 1 concluída e verificada**: `INTERNAL_SERVICE_KEYS` com 14 chaves
  nomeadas publicado no `.env.beta`; probe no receptor confirma chave
  nomeada aceita e chave errada → 401.
- **Etapa 2 aplicada**: `INTERNAL_CALLER_KEY_<SERVICO>` preenchida para os
  14 chamadores (mesmo deploy, com as duas variáveis presentes — nunca o
  estágio 2 sem o 1). Cada container de serviço enxerga a própria chave.
- A chave compartilhada (`INTERNAL_API_KEY`) continua aceita como fallback
  até a etapa 4 (aposentadoria), que permanece pendente.
- Backups do `.env.beta` em `.env.beta.bak-stage2-*` no host.

## Etapas

As duas etapas são deploys separados, nesta ordem. A ordem importa: publicar a
chave nomeada no receptor **antes** de o chamador passar a usá-la.

### 1. Publicar as chaves nomeadas (sem mudança de comportamento)

No `.env.beta`/`.env.prod`, preencher `INTERNAL_SERVICE_KEYS` com uma entrada
por serviço. Deixar `INTERNAL_API_KEY` e todos os `INTERNAL_CALLER_KEY_*`
intocados.

```bash
# no VPS, no diretório do ambiente (ex.: /root/toca-beta)
cp .env.beta .env.beta.bak-$(date +%s)
python3 - <<'PY'
import secrets, pathlib
servicos = ["gateway","toca-auth","toca-core","toca-financial","toca-crm","toca-deal",
            "toca-comm","toca-ops","toca-calendar","toca-portal","toca-mcp","toca-ocr",
            "toca-ai","toca-signature"]
chaves = {s: secrets.token_hex(32) for s in servicos}
registro = ",".join(f"{s}:{chaves[s]}" for s in sorted(servicos))
p = pathlib.Path(".env.beta")
linhas = [l for l in p.read_text().split("\n") if not l.startswith("INTERNAL_SERVICE_KEYS=")]
linhas.append("INTERNAL_SERVICE_KEYS=" + registro)
p.write_text("\n".join(linhas))
pathlib.Path(".caller-keys.stage2").write_text(
    "\n".join(f"INTERNAL_CALLER_KEY_{s.upper().replace('-', '_')}={chaves[s]}" for s in servicos) + "\n")
PY
chmod 600 .caller-keys.stage2
```

Deploy. **Verificação**: o alarme de boot
`auth.internal_service_keys_missing_in_release` (nível ERROR) vira
`auth.internal_service_keys`; e as três sondas abaixo têm de responder 200/200/401:

```bash
IP=$(docker inspect toca-signature --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}')
URL="http://$IP:8093/api/v1/signature/internal/envelopes/by-contract/<contrato>?tenant_id=<tenant>"
curl -s -o /dev/null -w '%{http_code}\n' -H "X-Internal-Key: $INTERNAL_API_KEY" "$URL"   # 200 (legacy segue válida)
curl -s -o /dev/null -w '%{http_code}\n' -H "X-Internal-Key: $CHAVE_NOMEADA"   "$URL"   # 200 (receptor já conhece)
curl -s -o /dev/null -w '%{http_code}\n' -H "X-Internal-Key: chave-errada"     "$URL"   # 401
```

### 2. Ligar a chave por chamador

Acrescentar ao mesmo arquivo as linhas de `.caller-keys.stage2` (uma
`INTERNAL_CALLER_KEY_<SERVICO>` por serviço) e fazer o deploy. A partir daqui as
chamadas internas chegam identificadas e o aviso
`auth.internal_legacy_key` deixa de aparecer no tráfego normal.

**Verificação**: `admin.access` com `"service":"<nome>","legacy_key":false` e
zero `admin.access_denied` nos logs dos receptores.

### 3. (Opcional) Restringir tenant por chamador

A entrada de `INTERNAL_SERVICE_KEYS` aceita allowlist:
`toca-financial:<chave>:<tenant-1>|<tenant-2>`. Com allowlist, o receptor
rejeita `?tenant_id=` fora da lista (`ErrInternalCrossTenant`). Fazer isso só
depois que a etapa 2 estiver estável, começando pelos chamadores cujo conjunto
de tenants é conhecido.

### 4. (Opcional) Aposentar a chave compartilhada

Quando nenhum serviço apresentar a chave compartilhada (etapa 2 aplicada em
todos os ambientes), remover `INTERNAL_API_KEY` dos receptores **que já têm o
registro** — sem o registro, o serviço para de aceitar qualquer chamada interna.

## Rollback

- Etapa 1: remover `INTERNAL_SERVICE_KEYS` do `.env` e fazer deploy (volta ao
  modelo compartilhado).
- Etapa 2: esvaziar os `INTERNAL_CALLER_KEY_*` (ou remover as linhas) e fazer
  deploy — os chamadores voltam à chave compartilhada, que continua aceita
  enquanto `INTERNAL_API_KEY` existir no receptor.

Guardar sempre o backup do `.env` antes de cada etapa
(`.env.beta.bak-<timestamp>`), como nas demais mudanças de ambiente.

## Armadilhas conhecidas

- **Ordem invertida**: ligar a etapa 2 antes da 1 faz toda chamada interna
  responder 401 até o receptor conhecer a chave nomeada.
- **Mesma SHA**: o pipeline recusa re-aplicar a mesma release; uma mudança só de
  ambiente precisa de um commit novo para passar pelo deploy.
- **`check-internal-caller-key`** (`make check`) falha se um serviço que usa
  `pkg/clients` não tiver `INTERNAL_CALLER_KEY` no compose — é o lembrete de que
  a variável precisa existir antes de alguém tentar migrar aquele serviço.
- **Linha colada no arquivo de ambiente**: escrever a etapa 2 sem a quebra de
  linha final junta a primeira `INTERNAL_CALLER_KEY_*` ao fim de
  `INTERNAL_SERVICE_KEYS`. O registro continua com a contagem certa (o alarme de
  boot não reclama) mas a última chave deixa de casar — foi o incidente de
  2026-10-05, detalhado abaixo.

## Incidente 2026-10-05 (beta): chave do toca-signature fora do registro

Sintoma observado pelo operador: **envio de contrato para assinatura com dois
grupos; a requisição do primeiro grupo nunca chegou** — nenhum e-mail, nenhum
envelope, e a tela do contrato presa em "enviado para assinatura".

Causa: a linha `INTERNAL_SERVICE_KEYS=` do `.env.beta` terminava com o texto da
linha seguinte colado na última entrada:

```
INTERNAL_SERVICE_KEYS=...,toca-signature:<chave>INTERNAL_CALLER_KEY_GATEWAY=<chave>
```

O registro continuou com 14 entradas e o boot não tinha o que reclamar, mas a
chave que o toca-signature apresenta não casava com nenhuma delas. Toda chamada
interna dele passou a responder **401** no receptor
(`admin.access_denied` com `key_fingerprint` do toca-signature no `toca-deal`).
O evento `signature.requested` esgotou as 5 retentativas, foi para
`events.dlq_events` e o envelope nunca foi criado — o processo todo morreu longe
do operador e a `signature.requested.dlq` ficou vazia (a DLQ é consumida e
persistida no Postgres).

Diagnóstico e recuperação (passo a passo, sem deploy):

1. `docker logs toca-signature | grep "Error handling event signature.requested"`
   mostrou `fetch contract: deal service returned status: 401`;
2. `docker logs toca-deal | grep admin.access_denied` deu o `key_fingerprint`
   recusado e o IP do container do toca-signature;
3. comparar o `sha256` da chave apresentada com o das entradas do registro
   apontou a entrada de 156 caracteres (64 da chave + texto colado);
4. corrigir a linha no `.env.beta` (backup `.env.beta.bak-keys-*`), recriar os
   receptores e conferir com [scripts/check-internal-keys.sh](../../scripts/check-internal-keys.sh);
5. reprocessar o evento perdido com
   `POST /admin/events/dlq/replay/:message_id` (o `message_id` está em
   `events.dlq_events`) — o envelope foi criado e o Grupo 1 notificado.

Duas correções entraram para o defeito não voltar em silêncio:

- **`scripts/check-internal-keys.sh <env-file>`** — confere, sem imprimir chave
  nenhuma, se cada `INTERNAL_CALLER_KEY_<SERVICO>` casa com a entrada
  `<servico>:<chave>` do registro; detecta a linha colada (chave com `=` ou
  maiúsculas de nome de variável) e a divergência entre registro e chamador.
  Rodar no host antes de subir uma rotação de chaves.
- **Alarme de boot `auth.internal_caller_key_unregistered`** — no boot, cada
  serviço compara a chave que apresenta com o registro que ele mesmo carrega
  (`pkg/auth/service_identity.go`). Sem isso, o defeito só aparecia no primeiro
  401, dentro de um fluxo assíncrono, longe de quem mexeu no ambiente.

