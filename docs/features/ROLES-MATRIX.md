# Matriz de Perfis × Features — Suitee

Mapeamento de capacidades por perfil funcional, derivada de
[toka/src/lib/permissions/catalog.ts](../../toka/src/lib/permissions/catalog.ts)
(catálogo de 50+ permissões granulares + atribuição padrão por perfil).

> Veja também [README.md](./README.md) (convenções) e [CATALOG.md](./CATALOG.md) (inventário).

## Perfis funcionais (9)

| Perfil | Rótulo | Resumo |
|---|---|---|
| `admin` | Administrador | Acesso total; gestor de permissões, integrações, billing. |
| `gestor` | Gestor Comercial | CRM, esteira, contratos, equipe; aprova negócios e repasses. |
| `corretor` | Corretor | CRM, imóveis, leads, deals; participa da roleta; assina como signatário. |
| `operacoes` | Operações & Compliance | Visão ampla; gerencia leads/imóveis/contratos; valida documentos. |
| `financeiro` | Financeiro | Cobranças, repasses, fiscal; aprova transferências. |
| `marketing` | Marketing | Leads, imóveis, integrações, relatórios; sem escrita financeira. |
| `auditor` | Auditor / Leitor | Leitura ampla + trilha de auditoria; sem escrita. |
| `parceiro` | Parceiro / Stakeholder | Portfólio, imóveis (parcial), contratos como signatário; acessa Portal. |
| `cliente` | Cliente Final | Portal isolado — imóveis, locações, chamados, contratos como signatário. |

## Legenda de capacidades

- **R** — Leitura (read)
- **W** — Escrita / gestão (write/manage)
- **A** — Aprovação (deals, repasses)
- **S** — Assinatura (contracts:sign)
- **C** — Configuração específica (ex.: roleta, integrações)
- **—** — Sem acesso

> Quando uma célula tem múltiplas capacidades, separe por `/` (ex.: `W/A`).

---

## Matriz consolidada

| Feature / Módulo | admin | gestor | corretor | operacoes | financeiro | marketing | auditor | parceiro | cliente |
|---|---|---|---|---|---|---|---|---|---|
| **Leads** (CRUD) | W | W | W | W | — | W | R | — | — |
| Leads — excluir | W | W | — | W | — | — | — | — | — |
| Leads — reatribuir | W | W | — | W | — | — | — | — | — |
| Leads — import/export | W | W | — | W | — | W | — | — | — |
| **Roleta** — configurar | C | C | — | C | — | — | — | — | — |
| Roleta — visualizar | R | R | R | R | — | — | R | — | — |
| Roleta — receber | — | — | R/W | — | — | — | — | — | — |
| **Inadimplência** — visualizar casos, aging e indicadores | R | R | — | R | R | — | R | — | — |
| Inadimplência — editar caso e registrar procedimento | W | — | — | W | W | — | — | — | — |
| Inadimplência — negociar acordo (com alçada de desconto) | W | W | — | — | W | — | — | — | — |
| Inadimplência — acionar garantia e registrar indenização | W | W | — | — | W | — | — | — | — |
| Inadimplência — processo judicial e desfecho | W | W | — | — | — | — | — | — | — |
| Inadimplência — processar o motor | W | W | — | — | W | — | — | — | — |
| **Corretores** | W | W | R | W | R | R | R | — | — |
| **Imóveis** — ver | R | R | R | R | R | R | R | R | R |
| Imóveis — editar | W | W | W | W | — | W | — | W | — |
| Imóveis — excluir | W | W | — | W | — | — | — | — | — |
| Imóveis — publicar | W | W | W | W | — | W | — | W | — |
| **Site de imóveis** — ver | R | R | — | R | — | R | — | — | — |
| Site de imóveis — configurar | W | W | — | — | — | W | — | — | — |
| **Esteira (deals)** — ver | R | R | R | R | R | — | R | — | — |
| Deals — editar | W | W | W | W | — | — | — | — | — |
| Deals — excluir | W | W | — | W | — | — | — | — | — |
| Deals — aprovar | W/A | W/A | — | W/A | A | — | — | — | — |
| **Contratos** — ver | R | R | R | R | R | — | R | — | R |
| Contratos — editar | W | W | — | W | — | — | — | — | — |
| Contratos — excluir | W | W | — | W | — | — | — | — | — |
| Contratos — assinar | S | S | — | S | S | — | — | S | S |
| **Modelos de contrato** | W | W | — | W | — | — | R | — | — |
| **Documentos** — ver | R | R | R | R | R | — | R | — | R |
| Documentos — editar | W | W | W | W | — | — | — | — | W |
| Documentos — excluir | W | W | — | W | — | — | — | — | — |
| Documentos — validar | W | W | — | W | W | — | — | — | — |
| **Financeiro** — ver | R | R | — | R | R | — | R | — | — |
| Financeiro — editar | W | — | — | — | W | — | — | — | — |
| Financeiro — exportar | W | W | — | W | W | — | R | — | — |
| Financeiro — aprovar repasses | A | A | — | — | A | — | — | — | — |
| **Cobranças** — ver | R | R | — | R | R | — | R | — | — |
| Cobranças — editar | W | — | — | W | W | — | — | — | — |
| **Fiscal** — ver | R | R | — | R | R | — | R | — | — |
| Fiscal — gerar | W | — | — | W | W | — | — | — | — |
| **Locação (rentals)** — ver | R | R | R | R | R | — | R | — | R |
| Locação — editar | W | W | — | W | W | — | — | — | — |
| Locação — vistorias | W | W | W | W | — | — | — | — | — |
| **Chamados** — ver | R | R | R | R | — | — | R | — | R |
| Chamados — editar | W | W | — | W | — | — | — | — | — |
| **Relatórios** — ver/exportar | R/W | R/W | — | R/W | R/W | R/W | R/W | — | — |
| **Empresa & Equipe** — ver | R | R | R | R | R | R | R | — | — |
| Empresa & Equipe — gerenciar | W | W | — | W | — | — | — | — | — |
| **Parcerias & Franquias** — ver | R | R | R | R | — | — | R | — | — |
| Parcerias & Franquias — gerenciar | W | W | — | — | — | — | — | — | — |
| **Conteúdo Compartilhado** — ver | R | R | R | R | — | — | — | — | — |
| Conteúdo Compartilhado — operar | W | W | W | — | — | — | — | — | — |
| **Configurações — Aparência** | C | C | — | C | — | C | — | — | — |
| Configurações — Permissões | C | — | — | — | — | — | — | — | — |
| Configurações — Geral | C | C | — | C | — | — | — | — | — |
| Configurações — Notificações | C | — | — | — | — | — | — | — | — |
| Configurações — Integrações | C | — | — | C | — | C | — | — | — |
| **Trilha de auditoria** | R | R | — | R | R | — | R | — | — |
| **Grupos da empresa** — gerenciar | C | — | — | — | — | — | — | — | — |
| Grupos — membros | C | C | — | — | — | — | — | — | — |

