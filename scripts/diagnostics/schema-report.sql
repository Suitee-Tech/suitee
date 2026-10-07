-- Relatório de schema — diagnóstico SOMENTE LEITURA.
--
-- Gerado do repositório em 8a87917c (101 migrations, 86 tabelas, 14 schemas).
-- Rode no SQL Editor do Supabase (ou `psql "$DATABASE_URI_SERVICE" -f scripts/diagnostics/schema-report.sql`)
-- e leia a coluna `situacao`: cada linha que não for "OK" explica erro 500 por
-- objeto ausente ou configuração errada. Nada aqui escreve no banco.
--
-- Regenerar quando chegarem migrations novas: ver scripts/diagnostics/README.md.

-- O ledger de migrations é lido por SQL DINÂMICO numa tabela temporária: assim
-- o relatório funciona também num banco onde a tabela (ou o schema) ainda não
-- existe — que é exatamente o caso de um Supabase recém-criado sem migrations.
-- Rode como `postgres` (padrão do SQL Editor): a role de runtime não enxerga o
-- ledger e o aviso abaixo explica isso em vez de dar "permission denied".
create temp table if not exists diag_ledger(version text);
truncate diag_ledger;

-- Buckets de Storage (o schema `storage` é do Supabase e pode não existir).
create temp table if not exists diag_buckets(id text);
truncate diag_buckets;

do $$
begin
    if to_regclass('supabase_migrations.schema_migrations') is not null
       and not has_schema_privilege(current_user, 'supabase_migrations', 'USAGE') then
        raise exception
            'Rode este relatório como postgres (role de migrations): a role atual (%) não tem acesso a supabase_migrations.',
            current_user;
    end if;

    if to_regclass('supabase_migrations.schema_migrations') is not null then
        execute 'insert into diag_ledger(version) select version::text from supabase_migrations.schema_migrations';
    end if;

    if to_regclass('storage.buckets') is not null then
        execute 'insert into diag_buckets(id) select id from storage.buckets';
    end if;
end $$;

