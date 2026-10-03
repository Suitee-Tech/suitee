# Diagnóstico completo — estado atual da aplicação (03/10/2026)

**HEAD:** `86d13bec` (rodada de fechamento de 03/10 em curso) · **Beta (VPS):** release `df7f6ad1` promovida, 24 containers `Up`
**Método:** auditoria somente-leitura do código + execução local de testes/checks + inspeção do runtime do beta + validações desta rodada (outubro/2026).

> **Fechamento da rodada (03/10, tarde):** todos os itens abertos do
> diagnóstico foram implementados, exceto P0-05 (GitHub Actions) — T-01 a
> T-08, T-10 e P1-04…P1-16. Suítes 100% verdes: `make check` completo (com o
> novo `check-virus-scan`), 97 pacotes Go ok, lint-backend 0 issues,
> frontend 238 arquivos/1.753 testes + lint + `build:ci` dentro do orçamento,
> testes do pipeline de deployment (33+9+7 cenários) e as jornadas efêmeras
> `deal-pipeline` e `roulette-pipeline` validadas contra a stack real
> (expuseram e corrigiram um bug real do CAS da roleta).

> Este relatório é o estado atual. O histórico consolidado de julho permanece em
> [`ANALISE_DIAGNOSTICO.md`](../ANALISE_DIAGNOSTICO.md); o backlog canônico, em
> [`TODO.md`](../TODO.md) — ambos atualizados nesta rodada.

---

## 1. Resumo executivo

- A aplicação está **saudável no beta**: 24 containers, release promovida com smoke verde e os quatro motores periódicos ativos (régua financeira com `tenants=1`, inadimplência avaliando, follow-up de proposta e lembrete de chat varrendo).
- **384 commits** desde o diagnóstico de 29/07/2026, incluindo a rodada de outubro que fechou: e-mails transacionais F0–F6 (Resend), follow-up de proposta com idempotência por grupo, correção dos motores temporais que rodavam "às cegas" por RLS (régua financeira e inadimplência), segurança do `env.js` (nenhuma credencial no navegador), recuperação de sessão após inatividade, prazo do contrato de locação (com pró-rata e residual visíveis), transparência da intermediação no extrato do proprietário e controle de acesso financeiro na esteira.
- **Qualidade medida**: 1.749 testes de frontend (237 arquivos) e suítes Go de 14 módulos verdes; `go vet` limpo nos 13 módulos; todos os `make check-*` executados passam (RLS 67 tabelas, catálogo com 66 permissões, rotas, tenant-writes, chaves internas, CORS, JWKS e frontend-env).
- **Dívida concentrada (antes do fechamento)**: 3 avisos `ineffassign` em toca-financial, 2 avisos de lint de frontend, god files que cresceram (Finance.tsx com 2.650 linhas), swagger do toca-auth defasado e 4 pendências de segurança P1 abertas (antivírus, Clicksign por tenant, HIBP operacional, digests OCI). **Fechadas nesta rodada** — ver TODO.md.

## 2. Estado do runtime (beta)

| Componente | Estado |
|---|---|
| Release | `df7f6ad1e208…` promovida (smoke 200 no gateway/core/frontend; migration-gate verde) |
| Containers | 24 `Up` (15 imagens de aplicação + infraestrutura: gateway, frontend, portal, auth, core, crm, deal, financial, comm, calendar, ops, signature, ai, mcp, ocr + rabbitmq, redis, traefik, gotenberg, grafana, loki, prometheus, promtail, jaeger) |
| Régua financeira | `[Reminder Engine] tick complete: tenants=1` (antes do reparo: `tenants=0` com regra ativa no banco) |
| Inadimplência | avaliando (0 cobranças vencidas pendentes no tenant de teste — dado correto) |
| Follow-up de proposta | `[ProposalFollowUp] tick done: scanned=0 enqueued=0` (varredura ativa, sem candidatos) |
| Lembrete de chat | engine ativo (`tick=5m minAge=30m`), idempotente por grupo de não lidas |
| E-mail transacional | Resend ativo no beta (`COMM_EMAIL_ENABLED=true`, cooldown 5 min) |

## 3. O que mudou desde o último diagnóstico

### 3.1 Notificações transacionais (Resend) — F0 a F6