> Quando duas capacidades se combinam numa mesma feature (ex.: ver + aprovar deals como `W/A`), elas são listadas separadas por `/`.

### Reconciliações com o catálogo (rodada P1 da revisão de 2026-09-19)

A matriz é a **intenção documentada**; o catálogo (`pkg/auth/permission_catalog.go`)
é o que o servidor aplica. Divergências encontradas e resolvidas:

| Linha da matriz | O que existe no catálogo | Resolução |
| --- | --- | --- |
| Leads — excluir | não existe rota de exclusão de lead | `leads:delete` removida do catálogo (capacidade não implementada) |
| Locação — editar | as escritas da tela (contas de consumo, régua, config de cobrança) usam `charges:write` | `rentals:write` removida; `charges:write` passou a incluir `operacoes`, como esta matriz já dizia em "Cobranças — editar" |
| Imóveis — publicar | publicar é `publication_status` gravado pelo update de imóvel | `properties:publish` removida (a capacidade é `properties:write`) |
| Financeiro — exportar / Relatórios — ver/exportar | a exportação é gerada no navegador (`ExportReportModal`) | `finance:export`/`reports:export` mantidas como capacidade de UI (escondem o botão); `reports:read` passou a valer nos relatórios financeiros, mantendo `finance:read` |
| Financeiro — editar | `finance:write` (não existe `finance:delete`) | A exclusão de lançamento passou a exigir `finance:write` (antes exigia permissão inexistente e era inalcançável para todo papel) |
| Esteira (deals) — ver | `deals:read` era admin/gestor/corretor/operacoes | `financeiro` e `auditor` entraram no default, como esta matriz documenta; a agenda do toca-calendar usa `deals:read` para leitura |
| Agenda (toca-calendar) — ver/editar | não havia permissão nenhuma nas 5 rotas | Passou a ser `deals:read` (ver) e `deals:write` (criar/editar/excluir) — o compromisso nasce do negócio/esteira |
| Manutenção, chaves e fornecedores (toca-ops) | não havia permissão nenhuma nas 18 rotas | `rentals:inspect` nas três — é a superfície operacional de Locação (a tela `/manutencao` exige `rentals:inspect` e tem as abas Manutenção/Vistoria, e o `SupplierPicker` só é renderizado nela) |
| Mensagens (toca-comm) | não havia permissão nenhuma nas rotas de tenant | Criadas `messages:read`/`messages:write` (módulo Comunicação), espelhando a população da tela `/mensagens` (`module:crm`); busca, autocomplete e métricas exigem leitura, criar template exige escrita |
| Inteligência Artificial (toca-ai) | não havia permissão nenhuma nas 7 rotas do assistente | Criada `ai:use` (módulo Inteligência) com todos os papéis de operador — o painel `AIChat` está no layout para todos eles. A autorização **por tool** do agente continua pendente |
| Configurações — Integrações | matriz: admin, operacoes, marketing; catálogo: só admin | **Divergência registrada, não aplicada**: conceder é decisão de produto (habilita webhooks/tokens a mais papéis). As rotas de portal que faltavam passaram a exigir a permissão como ela está hoje |

