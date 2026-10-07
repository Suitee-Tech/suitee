# Diagnóstico de schema (produção/beta)

`schema-report.sql` responde "por que a API responde 500?" quando a suspeita é
schema, role ou grant ausente. É **somente leitura** e não escreve nada no banco:
usa tabelas temporárias `diag_ledger`/`diag_buckets` na própria sessão para ler
`supabase_migrations.schema_migrations` e `storage.buckets` sem falhar quando
esses objetos ainda não existem (banco recém-criado).

## Como rodar

No **SQL Editor do Supabase**, conectado como `postgres` (a role de runtime não
enxerga o ledger de migrations), cole o arquivo inteiro e execute. Por `psql`:

```bash
psql "$MIGRATION_DATABASE_URI" -X -f scripts/diagnostics/schema-report.sql
```

A saída é uma tabela `categoria | item | situacao | detalhe`. **Zero linhas =
schema, roles, grants e buckets de acordo com o repositório.** Cada linha que
aparecer traz a correção no campo `detalhe`:

| categoria | o que significa | correção |
|---|---|---|
| `ledger` `FALTANDO` | migration do repositório não aplicada | `make deploy-prod` (com `MIGRATION_APPROVAL_SHA` quando o preflight pedir) |
| `ledger` `EXTRA` | versão aplicada que não existe no repositório | não edite o ledger: investigue drift antes de qualquer push |
| `schema` / `tabela` / `extensao` `FALTANDO` | schema incompleto | aplicar as migrations pendentes |
| `role` `FALTANDO` (`toca_app`/`toca_service`) | as migrations **não** criam essas roles (carregam senha) | [`hostinger-provisioning.md` §5](../../docs/deployment/hostinger-provisioning.md) |
| `role` `toca_app SEM MEMBERSHIP` | RLS `FOR ALL TO authenticated` não se aplica: tudo é negado | `GRANT authenticated TO toca_app;` |
| `role` `BYPASSRLS` divergente | `toca_service` sem BYPASSRLS (quebra outbox/DLQ) ou `toca_app` com ele (quebra isolamento) | recriar a role com o atributo correto |
| `grant` `SEM GRANTS` | "permission denied for table" na API | grants de runtime do [`production-deploy.md` §1.4](../../docs/deployment/production-deploy.md) |
| `grant` `GRANT INDEVIDO` | role de runtime com acesso ao ledger de checksums | `REVOKE ALL ... FROM toca_app, toca_service` |
| `rls` `SEM RLS` | tabela com `tenant_id` sem RLS | aplicar as migrations de RLS |
| `storage` `FALTANDO` | bucket usado pelo código não existe | criar os buckets (as migrations criam os principais) |

O relatório **não** julga policies de `storage.objects`: o bloco que as cria só
age quando a role de migrations é dona da tabela (na prática, `supabase_storage_admin`),
e o backend usa service role + URL assinada. Também tolera (`toleradas`)
`portal.feed_cache`, ausente de propósito na linhagem histórica de produção.

## Regenerar o snapshot esperado

O arquivo embute a lista de versões, tabelas, schemas e buckets extraída de
`supabase/migrations/` **no commit em que foi gerado** (ver cabeçalho). Quando
chegarem migrations novas, gere de novo:

```bash
python3 - <<'PY'
import re, glob, json
files = sorted(glob.glob("supabase/migrations/*.sql"))
tabelas, removidas, schemas = set(), set(), set()
re_tab = re.compile(r"create\s+table\s+(?:if\s+not\s+exists\s+)?([a-zA-Z_]\w*)\.([a-zA-Z_]\w*)", re.I)
re_drop = re.compile(r"drop\s+table\s+(?:if\s+exists\s+)?([a-zA-Z_]\w*)\.([a-zA-Z_]\w*)", re.I)
re_sch = re.compile(r"create\s+schema\s+(?:if\s+not\s+exists\s+)?([a-zA-Z_]\w*)", re.I)
for f in files:
    sql = re.sub(r"--[^\n]*", "", open(f, encoding="utf-8", errors="replace").read())
    tabelas |= {f"{m.group(1)}.{m.group(2)}".lower() for m in re_tab.finditer(sql)}
    removidas |= {f"{m.group(1)}.{m.group(2)}".lower() for m in re_drop.finditer(sql)}
    schemas |= {m.group(1).lower() for m in re_sch.finditer(sql)}
print(json.dumps({"versoes": sorted(f.split('/')[-1].split('_')[0] for f in files),
                  "tabelas": sorted(t for t in tabelas - removidas if not t.endswith("._") and t != "audit.events_"),
                  "schemas": sorted(schemas)}, ensure_ascii=False, indent=1))
PY
```

Substitua as listas `esperado_versoes` e `esperado_tabelas` do SQL pelo resultado
(um valor por linha, como está no arquivo) e mantenha `toleradas` como está.