- F0–F4: dispatcher real, resolver de destinatário, gates (global → categoria → opt-out → presença → cooldown → dedup em `comm.sent_externals`), tela de preferências, categorias `lead_assigned`, `deal_updates`, `proposals`, `appointments`, `recommendations`.
- **F5 — chat não lido**: o lembrete passou a ser **um por grupo de mensagens não lidas** (`chat_reminder:{canal}:{participante}:{última não lida}`), nunca mais por janela de hora. Verificado ao vivo no beta (1 envio, ticks seguintes com 0).
- **F6 — follow-up de proposta**: nova régua em toca-deal (evento `proposal.followup_due` com event_id estável por grupo proposta+estágio), cadência 3/7/7 dias, teto 3, idade máxima 30 dias; e-mail ao cliente com cópia ao corretor (ou ao corretor, na contraproposta). Verificado ponta a ponta no beta.
- Corretivo: a chave de dedup do consumidor deriva do **payload** — evento publicado pelo outbox chega com o id da linha do outbox como `MessageId`, novo a cada publicação.
- Doc: `docs/features/comunicacao/notificacoes-email-beta.md` (F6 + auditoria F6.1/F6.2 dos lembretes temporais).

### 3.2 Motores temporais que rodavam "às cegas" (RLS)

A auditoria dos lembretes revelou dois motores que **nunca rodavam**: worker com `context.Background()` consultando pelo pool de aplicação, que sob RLS enxerga zero linhas.

| Motor | Sintoma | Correção |
|---|---|---|
| Régua financeira | `tenants=0` com regra ativa | lista cross-tenant no pool de serviço + `WithTenantID` por tenant |
| Inadimplência | `0 overdue` com base cheia | `WithTenantID` por tenant/cobrança no loop |
| Follow-up de proposta | `scanned=0` com proposta pendente | varredura via `QueryServiceRows` + mark atômico (`jsonb_set`) no pool de serviço |

Regra registrada em doc: trabalho cross-tenant no pool de serviço; trabalho por tenant com claims; sweep vazio precisa logar.

### 3.3 Segurança do frontend (`env.js`)

- **Nenhuma credencial no navegador**: o supabase-js saiu do bundle; o reset de senha virou `POST /auth/reset-password` (backend valida o par access/refresh, grava pela API admin e revoga sessões). `env.js` serve só URLs/flags.
- Guardas: entrypoint com allowlist + fail-fast; `check-frontend-env` no `make check`; `check-bundle-secrets.mjs` varre o dist no `build:ci`; `.dockerignore` barra `.env` na imagem. Verificado no beta (env.js sem credencial; fluxo de reset testado ponta a ponta).

### 3.4 Recuperação de sessão após inatividade

- Causa raiz: a política de retry excluía 401/503/504 — os status exatos de "token vencido" e "gateway reiniciando".
- Agora: retry com backoff para 401/rede/429/5xx; renovação single-flight compartilhada (interceptor + boot + foco) — evita que duas trocas concorrentes derrubem a sessão por reuso de refresh token; `SessionRecoveryProvider` renova no foco/visibilidade/online e o `ProtectedRoute` segura a página em "Restaurando sua sessão…" **sem desmontar** página já montada; permissões não degradam mais para vazio na primeira falha; erros de painel viram carregamento durante a recuperação.

### 3.5 Locação: prazo do contrato e pró-rata/residual

- Prazo em meses no plano pré-contrato (padrão 30; `default_lease_term_months` configurável por imobiliária em Configurações financeiras, 1–120).
- Início/prazo/término sempre coerentes; soma de meses ancorada no último dia do mês (corrige `setUTCMonth` que vazava 31/08 + 30m → 03/03).
- Prévia "Calendário de cobranças" mostra o pró-rata do primeiro mês e o **residual do término** com a base em dias (actual/actual, espelhando o domínio Go).
- Projeção financeira aceita `start_date`/`end_date` do plano (`GET /financial-preview/deals/:id`), para a aba Financeiro não projetar mais 30 meses fixos.

### 3.6 Financeiro: transparência da intermediação no extrato

- O demonstrativo do proprietário (painel + PDF + portal) mostra a intermediação descontada do aluguel, quanto foi para comissões de corretores e **quanto ainda será descontado** (saldo do plano congelado do contrato). No beta, o repasse de 2026-11 fecha exatamente: 2.800 − 280 − 361,28 = 2.158,72.

### 3.7 Esteira: acesso financeiro controlado

- O painel "Plano financeiro antes do contrato" na aba Assinatura agora exige `finance:read` **ou** `charges:write`; sem eles, o usuário vê o estado "Plano financeiro restrito" (o que está restrito, por que a minuta depende do plano e a quem pedir acesso), nenhuma consulta financeira é disparada e o botão de minuta aponta quem resolve.

### 3.8 Outras correções da rodada (ago–out)

- E-mails alcançando partes sem conta de portal; campos de lead traduzidos; idempotência sem acentos (SQLSTATE 22021); roleta publicando com `context.Background()`; PDFs/CSVs com encoding correto e recibo exportável; reparo de alocação de locação exposto no painel (com elegibilidade); managed bill com data civil correta; `contract.signed` nunca emite payload vazio; restauração da régua financeira.

