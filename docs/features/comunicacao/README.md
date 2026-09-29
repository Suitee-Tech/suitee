# Comunicação — BDD

Conversas e notificações entre membros da imobiliária e com clientes/parceiros.
Múltiplos tipos de canal (direct, group, support, lead, deal, property,
contract, team, partner) com integração a Slack e WebSocket em tempo real.

## Rotas cobertas

- `/mensagens` — central de mensagens com canais, anexos e templates.
  → [messages.feature](./messages.feature)
- `/notificacoes` — centro de notificações da plataforma (alertas, menções, eventos).
  → [notifications.feature](./notifications.feature)
- Notificações de sistema do navegador (Chrome) com som — comportamento e melhores práticas.
  → [system-notifications.md](./system-notifications.md)

## Permissões relevantes

- Acesso geral via `module:crm` ou `module:admin`.
- `system:manage_webhooks` para configurar integrações externas (Slack, Discord).
- `messages:read` / `messages:write` (granulares por canal).

## Integrações relevantes

- **WebSocket** (toca-comm) — mensagens, indicadores de digitação, presença.
- **Slack / webhooks** — ponte para canais externos.
- **Email / push** — fallback quando o usuário está offline.
- **Anexos** — Supabase Storage com link assinado.

## Pendências para drill-down (próxima rodada)

- Detalhar passos por cenário.
- Cenários de moderação (deletar mensagem, banir usuário em canal).
- Cenários de busca avançada com filtros (autor, anexo, período).
- Cenários de templates customizados por canal.
- Cenários de preferências granulares de notificação por tipo de evento.
