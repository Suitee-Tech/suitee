# Incidente: "Erro ao atualizar agendamento" (403 na agenda) — configuração, não permissão

**Data:** 2026-09-21 (relatado com screenshots do drawer de edição + console).
**Sintoma:** o operador abre uma visita na Agenda, edita e recebe "Erro ao
atualizar agendamento. Seus dados continuam no formulário." O console mostra
**403** em três rotas:

```
PUT /api/v1/appointments/c72a1832-…   403
GET /api/v1/appointments/c72a1832-…   403
GET /api/v1/appointments?limit=100…   403
```

**Módulos tocados:** `docker-compose.yml` / `docker-compose.prod.yml`
(configuração), `pkg/auth` (diagnóstico e status do enforcement) e uma invariante
nova em `make check`.

## 1. Causa raiz

O log do `toca-calendar` dizia, nas três:

```
"reason":"no permissions configured for tenant","permission":"deals:read",
"tenant_id":"10a421b9-…","actor_id":"618cab16-…","functional_role":"corretor"
```

`no permissions configured for tenant` é a mensagem que o middleware usa quando
`provider.GetRolesMap` devolve **erro** — e o erro era engolido pelo mesmo ramo
que tratava "nenhuma permissão". Ao separar os dois casos (ver §3), a causa
apareceu na primeira linha de log:

```
ERROR authz.provider_failed error="CORE_SERVICE_URL is not set"
      permission=deals:read path=/api/v1/appointments
```

As rotas de `/appointments` são protegidas por
`RequirePermission(provider, "deals:read"/"deals:write")`; o provider consulta
`GET <core>/api/v1/me/permissions` (`pkg/auth.CorePermissionProvider` →
`clients.CoreClient`). **O bloco do `toca-calendar` no compose nunca teve
`CORE_SERVICE_URL`** — o cliente falhava antes de sair do processo e o middleware
negava. Não era permissão do corretor: era o serviço incapaz de verificar.

Três agravantes:

1. **Quatro outros serviços** tinham o mesmo buraco: `toca-ai`, `toca-auth`,
   `toca-comm` e `toca-ops` (seis tinham a variável: crm, deal, financial,
   portal, signature, gateway). Em produção também — `docker-compose.prod.yml`
   é usado **sem** o `docker-compose.yml` (`scripts/stack.sh`: prod/beta usam
   `-f docker-compose.prod.yml …`), e tinha a mesma lista incompleta.
2. **Passou despercebido** porque toda verificação manual usava perfil root
   (owner/admin), que faz bypass do provider sem consultar a matriz; e o portal
   do cliente usa rotas autorizadas por participação, não por permissão.
3. **O 403 mentia**: falha de infraestrutura saía como "permissão negada" e o
   erro real não ia para lugar nenhum — quase uma hora de investigação no lado
   errado.

## 2. Correção

| Onde | O quê |
| --- | --- |
| `docker-compose.yml` e `docker-compose.prod.yml` | `- CORE_SERVICE_URL=http://toca-core:8082` nos cinco serviços que constroem o cliente do core e não o recebiam (`toca-ai`, `toca-auth`, `toca-calendar`, `toca-comm`, `toca-ops`) |
| `pkg/auth/middleware.go` | falha do provider deixou de ser 403: **503** `permission check unavailable: try again` + log `authz.provider_failed` com a causa. Nada passa (fail-closed mantido); o que muda é o cliente saber que pode tentar de novo e o operador ter o motivo no log. Mesmo princípio do incidente 3 (`ErrPortalUpstreamUnavailable`): falha de destino nunca vira "você não tem permissão" |
| `scripts/check-core-service-url` + `make check` | invariante: **todo serviço cujo código constrói `CoreClient`/`NewCorePermissionProvider` precisa declarar `CORE_SERVICE_URL`** em cada compose que roda sozinho (local e prod). Overlays (`test`, `beta`, `hostinger-build`) entram sempre junto do base (§ `scripts/stack.sh`) e por isso não são cobrados |

