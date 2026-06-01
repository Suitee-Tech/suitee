# RFC — Refatoração estrutural do frontend (toka)

- **Status**: In progress
- **Data**: 2026-05-30
- **Última atualização**: 2026-06-01
- **Autor(es)**: (a definir)
- **Stakeholders**: (a definir)
- **Sistemas impactados**: Frontend `toka` (Vite/React)
- **ADRs relacionadas**: [ADR-0005](../adrs/0005-frontend-modularization-state-management.md)

## Resumo
O frontend `toka` cresceu com acoplamento elevado entre rotas, layout, permissões, estado global via Context e camada de dados, gerando manutenção difícil e riscos de regressão. Este RFC propõe uma refatoração incremental para modularizar por feature/domínio, reduzir re-renders globais, padronizar a camada de dados e melhorar performance de bundle sem perder funcionalidades atuais.

## Progresso (até 2026-06-01)
- `src/shared/*` consolidado como fonte da verdade para as páginas do app admin.
- `src/apps/admin/pages/*` re-exporta exclusivamente de `src/shared/pages/*` (sem dependências em `src/app/pages/*`).
- `src/app/pages/*` correspondente atua como camada de compatibilidade (stubs/re-exports), mantendo o legado quando necessário.
- Guardrails verificados: `pnpm -C toka lint` (inclui boundaries) e `pnpm -C toka test` verdes.

### Páginas do admin migradas (30/30)
- AccessDenied
- AuditTrail
- Calendar
- CaptacoesPage
- Chamados
- ContractDetails
- ContractTemplates
- Contracts
- Documents
- Empresas
- Finance
- FinanceDashboard
- FinancialSettings
- FiscalReports
- Inadimplencia
- LancamentosInbox
- LeadRoulette
- Maintenance
- Messages
- Notifications
- Partners
- Payouts
- Properties
- PropertyDetails
- Regua
- RentalDetails
- Rentals
- Reports
- Settings
- Subscription

### Páginas do admin restantes (0)

## Motivação
O código atual concentra responsabilidades em poucos pontos:

- Rotas grandes e com repetição de boilerplate e permissões em [routes.tsx](file:///Users/macbookair/toca/toka/src/app/routes.tsx).
- Layout com múltiplas preocupações (menu, busca, painéis, permissões, navegação) em [Layout.tsx](file:///Users/macbookair/toca/toka/src/app/components/Layout.tsx).
- Provedores globais empilhados em [App.tsx](file:///Users/macbookair/toca/toka/src/app/App.tsx#L16-L41).
- Contexto de CRM com alto risco de re-render em cascata em [CRMContext.tsx](file:///Users/macbookair/toca/toka/src/app/context/CRMContext.tsx#L221-L345) e comportamento de fetch reativo potencialmente em cascata em [CRMContext.tsx](file:///Users/macbookair/toca/toka/src/app/context/CRMContext.tsx#L1129-L1135).
- Imports “eager” de bibliotecas pesadas (ex.: PDF/DOCX e mapa) em [DocumentViewerDialog.tsx](file:///Users/macbookair/toca/toka/src/app/components/DocumentViewerDialog.tsx#L14-L30) e [PropertyMap.tsx](file:///Users/macbookair/toca/toka/src/app/components/PropertyMap.tsx#L1-L6).
- Chunking limitado em [vite.config.ts](file:///Users/macbookair/toca/toka/vite.config.ts#L39-L51), aumentando risco de bundle inicial inchado.

## Objetivos
- Melhorar manutenção reduzindo acoplamento e movendo a organização para “feature-first”.
- Melhorar consistência unificando padrões de rotas/permissões/menu e da camada de dados (queries/mutations/keys/erros).
- Melhorar performance reduzindo bundle inicial e removendo re-renders globais desnecessários.
- Tornar o gerenciamento de estado mais previsível (server state vs UI state), com assinaturas granulares.
- Preservar funcionalidades e características atuais (admin e portal no mesmo build, permissão por rota, UI/fluxos existentes).

## Não-objetivos
- Reescrever a UI/UX ou alterar regras de negócio.
- Trocar o framework (manter Vite/React Router/React Query).
- Migrar para micro-frontends ou múltiplos deploys.

## Estado atual (“Antes”)
### Estrutura (resumo)
Hoje, grande parte do código fica sob `src/app/` com organização por tipo:

```
src/app/
  pages/
  components/
  context/
  hooks/
  services/
  queries/
  utils/
```

### Sintomas principais
- Rotas e autorização espalhadas (rotas e menu filtram permissões em lugares diferentes).
- Providers globais demais no root.
- Contexto com “estado monolítico” (CRM) aumentando custo de render e complexidade de dependências.
- Dependências grandes entrando cedo no bundle por imports eager.
- Camada de dados fracionada (services + queries) com risco de duplicação de tipos/chaves e lógica.

## Proposta (“Depois”)
### Princípios
- **Feature-first**: tudo que muda junto fica junto.
- **Apps explícitos**: isolar “admin” e “portal” como subárvores com providers/rotas próprias, mantendo uma SPA.
- **Server state como padrão**: usar React Query como fonte da verdade para entidades remotas e cache.
- **UI state granular**: evitar Contexts gigantes; preferir contexts pequenos ou store com selectors.
- **Uma única fonte para nav/permissões**: route registry (metadados) gerando router e menu.
- **Code-splitting por bordas**: viewers/mapas/editores só carregam quando necessário.

### Estrutura de pastas alvo (proposta)
```
src/
  apps/
    admin/
      App.tsx
      routes/
        index.ts
      shell/
        AdminLayout.tsx
        navigation.ts
      providers/
        AdminProviders.tsx
    portal/
      App.tsx
      routes/
        index.ts
      shell/
        PortalLayout.tsx
      providers/
        PortalProviders.tsx

  features/
    crm/
      routes.tsx
      components/
      data/
        queries.ts
        mutations.ts
        keys.ts
      state/
      types.ts
      index.ts
    finance/
      ...
    documents/
      ...
    properties/
      ...

  shared/
    ui/
    lib/
      http/
      auth/
      permissions/
    hooks/
    utils/
```

Notas:
- `shared/ui` continua acomodando o padrão atual (Radix/shadcn e componentes comuns).
- `apps/*` serve para separar providers, rotas e shells. Não é um segundo build.

### Rotas, permissões e menu (source of truth)
Criar um “route registry” tipado por app (admin/portal), com metadados:

- `path`
- `component` (lazy)
- `requiredPermissions` (ou policy)
- `nav` (label, icon, ordenação, se aparece no menu)

Resultado:
- Router é composto a partir do registry (substitui a maior parte do boilerplate em [routes.tsx](file:///Users/macbookair/toca/toka/src/app/routes.tsx)).
- Sidebar/menu consome o mesmo registry (reduz divergência atual com filtering em layout).
- Guard/permissão passa a ser aplicado de maneira consistente (um wrapper padrão por rota).

### Estado (client/UI) e server state
#### Server state
Padronizar entidades remotas via React Query:
- Query keys por feature: `features/<x>/data/keys.ts`.
- Queries/mutations exportadas como API pública da feature.
- Evitar replicar listas remotas em Context local quando não houver necessidade de “offline local state”.

#### UI state
Para estados muito amplos (ex.: CRM), reduzir “blast radius”:
- Primeiro passo: quebrar o provider em domínios menores (deals/leads/charges/docs) ou adotar store com selectors.
- Regra: consumidores devem assinar somente o que precisam, não um objeto gigantesco.
- Remover efeitos que disparam fetch em cascata por dependências indiretas quando possível (ex.: reavaliar [CRMContext.tsx](file:///Users/macbookair/toca/toka/src/app/context/CRMContext.tsx#L1129-L1135)).

### Camada de dados (HTTP)
Unificar a infraestrutura comum de HTTP:
- Criar um factory compartilhado de axios (headers, interceptors, retry/refresh) e instanciar “admin” e “portal” com configurações distintas.
- Evitar drift entre [api.ts](file:///Users/macbookair/toca/toka/src/app/services/api.ts) e [portal-api.ts](file:///Users/macbookair/toca/toka/src/app/services/portal-api.ts) mantendo isolamento de token e redirects por app.

### Performance: bundle e code-splitting
- Tornar imports de bibliotecas pesadas condicionais (ex.: PDF/DOCX em [DocumentViewerDialog.tsx](file:///Users/macbookair/toca/toka/src/app/components/DocumentViewerDialog.tsx#L14-L30), mapa em [PropertyMap.tsx](file:///Users/macbookair/toca/toka/src/app/components/PropertyMap.tsx#L1-L6)).
- Melhorar `manualChunks` no build para agrupar bibliotecas grandes e reduzir contaminação do bundle inicial (base em [vite.config.ts](file:///Users/macbookair/toca/toka/vite.config.ts#L39-L51)).

## Plano de migração por PR (incremental)
### PR 0 — Guarda-chuva e baseline
- Adicionar/fortalecer testes e2e para fluxos críticos (admin + portal).
- Definir baseline (bundle size e rotas mais acessadas) e registrar no PR.
- Definir a árvore alvo (`src/apps`, `src/features`, `src/shared`) com pastas vazias e uma convenção mínima de exports.

### PR 1 — Code-splitting de features pesadas
- Lazy-load real para PDF/DOCX no viewer e para mapa (carregar libs só ao abrir/usar).
- Ajustar chunking do build para isolar libs grandes.
- Critério: nenhuma rota comum deve carregar PDF/mapa/editor antes de precisar.

### PR 2 — Unificação da infra de HTTP
- Introduzir factory compartilhado e migrar gradualmente `api.ts` e `portal-api.ts` para reuso de infra.
- Critério: comportamento de refresh/redirect permanece idêntico para cada app.

### PR 3 — Separação por “apps” (admin/portal)
- Introduzir `src/apps/admin` e `src/apps/portal` com providers e shells próprios.
- Compor o router no entrypoint mantendo paths e guards atuais.
- Critério: rotas existentes continuam funcionando e não mudam URLs.

### PR 4 — Route registry e menu a partir da mesma fonte
- Criar registry por app e gerar o router + menu a partir dele.
- Remover duplicação de autorização entre “rota” e “menu”.
- Critério: o que aparece no menu reflete o que é permitido navegar.

### PR 5 — Migração piloto para feature-first
- Escolher 1 feature pequena e migrar inteira (ex.: uma página isolada + seus serviços/queries/types).
- Validar convenções e ergonomia de imports.

### PR 6+ — Migração por feature (trilha contínua)
- Migrar gradualmente `pages/components/services/queries` para `features/*`.
- Critério por PR: reduzir imports cruzados e manter compatibilidade.

### PR N — Refatoração do estado do CRM
- Fatiar o “Context monolítico” em domínios ou store com selectors.
- Remover gatilhos de fetch em cascata, priorizando “server state” para dados remotos.
- Critério: reduzir re-renders globais e manter comportamento funcional.

## Impacto e Riscos
- **Risco de regressão funcional**: mitigado por e2e e migração incremental por feature.
- **Risco de drift entre admin e portal**: mitigado pela separação em `apps/*` e infra compartilhada com configs distintas.
- **Risco de “refactor eterno”**: mitigado por PRs pequenos com critérios objetivos e por migração piloto antes de escalar.
- **Risco de aumento temporário de duplicação** durante migração: aceitável com regras claras de “o que é a fonte da verdade” por feature.

## Estratégia de rollback
- Cada PR deve ser reversível sem reintroduzir mudanças de schema/contratos.
- Para mudanças de code-splitting/chunking, manter fallback simples para import estático se necessário.
- Para roteamento, manter a composição final do router equivalente (mesmos paths) até o final da migração.

## Critérios de aceite
- Funcionalidades e rotas preservadas (admin + portal).
- Permissões consistentes entre menu e navegação.
- Redução mensurável do bundle inicial e melhora de navegação em rotas mais acessadas.
- Redução do alcance de re-render causado por mudanças internas do CRM (assinaturas mais granulares).
