# Operações — BDD

Operação diária: chamados (tickets) de suporte e manutenção, agenda
(calendário de visitas, vistorias, reuniões) e relacionamento com parceiros
externos.

## Rotas cobertas

- `/chamados` — tickets com SLA, triagem e comentários.
  → [chamados.feature](./chamados.feature)
- `/agenda` — calendário com 4 modos (mês, semana, dia, lista).
  → [agenda.feature](./agenda.feature)
- `/parceiros` — gestão de parceiros (corretores externos, fornecedores).
  → [parceiros.feature](./parceiros.feature)

## Permissões relevantes

- `tickets:read`, `tickets:write`.
- `brokers:read`, `brokers:write` para parceiros corretores.
- `leads:read`, `properties:read`, `deals:read` para vinculação de eventos.

## Integrações relevantes

- **WebSocket** (toca-ops) — atualização ao vivo de tickets e calendar.
- **Email / SMS / push** — convites e lembretes de eventos.
- **Google Calendar / Outlook** — sincronização opcional de agenda.
- **CRM** — vincular eventos a leads, deals, imóveis.

## Pendências para drill-down (próxima rodada)

- Detalhar passos por cenário.
- Cenários de SLA com escalonamento automático.
- Cenários de sincronização bidirecional com Google/Outlook.
- Cenários de comissionamento para parceiros corretores.
- Cenários de conflito de agenda e sugestão de horário.
