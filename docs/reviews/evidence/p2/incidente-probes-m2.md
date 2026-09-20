# Incidente de runtime: fail-closed do M2 derrubou os probes de infraestrutura

**Data:** 2026-09-19 (detectado no `make up` do stack local).
**Sintoma:** `make up` abortou com
`dependency failed to start: container toca-toca-core-1 is unhealthy`.

## Causa

O fail-closed do achado **M2** (`RejectFunctionalRole` negando quando
`functional_role` está ausente) foi aplicado a uma guarda que, no **toca-core**,
está registrada na ENGINE:

```go
r.Use(pkgAuth.InternalOrMiddleware(...), pkgAuth.RejectFunctionalRole("cliente"))
...
r.Any("/health", healthHandler.HealthCheck)   // registrados DEPOIS do Use
r.GET("/metrics", metrics.Handler())
```

O middleware de auth libera `/health` e `/metrics` por whitelist **sem popular
`user_id`** (não há usuário na requisição). Antes do M2, o `RejectFunctionalRole`
deixava passar o "sem papel"; depois do M2 ele passou a negar — e os dois
endpoints viraram **403**:

```
{"level":"WARN","msg":"authz.denied","reason":"no functional role assigned",
 "permission":"cliente","tenant_id":"","actor_id":"","functional_role":"",
 "path":"/health","method":"GET"}
```

O healthcheck do container falha → `unhealthy` → o Compose aborta → a cadeia
inteira (`gateway`, `frontend`, `mcp`, `ai`, `portal`) não sobe. O Prometheus
(scrape de `/metrics` a partir de `172.19.0.5`) também recebia 403.

## Correção

`pkg/auth/middleware.go` — `RejectFunctionalRole` distingue **não autenticado**
de **autenticado sem papel**:

- **sem `user_id`** (caminho público liberado pela auth: `/health`, `/metrics`,
  webhooks, login) → segue adiante; não há papel a rejeitar, e quem guarda rota
  de usuário é a permissão (que falha fechado);
- **autenticado** (`user_id` presente) sem `functional_role` → **403** (o M2
  continua valendo), com a exceção já existente do perfil root.

## Testes que falham antes e passam depois

| Teste | O que trava |
| --- | --- |
| `pkg/auth` `TestRejectFunctionalRole_PublicPathWithoutAuthPasses` | `/health` e `/metrics` sem autenticação → 200 |
| `pkg/auth` `TestRejectFunctionalRole_AuthenticatedWithoutRoleStillDenied` | chamador autenticado sem papel → 403 (não reabre o M2) |
| `toca-core` `TestRouter_InfraEndpointsAreReachableWithoutAuth` | router REAL do toca-core: `/health` e `/metrics` → 200 |
| `toca-core` `TestRouter_AuthenticatedWithoutRoleStillDeniedOnOperatorGroup` | rota de operador sem credencial continua negada |

Prova por mutação: removendo a guarda de "não autenticado", os testes de `pkg/auth`
**e** do router do toca-core falham; restaurando, ficam verdes.

## Verificação de runtime (depois da correção)

Imagem do toca-core reconstruída e container recriado; o restante do stack subiu
em seguida:

```
toca-toca-core-1   Up (healthy)
docker exec toca-toca-core-1 wget -qO- http://127.0.0.1:8082/health  → {"success":true,...,"statusCode":200}
docker exec toca-toca-core-1 wget -qO- http://127.0.0.1:8082/metrics → http_requests_total ...
gateway /health → 200
24 containers toca-* (healthy)
```

## Observações

- Só o `toca-core` era afetado: é o único serviço que aplica
  `RejectFunctionalRole` na engine. Nos demais a guarda está em grupos
  (`v1.Use`/`secured.Use`) e os probes ficam fora deles. Webhooks do Clicksign
  (`/webhooks/clicksign`) e do WhatsApp/SMS são registrados antes desses grupos,
  então também não passam pela guarda.
- O `make up` seguinte continuou falhando aqui em `supabase-local-start`
  (`supabase start` recebendo SIGKILL no ambiente desta sessão, com o Supabase já
  no ar há horas) — é uma condição do ambiente local, não do código alterado; o
  stack foi completado com `docker compose ... up -d` e está todo `healthy`.
