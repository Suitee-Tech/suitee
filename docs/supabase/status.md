# Supabase: status de produção e referências

**Verificado em:** 18 de julho de 2026

**Método:** Supabase MCP em modo somente leitura, catálogo PostgreSQL, advisors e checker versionado de migrations

## Fontes da verdade

- Variáveis e recomendações: [`.env.example`](../../.env.example)
- Migrations versionadas: [`supabase/migrations/`](../../supabase/migrations/)
- Regras de migrations e RLS: [`GUIDELINES.md`](../../supabase/migrations/GUIDELINES.md)
- Procedimento de aplicação: [`migration.md`](./migration.md)
- Scripts auxiliares de compatibilidade local: [`scripts/postgres/`](../../scripts/postgres/)

O diretório de migrations é a fonte da verdade versionada do schema. O ledger
remoto do Supabase é a fonte da verdade sobre quais versões já foram aplicadas
em produção. Os dois precisam ser verificados em conjunto.

## Snapshot verificado de produção

| Verificação | Estado |
|---|---|
| Ledger remoto | 57 migrations aplicadas |
| Checker estático | 60 tabelas multi-tenant verificadas, 2 allowlisted, 1 removida, 57 arquivos lidos |
| Catálogo de aplicação | 75 tabelas físicas |
| Tabelas com `tenant_id` | 67; todas com RLS habilitado |
| Tabelas com `tenant_id` sem RLS | 0 |
| Tabelas sem `tenant_id` e sem RLS | 8; nenhuma acessível por `anon` ou `authenticated` |
| Advisors de segurança | 2 achados `INFO`, ambos default-deny intencionais |

As contagens do checker e do catálogo têm escopos diferentes. O checker analisa
as declarações e os ciclos de vida presentes nas migrations; o catálogo remoto
inclui relações físicas como as partições mensais de auditoria. Elas não devem
ser comparadas como se medissem o mesmo conjunto.

### RLS e superfície da Data API

Não há tabela de produção com `tenant_id` e RLS desabilitado. As oito tabelas
sem RLS são:

- `toca_auth.accounts`
- `toca_auth.credentials`
- `toca_auth.invitations`
- `toca_auth.groups`
- `toca_auth.password_resets`
- `toca_auth.user_preferences`
- `core.partnerships`
- `events.processed_events`

Elas não possuem `tenant_id` e, no estado verificado, os papéis `anon` e
`authenticated` não têm `USAGE` nos schemas nem privilégios de leitura ou
escrita nessas tabelas. Portanto, o alerta genérico de RLS desabilitado deve ser
interpretado junto dos grants reais. Habilitar RLS automaticamente, sem antes
definir políticas compatíveis com o modelo de conta, parceria e idempotência,
pode interromper os serviços.

O schema `public` não contém tabelas de negócio no snapshot atual. A
[mudança oficial da Data API](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)
será aplicada aos projetos existentes em 30/10/2026: novas tabelas em `public`
deixarão de receber exposição implícita e precisarão de grants explícitos.
Tabelas existentes mantêm os grants atuais, e conexões diretas não são afetadas.
Mesmo sem impacto imediato, a política deve ser decidida antes dessa data.

Os dois advisors `INFO` restantes são:

- `events.outbox_events`: RLS habilitado, sem policy de usuário;
- `events.dlq_events`: RLS habilitado, sem policy de usuário.

Esse estado é deliberado: ambas estão na
[allowlist](../../supabase/migrations/.no-rls-allowlist.txt), negam acesso por
padrão a papéis sem `BYPASSRLS` e também não concedem acesso a `anon` ou
`authenticated`. Escritas e leituras operacionais passam pelo pool de serviço.

### Funções com `search_path` fixado

O catálogo de produção confirma `search_path = ''` nas funções:

- `crm.prevent_lead_delete_with_active_deal()`
- `exports.set_jobs_updated_at()`
- `audit.ensure_event_partitions(integer)`

As duas primeiras foram corrigidas por
`20260718150712_fix_function_search_paths.sql`; a função de partições já foi
criada com o mesmo hardening por
`20260718152529_maintain_audit_event_partitions.sql`.

### Colisão histórica de `20260522120000`

O ledger remoto registra `20260522120000` e `20260522120001` com o nome
`partner_royalties`, enquanto o Git preserva `20260522120000` como a antiga
tabela de webhook Abacate e `20260522120001` como `partner_royalties`. Essa
divergência histórica não deve ser apagada, renomeada ou reescrita.

A migration forward-only
`20260718150751_reconcile_20260522_history_collision.sql` está aplicada e
confirma que as duas linhagens convergiram para o mesmo schema final. O estado
correto é **histórico reconciliado por checkpoint**, não “ledger reescrito”.

### Proteção contra senhas vazadas

O advisor de segurança atual não reporta proteção contra senhas vazadas
desabilitada. Isso, isoladamente, não confirma que a integração Have I Been
Pwned esteja habilitada no Auth hospedado, porque o MCP disponível não expõe a
configuração efetiva do provedor de e-mail.

A confirmação definitiva permanece pendente no Supabase Dashboard, em
`Auth > Providers > Email`. Até essa conferência, a formulação segura é:
“o advisor não apresenta o achado de senhas vazadas”; não declarar a proteção
como confirmadamente habilitada. O arquivo local `supabase/config.toml` não é
versionado e não comprova o estado de produção.

## Estado operacional

O pipeline direto de Hostinger (`make deploy-prod`) sincroniza e publica a
aplicação, mas **não executa nem valida migrations Supabase**. Quando uma release
contiver mudança de schema, o operador deve executar separadamente o dry-run e
o push descritos em [`migration.md`](./migration.md), antes do deploy da
aplicação quando a migration for backward-compatible.

Após qualquer alteração de schema:

1. executar novamente o checker de RLS;
2. confirmar que o dry-run remoto ficou vazio após o push;
3. consultar os advisors de segurança e performance;
4. validar grants e RLS no catálogo, sem aplicar correções genéricas às oito
   tabelas sem `tenant_id`.
