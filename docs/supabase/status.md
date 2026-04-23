# Supabase: Status e Referências

## Fonte da verdade

- Variáveis e recomendações: [.env.example](file:///Users/macbookair/toca/.env.example)
- Migrations: `supabase/migrations/`
- Scripts auxiliares (dev/local): `scripts/postgres/`

## Estado atual (alto nível)

- Auth: validação via JWKS do Supabase (RS256/ES256) no middleware
- DB: Postgres (Supabase) com JSONB + RLS
- Storage: Supabase Storage (buckets e policies)

## Próximos passos típicos

- Garantir que migrations do repo estejam aplicadas no projeto Supabase
- Validar RLS e `DATABASE_URI_SERVICE` para rotinas internas (quando aplicável)
- Conferir buckets/policies conforme [storage_buckets.md](file:///Users/macbookair/toca/docs/supabase/storage_buckets.md)