## 4. Serviços backend — estado atual

Inventário completo por serviço nos docs de arquitetura
([`docs/architecture/services/`](../architecture/services/README.md)); resumo transversal da auditoria desta rodada:

- **Testes**: **14/14 módulos Go verdes** (toca-portal incluído — ver T-09), `go vet` limpo nos 13 módulos com código.
- **Workers/engines reais**: toca-crm (SLA ×2 + visit recovery, ligados no `SetupRouter` — reinício do router recria os tickers), toca-deal (reconciliação, follow-up de proposta, lifecycle de contrato — condicionais por env), toca-financial (inadimplência + régua, lock distribuído), toca-comm (chat reminder + hub WS), toca-portal (scheduler de sync), toca-signature (reconcile sweeper, env-gated). Sem workers: core, auth, calendar, ops, ai, mcp, gateway.
- **Cadeia de eventos-chave**: `signature.requested` (deal) → toca-signature → `signature.envelope_finished` → toca-deal persiste PDF e emite `deal.contract.signed` → toca-crm (conversão), toca-financial (cobranças) e toca-ops (vistoria de entrada).
- **Rotas internas**: protegidas com `RequireInternalKey` (deal) ou `InternalOrUserMiddleware` (crm/calendar/ops); o gateway rejeita `/internal/` na borda e isola `/metrics` na porta 9091.
- **Observações**: toca-comm tem DOIS consumidores do evento `lead.created`; toca-ai/toca-mcp/gateway são HTTP puro (sem eventos); a reconciliação de assinatura só ativa com `SIGNATURE_RECONCILE_*`.

Atualizações desta rodada:

| Serviço | Novidades/estado |
|---|---|
| toca-auth | `POST /auth/reset-password` mediado pelo backend; retry de boot na restauração de sessão; swagger.json **defasado** (ver §7) |
| toca-comm | `ChatReminderEngine` por grupo; consumidor `comm_proposal_followup_email`; gates de e-mail F0–F6 |
| toca-deal | `ProposalFollowUpEngine` (proposta + estágio, mark pós-publish, pool de serviço) |
| toca-financial | motores temporais reparados (régua/inadimplência); `default_lease_term_months`; preview com datas do plano; extrato com intermediação |
| toca-crm | roleta/lead.assigned com contexto correto; SLA com flags de estado |
| toca-signature | pendência P1-14: credenciais Clicksign globais por ambiente |
| demais (core, portal, calendar, ops, ai, mcp, ocr, gateway) | sem mudanças estruturais na rodada; testes verdes |

## 5. Segurança — estado atual

- **RLS**: `make check-rls` passa — 67 tabelas multi-tenant checadas, 8 identity tables, 2 allowlisted (`events.outbox_events`, `events.dlq_events`), 95 migrations. Backstop de boot (`pkg/database/rls_backstop.go`): pool de aplicação sem BYPASSRLS; pool de serviço exige BYPASSRLS.
- **Permissões**: catálogo com 66 permissões / 22 módulos / 8 papéis; `check-permission-catalog`, `check-route-guards`, `check-permission-enforcement`, `check-tenant-writes` (698 arquivos), `check-internal-tenant`, `check-jwks-env`, `check-internal-caller-key`, `check-cors-headers` — todos verdes.
- **Chaves internas**: `RequireInternalKey` com rate limit por IP (60/min), comparação em tempo constante (`subtle.ConstantTimeCompare`), log só com fingerprint SHA-256; `INTERNAL_SERVICE_KEYS` nomeadas com allowlist de tenant. Estado legado de chave compartilhada sem vínculo de tenant segue suportado (com log de migração no boot).
- **Segredos**: zero chaves reais no repo (16 ocorrências de padrões são o próprio scanner/fixtures/placeholders); `.env*` reais ignorados pelo git; `BEGIN PRIVATE KEY`: 0.
- **Frontend**: 0 imports de supabase-js e 0 referências a `service_role`; `make check-frontend-env` verde; bundle escaneado no `build:ci`.

**Pendências abertas (priorizadas no TODO):**

1. **P1-13 — antivírus de uploads** (aberto; hoje só tamanho + MIME por bucket).
2. **P1-14 — credenciais Clicksign por tenant e rotacionáveis** (hoje globais por ambiente — `toca-signature/internal/domain/credential/provider.go`).
3. **P1-15 — confirmar HIBP/senhas vazadas no Supabase hospedado** (código mitigado; evidência é operacional).
4. **P1-16 — pinar imagens/infra por digest OCI** (só rabbitmq hoje).
5. `enable_signup = true` no Auth (email) — decisão de produto: nosso `Register` usa a API admin, então dá para desligar o signup público sem quebrar o app.
6. Default CORS `*` no código Go (exigido por variável no compose de prod; demais ambientes herdam o default permissivo).
7. SVG aceito em buckets de avatar/logo — avaliar sanitização/Content-Disposition.
8. Migração completa para `INTERNAL_SERVICE_KEYS` (chave compartilhada legada segue aceita).

