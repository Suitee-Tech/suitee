# Catálogo de Features — Suitee

Inventário completo de funcionalidades da plataforma Suitee mapeadas a partir
da experiência do frontend ([toka/src/app/routes.tsx](../../toka/src/app/routes.tsx))
com status de cobertura BDD.

> Veja também [README.md](./README.md) (convenções) e [ROLES-MATRIX.md](./ROLES-MATRIX.md) (perfis × features).

## Legenda de status

- ✅ **Coberto** — `.feature` com cenários detalhados (Dado/Quando/Então).
- 🟡 **Piloto** — `.feature` em alto nível (linha `Cenário:` nomeada, sem passos).
- ⚪ **Pendente** — feature sem `.feature` ainda; entra em rodada futura.

## Legenda de perfis

`admin`, `gestor`, `corretor`, `operacoes`, `financeiro`, `marketing`, `auditor`, `parceiro`, `cliente`.

---

## 🔐 Autenticação & Onboarding

| Feature | Rota | Arquivo `.feature` | Status | Perfis | Casos de uso |
|---|---|---|---|---|---|
| Login | `/login` | [auth/login.feature](./auth/login.feature) | ✅ | todos | Acesso à plataforma com email + senha |
| Recuperar senha (solicitar) | `/forgot-password` | [auth/forgot-password.feature](./auth/forgot-password.feature) | ✅ | todos | Envio de link de recuperação |
| Redefinir senha | `/reset-password` | [auth/reset-password.feature](./auth/reset-password.feature) | ✅ | todos | Nova senha via token / recovery session Supabase |
| Aceitar convite | `/invite` | [auth/accept-invite.feature](./auth/accept-invite.feature) | ✅ | todos | Convite com `is_registered` (criar conta vs login) |
| Cadastro — Passo 1 (contato) | `/login` (tab Cadastre-se) | [auth/auth.feature](./auth/auth.feature) | ✅ | público | Email + telefone, com checagem de disponibilidade |
| Cadastro — Passo 2 (identidade) | idem | [auth/auth-step2.feature](./auth/auth-step2.feature) | ✅ | público | Nome + sobrenome + cargo |
| Cadastro — Passo 3 (senha) | idem | [auth/auth-step3.feature](./auth/auth-step3.feature) | ✅ | público | Definir senha e confirmação |
| Cadastro — Passo 4 (revisão) | idem | [auth/auth-step4.feature](./auth/auth-step4.feature) | ✅ | público | Aceitar termos e criar conta |
| Seleção de empresa | `/company-selection` | [auth/company-selection.feature](./auth/company-selection.feature) | ✅ | usuários multi-tenant | Workspaces múltiplos, cadastrar nova empresa |
| Onboarding da imobiliária | `/onboarding` | [onboarding/onboarding.feature](./onboarding/onboarding.feature) | ✅ | admin, gestor | Setup inicial em 3 passos |

## 👥 CRM & Relacionamento

| Feature | Rota | Arquivo `.feature` | Status | Perfis | Casos de uso |
|---|---|---|---|---|---|
| Home / Dashboard CRM | `/` | [home/home.feature](./home/home.feature) | ✅ | admin, gestor, corretor, operacoes, marketing, auditor | KPIs, agenda, leads recentes |
| Leads (lista/quadro) | `/leads` | [leads/leads.feature](./leads/leads.feature) | ✅ | admin, gestor, corretor, operacoes, marketing, auditor | Filtros, status, busca, vista lista/quadro |
| Cadastro de novo lead | `/leads` (painel) | [leads/new-lead.feature](./leads/new-lead.feature) | ✅ | admin, gestor, corretor, marketing | Captação / Compra-venda / Locação |
| Detalhe do lead | `/leads/:id` | [leads/lead-detail.feature](./leads/lead-detail.feature) | ✅ | admin, gestor, corretor, operacoes, marketing | Timeline, ações, atribuição, conversão |
| Roleta de leads | `/roleta` | [leads/lead-roulette.feature](./leads/lead-roulette.feature) | ✅ | admin, gestor, operacoes (config); corretor (recebe) | Distribuição automática, pools, SLA |

## 🏠 Imóveis & Portfólio

