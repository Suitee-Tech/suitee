# Locação (Rentals) — BDD

Operação contínua pós-fechamento: contratos de locação ativos, geração de
parcelas, vistorias e manutenção do imóvel ao longo do contrato.

## Rotas cobertas

- `/locacao` — listagem de contratos de locação ativos e histórico.
  → [rentals-list.feature](./rentals-list.feature)
- `/locacao/:id` — detalhe do contrato com financeiro, contas de utilidade, lembretes.
  → [rental-detail.feature](./rental-detail.feature)
- `/manutencao` — fila de manutenções e vistorias.
  → [maintenance.feature](./maintenance.feature)

## Permissões relevantes

- `rentals:read`, `rentals:inspect`.
  (P1/A7: `rentals:write` foi removida do catálogo — não existe rota de escrita
  de locação. As escritas da tela de locação são contas de consumo, régua de
  lembretes e configuração de cobrança, guardadas por `charges:write`.)
- `charges:read`, `charges:write` para parcelas.
- `finance:approve_transfer` para repasses ao proprietário.
- `documents:read/write` para anexos (vistoria, comprovantes).
- `tickets:write` para abrir chamados de manutenção.

## Integrações relevantes

- **toca-financial** — geração automática de parcelas e repasses.
- **Concessionárias / leitura de medidor** — contas de utilidade (água, luz, gás).
- **Fornecedores de manutenção** — ordens de serviço.
- **CRM** — enriquecimento de locatário/proprietário com dados do lead.
- **Audit trail** — histórico do contrato.

## Pendências para drill-down (próxima rodada)

- Detalhar passos de cada cenário.
- Cenários de reajuste anual (IGPM, IPCA) com cálculo automático.
- Cenários de rescisão antecipada com multa proporcional.
- Cenários de transferência de titularidade.
- Cenários de seguro fiança e caução.
