# Evidência — snapshot Graphify regenerado após a revisão documental (P2-11)

> Data: 2026-10-03. Escopo: regenerar o snapshot do grafo de conhecimento após a
> rodada documental P2-08/P2-09/P2-10, reextrair os Markdown alterados, revisar
> o diff documental do grafo e guardar esta evidência.

## Comando executado

```sh
.venv/bin/graphify update .
```

- Extração AST/estrutural dos 1.574 arquivos não cacheados (8 workers), sem LLM.
- Estado anterior arquivado automaticamente pelo próprio graphify em
  `graphify-out/2026-10-03/` (backup local, ignorado pelo git por
  `.gitignore` — mesmo padrão dos snapshots anteriores).
- Aviso esperado: 44 arquivos de layout DBML (`*.dbml.layout.json`,
  `.linkcheck-baseline.json`, `sources.json` etc.) produziram zero nós; são
  artefatos de configuração, não fazem parte do corpus documental.

## Contagens do grafo

| Métrica | Antes (commit `66981b14`) | Depois (commit `4e51a00b`) | Δ |
|---|---:|---:|---:|
| Nós | 26.059 | 26.737 | +678 |
| Relações | 62.039 | 63.610 | +1.571 |
| Comunidades | 1.319 | 1.364 | +45 |
| Documentos (.md) no grafo | 265 | 273 | +8 |

Rótulos de comunidade: regenerados de forma determinística
(`.graphify_labels.json`), sem custo de API.

## Diff documental do grafo

Documentos **adicionados** (8) — todos entraram no grafo com nós de arquivo,
títulos de seção e arestas de link:

- `docs/diagnostics/2026-10-03-diagnostico-estado-atual.md`
- `docs/operations/evidence/migration-gate-beta-2026-10-03.md`
- `docs/operations/evidence/supabase-auth-beta-2026-10-03.md`
- `docs/operations/evidence/supabase-data-api-2026-10-03.md`
- `docs/operations/runbooks/supabase-auth-hardening.md`
- `docs/supabase/data-api-policy.md` (P2-09)
- `docs/supabase/identity-tables-rls.md` (P2-10)
- `docs/supabase/performance-advisors-triage.md` (P2-08)

Documentos **alterados** (8, diffs a nível de título/seção):

- `docs/ANALISE_DIAGNOSTICO.md` — nova seção “Histórico — diagnóstico de julho/2026”
- `docs/TODO.md` — novas seções da rodada 2026-10
- `docs/architecture/services/toca-comm/README.md` — “Engines de fundo e notificações por e-mail”
- `docs/architecture/services/toca-deal/README.md` — “Engines de fundo”
- `docs/features/comunicacao/notificacoes-email-beta.md` — seções F6/F6.1/F6.2
- `docs/features/financeiro/README.md` — “Extrato do proprietário”
- `docs/features/locacao/README.md` — “Plano pré-contrato (esteira)”
- `docs/operations/credencial-interna-por-servico.md` — “Estado da migração no beta (2026-10-03)”

Documentos **removidos**: nenhum.

## Nota sobre a extração semântica (LLM)

O `update` reextraiu estruturalmente os Markdown alterados (nós de arquivo +
cabeçalhos + links). A extração semântica com LLM (Gemini/OpenAI) não foi
executada porque não há chave de API configurada neste ambiente; o manifest
histórico mostra que nenhum documento do corpus jamais teve `semantic_hash`
preenchido — ou seja, o procedimento mantém o mesmo nível de extração dos
snapshots anteriores (consistente, sem regressão). Fica registrado como
pendência opcional: executar o passo semântico com LLM quando houver chave.
