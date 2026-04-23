# Integração com Supabase (Auth + Postgres + Storage)

Este documento é a referência canônica para configurar o projeto com Supabase, alinhado ao estado atual do repositório.

## Visão Geral

- **Auth**: validação de JWT via JWKS do Supabase (RS256/ES256). O middleware rejeita tokens HS256.
- **Banco**: Postgres (Supabase) com JSONB + RLS (isolamento por `tenant_id`).
- **Storage**: Supabase Storage (ativado por `STORAGE_PROVIDER=supabase`).

## Variáveis de ambiente

A lista completa e comentada fica em [.env.example](file:///Users/macbookair/toca/.env.example). Em geral:

```env
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_JWKS_URL=${SUPABASE_URL}/auth/v1/.well-known/jwks.json
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

DATABASE_URI=
DATABASE_URI_SERVICE=

STORAGE_PROVIDER=supabase
```

Regras importantes:

- `SUPABASE_SERVICE_ROLE_KEY` deve existir apenas no backend.
- `DATABASE_URI_SERVICE` existe para operações internas que precisam bypassar RLS. Em Supabase, prefira uma conexão direta (porta 5432) com um role com `BYPASSRLS`/`service_role`. O pooler não garante bypass de RLS.

## Storage (Buckets e policies)

- Buckets e convenções de path: [storage_buckets.md](file:///Users/macbookair/toca/docs/supabase/storage_buckets.md)
- Recomenda-se salvar arquivos com prefixo de tenant: `{tenant_id}/{dominio}/{uuid}.{ext}`

## Local dev

Existem dois modos comuns:

1. **Usar Supabase remoto (recomendado)**: defina `DATABASE_URI` apontando para o pooler do projeto e rode a stack normalmente.
2. **Usar Postgres local (opcional)**: suba o perfil `local-db` do compose e use a string local (ver comentários em `.env.example`).

As migrations SQL vivem em `supabase/migrations/` e devem ser tratadas como fonte da verdade do schema.
