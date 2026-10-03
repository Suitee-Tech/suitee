# Esteira de Negócios — BDD

Esteira (Kanban) onde negócios (deals) avançam entre estágios — desde a
qualificação inicial até o fechamento ou perda. É a feature central que
costura CRM, imóveis, contratos e financeiro.

## Rotas cobertas

- `/esteira` — visualização principal (Kanban + lista, filtros, busca).
  → [esteira-kanban.feature](./esteira-kanban.feature)
- `/esteira/deals/:id` — detalhe do deal, ações por estágio, timeline.
  → [deal-detail.feature](./deal-detail.feature)
- **Transversal** — comportamento colaborativo em tempo real (WS, presença,
  reconciliação otimista). → [deal-realtime.feature](./deal-realtime.feature)

## Permissões relevantes

- `deals:read`, `deals:write`, `deals:delete`, `deals:approve`.
- `system:view_audit_trail` para histórico.
- `contracts:write` quando o deal aciona criação de contrato.
- **Acesso financeiro na aba Assinatura**: o painel "Plano financeiro antes do
  contrato" é exibido para quem tem `finance:read` **ou** `charges:write`
  (Operações configura recebimento). Sem nenhum dos dois — ex.: corretor — o
  painel vira o estado "Plano financeiro restrito", explicando que a minuta
  depende do plano-base concluído pela área financeira e a quem pedir a
  permissão; nenhuma consulta financeira é disparada e o botão de minuta aponta
  quem resolve.

## Integrações relevantes

- **Clicksign** — envio de contrato para assinatura ao final do funil.
- **WebSocket** (toca-core) — atualização ao vivo de cards, presença, locks.
- **Esteira ↔ Imóveis / Leads / Contratos** — carregamento lazy de entidades
  vinculadas e atalhos de navegação.

## Pendências para drill-down (próxima rodada)

- Detalhar `Dado/Quando/Então` de cada cenário com payloads e mensagens.
- Cenários de aprovação (`deals:approve`) e regras de transição entre estágios.
- Cenários de falha do Clicksign (timeout, rejeição, signatário não respondeu).
- Cenários de concorrência (dois usuários movem o mesmo card simultaneamente).
- Cenários de mobile (vista lista, gestos).
