# Runbook: pedido de apagamento LGPD (Art. 18)

> Trigger: titular de dados pede exclusão dos próprios dados pessoais.
> SLA legal: 15 dias úteis para resposta confirmando ação.
> Severidade: P3 (sem urgência operacional, mas com prazo legal duro).

## Background

O direito ao esquecimento da LGPD (Art. 18, IV — eliminação) garante ao titular o direito de exigir apagamento de dados pessoais tratados sem fundamento legítimo. O pacote [`pkg/gdpr`](../../../pkg/gdpr) (Onda 4.3) implementa a anonimização irreversível: campos PII viram um hash determinístico prefixado por `anon:`, preservando referências fiscais (que têm retenção legal própria) sem deixar a identidade rastreável.

## Pré-requisitos

- Pedido recebido por canal validado (formulário no portal, email para `lgpd@suitee.com.br`).
- Identidade do titular confirmada — não anonimize com base em ticket de suporte genérico.
- Avaliação Legal: o pedido se enquadra em LGPD Art. 18? (em ações em curso, o tratamento pode persistir por base legal — ex.: contrato vigente).

## Procedimento

### 1. Localizar o `account_id` do titular

```sql
SELECT id, email, name, deleted_at, created_at
  FROM auth.accounts
 WHERE LOWER(email) = LOWER('<email-do-titular>')
   AND deleted_at IS NULL;
```

Se múltiplos resultados (cliente B2B com múltiplos accounts): confirmar com Legal qual deve ser apagado.

### 2. Snapshot pré-anonimização (forense)

```sql
-- Salvar o estado atual em audit.events para histórico
INSERT INTO audit.events (tenant_id, actor_id, actor_type, action, entity_type, entity_id, before, metadata)
SELECT
    tenant_id,
    '<operator-account-id>'::uuid,
    'user',
    'lgpd.deletion_requested',
    'Account',
    id::text,
    to_jsonb(a) - 'password_hash',  -- nunca audit log senhas
    jsonb_build_object('ticket', '<ticket-id>', 'requested_at', NOW()::text)
  FROM auth.accounts a
 WHERE id = '<account-id>';
```

### 3. Disparar anonimização

```bash
# Endpoint admin (criar se ainda não existe — TBD)
curl -X DELETE https://api.suitee.com.br/api/v1/users/<account-id>/personal-data \
     -H "X-Internal-Key: $INTERNAL_API_KEY" \
     -H "Content-Type: application/json" \
     -d '{"ticket_id": "<ticket>", "reason": "lgpd_art18"}'
```

O endpoint chama `gdpr.AnonymizeAccount(ctx, accountID)` que itera os Anonymizers registrados (cada serviço expõe um). Resultado: cada PII campo do user vira `anon:<sha256-trunc>`; dados fiscais (Rental, Charge, Invoice) preservam o ID mas usam o hash para Nome/Documento.

### 4. Verificação

```sql
-- Confirmar que campos PII foram anonimizados (todos devem começar com "anon:")
SELECT email, name, document
  FROM auth.accounts
 WHERE id = '<account-id>';
-- Esperado: email = 'anon:xxx', name = 'anon:xxx', etc.

-- Em CRM
SELECT id, metadata->>'Email' AS email, metadata->>'Name' AS name
  FROM crm.leads
 WHERE metadata->>'AccountID' = '<account-id>';
-- Esperado: campos PII anonimizados.
```

Documentar o resultado em `audit.events`:
```sql
INSERT INTO audit.events (tenant_id, actor_id, actor_type, action, entity_type, entity_id, metadata)
VALUES (
    '<tenant-id>'::uuid,
    '<operator-account-id>'::uuid,
    'user',
    'lgpd.deletion_completed',
    'Account',
    '<account-id>',
    jsonb_build_object(
        'ticket', '<ticket-id>',
        'completed_at', NOW()::text,
        'domains_anonymized', ARRAY['auth.account', 'crm.lead', 'deal.party', 'comm.notification']
    )
);
```

### 5. Resposta ao titular

Template (revisar com Legal):

> Prezado(a) [Nome],
>
> Em resposta à sua solicitação recebida em [data], confirmamos a anonimização dos seus dados pessoais em nossos sistemas, em conformidade com o Art. 18, IV da Lei Geral de Proteção de Dados (LGPD).
>
> Dados preservados por obrigação legal de retenção fiscal (Receita Federal, contratos assinados): permanecem armazenados em formato anonimizado, sem possibilidade de identificação.
>
> Caso identifique algum dado pessoal residual em sua experiência com a plataforma, por favor reporte para que possamos investigar.
>
> Atenciosamente,
> Equipe Suitee — Encarregado de Dados

## O que NÃO apagar

- **Contratos assinados** (`storage.objects` em `toca-documents`): retenção legal mínima 5 anos (Código Civil) ou tempo de vigência do contrato + 5 anos. O DOCUMENTO permanece; apenas o NOME do signatário é anonimizado nas projeções da plataforma.
- **Registros fiscais** (`financial.invoices`, `financial.commissions`): retenção 5 anos (CTN Art. 173).
- **Audit log** (`audit.events`): retenção 5 anos por compliance. Linhas referentes ao usuário permanecem mas o `before`/`after` deve ter sido anonimizado pelo Anonymizer antes desta data.

## Postmortem se algo falhar

Se a anonimização não conseguiu cobrir alguma tabela:
1. Documentar a omissão em ticket separado.
2. Estender o `pkg/gdpr` Anonymizer do domínio responsável.
3. Re-rodar anonimização (idempotente).
4. Comunicar ao titular o complemento da ação.