with esperado_versoes(version) as (
  values
    ('20231026000000'),
    ('20260421120000'),
    ('20260422170000'),
    ('20260424120000'),
    ('20260425120000'),
    ('20260426120000'),
    ('20260429120000'),
    ('20260510120000'),
    ('20260510120100'),
    ('20260510120200'),
    ('20260510120300'),
    ('20260510120400'),
    ('20260513120000'),
    ('20260513120100'),
    ('20260514120000'),
    ('20260514120100'),
    ('20260515120000'),
    ('20260515120100'),
    ('20260515120200'),
    ('20260517120000'),
    ('20260517120100'),
    ('20260518120000'),
    ('20260519130000'),
    ('20260520120000'),
    ('20260521120000'),
    ('20260522120000'),
    ('20260522120001'),
    ('20260522120100'),
    ('20260522120200'),
    ('20260522120300'),
    ('20260522120600'),
    ('20260526120000'),
    ('20260526120100'),
    ('20260527120000'),
    ('20260527120100'),
    ('20260527120200'),
    ('20260528120000'),
    ('20260528120100'),
    ('20260528120200'),
    ('20260528130000'),
    ('20260529120000'),
    ('20260529121000'),
    ('20260529121100'),
    ('20260529121200'),
    ('20260529121300'),
    ('20260529160000'),
    ('20260606120000'),
    ('20260718052612'),
    ('20260718052718'),
    ('20260718150531'),
    ('20260718150558'),
    ('20260718150627'),
    ('20260718150656'),
    ('20260718150712'),
    ('20260718150751'),
    ('20260718152529'),
    ('20260718154005'),
    ('20260721190000'),
    ('20260725210000'),
    ('20260729195000'),
    ('20260729195100'),
    ('20260731000000'),
    ('20260731120000'),
    ('20260806120000'),
    ('20260810120000'),
    ('20260810121000'),
    ('20260810122000'),
    ('20260810123000'),
    ('20260810124000'),
    ('20260810125000'),
    ('20260815120000'),
    ('20260815130000'),
    ('20260820234459'),
    ('20260822120000'),
    ('20260822123000'),
    ('20260822124000'),
    ('20260822125000'),
    ('20260822126000'),
    ('20260829203000'),
    ('20260829221908'),
    ('20260830041920'),
    ('20260830132500'),
    ('20260830133000'),
    ('20260904000000'),
    ('20260916180000'),
    ('20260918190000'),
    ('20260919150000'),
    ('20260925090000'),
    ('20260925143000'),
    ('20260929000000'),
    ('20260929010000'),
    ('20260929020000'),
    ('20261001120000'),
    ('20261002120000'),
    ('20261002130000'),
    ('20261003120000'),
    ('20261003220000'),
    ('20261003230000'),
    ('20261005160000'),
    ('20261005190000'),
    ('20261006120000')
),
esperado_tabelas(rel) as (
  values
    ('ai.conversations'),
    ('ai.messages'),
    ('ai.tool_invocations'),
    ('audit.events'),
    ('calendar.appointments'),
    ('comm.channels'),
    ('comm.inapp_notifications'),
    ('comm.messages'),
    ('comm.notification_prefs'),
    ('comm.sent_externals'),
    ('comm.templates'),
    ('core.api_keys'),
    ('core.appearance_settings'),
    ('core.company_settings'),
    ('core.notification_settings'),
    ('core.partnerships'),
    ('core.properties'),
    ('core.role_permissions'),
    ('core.webhooks'),
    ('crm.brokers'),
    ('crm.lead_phone_quarantine'),
    ('crm.leads'),
    ('crm.roulette_audit'),
    ('crm.roulette_configs'),
    ('crm.roulette_history'),
    ('deal.contracts'),
    ('deal.deals'),
    ('deal.documents'),
    ('deal.templates'),
    ('events.dlq_events'),
    ('events.outbox_events'),
    ('events.processed_events'),
    ('exports.jobs'),
    ('financial.broker_advances'),
    ('financial.charges'),
    ('financial.collections'),
    ('financial.commissions'),
    ('financial.dimob'),
    ('financial.fiscal_deadlines'),
    ('financial.informes'),
    ('financial.invoices'),
    ('financial.journal_entries'),
    ('financial.managed_bills'),
    ('financial.nfse'),
    ('financial.partner_royalties'),
    ('financial.payments'),
    ('financial.payout_orders'),
    ('financial.platform_subscription_events'),
    ('financial.platform_subscription_payments'),
    ('financial.platform_subscriptions'),
    ('financial.reminder_rules'),
    ('financial.rental_charge_configs'),
    ('financial.rentals'),
    ('financial.report_history'),
    ('financial.sale_billing_plan'),
    ('financial.sale_billing_plan_drafts'),
    ('financial.tax_obligations'),
    ('financial.tenant_commission_rules'),
    ('financial.tenant_financial_settings'),
    ('financial.transactions'),
    ('financial.transfer_deduction_claims'),
    ('financial.transfers'),
    ('financial.utility_accounts'),
    ('financial.withdrawals'),
    ('ops.deployment_migration_checksums'),
    ('ops.inspections'),
    ('ops.keys'),
    ('ops.maintenance'),
    ('ops.suppliers'),
    ('ops.tickets'),
    ('portal.feed_cache'),
    ('portal.integrations'),
    ('portal.leads'),
    ('portal.sync_history'),
    ('signature.clicksign_credential_rotations'),
    ('signature.clicksign_credentials'),
    ('signature.envelopes'),
    ('signature.webhook_events'),
    ('toca_auth.accounts'),
    ('toca_auth.credentials'),
    ('toca_auth.groups'),
    ('toca_auth.invitations'),
    ('toca_auth.password_resets'),
    ('toca_auth.tenant_settings'),
    ('toca_auth.user_preferences')
),
esperado_schemas(nsp) as (
  values
    ('ai'),
    ('audit'),
    ('calendar'),
    ('comm'),
    ('core'),
    ('crm'),
    ('deal'),
    ('events'),
    ('exports'),
    ('financial'),
    ('ops'),
    ('portal'),
    ('signature'),
    ('toca_auth')
),
esperado_buckets(id) as (
  values
    ('toca-avatars'),
    ('toca-documents'),
    ('toca-logos'),
    ('toca-message-attachments'),
    ('toca-property-images'),
    ('financial-proofs')
),
-- Objetos que a própria migration trata como opcionais: a linha histórica de
-- produção não os tem e o código convive com isso (a migration usa IF EXISTS).
toleradas(rel) as (
  values
    ('portal.feed_cache')
),
ledger as (
  select version from diag_ledger
),
checagens as (
  select 'ambiente' as categoria, 'banco' as item, 'OK' as situacao,
         current_database() || ' · ' || current_user || ' · ' || version() as detalhe

  union all
  select 'ledger', 'schema_migrations', 'FALTANDO',
         'tabela supabase_migrations.schema_migrations ausente: NENHUMA migration foi aplicada'
   where to_regclass('supabase_migrations.schema_migrations') is null

  union all
  select 'ledger', 'aplicadas', 'OK', count(*)::text || ' versões no ledger'
    from ledger
   where to_regclass('supabase_migrations.schema_migrations') is not null

  union all
  select 'ledger', e.version, 'FALTANDO',
         'migration do repositório que NÃO está aplicada neste banco'
    from esperado_versoes e
   where to_regclass('supabase_migrations.schema_migrations') is not null
     and not exists (select 1 from ledger l where l.version = e.version)

  union all
  select 'ledger', l.version, 'EXTRA',
         'versão aplicada que não existe no repositório (drift de ledger)'
    from ledger l
   where not exists (select 1 from esperado_versoes e where e.version = l.version)

  union all
  select 'schema', e.nsp, 'FALTANDO', 'schema esperado pelo código não existe'
    from esperado_schemas e
   where not exists (select 1 from pg_namespace n where n.nspname = e.nsp)

  union all
  select 'extensao', x.nome, 'FALTANDO', 'extensão exigida pelas migrations'
    from (values ('pgcrypto'), ('pg_cron')) as x(nome)
   where not exists (select 1 from pg_extension pe where pe.extname = x.nome)

  union all
  select 'tabela', e.rel, 'FALTANDO', 'tabela esperada não existe'
    from esperado_tabelas e
   where to_regclass(e.rel) is null
     and not exists (select 1 from toleradas t where t.rel = e.rel)

  union all
  select 'rls', c.oid::regclass::text, 'SEM RLS',
         'tabela com tenant_id sem row level security'
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where c.relkind = 'r'
     and c.relrowsecurity = false
     and exists (
       select 1 from information_schema.columns col
        where col.table_schema = n.nspname
          and col.table_name = c.relname
          and col.column_name = 'tenant_id'
     )

  union all
  select 'role', r.nome, 'FALTANDO', 'papel do Supabase ausente'
    from (values ('anon'), ('authenticated'), ('service_role')) as r(nome)
   where not exists (select 1 from pg_roles pr where pr.rolname = r.nome)

  union all
  select 'role', 'service_role', 'SEM BYPASSRLS',
         'DATABASE_URI_SERVICE precisa de BYPASSRLS para as rotinas internas'
   where exists (select 1 from pg_roles where rolname = 'service_role' and rolbypassrls = false)

  -- Roles de aplicação: as migrations NÃO as criam (carregam senha de login).
  union all
  select 'role', r.nome, 'FALTANDO',
         'role de aplicação ausente: crie no SQL Editor (como postgres) antes do primeiro deploy'
    from (values ('toca_app'), ('toca_service')) as r(nome)
   where not exists (select 1 from pg_roles pr where pr.rolname = r.nome)

  -- Sem este membership as políticas RLS (FOR ALL TO authenticated) não se
  -- aplicam a toca_app: ele vira deny-by-default em toda tabela com RLS e a API
  -- responde 500/404 em qualquer consulta de tenant.
  union all
  select 'role', 'toca_app', 'SEM MEMBERSHIP',
         'toca_app não é membro de authenticated: rode GRANT authenticated TO toca_app;'
   where exists (select 1 from pg_roles where rolname = 'toca_app')
     and not pg_has_role('toca_app', 'authenticated', 'MEMBER')

  union all
  select 'role', 'toca_service', 'SEM BYPASSRLS',
         'toca_service precisa de BYPASSRLS (outbox/DLQ e rotinas cross-tenant)'
   where exists (select 1 from pg_roles where rolname = 'toca_service' and rolbypassrls = false)

  union all
  select 'role', 'toca_app', 'BYPASSRLS INDEVIDO',
         'toca_app é a role tenant-scoped: com BYPASSRLS o isolamento entre imobiliárias deixa de existir'
   where exists (select 1 from pg_roles where rolname = 'toca_app' and rolbypassrls = true)

  union all
  select 'storage', e.id, 'FALTANDO', 'bucket usado pelo código não existe'
    from esperado_buckets e
   where not exists (select 1 from diag_buckets b where b.id = e.id)


  -- Grants de runtime (§1.4 do production-deploy.md): sem eles toda consulta vira
  -- "permission denied for table" e a API responde 500.
  union all
  select 'grant', 'toca_app', 'SEM GRANTS',
         count(*)::text || ' tabela(s) de aplicação sem SELECT. Ex.: ' ||
         left(string_agg(c.oid::regclass::text, ', ' order by c.oid::regclass::text), 180)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where c.relkind = 'r'
     and n.nspname in (select nsp from esperado_schemas)
     and c.oid <> coalesce(to_regclass('ops.deployment_migration_checksums'), 0)
     and exists (select 1 from pg_roles where rolname = 'toca_app')
     and not has_table_privilege('toca_app', c.oid, 'SELECT')
  having count(*) > 0

  union all
  select 'grant', 'toca_service', 'SEM GRANTS',
         count(*)::text || ' tabela(s) de aplicação sem SELECT. Ex.: ' ||
         left(string_agg(c.oid::regclass::text, ', ' order by c.oid::regclass::text), 180)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where c.relkind = 'r'
     and n.nspname in (select nsp from esperado_schemas)
     and c.oid <> coalesce(to_regclass('ops.deployment_migration_checksums'), 0)
     and exists (select 1 from pg_roles where rolname = 'toca_service')
     and not has_table_privilege('toca_service', c.oid, 'SELECT')
  having count(*) > 0

  -- O ledger de checksums é append-only e exclusivo da role de migrations.
  union all
  select 'grant', 'ops.deployment_migration_checksums', 'GRANT INDEVIDO',
         'role de runtime com acesso ao ledger de checksums (revogue)'
   where to_regclass('ops.deployment_migration_checksums') is not null
     and (
       (exists (select 1 from pg_roles where rolname = 'toca_app')
        and has_table_privilege('toca_app', 'ops.deployment_migration_checksums', 'SELECT'))
       or
       (exists (select 1 from pg_roles where rolname = 'toca_service')
        and has_table_privilege('toca_service', 'ops.deployment_migration_checksums', 'SELECT'))
     )
)
select categoria, item, situacao, detalhe
  from checagens
 where situacao <> 'OK'
 order by case categoria
            when 'ledger' then 1 when 'schema' then 2 when 'extensao' then 3
            when 'tabela' then 4 when 'rls' then 5 when 'role' then 6
            when 'grant' then 7 else 8 end,
          item;
