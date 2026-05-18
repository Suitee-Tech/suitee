# Jornadas End-to-End (E2E)

Esta pasta reúne **jornadas completas** que atravessam múltiplas features da plataforma
para validar comportamento de ponta-a-ponta — desde a captação de um imóvel até a
operação contínua pós-locação, incluindo o lado do cliente final no Portal.

Enquanto os `.feature` em pastas como [esteira/](../esteira/), [contratos/](../contratos/),
[locacao/](../locacao/), [financeiro/](../financeiro/) e [portal/](../portal/) descrevem
**funcionalidades isoladas**, os arquivos aqui descrevem **fluxos de negócio reais** que
percorrem várias dessas funcionalidades em sequência.

## Catálogo de Jornadas

| # | Jornada | Arquivo | Atravessa |
|---|---|---|---|
| 01 | Captação → Locação operacional | [01-captacao-a-locacao.feature](./01-captacao-a-locacao.feature) | leads, imoveis (captação), esteira, contratos, locacao, financeiro, portal |
| 02 | Compra e venda completa | [02-compra-venda-completa.feature](./02-compra-venda-completa.feature) | leads, imoveis, esteira, contratos, financeiro, fiscal |
| 03 | Lead → Qualificação → Roleta → Conversão | [03-lead-qualificacao-roleta.feature](./03-lead-qualificacao-roleta.feature) | leads, roleta, agenda, esteira |
| 04 | Vistoria entrada → Saída → Distrato | [04-vistoria-encerramento.feature](./04-vistoria-encerramento.feature) | locacao, manutenção (vistorias), contratos, financeiro |
| 05 | Inadimplência → Régua → Judicial | [05-inadimplencia-recuperacao.feature](./05-inadimplencia-recuperacao.feature) | financeiro, inadimplência, locacao, comunicação |
| 06 | Comunicação cross-canal | [06-cross-canal-suporte.feature](./06-cross-canal-suporte.feature) | portal (chamados), chamados (admin), mensagens, notificações |
| 07 | Portal cliente completo | [07-portal-cliente-completo.feature](./07-portal-cliente-completo.feature) | auth (invite), portal (login OTP, deal, finance), contratos (assinatura) |
| 08 | Portal proprietário | [08-portal-proprietario.feature](./08-portal-proprietario.feature) | portal (imoveis, locacao, finance), financeiro (repasses), fiscal |
| 09 | Multi-tenant (workspaces) | [09-multi-tenant-workspaces.feature](./09-multi-tenant-workspaces.feature) | auth (login, company-selection, empresas), settings |
| 10 | Auditoria E2E | [10-auditoria-rastreamento.feature](./10-auditoria-rastreamento.feature) | audit-trail + qualquer feature mutável |

## Padrão dos arquivos de jornada

Cada jornada é uma `Funcionalidade` cujo nome representa o fluxo completo. Os
`Cenário`s descrevem:

- **Happy path** (caminho feliz E2E completo).
- **Variações por perfil** (corretor vs gestor, cliente vs parceiro, etc.).
- **Pontos de falha realistas** (rede, validação, permissão).
- **Eventos paralelos** (notificações, WebSocket).

### Tags usadas

- `@e2e` — sempre presente.
- `@jornada-<dominio>` — ex.: `@jornada-locacao`, `@jornada-venda`.
- Tags das features atravessadas: `@esteira`, `@contratos`, `@financeiro`, `@portal`, etc.
- Tags de perfil (das 9 oficiais): `@admin`, `@gestor`, `@corretor`, `@operacoes`,
  `@financeiro`, `@marketing`, `@auditor`, `@parceiro`, `@cliente`.

### Personagens recorrentes

Para facilitar a leitura, jornadas usam personagens fictícios consistentes:

| Personagem        | Papel                                   |
|---|---|
| **Ana (admin)**   | Administradora da imobiliária            |
| **Bruno (gestor)**| Gestor comercial                         |
| **Carla (corretora)** | Corretora                             |
| **Diego (operações)** | Operações & compliance                 |
| **Eliane (financeiro)** | Financeiro                            |
| **Fábio (proprietário)** | Cliente proprietário (Portal)         |
| **Gabriela (locatária)** | Cliente locatária (Portal)            |
| **Helena (compradora)**  | Cliente compradora (Portal)           |
| **Imobiliária Lar Bom** | Tenant da plataforma                   |

## Quando usar este nível

- **QA manual**: roteiro completo para validar fluxos de aceitação antes de release.
- **Onboarding de novos times**: introdução prática à plataforma seguindo personas.
- **Testes E2E Playwright**: cada jornada vira candidata a teste E2E que cruza páginas.
- **Demonstrações comerciais**: roteiro de demo end-to-end.

## Relação com features isoladas

As jornadas **não substituem** os `.feature` isolados — eles continuam sendo a fonte
de verdade para detalhes de UI, mensagens exatas e validações de cada tela. As jornadas
mostram **como as peças se encaixam**.

Quando um cenário E2E menciona uma ação (ex.: "Carla cria o deal na Esteira"), o
detalhe completo dessa ação está em [esteira/esteira-kanban.feature](../esteira/esteira-kanban.feature)
ou [leads/new-lead.feature](../leads/new-lead.feature).
