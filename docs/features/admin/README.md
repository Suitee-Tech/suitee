# Administração — BDD

Configuração da plataforma, gestão de membros e grupos da empresa, trilha de
auditoria, assinatura SaaS e módulo de inteligência (IA/insights).

## Rotas cobertas

- `/configuracoes` — configurações multi-aba (perfil, empresa, aparência, permissões, notificações, integrações, geral).
  → [settings.feature](./settings.feature)
- `/empresas` — gestão de membros e grupos da empresa.
  → [empresas.feature](./empresas.feature)
- `/audit-trail` — trilha de auditoria filtrável.
  → [audit-trail.feature](./audit-trail.feature)
- `/assinatura` — plano SaaS, billing, upgrade/downgrade.
  → [subscription.feature](./subscription.feature)
- `/inteligencia` — IA, insights, expansão (módulo transversal).
  → [inteligencia.feature](./inteligencia.feature)
- `/access-denied` — fallback exibido quando o usuário tenta uma rota sem permissão.
  → [access-denied.feature](./access-denied.feature)

## Permissões relevantes

- `settings:manage_appearance`, `settings:manage_permissions`, `settings:manage_general`,
  `settings:manage_notifications`, `settings:manage_integrations`.
- `company:read_members`, `company:manage_members`, `company:manage_groups`,
  `company:manage_group_members`.
- `system:view_audit_trail`.

## Integrações relevantes

- **Supabase Auth** — 2FA, sessões, password reset.
- **Stripe / pagador SaaS** — assinatura e cobrança.
- **Webhooks** — integrações de saída (Slack, CRMs externos).
- **Auditoria** — outbox de eventos de auditoria (toca-core).

## Pendências para drill-down (próxima rodada)

- Detalhar passos por cenário.
- Cenários de personalização avançada de permissões (overrides por usuário).
- Cenários de white-label completo (domínio próprio, email transacional).
- Cenários de migração de plano com cobrança proporcional.
- Cenários de exportação de auditoria para SIEM externo.
