# Financeiro — BDD

Núcleo financeiro da imobiliária: cobranças (faturas), repasses ao
proprietário, conciliação, fiscal e relatórios. Costura todo o ciclo de
valor pós-fechamento de negócios.

## Rotas cobertas

- `/financeiro` — painel financeiro com cobranças, repasses, conciliação e lançamentos.
  → [financial-overview.feature](./financial-overview.feature)
- `/inadimplencia` — gestão de cobranças vencidas.
  → [inadimplencia.feature](./inadimplencia.feature)
- `/fiscal` — relatórios fiscais e emissão de documentos.
  → [fiscal.feature](./fiscal.feature)
- `/relatorios` — relatórios cruzados (financeiro + CRM + portfólio).
  → [reports.feature](./reports.feature)

## Permissões relevantes

- `finance:read`, `finance:write`, `finance:export`, `finance:approve_transfer`.
- `charges:read`, `charges:write`.
- `fiscal:read`, `fiscal:generate`.
- `reports:read`, `reports:export`.
- `system:view_audit_trail` para histórico.

## Integrações relevantes

- **Bancos / boleto / Pix** — emissão e conciliação de cobranças.
- **toca-financial** (serviço Go) — outbox de eventos para cobrança e repasse.
- **Receita / NFS-e** — emissão fiscal por município.
- **Supabase Storage** — comprovantes, boletos, recibos.

## Pendências para drill-down (próxima rodada)

- Detalhar `Dado/Quando/Então` por cenário (payloads, mensagens, máscaras).
- Cenários de conciliação bancária (importação OFX/CSV, matching automático).
- Cenários de quitação parcial, desconto e juros calculados automaticamente.
- Cenários de cancelamento de repasse aprovado (estorno).
- Cenários de fechamento contábil mensal.