---

### Inadimplência — permissões dedicadas (implantação aditiva)

Até 10/10/2026 o domínio inteiro (acionar garantia, judicializar, fechar acordo, disparar
o motor) estava sob `charges:read`/`charges:write` — a mesma permissão do lançamento de
cobrança do dia a dia. As permissões `collections:read`, `collections:write`,
`collections:negotiate`, `collections:guarantee`, `collections:judicial` e
`delinquency:run` passaram a existir e as rotas aceitam **a permissão nova OU a antiga**
(`RequireAnyPermission`): ninguém perde acesso no deploy e a imobiliária pode dar a
granularidade a quem precisa (por exemplo, revogar `charges:write` de um perfil e deixar
apenas `collections:read`). O gate de alçada do desconto continua sendo
`finance:approve_adjustment` (M11), acima do limiar configurado.

## Acessos por bloco de menu

| Módulo de navegação | admin | gestor | corretor | operacoes | financeiro | marketing | auditor | parceiro | cliente |
|---|---|---|---|---|---|---|---|---|---|
| CRM & Relacionamento | ✓ | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | — |
| Portfólio & Negócios | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Gestão de Locação | ✓ | ✓ | ✓ | ✓ | ✓ | — | ✓ | — | ✓ |
| Financeiro | ✓ | ✓ | — | ✓ | ✓ | — | ✓ | — | — |
| Inteligência & Expansão | ✓ | ✓ | — | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| Administração | ✓ | ✓ | — | ✓ | — | — | ✓ | — | — |

---

## Notas

- **Portal isolado**: `cliente` e `parceiro` acessam `/portal/*` via `PortalAuthContext`.
  Clientes autenticados na área admin são redirecionados para `/portal/login`
  (ver [toka/src/app/services/auth.service.ts](../../toka/src/app/services/auth.service.ts)).
- **Auditor é read-only**: tem `R` em quase tudo, sem `W`. Ainda assim pode
  ver a trilha de auditoria (`system:view_audit_trail`).
- **Aprovação de repasses (`finance:approve_transfer`)** é restrita a `admin`,
  `gestor` e `financeiro` — `operacoes` consegue criar/editar mas não aprova.
- **Configurações** são granulares: nem todo `admin-like` consegue mudar tudo.
  `settings:manage_permissions` é exclusivo do `admin`.
- **`properties:capture`** é referenciado em `routes.tsx` (`/captacoes`) mas
  não consta no `PERMISSION_CATALOG` atual; tratar como permissão derivada
  de `properties:write` até alinhamento futuro.
- **Parcerias & Franquias** (`partnerships:read` / `partnerships:write`):
  `read` libera ver a lista de acordos (`GET /partnerships`); `write`
  cobre criar, aceitar/recusar e configurar (financeiro, permissões,
  sharing). Substituem o gate antigo `company:manage_members` nas rotas
  de parceria do toca-core.
- **Conteúdo Compartilhado** (`shared_content:read` / `shared_content:operate`):
  `read` gateia ver o portfólio/leads compartilhados por empresas parceiras
  (`GET /partnerships/shared/properties`, `GET /partnerships/shared/leads`);
  `operate` é exigido ao iniciar um negócio co-corretado com um imóvel/lead
  de um parceiro.
- A matriz reflete os defaults de [catalog.ts](../../toka/src/lib/permissions/catalog.ts).
  Empresas podem personalizar a matriz via `core.role_permissions` —
  cenários `.feature` devem partir dos defaults salvo indicação em contrário.

## Como usar nos cenários `.feature`

- Em cada `Cenário`, anexe tags de perfil (das 9 oficiais) listando quem
  experimenta aquele comportamento. Exemplo:

  ```gherkin
  @drag-drop @gestor @corretor
  Cenário: Arrastar deal entre colunas atualiza status
  ```

- Para comportamento **negativo por permissão** (perfil que NÃO pode), use
  `@permissoes @<perfil>`:

  ```gherkin
  @permissoes @auditor
  Cenário: Auditor visualiza esteira mas não consegue mover deals
  ```

- Quando um cenário se aplica a **todos os perfis logados naquele módulo**,
  omita a tag de perfil.
