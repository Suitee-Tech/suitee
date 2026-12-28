# Portal do Cliente — Integração Consistente e Avanço de Features

> **Status:** diagnóstico histórico parcialmente superado; confirme gaps atuais em `docs/TODO.md` e no código atual.

## Context

O portal do cliente (`/portal/*` em toka) está em estado intermediário: 8 páginas existem com fluxo OTP-based funcional, mas há bugs críticos, anti-patterns de UX (`window.prompt` / `window.location.reload`), uma chamada a método inexistente que quebra em produção, notificações falsas (usa `deal.history` como "notificações"), inconsistências com o design system (botões inline em vez de `<Button>`, `<Toaster />` duplicado em cada página), e integrações incompletas com serviços backend que já existem.

O backend está maduro:
- **toca-deal** serve `/api/v1/client-portal/*` com os 14 endpoints necessários
- **toca-auth** tem OTP (`/auth/otp/*`) + portal refresh (`/auth/portal/refresh`) + `/auth/me`
- **toca-comm** expõe `/notifications/inapp` (list, unread-count, read, read-all) + `/ws` (WebSocket)
- **docker-compose.yml** já tem tudo ligado e rodando

O objetivo é **eliminar os bugs**, **alinhar o portal ao design system** (shadcn/ui + Radix + Tailwind 4), **conectar notificações reais** do backend (substituindo o popup falso), e **avançar stubs "Em breve"** de menor complexidade, mantendo o padrão mobile-first e a separação forte entre contexto admin e portal.

## Current State — Problemas Confirmados

### Bugs críticos
- [toka/src/apps/portal/pages/PortalBuscar.tsx:56](toka/src/apps/portal/pages/PortalBuscar.tsx:56) chama `portalService.scheduleAppointment(...)` **que não existe** em [portal.service.ts](toka/src/apps/portal/services/portal.service.ts) — o botão "Agendar visita" quebra em runtime. O método correto é `createDealAppointment`, mas o payload é diferente (`{date, time, end_time}` vs `{scheduled_at, type, property_id}`).
- [PortalDealDetail.tsx:395, 411](toka/src/apps/portal/pages/PortalDealDetail.tsx:395) usa `window.location.reload()` após aceitar/rejeitar proposta — perde o estado do portal, re-faz OTP-cache probe e pisca a tela.
- [PortalDealDetail.tsx:116, 118, 120](toka/src/apps/portal/pages/PortalDealDetail.tsx:116) usa `window.prompt()` **três vezes em sequência** para data/hora/fim de visita — UX inaceitável.
- [PortalDealDetail.tsx:406](toka/src/apps/portal/pages/PortalDealDetail.tsx:406) usa `window.prompt()` para motivo de contraproposta.

### Notificações falsas
- [PortalDashboard.tsx:174–210](toka/src/apps/portal/pages/PortalDashboard.tsx:174) exibe `deal.history` como "notificações". Não é notificação — é histórico de estágio. O backend já tem notificações reais via `GET /api/v1/notifications/inapp` mas o portal não consome.
- [notification.service.ts](toka/src/app/services/notification.service.ts) existe mas usa o axios `api` (admin), não `portalApi`. Não serve ao portal.

### Design system inconsistente
- Todas as páginas do portal declaram seu próprio `<Toaster position="top-center" richColors />` — duplicação desnecessária; deve viver em [PortalLayout](toka/src/apps/portal/shell/PortalLayout.tsx).
- Botões são `<button className="... bg-emerald-500 ...">` inline em vez de `<Button>` do shadcn com variante semântica.
- Spinner custom (`w-10 h-10 border-4 border-emerald-200 border-t-emerald-600 animate-spin`) duplicado em 6+ lugares em vez de usar `<Skeleton />` ou `<Loader2 className="animate-spin" />`.
- `<EmptyState />` existe em [components/ui/EmptyState.tsx](toka/src/app/components/ui/EmptyState.tsx) mas as páginas do portal escrevem `<p>Nenhum X encontrado</p>` à mão.
- Vários `catch {}` vazios silenciosamente engolem erros (PortalDashboard L116-118, PortalBuscar L79-81).

