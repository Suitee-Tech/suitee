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

## Plano pré-contrato (esteira)

Antes de a minuta existir, o plano-base da locação define **prazo do contrato em
meses** (padrão 30; a imobiliária pode mudar o padrão em *Configurações
financeiras → Padrões* — `default_lease_term_months`, 1 a 120), início, término,
dia de vencimento e o tratamento do primeiro aluguel (pró-rata no primeiro mês
ou acumulado no mês seguinte).

Regras implementadas:

- início + prazo ⇒ término; prazo ⇒ término; término editado ⇒ prazo em meses
  inteiros. A soma de meses ancora no último dia do mês alvo (31/01 + 1 mês =
  28/02), então o residual nunca conta dias fora do contrato;
- o primeiro aluguel e o último são proporcionais aos dias reais do mês
  (actual/actual), o mesmo critério do backend (`rental_charge_config`);
- a prévia "Calendário de cobranças do contrato" mostra o pró-rata do primeiro
  mês e o residual do término antes de gerar a minuta;
- a projeção da aba Financeiro aceita `start_date`/`end_date` opcionais
  (`GET /financial-preview/deals/:id`) e usa o rascunho do plano, então o
  calendário projetado bate com o configurado.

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