| Feature | Rota | Arquivo `.feature` | Status | Perfis | Casos de uso |
|---|---|---|---|---|---|
| Listagem de imóveis | `/imoveis` | [imoveis/properties-list.feature](./imoveis/properties-list.feature) | ✅ | todos exceto cliente | Filtros por status, busca, grid/lista |
| Detalhe do imóvel | `/imoveis/:id` | [imoveis/property-detail.feature](./imoveis/property-detail.feature) | ✅ | todos exceto cliente | Galeria, financeiro, documentação, performance |
| Site de imóveis (vitrine) | `/site` | [site/site-painel.feature](./site/site-painel.feature) · [site/site-publico.feature](./site/site-publico.feature) | ✅ | admin, gestor, marketing | Ativação, marca, branding, contato, páginas, TLS/readiness, SEO, métricas e leads |
| Captações (pipeline) | `/captacoes` | [imoveis/captacoes.feature](./imoveis/captacoes.feature) | ✅ | admin, gestor, corretor, operacoes, marketing, parceiro | Kanban de captação, wizard |

## 🤝 Esteira de Negócios

| Feature | Rota | Arquivo `.feature` | Status | Perfis | Casos de uso |
|---|---|---|---|---|---|
| Esteira (Kanban de deals) | `/esteira` | [esteira/esteira-kanban.feature](./esteira/esteira-kanban.feature) | ✅ | admin, gestor, corretor, operacoes, financeiro, auditor | Drag-drop de estágios, filtros, busca |
| Detalhe do deal | `/esteira/deals/:id` | [esteira/deal-detail.feature](./esteira/deal-detail.feature) | ✅ | admin, gestor, corretor, operacoes | Timeline, ações por estágio, aprovação |
| Real-time / colaboração | (transversal) | [esteira/deal-realtime.feature](./esteira/deal-realtime.feature) | ✅ | admin, gestor, corretor, operacoes | Sync via WebSocket, presença, otimismo |

## 📜 Contratos & Documentos

| Feature | Rota | Arquivo `.feature` | Status | Perfis | Casos de uso |
|---|---|---|---|---|---|
| Detalhe do contrato | `/contratos/:id` | [contratos/contract-detail.feature](./contratos/contract-detail.feature) | ✅ | admin, gestor, operacoes (escrita); demais lêem/assinam | Conteúdo, signatários, parcelas, Clicksign |
| Modelos de contrato | `/modelos-contrato` | [contratos/contract-templates.feature](./contratos/contract-templates.feature) | ✅ | admin, gestor, operacoes | Editor SuperDoc + variáveis `{{}}` + mapeamento |
| Repositório de documentos | `/documentos` | [contratos/documents-repo.feature](./contratos/documents-repo.feature) | ✅ | admin, gestor, corretor, operacoes, financeiro, auditor | Filtros, preview, auto-save, audit, tags |

## 💰 Financeiro

| Feature | Rota | Arquivo `.feature` | Status | Perfis | Casos de uso |
|---|---|---|---|---|---|
| Painel financeiro | `/financeiro` | [financeiro/financial-overview.feature](./financeiro/financial-overview.feature) | ✅ | admin, gestor, operacoes, financeiro, auditor | Cobranças, repasses, conciliação |
| Inadimplência | `/inadimplencia` | [financeiro/inadimplencia.feature](./financeiro/inadimplencia.feature) | ✅ | admin, operacoes, financeiro | Cobranças atrasadas, ações |
| Fiscal | `/fiscal` | [financeiro/fiscal.feature](./financeiro/fiscal.feature) | ✅ | admin, operacoes, financeiro, auditor | DIMOB, NFS-e, informes |
| Relatórios | `/relatorios` | [financeiro/reports.feature](./financeiro/reports.feature) | ✅ | admin, gestor, operacoes, financeiro, marketing, auditor | Exportação CSV/PDF, dashboards |

## 🏘️ Locação (Rentals)

| Feature | Rota | Arquivo `.feature` | Status | Perfis | Casos de uso |
|---|---|---|---|---|---|
| Listagem de locações | `/locacao` | [locacao/rentals-list.feature](./locacao/rentals-list.feature) | ✅ | admin, gestor, corretor, operacoes, financeiro, auditor | Filtros por status, contratos ativos |
| Detalhe da locação | `/locacao/:id` | [locacao/rental-detail.feature](./locacao/rental-detail.feature) | ✅ | admin, gestor, operacoes, financeiro | Parcelas, utility accounts, reminders |
| Manutenção / Vistorias | `/manutencao` | [locacao/maintenance.feature](./locacao/maintenance.feature) | ✅ | admin, gestor, corretor, operacoes | Vistorias, OS, fornecedores |