### Stubs "Em breve"
- [PortalMenu.tsx:65](toka/src/apps/portal/pages/PortalMenu.tsx:65) `notReady = () => toast.info("Em breve.")` — 9 itens de menu chamam isso: Dados pessoais, Notificações, Segurança, Reajuste, Extrato, IR, Falar com corretor, Ajuda, Avaliar.

### Sem tempo real
- Existe [hooks/useWebSocket.ts](toka/src/app/hooks/useWebSocket.ts) para o admin, mas o portal não usa WS. Backend tem `/api/v1/ws` pronto.

## Proposed Changes — Fase única, execução ordenada

O plano é executado em **4 frentes** que podem ser commitadas separadamente. Cada frente é auto-contida; a ordem reflete dependências e prioridade.

---

### Frente 1 — Correções críticas (quebra de runtime, anti-patterns)

#### 1.1 Fix `PortalBuscar.handleScheduleVisit`
**Arquivo:** [toka/src/apps/portal/pages/PortalBuscar.tsx:50-67](toka/src/apps/portal/pages/PortalBuscar.tsx:50)

Substituir chamada a método inexistente por `createDealAppointment` com payload correto. Como o card de busca não coleta data/hora do usuário (só agenda "daqui a 2 dias"), abrir um **modal de agendamento** (ver 3.2) em vez de enviar data default. Se o PM preferir manter "solicitação rápida", mudar para um endpoint de solicitação de visita (não existe hoje — ficaria como scope creep). Decisão: **abrir modal** reusando `AppointmentPicker`.

#### 1.2 Proposal accept/reject sem reload
**Arquivo:** [toka/src/apps/portal/pages/PortalDealDetail.tsx:390-421](toka/src/apps/portal/pages/PortalDealDetail.tsx:390)

- Elevar `acceptProposal`/`rejectProposal` para handlers no componente pai (`PortalDealDetail`), não inline no `onClick`.
- Após ação, re-chamar `portalService.getDealById(id)` e `setDeal(...)` — sem `window.location.reload`.
- A lógica de rejeição deve abrir `<Dialog>` com `<Textarea>` para motivo, não `window.prompt`.

#### 1.3 Agendamento de visita via modal
**Arquivo:** [toka/src/apps/portal/pages/PortalDealDetail.tsx:114-137](toka/src/apps/portal/pages/PortalDealDetail.tsx:114)

Remover os 3 `window.prompt`. Abrir `<Dialog>` com `<Calendar>` (já existe em `ui/calendar.tsx`) + dois campos de horário (start/end). Usar react-hook-form + zod para validação.

#### 1.4 Tratamento de erros consistente
Substituir `catch {}` vazios por `toast.error()` com mensagem específica, mantendo log em console em dev. Aplicar em PortalDashboard L116-118, PortalBuscar L79-81, PortalChamados, PortalMenu L52.

---

### Frente 2 — Notificações reais + WebSocket (integração backend)

#### 2.1 Criar `portal-notification.service.ts`
**Novo arquivo:** `toka/src/app/services/portal-notification.service.ts`

Cópia adaptada de [notification.service.ts](toka/src/app/services/notification.service.ts) usando `portalApi` em vez de `api`. Mesmos 4 métodos: `getList`, `getUnreadCount`, `markAsRead`, `markAllAsRead`. Rotas iguais (`/notifications/inapp/*`) porque toca-comm identifica o usuário pelo JWT claim `accountID` que o token OTP emite.

#### 2.2 Criar `usePortalWebSocket` hook
**Novo arquivo:** `toka/src/app/hooks/usePortalWebSocket.ts`

Clone adaptado de [hooks/useWebSocket.ts](toka/src/app/hooks/useWebSocket.ts). Diferenças:
- Lê token via `getPortalAccessToken()` em vez de `localStorage`.
- Reconecta ao receber novo token (após refresh).
- Expõe `onNotification(callback)` como açúcar sobre `setMessageHandler` filtrando `event.type === 'notification'`.

URL: usar `VITE_API_URL` + substituir `http` por `ws` + path `/ws`.

#### 2.3 Criar `NotificationCenter` no portal
**Novo arquivo:** `toka/src/app/components/portal/NotificationCenter.tsx`

