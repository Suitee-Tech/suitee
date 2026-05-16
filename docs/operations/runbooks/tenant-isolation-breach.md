# Runbook: suspeita de vazamento cross-tenant

> Sintoma: cliente reporta ver / acessar dados de outro tenant.
> Severidade: **P0 sempre**. LGPD Art. 48 exige notificação de incidente em até 72h.

## Atenção imediata

1. **Não confirme nem descarte publicamente** até a investigação. O cliente que reportou pode ter visto algo que parece um vazamento mas é UI bug (ex.: cache do navegador), ou pode ser real.
2. **Preserve evidência**: screenshots do que o cliente viu, timestamp, request_id (no header `X-Request-ID`), user_id, tenant_id alegados.
3. **Notifique imediatamente**: CTO + Legal. Cronômetro de 72h da LGPD começa AGORA.

## Triagem (5 min)

### Origem mais provável (não-vazamento)
- Cliente compartilhou conta com colega de outro tenant.
- Sessão antiga em navegador, token de tenant anterior.
- Cache do CDN servindo resposta de outro user.

Verificar:
```sql
-- Sessions ativas do reporter
SELECT id, account_id, family_id, expires_at, last_used_at
  FROM auth.sessions
 WHERE account_id = '<reporter-account-id>'
   AND revoked_at IS NULL
 ORDER BY last_used_at DESC;
```

### Origem real (vazamento)

Possíveis causas:
1. **RLS policy faltando ou quebrada** em uma tabela específica.
2. **Bypass de RLS sem reset de tenant** — service pool usado sem `WithTenantID` aplicado.
3. **Cache cross-tenant** — Redis ou in-memory armazena por chave sem tenant_id.
4. **Bug em handler** — query manualmente filtra por filtro que não inclui tenant_id.

```sql
-- Listar tabelas com tenant_id mas SEM RLS ativada (sinal de risco)
SELECT n.nspname, c.relname, c.relrowsecurity
  FROM pg_class c
  JOIN pg_namespace n ON c.relnamespace = n.oid
 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
   AND c.relkind = 'r'
   AND EXISTS (
     SELECT 1 FROM information_schema.columns
      WHERE table_schema = n.nspname
        AND table_name = c.relname
        AND column_name = 'tenant_id'
   )
   AND c.relrowsecurity = false;
```

Esperado: zero linhas após o hardening (RLS aplicada em todas as tabelas tenant-scoped). Linhas retornadas = tabela suspeita.

## Mitigação

### Cenário 1: bug em handler específico (mais comum)
1. Identificar o endpoint pelo `request_id` do report:
   ```bash
   # Buscar logs do trace
   ssh prod 'docker logs gateway --tail 100000 | grep "request_id=<id>"'
   ```
2. Reverter o deploy que introduziu (se recente) ou aplicar fix-forward urgente.

### Cenário 2: RLS policy faltando
1. Aplicar migration de emergência:
   ```sql
   ALTER TABLE <schema>.<table> ENABLE ROW LEVEL SECURITY;
   CREATE POLICY tenant_isolation ON <schema>.<table>
       FOR ALL USING (tenant_id = ((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid));
   ```
2. Validar que nenhum handler depende de cross-tenant read SEM passar pelo service pool explicitamente.

### Cenário 3: cache contaminado
1. Flush Redis das chaves do tenant afetado:
   ```bash
   redis-cli -h prod --scan --pattern "*<tenant_id>*" | xargs redis-cli -h prod del
   ```
2. Investigar a chave de cache para incluir tenant_id se faltava.

## Pós-mitigação

- **Auditar dados expostos**: usando `audit.events`, listar tudo que o `account_id` do incidente acessou (SELECT ou mutation) em tabelas suspeitas.
- **Notificar afetados**: clientes cujos dados podem ter vazado precisam saber. Legal compõe a comunicação.
- **Notificar ANPD** (LGPD Art. 48) em até 72h se confirmado vazamento de dados pessoais.
- **Rotacionar credenciais expostas**: se o vazamento incluiu tokens, sessions, API keys.

## Postmortem

Obrigatório, com participação do CTO + Legal. Output:
1. Causa raiz documentada.
2. Test de regressão: pkg/database/rls_test.go cobrindo o cenário.
3. Auditoria de outras tabelas com risco similar.
4. Comunicação enviada aos afetados.
5. Notificação ANPD (se aplicável).

## Escalation

P0 com page imediato. CTO + Legal acionados na mesma mensagem do alerta.
