# Plano de Refatoração Frontend (Suitee)

> **Status documental — snapshot histórico:** este plano foi escrito antes
> da migração para contexts compartilhados, feature boundaries e das
> extrações recentes. Não use as contagens ou paths abaixo como diagnóstico
> atual. O estado canônico está no [TODO P1-04](../TODO.md) e no
> [diagnóstico consolidado](../ANALISE_DIAGNOSTICO.md).
>
> Em 18/07/2026, `Finance.tsx` tem 1.878 linhas, `Rentals.tsx` 1.596,
> `Messages.tsx` 1.916 e `ContractTab.tsx` 1.039. A extração de
> `Messages/ConversationThread.tsx` permanece incompleta e impede o typecheck
> completo, embora o build Vite de produção e 378 testes Vitest passem.

Este documento estabelece o plano estratégico para refatorar o frontend da plataforma Suitee (React + Vite), focando na manutenibilidade, redução do tamanho dos arquivos, melhoria da performance e organização arquitetural, **sem perder nenhuma funcionalidade existente**.

## 🚨 1. Diagnóstico do Estado Atual

Através de análise estática, identificamos os seguintes gargalos arquiteturais:
- **God Components (Páginas Gigantes):** Arquivos como `Settings.tsx` (~3.600 linhas), `Finance.tsx` (~2.900 linhas) e `Messages.tsx` (~2.400 linhas) concentram UI, regras de negócio, gerenciamento de estado local e chamadas à API em um único arquivo.
- **God Context (`CRMContext.tsx`):** Com mais de 2.500 linhas, este contexto importa e gerencia quase todos os serviços da aplicação (Leads, Imóveis, Manutenção, Calendário, Financeiro, Contratos). Isso causa re-renderizações excessivas em toda a árvore de componentes e dificulta o debug.
- **Estrutura Flat:** A organização atual (`pages/`, `components/`, `services/`) não escala bem para um projeto B2B deste tamanho, tornando a navegação no código confusa.
- **Server State vs Client State:** Atualmente o `CRMContext` gerencia o cache e o ciclo de vida dos dados da API de forma manual, uma responsabilidade que deveria ser terceirizada para bibliotecas especializadas.

---

## 🏗️ 2. Nova Arquitetura Proposta

### 2.1. Feature-Sliced Design (Arquitetura Orientada a Domínio)
Sair da estrutura plana e adotar uma estrutura baseada em *Features* (Módulos/Domínios):
```text
src/
├── app/                  # Configurações globais (Rotas, Contextos base como Auth e Theme)
├── components/           # UI Kit (Shadcn), Componentes genéricos (Botões, Inputs, Layout)
├── features/             # Módulos da aplicação (Coração da refatoração)
│   ├── leads/            # Domínio de Leads
│   │   ├── api/          # Chamadas React Query específicas para leads
│   │   ├── components/   # Componentes isolados (LeadCard, LeadBoard, LeadList)
│   │   ├── hooks/        # Hooks locais
│   │   └── pages/        # Telas (LeadPage, LeadDetailsPage)
│   ├── properties/       # Domínio de Imóveis
│   ├── finance/          # Domínio Financeiro
│   └── settings/         # Domínio de Configurações
├── lib/                  # Configuração de libs de terceiros (axios, react-query, dayjs)
└── utils/                # Funções utilitárias globais (formatters, parsers)
```

### 2.2. Gerenciamento de Estado Moderno
- **Server State (Dados da API):** Substituir o carregamento manual no `CRMContext` pelo **TanStack Query (React Query)**. Ele cuidará automaticamente de cache, *loading states*, *retries*, paginação e sincronização de abas.
- **Client State (UI):** Utilizar **Zustand** para estados globais puramente visuais (ex: Menus abertos, modais globais, steps de formulários complexos) em vez da Context API.

---

## 🛤️ 3. Fases da Refatoração (Zero Downtime)

Para garantir que **nenhuma função se perca** ou quebre a aplicação em produção, a refatoração será gradual, permitindo que a arquitetura legada e a nova coexistam até o fim da migração.

### Fase 1: Infraestrutura e Setup Inicial
1. Instalar `pnpm add @tanstack/react-query zustand`.
2. Configurar o `QueryClientProvider` no `App.tsx`.
3. Criar as pastas `/features` e `/lib`.
4. Mover a lógica base de requisições (`services/api.ts`) para `lib/axios.ts`.

### Fase 2: O Estrangulamento do `CRMContext.tsx`
*Não apagaremos o CRMContext de uma vez. Iremos "esvaziá-lo" domínio por domínio.*
1. **Criar Hooks Especializados:** Por exemplo, criar `src/features/leads/api/useLeads.ts` usando React Query (`useQuery`, `useMutation`).
2. **Substituir o Consumo:** Alterar a página de Leads para consumir os dados via `useLeads()` em vez de consumir do `useCRM()`.
3. **Remoção Segura:** Quando nenhuma página estiver consumindo os dados de Leads do `CRMContext`, remover a lógica respectiva dele.
4. Repetir o ciclo para *Imóveis*, *Financeiro*, *Agenda*, etc.

### Fase 3: Componentização das "God Pages"
Quebrar arquivos com mais de 1.000 linhas em componentes menores focados em responsabilidade única.

*Exemplo - Refatorando `Settings.tsx` (3.600 linhas):*
- Transformar `Settings.tsx` em um `Layout` de configurações (com a sidebar/tabs).
- Extrair as abas para sub-páginas (lazy loaded):
  - `features/settings/pages/ProfileSettings.tsx`
  - `features/settings/pages/SecuritySettings.tsx`
  - `features/settings/pages/AppearanceSettings.tsx`
  - `features/settings/pages/RolesSettings.tsx`

*Exemplo - Refatorando `Finance.tsx` (2.900 linhas):*
- Quebrar em `ReceitasList`, `DespesasList`, `ComissoesList` e componentes de Modal independentes (ex: `NovaCobrancaModal.tsx` já existe, mas precisa sair do escopo local do arquivo principal se ainda estiver acoplado).

### Fase 4: Otimização e Performance (Lazy Loading)
- Implementar `React.lazy()` nas rotas principais dentro de `routes.tsx`.
- Isso fará com que o usuário baixe apenas o JavaScript da página que ele está acessando, reduzindo drasticamente o *First Load Time* (TTFB e FCP).
- Remover pacotes não utilizados ou duplicados do `package.json`.

---

## 🛡️ 4. Regras de Ouro para a Refatoração
1. **Regra do Boy Scout:** Toda vez que precisar mexer em uma funcionalidade existente para adicionar algo novo, aplique a refatoração daquele domínio primeiro.
2. **Coexistência Pacífica:** Nunca quebre a tipagem existente. Se a página legada precisa de um dado formatado de uma forma específica, o novo hook do React Query deve retornar os dados exatamente na mesma interface (`type`) esperada.
3. **E2E como Guardião:** Antes de alterar a lógica de `Leads` ou `Deals` (Esteira), garantir que os testes do Playwright (`make test-e2e`) estejam passando. Eles serão a garantia de que as funções visuais não foram perdidas.
