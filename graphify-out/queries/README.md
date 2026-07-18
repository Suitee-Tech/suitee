# Consultas Graphify por domínio

As consultas em [`domains.json`](./domains.json) limitam o subgrafo aos principais domínios do sistema e mantêm perguntas arquiteturais reproduzíveis.

```bash
scripts/graphify-query-domain.sh deal-contract
scripts/graphify-query-domain.sh operations-sre "Qual mudança afeta o rollback por SHA?"
```

Use `jq -r '.[].id' graphify-out/queries/domains.json` para listar os domínios. O runner aceita `GRAPHIFY_BIN` e `GRAPHIFY_QUERIES_FILE` para automação/CI.
