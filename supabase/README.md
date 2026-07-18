# Migrations Supabase neste repositório

As mudanças versionadas de schema, RLS e Storage ficam em:

- [`supabase/migrations/`](./migrations/)

Esse diretório é a fonte da verdade do Git. O ledger remoto do Supabase é a
fonte da verdade sobre versões aplicadas. Alterações manuais no banco podem
causar drift, por isso o estado remoto deve ser confrontado com o repositório;
não presuma que todo SQL existente em produção veio desta pasta.

Regras para novas migrations: [`migrations/GUIDELINES.md`](./migrations/GUIDELINES.md).
Status produtivo detalhado: [`docs/supabase/status.md`](../docs/supabase/status.md).

## Snapshot verificado

Em 18 de julho de 2026:

- 57 arquivos de migration estão versionados e as 57 versões constam no ledger
  remoto;
- o checker aprovou 60 tabelas multi-tenant, 2 allowlisted e 1 removida;
- produção possui 75 tabelas de aplicação, das quais 67 têm `tenant_id` e todas
  as 67 estão com RLS habilitado;
- 8 tabelas sem `tenant_id` permanecem sem RLS, mas sem grants de schema ou
  tabela para `anon` e `authenticated`;
- os únicos advisors de segurança restantes são 2 achados `INFO` para
  `events.outbox_events` e `events.dlq_events`, protegidas por RLS default-deny,
  sem policies de usuário e sem grants para os papéis da Data API;
- as funções `crm.prevent_lead_delete_with_active_deal()`,
  `exports.set_jobs_updated_at()` e `audit.ensure_event_partitions(integer)`
  estão com `search_path = ''`.

O advisor não apresenta atualmente o achado de proteção contra senhas vazadas,
mas isso não confirma diretamente a configuração Have I Been Pwned do Auth
hospedado. A confirmação no Dashboard (`Auth > Providers > Email`) continua
pendente; `supabase/config.toml` descreve o ambiente local, não produção.

## Pré-requisitos

- Supabase CLI instalada: <https://supabase.com/docs/guides/cli>
- Sessão autenticada com `supabase login`, quando usar projeto vinculado
- Projeto Supabase já criado
- `DATABASE_URI_SERVICE` obtida de fonte segura para operações remotas por URI

Nunca registre a URI, a senha do banco ou chaves Supabase em commits, logs,
issues ou exemplos reais.

## Vincular o projeto uma única vez

A partir da raiz do repositório:

```bash
supabase link --project-ref <project-ref>
```

O link local não substitui a revisão do destino antes de um push. Confirme que o
projeto/URI corresponde ao ambiente pretendido.

## Validar e aplicar em ambiente remoto

Primeiro execute o checker versionado:

```bash
make check-rls
```

Depois faça o dry-run contra a mesma URI que será usada no push:

```bash
supabase db push --db-url "$DATABASE_URI_SERVICE" --dry-run
```

Revise as versões pendentes. Se o resultado for o esperado:

```bash
supabase db push --db-url "$DATABASE_URI_SERVICE" --yes
```

Repita o dry-run e confirme que não há migration pendente:

```bash
supabase db push --db-url "$DATABASE_URI_SERVICE" --dry-run
```

O no-op acontece porque as versões já estão no ledger, não porque seja seguro
reexecutar arbitrariamente todo o SQL. Migrations devem continuar idempotentes
quando possível, mas o ledger é a barreira operacional contra replay.

Após o push, consulte migrations e advisors com Supabase CLI/MCP e valide o
comportamento afetado. Não aplique automaticamente sugestões genéricas de RLS
às oito tabelas sem `tenant_id`: os grants e as políticas precisam ser definidos
de acordo com o modelo de acesso de cada uma.

## Deploy de aplicação não é deploy de schema

O pipeline direto da Hostinger (`make deploy-prod`) não executa nem valida
migrations. Para uma release dependente de schema, faça o dry-run/push acima,
confirme o ledger e somente então publique a aplicação. O workflow legado do
GitHub Actions possui uma etapa própria de `supabase db push`, mas não deve ser
presumido disponível nem misturado com o fluxo direto.

Detalhes: [`docs/supabase/migration.md`](../docs/supabase/migration.md) e
[`docs/deployment/hostinger.md`](../docs/deployment/hostinger.md).

## Colisão histórica `20260522120000`

O ledger de produção registra `20260522120000` e `20260522120001` com o nome
`partner_royalties`. No Git, `20260522120000` permanece como a migration antiga
do webhook Abacate e `20260522120001` como `partner_royalties`.

Não renomeie, apague, repare ou reescreva essas versões. A migration forward-only
`20260718150751_reconcile_20260522_history_collision.sql` está aplicada e valida
que as duas linhagens convergiram para o mesmo schema final.

## Banco local

Para reproduzir o histórico completo, prefira a stack Supabase CLI:

```bash
make supabase-local-start
make supabase-local-status
```

O perfil `local-db` de `docker-compose.yml` é um bootstrap de compatibilidade e
monta somente:

- `scripts/postgres/init.sql`
- `20260421120000_finalize_jsonb_rls.sql`
- `20260425120000_create_ai_tables.sql`
- `20260426120000_create_ai_tool_invocations.sql`

Esse perfil não representa as 57 migrations atuais e não deve ser usado como
prova de paridade de schema com produção.