Popover (shadcn `<Popover>`) acionado pelo ícone Bell no header. Estado:
- Lista paginada de notificações via `portalNotificationService.getList(20, 0)` no `useEffect`.
- Unread count via `getUnreadCount()` exibido como badge no Bell.
- WebSocket listener via `usePortalWebSocket` para push em tempo real (append ao topo da lista + incrementa badge).
- Cada item: ícone por tipo, título, mensagem, timestamp relativo (date-fns `formatDistanceToNow` já instalado), botão "marcar como lida" individual.
- Footer: "Marcar todas como lidas" + link "Ver todas" para `/portal/notificacoes` (nova rota, ver 4.2).

#### 2.4 Substituir popup falso em `PortalDashboard`
**Arquivo:** [toka/src/apps/portal/pages/PortalDashboard.tsx:79-90, 163-211](toka/src/apps/portal/pages/PortalDashboard.tsx:79)

Remover todo o bloco `showNotifications` + `notificationsRef` + `handleClickOutside`. Substituir pelo `<NotificationCenter />` do 2.3. Remove ~50 linhas de estado manual.

---

### Frente 3 — Design system consistente

#### 3.1 `<Toaster />` global no portal
**Arquivo:** [toka/src/apps/portal/shell/PortalLayout.tsx](toka/src/apps/portal/shell/PortalLayout.tsx)

Mover o `<Toaster position="top-center" richColors />` para o `PortalLayout`. Remover a importação e JSX de `<Toaster />` de todas as 8 páginas portal (`PortalDashboard`, `PortalDealDetail`, `PortalBuscar`, `PortalFinance`, `PortalChamados`, `PortalMenu`, `PortalMessages`, `PortalLogin` — este último fica fora porque é antes do Layout).

#### 3.2 Componente reutilizável `AppointmentPickerDialog`
**Novo arquivo:** `toka/src/app/components/portal/AppointmentPickerDialog.tsx`

Props: `open`, `onOpenChange`, `onSubmit(data)`, `propertyLabel?`. Interior: `<Dialog>` com form zod-validated (data obrigatória, hora início < hora fim, data ≥ hoje), usando `<Calendar>`, `<Input type="time">` duas vezes, `<Textarea>` opcional para observação, `<Button>` para confirmar. Reusado em `PortalDealDetail` (1.3) e `PortalBuscar` (1.1).

#### 3.3 Componente reutilizável `FileDropzone`
**Novo arquivo:** `toka/src/apps/portal/components/FileDropzone.tsx`

Props: `accept?`, `maxSize?`, `onUpload(file)`, `disabled?`, `currentFile?`. Suporte a drag-and-drop (`onDragOver`, `onDrop`) + click-to-select. Mostra preview (nome, tamanho, ícone por mime-type). Estados: idle, hovering, uploading (spinner), uploaded (check). Reusado em `ChecklistRow` ([PortalDealDetail.tsx:547-635](toka/src/apps/portal/pages/PortalDealDetail.tsx:547)).

#### 3.4 Substituir spinner custom por `Skeleton` / `Loader2`
Em `PortalDealDetail` L144-150, `PortalBuscar` L87-93, `PortalDashboard` L123-132, `PortalFinance`, `PortalChamados`, `PortalMessages`: trocar o spinner emerald por `<div className="flex flex-col gap-3 p-5"><Skeleton className="h-24 w-full rounded-2xl" /><Skeleton className="h-16 w-full rounded-xl" /><Skeleton className="h-16 w-full rounded-xl" /></div>` ou equivalente contextual.

#### 3.5 Padronizar estados vazios com `EmptyState`
Trocar `<p className="...">Nenhum X encontrado</p>` por `<EmptyState icon={...} title="..." message="..." action={<Button>...</Button>} />` em `PortalBuscar` L185-187, `PortalChamados`, `PortalFinance`.

#### 3.6 Adotar `<Button>` do shadcn em pontos chave
Trocar os botões inline nas CTAs principais (header actions, dialog footers, card CTAs) por `<Button variant="default|outline|ghost" size="sm|default">`. **Escopo limitado**: não refatorar todos os botões — só os repetidos e os dentro dos novos componentes criados. Preservar os botões visuais específicos (bottom nav, cards com ícone) porque têm layout customizado mobile-first.