## 🛠️ Operações

| Feature | Rota | Arquivo `.feature` | Status | Perfis | Casos de uso |
|---|---|---|---|---|---|
| Chamados (tickets) | `/chamados` | [operacoes/chamados.feature](./operacoes/chamados.feature) | ✅ | admin, gestor, corretor, operacoes, auditor; cliente lê | Triagem, SLA, comentários, WS |
| Agenda / Calendário | `/agenda` | [operacoes/agenda.feature](./operacoes/agenda.feature) | ✅ | todos com módulo CRM | Visitas, reuniões, vistorias, assinaturas |
| Parceiros | `/parceiros` | [operacoes/parceiros.feature](./operacoes/parceiros.feature) | ✅ | admin, gestor, operacoes | Gestão de parceiros externos |

## 💬 Comunicação

| Feature | Rota | Arquivo `.feature` | Status | Perfis | Casos de uso |
|---|---|---|---|---|---|
| Mensagens | `/mensagens` | [comunicacao/messages.feature](./comunicacao/messages.feature) | ✅ | todos com módulo CRM | Canais (direct/group/support/lead/deal), Slack |
| Notificações | `/notificacoes` | [comunicacao/notifications.feature](./comunicacao/notifications.feature) | ✅ | todos | Centro de notificações |

## ⚙️ Administração

| Feature | Rota | Arquivo `.feature` | Status | Perfis | Casos de uso |
|---|---|---|---|---|---|
| Configurações (multi-aba) | `/configuracoes` | [admin/settings.feature](./admin/settings.feature) | ✅ | admin (todas); demais por permissão | Perfil, Empresa, Aparência, Permissões, Notificações, Integrações, Geral |
| Empresas (membros) | `/empresas` | [admin/empresas.feature](./admin/empresas.feature) | ✅ | admin, gestor, operacoes | Workspaces, multi-tenant, novo cadastro |
| Audit trail | `/audit-trail` | [admin/audit-trail.feature](./admin/audit-trail.feature) | ✅ | admin, gestor, operacoes, financeiro, auditor | Log de auditoria filtrável + export |
| Assinatura (SaaS billing) | `/assinatura` | [admin/subscription.feature](./admin/subscription.feature) | ✅ | admin | Plano, consumo, histórico, upgrade |
| Inteligência | `/inteligencia` | [admin/inteligencia.feature](./admin/inteligencia.feature) | ✅ | admin, gestor, operacoes, financeiro, marketing, auditor, parceiro | AIChat com insights |
| Acesso negado | `/access-denied` | [admin/access-denied.feature](./admin/access-denied.feature) | ✅ | todos | Tela de fallback de permissões |

## 🧑‍💼 Portal Cliente (`/portal/*`)

> Auth isolada via `PortalAuthContext`. Acessível por **cliente** e **parceiro** principalmente.

| Feature | Rota | Arquivo `.feature` | Status | Perfis | Casos de uso |
|---|---|---|---|---|---|
| Login do portal | `/portal/login` | [portal/portal-login.feature](./portal/portal-login.feature) | ✅ | cliente, parceiro | Login isolado do admin (OTP por e-mail/WhatsApp) |
| Dashboard do portal | `/portal` | [portal/portal-dashboard.feature](./portal/portal-dashboard.feature) | ✅ | cliente, parceiro | Stage stepper, lembretes, acesso rápido |
| Imóveis (portal) | `/portal/imoveis`, `/portal/buscar` | [portal/portal-imoveis.feature](./portal/portal-imoveis.feature) | ✅ | cliente, parceiro | Meus imóveis, catálogo, favoritos, agendar visita |
| Deals / Leads (portal) | `/portal/deals/:id`, `/portal/leads` | [portal/portal-deals.feature](./portal/portal-deals.feature) | ✅ | cliente, parceiro | 5 estágios, checklist, assinatura, propostas |
| Locação (portal) | `/portal/locacao`, `/portal/locacao/:id` | [portal/portal-locacao.feature](./portal/portal-locacao.feature) | ✅ | cliente | Contratos ativos, parcelas, recibos |
| Chamados (portal) | `/portal/chamados`, `/portal/suporte` | [portal/portal-chamados.feature](./portal/portal-chamados.feature) | ✅ | cliente, parceiro | Tickets, manutenção, FAQ, canais de contato |
| Mensagens & notificações | `/portal/mensagens`, `/portal/notificacoes` | [portal/portal-mensagens.feature](./portal/portal-mensagens.feature) | ✅ | cliente, parceiro | Chat com imobiliária + central de notificações |
| Perfil / Menu / Finance | `/portal/perfil`, `/portal/menu`, `/portal/finance` | [portal/portal-perfil.feature](./portal/portal-perfil.feature) | ✅ | cliente, parceiro | Dados pessoais, menu mobile, boletos |

