# Suíte E2E — Cenários Cariri (real stack)

Esta suíte executa os 14 cenários ponta a ponta documentados em
[`docs/cariri/cariri-e2e-test-report.md`](../../docs/cariri/cariri-e2e-test-report.md)
contra a stack real que já está rodando localmente.

- **Frontend (nginx/Docker):** `http://localhost:3000`
- **Gateway (API real):** `http://localhost:8080/api/v1`
- **Banco:** Supabase local (Postgres) via stack

## Executar

```bash
# stack
make up ENV=local SUPABASE_LOCAL=0
# (ou com SUPABASE_LOCAL=1 para subir Supabase via CLI)

cd toka
./node_modules/.bin/playwright install chromium   # 1ª vez

# Suíte completa (15 testes: smoke + 14 cenários)
E2E_BASE_URL=http://localhost:3000 \
  ./node_modules/.bin/playwright test --config=playwright.cariri.config.ts e2e-cariri/
```

Relatório HTML em `toka/playwright-cariri-report/`; screenshots em `toka/test-results/cariri/`.

## Estrutura

| Arquivo | Cenário |
|---|---|
| `smoke.spec.ts` | Cenário 0 — smoke de autenticação |
| `c01-venda-financiada.spec.ts` | 1 — Venda financiada |
| `c02-venda-a-vista.spec.ts` | 2 — Venda à vista (sinal + saldo) |
| `c03-alto-padrao-parceiro.spec.ts` | 3 — Alto padrão com parceria |
| `c04-permuta.spec.ts` | 4 — Permuta parcial |
| `c05-credito-recusado.spec.ts` | 5 — Crédito recusado e reabertura |
| `c06-locacao-seguro-fianca.spec.ts` | 6 — Locação com seguro-fiança |
| `c07-locacao-fiador.spec.ts` | 7 — Locação com fiador |
| `c08-locacao-caucao.spec.ts` | 8 — Caução em dinheiro |
| `c09-administracao.spec.ts` | 9 — Administração (condomínio/IPTU/água) |
| `c10-inadimplencia.spec.ts` | 10 — Inadimplência, multa e juros |
| `c11-manutencao.spec.ts` | 11 — Manutenção e desconto no repasse |
| `c12-reajuste.spec.ts` | 12 — Reajuste anual |
| `c13-rescisao.spec.ts` | 13 — Rescisão e caução |
| `c14-venda-imovel-ocupado.spec.ts` | 14 — Venda de imóvel ocupado |
| `c-verify-traducao.spec.ts` | Regressão — tradução dos rótulos econômicos (esteira) |

`support/seed.ts` — helpers de seed via API (`properties`, `leads`, `deals`,
`contracts`, `rental-charge-configs`, `charges`, `partnerships`, `maintenance`).
`support/helpers.ts` — login pela UI + aceite do modal de Privacidade.
