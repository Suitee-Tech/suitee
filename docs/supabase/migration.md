# Integração e migrations Supabase

Esta é a referência operacional para Supabase Auth, Postgres e Storage. O
snapshot de produção verificado fica em [`status.md`](./status.md); as regras
para criar migrations ficam em
[`supabase/migrations/GUIDELINES.md`](../../supabase/migrations/GUIDELINES.md).

## Visão geral

- **Auth:** validação de JWT via JWKS do Supabase (RS256/ES256); o middleware
  rejeita tokens HS256.
- **Banco:** Supabase Postgres com JSONB e isolamento multi-tenant por RLS.
- **Storage:** Supabase Storage quando `STORAGE_PROVIDER=supabase`.
- **Schema versionado:** [`supabase/migrations/`](../../supabase/migrations/).

## Variáveis de ambiente

A lista completa e comentada está em [`.env.example`](../../.env.example). As
variáveis principais são:

```env
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_JWKS_URL=${SUPABASE_URL}/auth/v1/.well-known/jwks.json
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

DATABASE_URI=
SUPABASE_DB_URL=
DATABASE_URI_SERVICE=

STORAGE_PROVIDER=supabase
```

Regras importantes:

- `SUPABASE_SERVICE_ROLE_KEY` existe apenas no backend e nunca deve ser exposta
  no bundle do frontend.
- `DATABASE_URI` é a conexão principal exigida pelo Compose de produção.
- `SUPABASE_DB_URL` é o alias explícito usado pelos serviços integrados ao
  Supabase; em produção ele deve apontar para o mesmo banco tenant-scoped de
  `DATABASE_URI`.
- `DATABASE_URI_SERVICE` é reservada a rotinas internas que precisam do papel
  de serviço/`BYPASSRLS`; em release ela deve ser explícita e distinta da URI
  tenant-scoped.
- Use conexão direta ou Pooler em modo **SESSION**, ambos na porta 5432. Não use
  transaction pooling na porta 6543 para fluxos que dependem de estado de
  sessão como `request.jwt.claims`.

## Estado atual de produção

Em 18 de julho de 2026:

- as 57 migrations versionadas constam no ledger remoto;
- o checker aprovou 60 tabelas multi-tenant, com 2 exceções allowlisted e 1
  tabela removida;
- as 67 tabelas físicas que possuem `tenant_id` estão com RLS habilitado;
- as duas funções anteriormente apontadas pelo advisor estão com
  `search_path = ''`;
- a colisão histórica `20260522120000` foi reconciliada por uma migration
  forward-only, sem reescrever o ledger.

Detalhes, exceções e limitações de evidência sobre proteção contra senhas
vazadas estão em [`status.md`](./status.md).

## Aplicar migrations com segurança

Nunca reaplique todos os arquivos com um loop de `psql -f`. Esse replay cego
ignora o ledger e pode agravar ou recriar divergências como a colisão histórica
de `20260522120000`. Também não edite, renomeie ou remova uma migration que já
chegou a qualquer ambiente compartilhado; crie sempre uma migration
forward-only.

Antes de acessar produção, valide o conjunto versionado:

```bash
make check-rls
```

Com `DATABASE_URI_SERVICE` carregada de uma fonte segura, execute primeiro o
dry-run usando a mesma URI que será usada no push:

```bash
supabase db push --db-url "$DATABASE_URI_SERVICE" --dry-run
```

Revise a lista de versões pendentes. Se ela for exatamente a esperada e as
migrations forem backward-compatible com a release anterior, aplique:

```bash
supabase db push --db-url "$DATABASE_URI_SERVICE" --yes
```

Em seguida, repita o dry-run; ele deve indicar que não há migration pendente:

```bash
supabase db push --db-url "$DATABASE_URI_SERVICE" --dry-run
```

Finalize consultando o ledger e os advisors pelo Supabase CLI/MCP e executando
uma verificação funcional somente leitura. Para alterações de RLS, valide ainda
o comportamento com um JWT de tenant em ambiente isolado antes de produção.

### Relação com o deploy da Hostinger

O caminho direto, `make deploy-prod`, executa `rsync`, build das imagens na VPS,
readiness, smoke e promoção/rollback. Ele **não chama `supabase db push`** e não
deve ser tratado como evidência de que o schema está atualizado.

Quando uma release depender de migration:

1. faça o dry-run remoto;
2. aplique a migration backward-compatible;
3. confirme dry-run vazio e advisors;
4. publique a aplicação com `make deploy-prod`;
5. execute o smoke público.

O workflow legado do GitHub Actions contém seu próprio dry-run/push, mas está
documentado separadamente porque pode não estar disponível. Consulte o
[guia Hostinger](../deployment/hostinger.md) para o estado do mecanismo de
deploy; não misture o estado de migrations entre os dois caminhos.

## Colisão histórica de migrations

Produção preserva duas entradas legadas chamadas `partner_royalties` nas
versões `20260522120000` e `20260522120001`. O Git preserva a primeira versão
como a antiga migration de webhook Abacate. As linhagens convergem depois da
remoção dos artefatos Abacate e são verificadas por
`20260718150751_reconcile_20260522_history_collision.sql`.

Esse checkpoint deve continuar no histórico. Não use comandos de repair para
“alinhar nomes”, não apague entradas remotas e não renomeie os arquivos antigos.

## Desenvolvimento local

O modo preferencial para reproduzir todo o histórico é a stack Supabase CLI:

```bash
make supabase-local-start
make supabase-local-status
```

O perfil opcional `local-db` do Docker Compose é apenas um bootstrap de
compatibilidade. Ele monta `scripts/postgres/init.sql` e um subconjunto de três
migrations antigas; portanto não oferece paridade completa com as 57 migrations
de produção. Use a stack Supabase CLI para validar uma alteração de schema.

## Storage

- Buckets, policies e convenções de path:
  [`storage_buckets.md`](./storage_buckets.md).
- Salve objetos com prefixo de tenant:
  `{tenant_id}/{dominio}/{uuid}.{ext}`.
- Mudanças de bucket ou policy também precisam ser versionadas em uma nova
  migration e verificadas com o mesmo procedimento de dry-run/push.
