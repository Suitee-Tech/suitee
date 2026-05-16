# Runbook: rotação emergencial de segredos

> Trigger: suspeita de comprometimento de INTERNAL_API_KEY, JWT signing key, ou credencial Supabase.
> Severidade: P0.

## Inventário de segredos críticos

| Segredo | Uso | Onde está armazenado | Tempo para rotacionar |
|---|---|---|---|
| `INTERNAL_API_KEY` | Service-to-service + admin endpoints | env de cada serviço + GitHub Actions secrets | ~5min |
| JWT signing key (Supabase) | Assinatura de access tokens | Supabase project settings | ~10min (invalida sessions ativas) |
| `LGPD_ANON_PEPPER` | Pepper de anonimização LGPD | env (pkg/gdpr) | **NÃO ROTACIONAR** — quebraria hashes existentes |
| `DATABASE_URI_SERVICE` (service role) | Cross-tenant operations | Supabase settings | ~10min |
| RabbitMQ default user/pass | Connection from services | docker-compose / Hostinger secrets | ~5min |
| Clicksign API key | Webhooks + signature requests | env do toca-signature | ~5min (mas avise o cliente — webhooks vão re-validar) |
| Resend / Twilio / SMS API keys | Notificações externas | env do toca-comm | ~5min |

## Sequência de rotação

### INTERNAL_API_KEY (caso mais comum)

```bash
# 1. Gerar nova key
new_key=$(openssl rand -hex 32)
echo "New INTERNAL_API_KEY: $new_key"
# Anotar em gerenciador de senhas, NÃO em ticket público.

# 2. Atualizar no Hostinger (env de produção)
ssh prod 'sed -i "s|^INTERNAL_API_KEY=.*|INTERNAL_API_KEY=$new_key|" /opt/toca/.env'

# 3. Restart de todos os services em ordem (gateway primeiro? ou último?)
# Última: para que ainda haja services aceitando a key VELHA até o gateway parar
# de usá-la. Cada service detecta env restart e recarrega.
ssh prod 'docker compose restart gateway toca-deal toca-signature toca-financial \
    toca-comm toca-core toca-crm toca-ops toca-calendar toca-portal toca-auth toca-ai'

# 4. Atualizar GitHub Actions secrets
gh secret set INTERNAL_API_KEY --body "$new_key" --repo oginoino/toca

# 5. Atualizar qualquer cliente externo que use o endpoint /admin/*
# (geralmente apenas scripts internos da equipe)

# 6. Confirmar audit log mostra acessos com NOVO fingerprint
ssh prod 'docker logs gateway --tail 1000 | grep "admin.access"'
```

Verificação: chamada com a key antiga deve dar 401:
```bash
curl -X POST https://api.suitee.com.br/admin/health \
     -H "X-Internal-Key: $OLD_KEY"
# Expected: 401 unauthorized
```

### JWT signing key (Supabase)

**Impacto**: invalida TODAS as sessions ativas. Usuários precisam fazer login de novo.

1. Dashboard Supabase → Project Settings → API → "Reset JWT secret".
2. Confirmar prompt. Esperar < 1min para Supabase aplicar.
3. `family_id` rotation no toca-auth: já rotaciona automaticamente em login. Sessions antigas (refresh tokens) falham na próxima refresh attempt.
4. Comunicar ao time produto que clientes precisarão refazer login.

### LGPD_ANON_PEPPER — **NÃO ROTACIONAR sem plano**

Rotação muda os hashes de anonimização. Significa:
- Registros já anonimizados ficam "órfãos" — não podem ser correlacionados a novos dados.
- Audit trail de LGPD perde rastreabilidade.

Se for absolutamente necessário (vazamento do pepper):
1. Re-hash dual-write: novo pepper produz novo hash, mas mantém o velho como `legacy_anon_hash` para correlação histórica.
2. Comunicar Legal antes de qualquer ação.

### Supabase service role key

**Impacto**: drainer outbox, RLS bypass, replay DLQ ficam quebrados até o restart.

1. Supabase → Settings → API → Service role key → Regenerate.
2. Atualizar `DATABASE_URI_SERVICE` em produção.
3. Restart de todos os services (mesma ordem do INTERNAL_API_KEY).
4. Verificar `events_outbox_pending` continua decrescendo após restart.

## Verificação pós-rotação

- Logs de acesso de toda key rotacionada: usar `audit.events` (após Onda 4.1) para confirmar fingerprint novo.
- Smoke tests E2E em todos os fluxos críticos: login, criar deal, assinar contrato, enviar notificação.
- Métricas: nenhum spike em 401/403 após o cool-down dos sessions.

## Postmortem

Sempre. Documenta:
- Como a suspeita surgiu.
- Janela de exposição (quando a key foi exposta vs detectada).
- Mitigações que aplicaríamos antes (ex.: HashiCorp Vault, AWS Secrets Manager, automação de rotação periódica).