---

### Frente 4 — Avançar stubs prioritários do menu

#### 4.1 Página `PortalProfile` — "Dados pessoais"
**Novo arquivo:** `toka/src/apps/portal/pages/PortalProfile.tsx`
**Nova rota:** `/portal/perfil` em [routes.tsx:71-79](toka/src/app/routes.tsx:71)

Exibe `user` do `usePortalAuth()` (name, email, phone, role) em cards read-only com botão "Editar" chamando um `Dialog` de edição. Update ainda não existe no backend (`/auth/me` é GET). **Decisão**: implementar só a visualização + botão "Editar" desabilitado com tooltip "Em breve". É melhor que `toast.info("Em breve")` porque mostra os dados que o usuário já vê no token.

Substitui `{ label: "Dados pessoais", icon: User }` em [PortalMenu.tsx:71](toka/src/apps/portal/pages/PortalMenu.tsx:71) (atualmente sem `onClick`, quebra silenciosamente) por `onClick: () => navigate("/portal/perfil")`.

#### 4.2 Página `PortalNotifications` — Central de notificações
**Novo arquivo:** `toka/src/apps/portal/pages/PortalNotifications.tsx`
**Nova rota:** `/portal/notificacoes` em routes.tsx

Lista paginada completa (reusa `portalNotificationService`), com filtros "Todas / Não lidas" (tabs). Cada item é clicável — se `link` presente, navega. Botão "Marcar todas como lidas" no header. Skeleton durante loading, `EmptyState` quando vazio.

Trocar `{ label: "Notificações", ..., onClick: notReady }` em [PortalMenu.tsx:73](toka/src/apps/portal/pages/PortalMenu.tsx:73) por navegação a `/portal/notificacoes`.

#### 4.3 Página `PortalSupport` — "Falar com o corretor"
**Novo arquivo:** `toka/src/app/pages/PortalSupport.tsx`
**Nova rota:** `/portal/suporte`

Página simples com:
- Dados do corretor do deal ativo (nome, telefone, email) via `deal.broker_id` — já vem em `DealDTO`. Atualmente não há endpoint `/client-portal/deals/:id/broker` — usar os dados que já estão em `DealDTO` ou, se insuficiente, nota no plano para adicionar endpoint.
- Botões `<a href="tel:...">`, `<a href="mailto:...">`, `<a href="https://wa.me/...">` (WhatsApp) para canais diretos.
- Atalho para abrir chamado (link para `/portal/chamados`).
- FAQ estático curto (4-5 perguntas).

Substitui o stub em [PortalMenu.tsx:102](toka/src/apps/portal/pages/PortalMenu.tsx:102).

#### 4.4 Stubs que ficam "Em breve" mas mais honestos
Para os 5 restantes (Segurança, Reajuste, Extrato, IR, Avaliar): em vez de `toast.info("Em breve")`, remover o `onClick` e adicionar visualmente um badge `<Badge variant="secondary">Em breve</Badge>` ao lado do label, com o botão `disabled`. Comunica expectativa sem sugerir ação quebrada.

---

## Critical Files