## 6. Qualidade e dívida técnica

- **Testes**: frontend **237 arquivos / 1.749 testes** (todos verdes, ~97s); Go: **14/14 módulos verdes** (inclui o alinhamento dos testes P0 do toca-portal — T-09); `go vet` **0 problemas** nos 13 módulos.
- **Lint**: 2 avisos pré-existentes de frontend (`DocumentViewerDialog.tsx` exhaustive-deps; `searchable-select.tsx` no-autofocus). Nenhum aviso novo nas rodadas recentes.
- **Golangci**: 3 `ineffassign` em toca-financial (`commission_resolver.go:179`, `transfer_service.go:417`, `rental_charge_config.go:448`) — pré-existentes, sem `nolint`.
- **Cobertura**: baselines de 14 módulos (`scripts/coverage-baselines.tsv`, 2026-07-17) com gate `make test-coverage-gate`.
- **God files (frontend)**: cresceram — Finance.tsx 2.650, Messages.tsx 2.099, Reports.tsx 2.086, DocumentsTab.tsx 2.011, LeadRoulette.tsx 1.972, AIChat.tsx 1.934, Rentals.tsx 1.882, Calendar.tsx 1.788, PortalDealDetail.tsx 1.641, Maintenance.tsx 1.624, ContractTab.tsx 1.389. P1-04 permanece aberto e **piorou**.
- **P0 abertos (herdados)**: P0-05 (GitHub Actions `startup_failure` — fora do controle do repo) e P0-06 (integrar migrations ao deploy direto: implementação pronta e testada localmente, pendente de executar o fluxo completo em beta com evidência).

## 7. Documentação — estado e atualizações desta rodada

| Doc | Estado |
|---|---|
| `docs/README.md` | atualizado (datas + link do novo diagnóstico) |
| `docs/ANALISE_DIAGNOSTICO.md` | seção "Estado atual (03/10/2026)" no topo, histórico preservado |
| `docs/TODO.md` | nova seção datada (rodada de outubro) com itens concluídos e novas pendências |
| `docs/architecture/generated/routes-events.md` | **regenerado** — 628 rotas, 150 vínculos de eventos (checker `check-docs.mjs --write`) |
| `docs/architecture/services/{comm,deal,financial,auth}` | engines, evento F6, extrato com intermediação e reset mediado documentados |
| `docs/features/{locacao,esteira,financeiro}/README.md` | prazo/pró-rata/residual, acesso financeiro e extrato documentados |
| `docs/features/auth/reset-password.feature` | fluxo mediado pelo backend |
| `docs/deployment/hostinger.md` | já atualizado nas rodadas anteriores (env.js, runtime env, follow-up) |
| `docs/development/testing.md` e `docs/product/features/README.md` | números/datas corrigidos |
| **Pendente** | `toca-auth/docs/swagger.json` defasado (10 paths; ~20 rotas faltando) — regenerar com `make swagger-all` quando o tooling estiver disponível; P0-05/P0-06 com evidência operacional |
| `toca-portal/internal/handlers/router_p0_test.go` | **atualizado nesta rodada (T-09)**: os testes esperavam 403 de um provider inalcançável — a semântica correta pós-incidente de 2026-09-21 é 503 fail-closed; adicionado o caso explícito de provider inalcançável |

## 8. Recomendações da rodada (próximos passos)

1. Corrigir os 3 `ineffassign` e os 2 avisos de lint (pequenos, destravam CI 100% verde).
2. Retomar a decomposição dos god files (P1-04) começando por Finance.tsx.
3. Decidir P1-13 (antivírus), P1-14 (Clicksign por tenant) e o desligamento do signup público no Supabase.
4. Executar o fluxo completo do migration-gate em beta com evidência (fecha P0-06).
5. Validar server-side o "plano financeiro configurado" antes de gerar/enviar contrato (hoje é guard só de frontend; sem draft, o `contract.signed` cai no fallback à vista).
6. Regenerar o swagger do toca-auth e cobrir o portal no fluxo de recuperação de sessão.
7. Avaliar o caso de chamador com `X-Internal-Key` em rota de permissão de USUÁRIO (hoje 503 "provider sem token"): negar com 403 explícito e mensagem própria seria mais claro que fail-closed por infraestrutura.
