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
| **Corretores** | W | W | R | W | R | R | R | — | — |
| **Imóveis** — ver | R | R | R | R | R | R | R | R | R |
| Imóveis — editar | W | W | W | W | — | W | — | W | — |
| Imóveis — excluir | W | W | — | W | — | — | — | — | — |
| Imóveis — publicar | W | W | W | W | — | W | — | W | — |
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

---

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