### Para modificar
| Arquivo | Mudanças |
|---|---|
| [toka/src/apps/portal/pages/PortalBuscar.tsx](toka/src/apps/portal/pages/PortalBuscar.tsx) | Fix 1.1, substituir spinner 3.4, EmptyState 3.5 |
| [toka/src/apps/portal/pages/PortalDealDetail.tsx](toka/src/apps/portal/pages/PortalDealDetail.tsx) | Fix 1.2, 1.3; substituir ChecklistRow upload por FileDropzone 3.3; spinner 3.4 |
| [toka/src/apps/portal/pages/PortalDashboard.tsx](toka/src/apps/portal/pages/PortalDashboard.tsx) | Substituir popup falso pelo NotificationCenter (2.4), spinner 3.4 |
| [toka/src/apps/portal/pages/PortalMenu.tsx](toka/src/apps/portal/pages/PortalMenu.tsx) | Wire up 4.1, 4.2, 4.3; badges 4.4; catch silencioso 1.4 |
| [toka/src/apps/portal/pages/PortalFinance.tsx](toka/src/apps/portal/pages/PortalFinance.tsx) | Remover `<Toaster />` 3.1, spinner 3.4, EmptyState 3.5 |
| [toka/src/apps/portal/pages/PortalChamados.tsx](toka/src/apps/portal/pages/PortalChamados.tsx) | Remover `<Toaster />` 3.1, spinner 3.4, EmptyState 3.5 |
| [toka/src/apps/portal/pages/PortalMessages.tsx](toka/src/apps/portal/pages/PortalMessages.tsx) | Remover `<Toaster />` 3.1 |
| [toka/src/apps/portal/shell/PortalLayout.tsx](toka/src/apps/portal/shell/PortalLayout.tsx) | Adicionar `<Toaster />` global 3.1 |
| [toka/src/apps/portal/services/portal.service.ts](toka/src/apps/portal/services/portal.service.ts) | Opcional: adicionar tipo `ScheduleVisitRequest` wrapper para consistência com 1.1 |
| [toka/src/app/routes.tsx](toka/src/app/routes.tsx) | Adicionar rotas 4.1, 4.2, 4.3 |

### Para criar
| Arquivo | Propósito |
|---|---|
| `toka/src/app/services/portal-notification.service.ts` | Cliente portal para `/notifications/inapp` (2.1) |
| `toka/src/app/hooks/usePortalWebSocket.ts` | WebSocket hook com token do portal (2.2) |
| `toka/src/app/components/portal/NotificationCenter.tsx` | Popover de notificações no header (2.3) |
| `toka/src/app/components/portal/AppointmentPickerDialog.tsx` | Modal reutilizável de agendamento (3.2) |
| `toka/src/apps/portal/components/FileDropzone.tsx` | Upload drag-and-drop (3.3) |
| `toka/src/apps/portal/pages/PortalProfile.tsx` | Página de dados pessoais (4.1) |
| `toka/src/apps/portal/pages/PortalNotifications.tsx` | Central de notificações (4.2) |
| `toka/src/app/pages/PortalSupport.tsx` | Falar com corretor / FAQ (4.3) |

---

## Existing Utilities to Reuse

- **UI primitives** em [toka/src/app/components/ui/](toka/src/app/components/ui/): `Button`, `Dialog`, `Popover`, `Sheet`, `Calendar`, `Textarea`, `Input`, `Badge`, `Skeleton`, `Card`, `Tabs`, `Toaster` (sonner), `Form` (react-hook-form + zod), `EmptyState`, `ErrorBoundary`.
- **Sonner toast**: `import { toast } from "sonner"` — usar para feedback imediato.
- **Icons**: `lucide-react` já importado em todas as páginas.
- **Date utils**: `date-fns` (já em deps) — usar `formatDistanceToNow`, `format` para timestamps.
- **Axios isolado**: [services/portal-api.ts](toka/src/apps/portal/services/portal-api.ts) — todos os novos services devem usá-lo (nunca `api.ts` do admin).
- **Auth context**: [context/PortalAuthContext.tsx](toka/src/apps/portal/context/PortalAuthContext.tsx) — `usePortalAuth()` expõe `user`, `logout`, `isAuthenticated`.
- **Gateway URL helper**: `toGatewayUrl` em [services/api.ts](toka/src/app/services/api.ts) para URLs de mídia.

### Backend (nada a criar)
- [toca-comm](toca-comm/) já expõe `/api/v1/notifications/inapp`, `/api/v1/notifications/inapp/unread-count`, `/api/v1/notifications/inapp/:id/read`, `/api/v1/notifications/inapp/read-all`, `/api/v1/ws`.
- [toca-deal](toca-deal/) já expõe os 14 endpoints `/api/v1/client-portal/*` (todos verificados como existentes em `deal_handler.go`).
- [toca-auth](toca-auth/) já expõe OTP + portal refresh + `/auth/me` com claims `accountID` + `functional_role: "cliente"`.
- [gateway](gateway/cmd/server/main.go) já roteia todos os paths corretos para os serviços certos.
- [docker-compose.yml](docker-compose.yml) já tem tudo ligado.

