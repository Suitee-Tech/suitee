# Runbook: PostgREST sem schemas expostos (log de erro em loop)

> Métrica gatilho: `schema "pg_pgrst_no_exposed_schemas" does not exist` dominando os erros do Postgres (Supabase → Logs → Postgres), SQLSTATE `3F000`, usuário `authenticator`.
> Severidade: P3 — **não afeta o produto** (nenhum serviço nosso usa PostgREST), mas polui o log, esconde erro real e mantém a API REST (`/rest/v1/`) fora do ar em 503.

## Sintoma

Logs do Supabase com milhares de linhas iguais:

```
schema "pg_pgrst_no_exposed_schemas" does not exist
sql_state_code: 3F000   user_name: authenticator   application_name: PostgREST 14.18
query: WITH base_types AS ( ... FROM pg_class c JOIN pg_namespace n ... )
```

Medido em 11/10/2026 no projeto de produção: **~85% dos erros** eram esta linha. A API REST
respondia `503 PGRST002` ("Could not query the database for the schema cache. Retrying.")
para qualquer requisição.

## Causa

PostgREST monta o cache de schema consultando **os schemas expostos** (config
`db-schemas` / `PGRST_DB_SCHEMAS`). Quando a lista resolvida fica **vazia**, o PostgREST 12+
substitui por um schema-sentinela (`pg_pgrst_no_exposed_schemas`) só para conseguir rodar a
consulta — e a consulta falha, porque esse schema não existe (`3F000`). O cache nunca carrega,
a API responde 503 e o PostgREST **retenta em laço**: uma linha de ERROR por tentativa. É por
isso que um único problema domina o volume de erros.

Confirmado por comparação: o projeto de **beta** responde `200` ("standard public schema") e o
de **produção** respondia `503` — o mesmo PostgREST, mesma versão de app, configuração de
schemas expostos diferente.

## Diagnóstico (2 min)

```bash
# 1. A API REST está de pé? (200 = cache carregado; 503 = o defeito)
curl -s -o /dev/null -w "%{http_code}\n" "$SUPABASE_URL/rest/v1/" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"

# 2. Quais schemas estão expostos? (a resposta enumera a lista)
curl -s "$SUPABASE_URL/rest/v1/" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "Accept-Profile: nao_existe"
# esperado: "Only the following schemas are exposed: public, storage, graphql_public"

# 3. O PostgREST está em laço ou ocioso? (ocioso = LISTEN "pgrst")
psql "$MIGRATION_DATABASE_URI" -X -A -c \
  "select pid, state, query from pg_stat_activity where usename = 'authenticator';"

# 4. A configuração por papel existe?
psql "$MIGRATION_DATABASE_URI" -X -A -c \
  "select rolconfig from pg_roles where rolname = 'authenticator';"
```

## Mitigação (imediata, sem dashboard)

A configuração **no banco** (por papel) tem precedência e é lida no `reload config`. Rode como
`postgres` (a `MIGRATION_DATABASE_URI` do ambiente já é esse usuário):

```sql
ALTER ROLE authenticator SET pgrst.db_schemas = 'public, storage, graphql_public';
NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
```

Depois confirme com o passo 1 (deve virar `200`) e o passo 3 (deve virar `LISTEN "pgrst"`).
Aplicado em produção em 11/10/2026; a API voltou para `200` em segundos.

**Por que esses três schemas:** é o padrão do Supabase e o que o beta expõe. `public` está
**vazio** no nosso banco (0 tabelas) e `storage`/`graphql_public` são do próprio Supabase. Os
schemas de negócio (`financial`, `crm`, `core`, `audit`, `portal`, …) continuam **fora** da
lista — verificado: todos respondem `406 PGRST106` (schema inválido).

## Verificação de segurança (sempre depois de mexer nisso)

```bash
for s in financial crm core audit portal; do
  printf "%-10s " "$s"
  curl -s -o /dev/null -w "%{http_code}\n" "$SUPABASE_URL/rest/v1/" \
    -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
    -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "Accept-Profile: $s"
done
# esperado: 406 para TODOS (nenhum schema de negócio exposto)
```

## Reversão

```sql
ALTER ROLE authenticator RESET pgrst.db_schemas;
NOTIFY pgrst, 'reload config';
```

Consequência: com a lista vazia, o laço de erro e o `503` da API REST **voltam** (era o estado
anterior). Só reverta se a intenção for manter o PostgREST fora do ar de propósito — nesse caso,
o ruído de log precisa ser aceito como conhecido.

## Prevenção

- Nas configurações do projeto (Supabase → Project Settings → API → **Exposed schemas**),
  manter `public, storage, graphql_public`. A configuração do dashboard é a fonte da verdade da
  plataforma; a do banco (acima) é o cinto de segurança quando ela vem vazia.
- **Nunca** incluir `financial`, `crm`, `core`, `audit`, `portal`, `deal`, `events` etc. na lista:
  a API REST é acessível com a chave anônima, e a proteção passaria a depender só de RLS.
- O produto **não usa PostgREST** (nem `supabase-js` no frontend): os serviços Go falam direto
  com o Postgres pelo pooler e o frontend fala com o gateway. Por isso este incidente nunca
  chegou ao usuário — e por isso o critério de aceite é "parou o ruído e o isolamento segue",
  não "a API REST voltou" (que é consequência).

## Escalação

Se depois da mitigação a API continuar `503`: (1) confirmar que o `NOTIFY` rodou no **mesmo
banco** a que o PostgREST está conectado (`database_name: postgres` no log); (2) comparar com um
projeto saudável (`Accept-Profile` inválido lista os schemas); (3) abrir chamado no Supabase
informando o `PGRST002` e o `3F000` — pode ser bug de plataforma na leitura da configuração.