`RequireAnyPermission` recebeu o mesmo tratamento (503 + causa em vez de
"nenhuma das permissões").

## 3. Testes

`pkg/auth/permission_provider_failure_test.go` — a distinção que faltava:

| Caso | Trava |
| --- | --- |
| provider devolve erro | **503**, com trilha `reason="permission provider failed"` (não "sem permissão") |
| provider devolve mapa vazio sem erro | **403** (decisão de autorização, como sempre) |
| provider devolve `nil` sem erro | **403** (decisão, não indisponibilidade) |
| `RequireAnyPermission` com provider quebrado | **503** |

Invariante provada por mutação: removendo `CORE_SERVICE_URL` do bloco do
`toca-calendar`, o verificador falha apontando o serviço e a consequência; com a
variável de volta, passa (`check-core-service-url: ok (10 serviços checam
permissão no core, presentes em 2 compose(s))`).

## 4. Verificação de runtime

Imagens e containers recriados para os cinco serviços — os cinco containers agora
têm a variável (`CORE_SERVICE_URL presentes: 1`). Com a identidade **real do
relato** (conta `618cab16-…`, papel `corretor`, empresa `10a421b9-…`),
`scripts/review/agenda_permissions_probe.sh` percorre o que a tela percorre —
transcrição em `incidente-agenda-probe.txt`:

| Passo | Antes | Depois |
| --- | --- | --- |
| `GET /appointments` (lista da Agenda) | 403 | **200** |
| `GET /appointments/:id` (abrir a visita) | 403 | **200** |
| `PUT /appointments/:id` (salvar o drawer) | 403 | **200** |
| negações no log do serviço após a correção | 16 em ~1 h | **0** |

Os outros quatro serviços respondem 200 para o mesmo corretor nas rotas com
permissão: `comm` (`/templates`, `/notifications/inapp`), `ops` (`/tickets`) e
`auth` (`/companies/:id/members`) — antes todos negariam pelo mesmo motivo.

## 5. Continuação registrada

- O `CORE_SERVICE_URL` é o segundo caso desta família no compose (o primeiro foi
  `SUPABASE_URL` no `toca-mcp`, incidente 4). Vale ampliar a ideia: um mapa
  único "serviço → variáveis que o código exige" cobrindo `INTERNAL_API_KEY`,
  `REDIS_URI`, `RABBITMQ_URI` e os `*_SERVICE_URL` por serviço, em vez de um
  verificador por variável.
- O provider não tem cache local de "indisponível": com o core fora, **toda**
  requisição de serviço não-root falha em 503 (fail-closed) até o core voltar.
  É o comportamento desejado, mas merece um alerta em métrica
  (`authz.provider_failed`) para diferenciar "core fora" de "pico de 403".

## 6. Nota operacional (mesmo dia): `make up` com todos os serviços em `exited (1)`

Depois da correção, um `make up` falhou com
`dependency failed to start: container toca-toca-signature-1 exited (1)`. A
causa **não** era o compose editado — era o **Supabase local parado**: o log do
`toca-signature` trazia

```
Failed to connect to Postgres: … host.docker.internal:54322: connect: connection refused
```

Todos os serviços de aplicação dependem do Postgres do Supabase local (porta
54322) e **saem com código 1 quando o banco não responde** — não há retry nem
espera pelo banco. Recuperado com `make supabase-local-start` seguido de
`make up`; os 28 containers subiram `healthy` e o probe da agenda voltou a
passar (lista, detalhe e PUT 200). Conferido depois do restart completo: os dez
serviços que checam permissão têm `CORE_SERVICE_URL` (inclusive os cinco
corrigidos), ou seja, a correção sobrevive ao caminho oficial (`stack.sh`).

Sintoma a memorizar: **vários serviços em `exited (1)` ao mesmo tempo = banco
fora**, não defeito de compose/serviço. Continuação registrada: dar retry/espera
de conexão no boot (ou healthcheck `depends_on` para o Supabase) evitaria exigir
`make supabase-local-start` manualmente antes do `make up`.