## 🛤️ Jornadas End-to-End

Além das features isoladas (50), o diretório [e2e/](./e2e/) reúne **jornadas que
atravessam múltiplas features** para validar fluxos de negócio completos.
Cada jornada usa personagens consistentes (Ana, Bruno, Carla, Diego, Eliane, Fábio,
Gabriela, Helena, etc.) e referencia ações detalhadas nos `.feature` isolados.

> Veja o índice completo em [e2e/README.md](./e2e/README.md).

| # | Jornada | Arquivo | Atravessa |
|---|---|---|---|
| 01 | Captação → Locação operacional | [e2e/01-captacao-a-locacao.feature](./e2e/01-captacao-a-locacao.feature) | leads, imóveis, esteira, contratos, locação, financeiro, portal |
| 02 | Compra e venda completa | [e2e/02-compra-venda-completa.feature](./e2e/02-compra-venda-completa.feature) | leads, imóveis, esteira, contratos, financeiro, fiscal |
| 03 | Lead → Qualificação → Roleta → Conversão | [e2e/03-lead-qualificacao-roleta.feature](./e2e/03-lead-qualificacao-roleta.feature) | leads, roleta, agenda, esteira |
| 04 | Vistoria entrada → Saída → Distrato | [e2e/04-vistoria-encerramento.feature](./e2e/04-vistoria-encerramento.feature) | locação, manutenção (vistorias), contratos, financeiro |
| 05 | Inadimplência → Régua → Judicial | [e2e/05-inadimplencia-recuperacao.feature](./e2e/05-inadimplencia-recuperacao.feature) | financeiro, inadimplência, locação, comunicação |
| 06 | Comunicação cross-canal | [e2e/06-cross-canal-suporte.feature](./e2e/06-cross-canal-suporte.feature) | portal (chamados), chamados, mensagens, notificações |
| 07 | Portal cliente completo | [e2e/07-portal-cliente-completo.feature](./e2e/07-portal-cliente-completo.feature) | auth (invite), portal (login OTP, deal, finance), contratos |
| 08 | Portal proprietário | [e2e/08-portal-proprietario.feature](./e2e/08-portal-proprietario.feature) | portal (imóveis, locação, finance), financeiro (repasses), fiscal |
| 09 | Multi-tenant (workspaces) | [e2e/09-multi-tenant-workspaces.feature](./e2e/09-multi-tenant-workspaces.feature) | auth, company-selection, empresas, settings, audit-trail |
| 10 | Auditoria E2E | [e2e/10-auditoria-rastreamento.feature](./e2e/10-auditoria-rastreamento.feature) | audit-trail (rastreabilidade transversal) |

---

## Resumo

| Camada | Arquivos | Status |
|---|---:|---|
| **Features isoladas** | 50 | ✅ 100% cobertas com Dado/Quando/Então |
| **Jornadas E2E** | 10 | ✅ 100% cobertas com cenários cross-feature |

**🎉 Cobertura BDD total: 100% das rotas listadas em [toka/src/app/routes.tsx](../../toka/src/app/routes.tsx) com drill-down completo + jornadas end-to-end de negócio.**

## Próximas rodadas (priorização sugerida)

1. **VALIDATION.md por feature** — mapeamento spec ↔ código real seguindo o
   formato de [auth/VALIDATION.md](./auth/VALIDATION.md), uma feature por vez,
   conforme entrarem em fase de QA.
2. **Conexão com testes E2E Playwright** — vincular cada cenário (especialmente
   das jornadas em [e2e/](./e2e/)) a testes em [toka/e2e/](../../toka/e2e/),
   começando pelos cenários `@sucesso` e `@erro @rede` de cada feature.
3. **Expansão das jornadas** — adicionar variações cruzando perfis, integrações
   externas falhas (Clicksign, banco, NFS-e) e cenários edge.