---

## Out of Scope (explicitamente)

- **Assinatura de contrato in-app**: continua abrindo `signature_url` em nova aba. Implementar visualização/assinatura embedded requer integração com provedor externo (ClickSign / D4Sign) — lift grande, separar.
- **IA real no chat**: `PortalMessages.tsx` continua com respostas rule-based. Integração com LLM backend é outra iniciativa.
- **Push notifications** (Web Push / FCM): não neste plano. Real-time via WebSocket já cobre 80% do valor quando o app está aberto.
- **i18n**: strings seguem hardcoded em pt-BR. Extrair para intl é outra iniciativa.
- **Endpoints novos em toca-deal**: todo o backend necessário já existe. Se durante a execução descobrir gap, parar e escalar antes de ampliar escopo.
- **Refatoração ampla dos botões inline → `<Button>`**: só tocar os botões relevantes (novos componentes, CTAs críticas). Mudança visual em massa sem design approval é risco.

---

## Verification

### Local dev
1. `cd toka && pnpm install && pnpm dev` — garante que o front sobe.
2. Em paralelo, `docker compose up -d toca-auth toca-deal toca-comm toca-core gateway mongo rabbitmq redis` (lembrar de `go mod tidy` e `pnpm install` antes de qualquer rebuild Docker, conforme memória).
3. Abrir `http://localhost:5173/portal/login`.

### Smoke test por frente
**Frente 1 (bugs):**
- [ ] Login OTP funciona (email). Receber código, digitar, entrar no dashboard.
- [ ] Em `/portal/buscar`, clicar "Agendar visita" em um imóvel → abre modal, preenche data/hora, envia, toast de sucesso, sem crash.
- [ ] Em `/portal/deals/:id`, expandir estágio PROPOSAL → "Aceitar" atualiza status **sem reload** da página. Toast de sucesso, nova proposta visível.
- [ ] "Contraproposta" abre dialog com textarea, não `window.prompt`.
- [ ] Expandir estágio NEGOTIATION → "Agendar visita" abre modal (não prompt).

**Frente 2 (notificações):**
- [ ] Bell ícone no header mostra badge com unread count real (não baseado em deal.history).
- [ ] Click abre popover com notificações reais (pode estar vazio).
- [ ] Marcar como lida funciona (badge decrementa, item atualiza).
- [ ] Com WebSocket: trigger manual — criar uma proposta via admin no outro browser → notificação push aparece no portal sem refresh.
- [ ] `/portal/notificacoes` mostra lista completa com tabs Todas/Não lidas.

**Frente 3 (DS):**
- [ ] Nenhum `<Toaster />` duplicado; toast ainda aparece de qualquer página do portal.
- [ ] Loading de cada página usa skeleton, não o spinner emerald custom.
- [ ] Estado vazio em Buscar, Chamados, Finance usa `EmptyState`.
- [ ] Upload de checklist tem drag-and-drop funcional + preview do arquivo.
- [ ] Modal de agendamento tem calendário shadcn e valida horários.

**Frente 4 (stubs):**
- [ ] `/portal/perfil` mostra dados do usuário autenticado; botão Editar desabilitado com tooltip "Em breve".
- [ ] `/portal/notificacoes` acessível pelo menu.
- [ ] `/portal/suporte` lista dados do corretor e canais de contato.
- [ ] Itens "Em breve" no menu têm badge e botão disabled (sem toast).

### Testes automatizados
- Rodar `pnpm typecheck` em toka — zero erros.
- Rodar `pnpm lint` em toka — zero warnings novos.
- Rodar `pnpm test` se houver testes unit relevantes (Playwright e2e opcional para fluxo de login OTP — já existe em `toka/e2e/`).

### Backend
- Backend já maduro. Verificar apenas que os containers estão healthy: `docker compose ps` deve mostrar `toca-auth`, `toca-deal`, `toca-comm`, `gateway` como `Up (healthy)`.
- Confirmar no gateway que `/api/v1/notifications/inapp` retorna 200 com token OTP portal válido (pode usar curl depois de verificar OTP).
