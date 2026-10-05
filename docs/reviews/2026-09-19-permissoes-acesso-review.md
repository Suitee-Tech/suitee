# Revisão de Controles de Permissão, Acesso e Configurações — Suitee/Toca

**Data:** 2026-09-19
**Escopo:** `pkg/auth`, 12 serviços Go (`toca-auth`, `toca-core`, `toca-crm`, `toca-deal`, `toca-financial`, `toca-ops`, `toca-calendar`, `toca-comm`, `toca-portal`, `toca-signature`, `toca-ai`, `toca-mcp`), `gateway`, frontend `toka/`, `supabase/migrations`.
**Objetivo:** revisar os controles de permissão de usuário, acesso e configurações sob a ótica de **consistência funcional** e **segurança**; **mapear os fluxos não cobertos** e medir a **efetiva aplicação** das permissões e dos perfis de usuário.
**Natureza:** revisão (read-only). Nenhum arquivo de código foi alterado. Este documento é o produto da revisão.

---

---

## 0. Status de implementação (atualizado em 2026-09-19)

Os **15 itens P0** desta revisão foram implementados. Cada correção veio com:
(a) teste de regressão que **falha antes** e passa depois (com verificação por
mutação quando o cenário não é reproduzível de outra forma), (b) execução da
suíte existente do serviço afetado, e (c) evidência arquivada em
`docs/reviews/evidence/p0/`.

| Item | Achado | Serviço | Estado | Evidência |
|---|---|---|---|---|
| 1 | C9 repositório de leads sem tenant | toca-crm | ✅ corrigido | `C9-before-red.txt`, `C9-after-green.txt`, `C9-sql-antes-depois.txt` |
| 2 | C10 rotas internas na borda | gateway + toca-deal | ✅ corrigido (denylist global + remoção do registro) | `C10-before-red.txt`, testes `internal_paths*_test.go` |
| 3 | C1 vínculo em `/companies/:id` | toca-auth | ✅ corrigido | `company_p0_access_test.go` |
| 4 | C2 token de convite | toca-auth | ✅ corrigido | ditto + DTO sem `token` |
| 5 | C3 `profile`/`role` sem validação | toca-auth | ✅ corrigido (+ auditoria do vínculo) | ditto |
| 6 | C12 assinatura forjável | toca-deal | ✅ corrigido (+ `contracts:sign` aplicada) | `C12-mutation-red.txt` |
| 7 | C11 documentos por tenant | toca-deal | ✅ corrigido | `C11-C12-A18-deal.md` |
| 8 | C4/C5 portal (IDOR + HMAC) | toca-portal | ✅ corrigido | `C4-C5-portal.md` + 3 logs |
| 9 | C6 delete/revoke cross-tenant | toca-core | ✅ corrigido (+ 404 em no-op) | `C6-A1-core.md` + 5 logs |
| 10 | C7 MCP sem autenticação | toca-mcp | ✅ corrigido (JWKS via `pkg/auth`) | `C7-mcp.md` + 3 logs |
| 11 | C8 vistorias + guardas | toca-ops | ✅ corrigido | `C8-ops.md` + 6 logs |
| 12 | A1 leituras de segredo/matriz | toca-core | ✅ corrigido com decisão de escopo (ver nota) | `C6-A1-core.md` |
| 13 | A18 autoaprovação de checklist | toca-deal | ✅ corrigido | `C11-C12-A18-deal.md` |
| 14 | A21/A22 export em massa | toca-crm | ✅ corrigido (+ dono do job) | testes `export*`, catálogo alinhado |
| 15 | A11/A17 guardas de borda e de papel | deal, signature, comm, auth + CI | ✅ corrigido + verificador | `A17-checker-mutation.txt` |

**Verificação final** (`final-all-modules.txt`): build e suíte de **14 módulos verdes**,
`make check-route-guards` ok, `check-rls` ok (66 tabelas), 0 FAIL.

### P1 — fechamento (2026-09-19)

Todos os itens do plano §10 estão executados — incluindo o **A25**, que esta
revisão de fechamento encontrou ainda aberto (o rastreamento anterior o dava como
coberto junto de A26/A24) e que foi corrigido na sequência. O que sobra são **ações de
operação** e **continuações de arquitetura**, ambas registradas — não há item
meio-feito:

| Continuação | Natureza | Onde está registrada |
| --- | --- | --- |
| Rollout de `INTERNAL_SERVICE_KEYS` (chave por serviço) | configuração de ambiente, serviço a serviço; código + sinal de boot + regra de CI prontos | `evidence/p1/A2-migration-checklist.txt` |
| `membership_version` (fecha a janela de revogação em vez de limitá-la ao TTL do token) | schema + claim + verificação; hoje a revogação por remoção/troca de papel já vale com janela ≤ TTL | `evidence/p1/A15-revogacao-vinculo.md` §Pendências |
| ~~Comissão **standalone** sem campo de autor (SoD não aplicável)~~ | **fechada no P2.21**: `RequestedBy`/`ApprovedBy` no agregado (o estado vive no JSONB `metadata`, **sem migration**) | `evidence/p2/A13-comissao-avulsa-sod.md` |
| `settings:manage_integrations` (matriz dá a operacoes/marketing; catálogo só admin) | decisão de produto (conceder, não endurecer) | `docs/features/ROLES-MATRIX.md` §Reconciliações |
| Guarda de rota granular em `/relatorios` (a tela agrega dados de vários módulos) | exige endpoint agregado que não existe | `evidence/p1/A7-permissoes-mortas.md` |

Índice das evidências: `docs/reviews/evidence/p1/` (67 arquivos) — um `.md` por
item com o antes/depois, a lista de testes e a tabela de mutações, mais os logs
crus (`*-mutation*.txt`). Verificação final de cada rodada nos
`final-p1-round*.txt`; o incidente de `git checkout` e a reconstrução do C7 estão
em `incidente-checkout-mcp.md`.

**Estado final verificado (rodada 11):** 14 módulos Go `ok` e 0 falhas
(`final-p1-round11.txt`), `make check` ok (66 tabelas RLS, route guards com as
regras A2/A6-fe/A7/A11/C10, drift do catálogo com 64 permissões), frontend com
`tsc` limpo e 1260 testes em 178 arquivos, 0 falhas.

### P2 — progresso

| Item | Achado | Estado | Evidência |
|---|---|---|---|
| P2.1 | **M4** negação de autorização com 403 + trilha (`authz.denied`) e mapeamento de erro do grupo | ✅ concluído | `evidence/p2/M4-M5-auditoria.md` (+ `p2/M4-M5-mutations.txt`) |
| P2.2 | **M5** auditoria das mutações de controle de acesso (vínculo, papel, grupo, convite, empresa, matriz, webhook, API key) | ✅ concluído | idem |
| P2.3 | **M2** `RejectFunctionalRole` fail-closed (com bypass de perfil root) | ✅ concluído | `evidence/p2/M2-M10-B3-fail-closed.md` (+ `p2/M2-M10-B3-mutations.txt`) |
| P2.4 | **M10** webhooks de canal fail-closed sem segredo em produção | ✅ concluído | idem |
| P2.5 | **B3** contrato do `HasPermission` endurecido (permissão vazia observável) | ✅ concluído | idem |
| P2.6 | **A16** identidade de borda: política única de proxies confiáveis (falha fechada), chave de rate limit sem cabeçalho do cliente, cadeia `X-Forwarded-For` sanitizada no proxy | ✅ concluído | `evidence/p2/A16-M8-M16-B1-B8-borda.md` (+ `p2/A16-M8-M16-B1-B8-mutations.txt`, `p2/A16-B1-runtime-probe.txt`) |
| P2.7 | **M8** rotas internas do `toca-auth` com `RequireInternalKey()` (tempo constante, rate limit, auditoria, chaves nomeadas) + invariante de CI | ✅ concluído | idem (+ `p2/A16-M8-M16-B1-B8-ci-mutations.txt`) |
| P2.8 | **M16** Swagger atrás do gate de release (`pkg/apidocs`) nos 8 serviços + invariante de CI | ✅ concluído | idem |
| P2.9 | **B1** `/metrics` do gateway fora da borda (listener interno `GATEWAY_METRICS_PORT`, Prometheus e stacks atualizados) + invariante de CI | ✅ concluído | idem |
| P2.10 | **B8** mount estático `/uploads` do `toca-deal` removido; entrega do arquivo local por endpoint autenticado (`storage.LocalUploadPath`, confinado) | ✅ concluído | idem |

| P2.11 | **M1** RLS como backstop: RLS nas 8 tabelas de identidade/plumbing (políticas por JWT onde o pool de aplicação consulta), nova classe de tabelas no `check-rls`, relato do papel de aplicação no boot (`database.rls_backstop_*`, `REQUIRE_RLS_BACKSTOP`, gauge + alerta) | ✅ concluído (caminhos pré-autenticação registrados como continuação) | `evidence/p2/M1-rls-backstop.md` (+ `p2/M1-rls-probe.txt`, `p2/M1-rls-backstop-integration.txt`, `p2/M1-rls-backstop-mutations.txt`, `p2/M1-rls-ci-mutations.txt`) |

| P2.12 | **M6/M7** membros: `PATCH /companies/:id/members/:member_id` (papel/perfil/suspensão) com validação de catálogo, autoridade, auditoria e revogação; grupos alinhados ao catálogo (`IsDefault` explícito, papel validado, reparo de grupo legado); `IsActive` lido no login e no switch-context; frontend com ação de suspender/reativar | ✅ concluído | `evidence/p2/M6-M7-membros.md` (+ `p2/M6-M7-mutations.txt`, `p2/M6-M7-fe-mutation.txt`) |

| P2.13 | **M9/B9/B10/M13** identidade e LGPD: claim dedicada `app_metadata.account_id` (identidade ≠ tenant, com transição para tokens antigos), `account_id` publicado no contexto (B9), fim do fallback `tenant_id = account_id` nos 19 sites de crm/portal com 403 explícito (B10), e anonimizador LGPD no schema real com falha alta (M13) | ✅ concluído | `evidence/p2/M9-B9-B10-M13-identidade-lgpd.md` (+ `p2/M9-B9-B10-M13-mutations.txt`) |

| P2.14 | **M11** segunda assinatura em waive/adjust de valores (cobranças e deduções de comissão): permissão `finance:approve_adjustment` + limiar configurável, fail-closed e auditado | ✅ concluído (limiar por tenant registrado como continuação) | `evidence/p2/M11-M19-M20-limiar-e-rotas.md` (+ `p2/M11-M19-M20-mutations.txt`) |
| P2.15 | **M19/M20** rotas do cliente: `/inteligencia` com guarda de rota, catch-all fora do Layout, universais explícitas e `/parceiros` com `partnerships:read`; invariante de CI | ✅ concluído | idem |

| P2.16 | **M14** abuso de OTP/enumeração: cota **por contato** (Redis com fallback em memória), gate de existência no ramo WhatsApp (sem `create_user` para telefone arbitrário), check-email/check-phone/otp no bucket estrito da borda, 429 + auditoria na recusa | ✅ concluído | `evidence/p2/M14-M17-otp-e-erros.md` (+ `p2/M14-M17-mutations.txt`) |
| P2.17 | **M17** erro interno normalizado: `response.InternalError` (mensagem genérica + detalhe no log), 241 sites sanitizados em 8 módulos e invariante de CI | ✅ concluído | idem |

| P2.18 | **M12** flag de 2FA removida (domínio, patch, export LGPD, tipos e UI — linha informativa em vez de toggle que mentia) + invariante de CI | ✅ concluído | `evidence/p2/M12-M18-2fa-e-token-portal.md` (+ `p2/M12-mutations.txt`) |
| P2.19 | **M18** token do portal apenas em memória (hint booleano no localStorage, refresh em cookie HttpOnly) + invariante de CI | ✅ concluído | idem (+ `p2/M18-mutations.txt`) |

| P2.20 | **item 36 (regressão)** invariante de CI exigindo predicado de tenant em toda escrita de agregado (`check-tenant-scoped-writes`), 14 lacunas corrigidas em 8 módulos, teste de integração de escrita cross-tenant (vistoria, manutenção, chave) contra banco descartável | ✅ concluído | `evidence/p2/item36-regressao.md` (+ `p2/item36-mutations.txt`) |

| P2.21 | **A13 (incremento)** comissão avulsa: `RequestedBy`/`ApprovedBy` no agregado (JSONB, sem migration), criador ≠ aprovador e aprovador ≠ pagador em `Approve`/`MarkPaidWithProof`, solicitante lido do contexto autenticado no lançamento manual, `CommissionService.Pay` (pagamento sem ator) removido, e recusa de SoD passa a ser **409 com a causa** nos quatro fluxos (antes: 500 mudo em repasse/saque, 400 em payout/comissão) | ✅ concluído | `evidence/p2/A13-comissao-avulsa-sod.md` (+ `p2/A13-comissao-sod-mutations.txt`, `p2/A13-probe-runtime.txt`, `p2/A13-integracao-modulo.txt`) |

**Pontos registrados da revisão de imóveis — corrigidos (2026-09-19):** (1) o snapshot da recomendação deixou de envelhecer — o overview lê o estado **atual** do imóvel e some com recomendação de imóvel vendido/pausado/excluído, mantendo o snapshot só quando a leitura falha; (2) cliente **sem negócio aberto** ganhou vitrine (`GET /client-portal/properties`), escopada pelos tenants dos **leads dele**, com o mesmo recorte de disponibilidade/finalidade e falha fechada sem lookup; o gateway passou a rotear `/client-portal/properties` para o CRM (decisão de roteamento virou função pura com teste); (3) `PortalImoveis` agrega todos os atendimentos (antes só o primeiro lead) e a apresentação usa `listing_type` do cadastro em vez de inferir pelo campo com valor; (4) **imóvel de imobiliária parceira continua fora da vitrine do cliente** — decisão explícita, com o motivo (o escopo `shared_portfolio` é material de operador, com projeção de privacidade no core) e travada por teste. Evidência: `evidence/p2/revisao-imoveis-correcoes-registradas.md` (+ `portal-vitrine-probe.txt`).

**Revisão de acesso a imóveis (lead recomendado · negócio · portal/Buscar), 2026-09-19:** três achados de vitrine corrigidos com prova em banco e em runtime — (A1) a busca do portal **não filtrava disponibilidade** e mostrava imóvel `sold`/`rented` como opção de compra; (A2) o valor caía para o preço da **outra finalidade** (aluguel exibido como preço de venda); (A3) busca e recomendação discordavam sobre `available_for`. Também corrigidos: (A4) `SetRecommendedProperty` **ignorava a falha de leitura** do imóvel e gravava id sem snapshot (recomendação apontando para imóvel inexistente/de outro tenant, agora falha fechada) e (A5/A6) cada tela descrevia o valor do seu jeito — passou a existir um contrato único (`describeListingPrice`: rótulo Venda/Aluguel, "/mês" só em aluguel, "Preço sob consulta", sem centavos) aplicado nas cinco telas do portal e no card do operador. Evidência: `evidence/p2/revisao-acesso-imoveis-lead-negocio-portal.md` (+ `portal-imoveis-probe.txt`, `portal-imoveis-sql-antes-depois.txt`), teste de banco em `toca_review_qa_portal_imov` e mutações dos dois defeitos de SQL.

**Consistência das páginas internas do portal (2026-09-20):** o relato "algumas páginas sem header, sem menu inferior e sem botão de voltar, e visual inconsistente" tinha causa única — cada tela montava o próprio arcabouço. A auditoria das 15 páginas internas achou 5 sem cabeçalho, 2 sem voltar, 4 com voltar fixo em `/portal`, contêineres com `h-dvh`/`min-h-screen` que deixavam a barra inferior atrás do rodapé (a barra sempre existiu no layout) e 21 ocorrências de cor fixa `#fafafa`. Corrigido com dois componentes de shell (`PortalPage`: contêiner que desconta a barra, com variantes de rolagem/altura e largura por token; `PortalPageHeader`: título + voltar **pelo histórico** com reserva para link direto), aplicados nas 15 páginas e no `PortalRepassesView`, com títulos duplicados removidos do corpo. Invariante novo em `portalPageShell.test.ts` (contêiner obrigatório, cabeçalho com voltar acessível, proibição de cor fixa e de altura que cubra a barra) — ele mesmo apontou as 6 páginas que faltavam durante a migração. Suíte do frontend **185 arquivos / 1338 testes ok**, `tsc --build` limpo. **Ajuste pós-relato:** Imóveis, Mensagens e Menu também ganharam o botão de voltar (o chat com botão próprio no cabeçalho da conversa, separado de "Ver conversas") e o invariante passou a proibir `showBack={false}` — a única tela sem voltar é a raiz. Evidência: `evidence/p2/portal-shell-consistencia.md`.

**Incidente de runtime 11c (2026-09-21, mesmo dia) — a tela de Leads escondia o que a API entregava:** "O perfil de Yuri mesmo sendo administrador não vê leads". O servidor devolvia 2 leads para ele (vínculo com perfil `member` e papel `admin`), mas a página filtrava por corretor **no cliente** com `user.permission.includes("admin")` — o eixo do PERFIL, que num membro comum é `member`. O mesmo padrão existia em `LeadsContext` (guards de tempo real) e no formulário de novo lead. Corrigido com uma regra única no frontend (`src/shared/permissions/accessScope.ts`) espelhando `pkg/auth.HasTenantWideScope`, alimentada por `base_role` que o `/me/permissions` passou a devolver (core resolve o papel base do perfil `cr_…`); as três telas usam `PermissionsContext.hasTenantWideScope` e o predicado da lista virou `leadMatchesAgentScope` (testado). Evidência: §7 de `evidence/p2/incidente-escopo-papel-vs-perfil.md`, com frontend 197 arquivos/1438 testes verdes.

**Incidente de runtime 14 (2026-10-05) — "enviei para assinatura com dois grupos e a requisição do primeiro nunca chegou":** o operador configurou dois grupos de assinatura (Grupo 1 = comprador, Grupo 2 = vendedora), clicou em enviar e nada chegou a ninguém: nem envelope, nem e-mail, e a tela do contrato presa em "enviado para assinatura". A causa não estava no fluxo de assinatura: a linha `INTERNAL_SERVICE_KEYS` do `.env.beta` ficou com o texto da linha seguinte colado no fim da última entrada (`...toca-signature:<chave>INTERNAL_CALLER_KEY_GATEWAY=<chave>`), então o registro continuou com 14 entradas (nenhum alarme de boot disparou) mas a chave que o `toca-signature` apresenta não casava com nenhuma delas — **toda** chamada interna dele passou a responder 401 no `toca-deal` (`admin.access_denied`, `expected_configured:true`). O evento `signature.requested` esgotou 5 retentativas, foi para `events.dlq_events` e o envelope nunca foi criado, deixando o contrato em `PENDING_SIGNATURE` sem envelope e sem botão de reenviar. Recuperado sem deploy: correção da linha (backup `.env.beta.bak-keys-*`), recriação dos receptores com o registro íntegro e replay do evento por `POST /admin/events/dlq/replay/:message_id` — envelope criado na Clicksign com os dois grupos preservados (Grupo 1 notificado, Grupo 2 só depois de o Grupo 1 assinar, como o teste de 30/09 já provava). Quatro defeitos ficaram expostos e corrigidos: (a) `CancelEnvelope` fazia `PATCH /envelopes/{id}` com `status=canceled`, que a v3 recusa com 400 ("status deve estar em: draft, running") — o cancelamento é por **documento** (`PATCH /envelopes/{id}/documents/{doc}`), e o `DELETE` do envelope só vale para rascunho (403); (b) o cancelamento do operador marcava o envelope `CANCELED` local, engolia a falha do provedor em `last_error` e devolvia sucesso, **sem publicar** o `signature.refused` que devolve o contrato a rascunho — agora falha do provedor sobe como 502 e o desfecho é publicado (idempotente, com o carimbo `terminal_event_published_at`); (c) a varredura de reconciliação só olhava envelopes ativos, então um envelope terminal não anunciado ficava preso para sempre — passou a incluir `CANCELED/REFUSED/EXPIRED` sem desfecho publicado; (d) o caminho de escrita do **webhook** usava a transação do pool de app sem tenant no contexto: a RLS escondia a linha e **todo** webhook morria em "envelope X not found" (`events.dlq_events`/`signature.webhook_events` mostram o rastro de 2026-09-30 em diante), com o estado do envelope andando só pela varredura de 5 min — agora escreve pelo pool service-role (fallback para o pool de app com o tenant do envelope no contexto). **Padrão a vigiar:** é o terceiro caso da família do 12/13 (escrita/leitura sem claims) e o primeiro em que o sintoma aparece **fora** do serviço que falhou; as invariantes novas são `scripts/check-internal-keys.sh` (pareamento registro × chave apresentada, com self-test no `make check`) e o alarme de boot `auth.internal_caller_key_unregistered`. Detalhamento operacional: `docs/operations/credencial-interna-por-servico.md`.

**Incidente de runtime 11b (2026-09-21, mesmo dia) — PERFIL DE ACESSO personalizado também não enxergava nada:** o ajuste do 11 cobriu o eixo do PAPEL, mas faltava o terceiro caso — quem recebe um **perfil personalizado** (`cr_…`). Um perfil "Gestor Comercial" baseado em gestor concede as MESMAS 48 permissões do gestor, mas o id não casa com papel nenhum do catálogo: o usuário via 0 leads e 0 negócios ("o novo administrador não vê leads de corretores que deveria ver assim como gestor"). Corrigido levando o **papel base** no token: `toca-auth` resolve `customRoles[].baseRole` na emissão do contexto da empresa (leitura cross-schema de `core.role_permissions`, mesmo padrão do `GetDefaultRole`) e publica `base_role` no `app_metadata` só quando o papel é um perfil; `pkg/auth` lê o claim e `HasTenantWideScope` passa a ter um **terceiro eixo** (perfil + papel + papel base), sem que CRM nem deal saibam que perfis existem. Perfil baseado em corretor segue na própria carteira. Evidência: `incidente-perfil-base-scope-probe.txt` e §6 de `evidence/p2/incidente-escopo-papel-vs-perfil.md` — com o perfil REAL do relato (`cr_3fd39ef5…`): `base_role=gestor`, leads 2 e negócios 1 (antes 0 e 0).

**Incidente de runtime 13 (2026-10-04) — "gerar contrato falha mesmo com o plano configurado":** o contrato de venda é recusado com 422 quando a readiness do plano de recebimento não confirma draft ativo com total igual ao valor do negócio. A consulta de readiness é **interna**: o `toca-deal` chama o financeiro com a chave de serviço, sem claims de JWT no contexto, e a leitura do draft no pool do app depende dessas claims — a linha existe e fica invisível. A tela consulta o draft com o JWT do usuário, vê o plano configurado e libera o botão; o servidor recusava. Reproduzido em beta: a mesma consulta devolve 0 linhas pelo pool do app e 1 pelo pool de serviço, e a readiness respondeu `200` no exato instante da falha. Corrigido com `GetActiveByDealForService` (pool de serviço) para a rota interna, mantendo a rota do usuário no pool do app com RLS; o teste da readiness passou a exigir o caminho de serviço. **Padrão a vigiar:** é o segundo caso do mesmo tipo (o primeiro foi o link assinado do `.ics` da agenda, incidente 12) — toda leitura interna feita em nome de um serviço, sem JWT, precisa do pool de serviço ou de claims explícitas; o sintoma é sempre "a tela mostra e o servidor diz que não existe".

**Incidente de runtime 12 (2026-10-04) — "o corretor não vê o negócio em que participa":** o escopo do corretor no `toca-deal` era um predicado único (`metadata->>'broker_id'` igual à conta do chamador) aplicado na Esteira, no detalhe e nos sub-recursos. Quem era nomeado apenas como participante (`broker_participations`: captador, co-captador, visitador, atendente, fechamento) ficava invisível no negócio inteiro — lista sem o negócio e detalhe 404 — enquanto o perfil administrativo via tudo; na prática o papel de participação era decorativo. Reproduzido em beta: negócio criado pelo admin com o corretor como captador (30%) e fechamento (30%); admin via, corretor não. Corrigido com um predicado único (`brokerVisibility`, em `toca-deal/internal/repositories/broker_visibility.go`) que dá visibilidade ao responsável **ou** a quem participa da divisão, usado pela listagem, pela busca, pelo filtro por corretor, pelas estatísticas e pela leitura do negócio — a mesma autorização que contratos, documentos e checklist reaproveitam. Decisão de produto explícita: participação dá visibilidade e trabalho no negócio; **excluir segue restrito ao responsável** (`DeleteScoped` mantém o predicado estrito) e cada rota mantém a sua permissão da matriz. A linha da imobiliária (broker_id vazio) continua fora da conta. Verificado em beta: corretor participante passa a ver o negócio (lista e detalhe 200) e a receber 403 ao tentar excluir; corretor sem participação segue com zero negócios e 404 no detalhe.

**Incidente de runtime 11 (2026-09-21) — visibilidade recortada pelo PERFIL enquanto o papel atribuído é outro ("Operações não vê nada", "gestor/admin atribuído depois não acessa leads e esteiras antigas"):** cada serviço decidia "quem vê o tenant inteiro" à sua maneira. O CRM olhava PERFIL ∈ {admin, owner, manager} **ou** PAPEL ∈ {admin, gestor, operacoes}; o `toca-deal` (negócios, contratos, documentos — ~30 endpoints via `scopedBrokerID`/`callerBrokerScope`) olhava **só o perfil**. Como atribuir um Grupo de Usuários grava `functional_role` e deixa o perfil do vínculo como `member`, quem era promovido a gestor/operações continuava recortado pela própria carteira: Esteira vazia (inclusive negócios criados antes da promoção, que são do corretor que os cadastrou), contratos e documentos invisíveis — e a divergência entre CRM e deal é o "algumas permissões não são aplicadas corretamente". Corrigido com **fonte única** `pkg/auth.HasTenantWideScope(profile, functionalRole)` (os dois eixos, com tolerância a caixa/espaços), aplicada nos três pontos do CRM e nos dois do deal (o mapa local `privilegedRoles` foi removido). A regra é de VISIBILIDADE: escrita continua na matriz por rota, `corretor` segue na própria carteira e `auditor` segue sem visão ampla (decisão do P0/A10, registrada como continuação). Evidência: `evidence/p2/incidente-escopo-papel-vs-perfil.md` (+ `role-scope-matrix-probe.txt`), com a matriz papel × recurso usando tokens de PERFIL `member`: `deals` passou de `0` para `1` para admin/gestor/operações, enquanto corretor/auditor seguem recortados e os `403` de contratos continuam sendo a matriz funcionando.

**Incidente de runtime 10 (2026-09-21) — trocar o perfil de acesso travava o login do próprio usuário (loop em `/login`):** depois de o admin trocar o perfil de acesso de alguém, o login NOVO dessa pessoa era recusado por até 1 h — a marca do P1/A15 (`revoked:{tenant}:{account}`, TTL do token) dizia só "este vínculo mudou" e o middleware negava **qualquer** token enquanto a chave existisse, sem noção de quando ele foi emitido. O front entrava em ciclo: boot → `POST /auth/refresh` (passava, porque o cookie já era do contexto novo) → primeira chamada autenticada 401 → `performLogout()` → `window.location.href = '/login'` → recarga → refresh passava de novo… indefinidamente, sempre no "Carregando..." do Suspense. Corrigido nas duas camadas: (a) a marca passou a gravar o **timestamp do corte** (`now+1`, para pegar também o token emitido no mesmo segundo) e o middleware decide pelo `iat` do token (`IsRevokedSince`, via interface opcional — checker antigo cai no caminho conservador); marcas legadas `"1"` e a suspensão durável continuam bloqueando sempre, e token sem `iat` bloqueia (fail-closed); (b) o bootstrap do `AuthContext` respeita a dica de sessão e uma marca de "restauração falhou há pouco" (15 s), e um 401 na restauração limpa a sessão **no lugar**, sem recarregar. O A15 segue valendo: token emitido ANTES da troca continua 401 (`membership revoked`). Evidência: `evidence/p2/incidente-acesso-login-loop.md` (+ `incidente-acesso-login-loop-probe.txt`), com o membro real: token antigo 401, login novo 200 com o papel novo.

**Incidente de runtime 9 (2026-09-21) — 403 na agenda do corretor (`CORE_SERVICE_URL` ausente no compose):** "Erro ao atualizar agendamento" com 403 em `GET/PUT /api/v1/appointments`. Não era permissão: o `toca-calendar` protege as rotas com `RequirePermission("deals:*")` e o provider consulta `GET <core>/api/v1/me/permissions`, mas o bloco do serviço no compose **nunca teve `CORE_SERVICE_URL`** — o cliente falhava antes de sair do processo e o middleware negava com a mensagem genérica "no permissions configured for tenant", engolindo o erro real (quase uma hora de investigação no lado errado). O mesmo buraco existia em `toca-ai`, `toca-auth`, `toca-comm` e `toca-ops`, e também no `docker-compose.prod.yml` (que roda **sem** o base em prod/beta); passou despercebido porque toda verificação manual usava perfil root (bypass do provider). Corrigido nos dois composes, com **503 + `authz.provider_failed`** para falha de provider (fail-closed preservado, mas "não foi possível verificar" ≠ "sem permissão" — mesmo princípio do incidente 3) e invariante nova `check-core-service-url` no `make check` (provada por mutação). Evidência: `evidence/p2/incidente-agenda-403-core-service-url.md` (+ `incidente-agenda-probe.txt`), com o corretor real respondendo 200 na lista, no detalhe e no PUT.

**Permissões e Acesso — Perfis Personalizados × Grupos de Usuários unificados (2026-09-21):** o pedido era "implementar corretamente e unificar" as duas telas. Elas eram independentes e uma delas decorativa: "Perfis Personalizados" criava `{nome, cor, papel base}` no JSON de settings e **nada consultava aquilo** (a autorização saía sempre do papel do membro na matriz dos nove papéis, o botão de editar não tinha ação e o texto de exclusão prometia uma reatribuição que não existia); do outro lado, o grupo — que é quem ATRIBUI papel — só aceitava papel do catálogo, o diálogo "Novo Grupo" não escolhia o que o grupo concede, e a exclusão só aparecia em grupos com `role_id` começando por `custom_` (id que o backend deixou de gerar), deixando todo grupo criado pela tela sem poder editar nome e sem poder ser excluído. Modelo unificado: **perfil de acesso = unidade de autorização** (papel do catálogo ou perfil `cr_…` com conjunto próprio e explícito de permissões) e **grupo = unidade de atribuição** (aponta para o perfil; o vínculo do membro recebe o id dele). Na decisão, `settings.RoleGrantsPermission` é fonte única do enforcement E de `/me/permissions`: o perfil concede exatamente o seu conjunto, id de perfil inexistente **nega tudo** (fail-closed, nunca herda o `baseRole`) e um perfil não pode se passar por papel do catálogo (prefixo reservado validado). API própria de perfil (criar/editar/excluir) com `settings:manage_permissions`, auditoria antes/depois e invalidação do cache (A5); o PUT da matriz **não** grava perfis (documento replace apagaria o acesso de quem os usa). No frontend, um único editor de perfil nas duas telas (nome, base que semeia o conjunto, permissões por módulo com busca e contadores), grupo criado já com o perfil e com reatribuição na exclusão, e aviso de "perfil removido" na Equipe e no Grupo. Evidência: `evidence/p2/perfis-acesso-grupos-unificacao.md` (+ `access-profiles-probe.txt`) — no runtime, um perfil que concede só `properties:read` foi atribuído a um membro real e o enforcement respondeu 200 na rota concedida e **403 em `leads:read`, que o papel base `corretor` tem** (prova de que o conjunto do perfil manda, não a herança); apagar o perfil tirou o acesso na hora. Suíte do frontend 192 arquivos/1416 testes + `make check` verdes.

**Incidente de runtime 8 (2026-09-21) — "cliente convidado não vê a mensagem do corretor" no portal:** o corretor abria a conversa pelo painel (que escolhe o **lead**) e o portal autenticava pela **conta** criada no convite — nenhuma camada traduzia um no outro, então a lista saía vazia, a conversa dava 404 e o envio/leitura 403 (o hub também não entregava em tempo real, porque entrega por `participants`). Havia um segundo defeito independente: `ListMyChannels` derivava os tenants do cliente **só de `deal.deals`** e, no caso do proprietário sem negócio aberto, não consultava o `toca-comm`. Corrigido com a invariante "participante = identidade com que o principal autentica": `toca-comm` traduz lead → conta na escrita (`ClientAccountForLead`), casa o **conjunto** de identidades na listagem, na resolução do canal e na autorização (`?|` + `LeadIDsForAccount`) e **cura** o canal antigo trocando o lead pela conta no primeiro acesso autorizado (`ReplaceChannelParticipant`, atômico); `toca-deal` passou a derivar tenants de **negócios e atendimentos** (`ClientLeadTenants`). A autorização não foi afrouxada — o vínculo do lead só vale quando `crm.leads.AccountID` é a conta autenticada, e canal de outro cliente segue inacessível. Evidência: `evidence/p2/incidente-portal-mensagens-lead-sem-conta.md` (+ `portal-mensagens-lead-probe.txt`, `incidente-portal-mensagens-lead-sql.txt`), com teste de banco em `toca_review_qa_comm_ident` provando o SQL antes/depois.

**Incidente de runtime 7 (2026-09-20) — "Erro ao falar com imobiliária" (403 no canal):** o canal direto é por LEAD e o lead tem dono; a tela do negócio abria com `deal.customer_id` (o lead do cliente do negócio), então o **proprietário** — também cliente, com lead próprio — mandava o lead do outro lado para a checagem de posse e recebia 403. A autorização estava certa: quem errava era a tela ao escolher o lead. Corrigido com o lead do próprio assinante (`my_party_id` → `parties[].lead_id`), fallback para a lista de conversas quando não há lead próprio, e o mesmo cuidado nos dois caminhos novos da vitrine (canal sem lead e agendar visita sem oportunidade). A regra de posse **não** foi afrouxada — outro cliente segue levando 403. Evidência: `evidence/p2/incidente-portal-canal-corretor-403.md` (+ `portal-canal-probe.txt`), com 2 testes novos no `PortalDealDetail`.

**Incidente de runtime 6 (2026-09-19) — "Imóvel não encontrado." no portal:** a página de detalhe resolvia o imóvel por uma única fonte (o overview do lead), ignorando o `location.state` que a Busca, o Dashboard e "Meus Imóveis" já entregam; qualquer imóvel que não fosse a recomendação/match — ou uma simples recarga da página — caía na mensagem de não encontrado. A resolução passou a ter três fontes em ordem (estado da navegação → busca do negócio ativo, com chave própria → overview), os três pontos de entrada passaram a mandar o objeto, e o estado vazio virou orientação com botão para a busca. Bônus do mesmo defeito: com negócio inativo, a consulta desabilitada (`enabled: false`) mantinha `isPending` para sempre e a tela ficava no spinner. Prova: 4 casos novos em `PortalImovelDetail.test.tsx` e suíte do portal verde (17 arquivos/87 testes) — `evidence/p2/incidente-portal-imovel-nao-encontrado.md`. O `401` de `/auth/me` do mesmo relato é o refresh normal do M18 (a chamada seguinte volta 200).

**Incidente de runtime 5 (2026-09-19) — resposta interrompida no assistente (429):** com o MCP de pé, o painel voltou a falhar no meio das conversas. O bucket estrito da borda cobria **todo** `/api/v1/ai/*` com **30 tokens por hora** por IP, e o painel é conversacional: abrir a aba (`/ai/tools` + `/ai/conversations`) já gastava cota de conversa, e o `/ai/chat` seguinte recebia 429 — que a interface mostrava como "não consegui concluir" e, com texto parcial na tela, como "resposta interrompida". Corrigido na borda (bucket estrito só nas rotas que chamam o modelo, 120 tokens/5min com recarga suave, `GATEWAY_AI_RATE_LIMIT` configurável, `Retry-After` calculado da janela real em vez de 60 fixo) e na interface (429 tem mensagem própria e não marca a bolha anterior como interrompida). Prova: teste de unidade do bucket + probe de runtime (60 chamadas baratas sem 429; 3 conversas com ferramenta completando com `done`) — `evidence/p2/incidente-ai-rate-limit.md` (+ `incidente-ai-rate-limit-probe.txt`).

**Incidente de runtime 4 (2026-09-19) — "Servidor MCP desconectado" no painel de IA:** o endurecimento do **P0/C7** pôs o `/mcp/*` atrás do `pkgAuth.Middleware` (JWKS), mas o `docker-compose.yml` local — ao contrário do `prod` — nunca deu `SUPABASE_URL` ao `toca-mcp`; sem JWKS o grupo responde 401, a listagem de ferramentas falha e o painel anuncia "desconectado". Corrigido no compose, container recriado (`JWKS initialized successfully`) e provado ponta a ponta: 401 sem token / 200 com token em `/mcp/sse`, `/api/v1/ai/tools` 200 com `mcp_connected:true` e 56 ferramentas, e o protocolo MCP completo (`initialize` → `tools/list` → **`tools/call get_brokers` devolvendo dados reais do tenant**) — `evidence/p2/incidente-mcp-desconectado.md` (+ `incidente-mcp-probe.txt`, `incidente-mcp-tool-probe.txt`). Invariante nova `check-jwks-service-env` no `make check` (12 serviços com JWKS conferidos, provada por mutação em `incidente-mcp-invariante.txt`). Auditoria dos 27 serviços do compose: `toca-mcp` era o único que inicializa JWKS sem a configuração do Supabase.

**Incidente de runtime 3 (2026-09-19) — 403 na tela Financeiro do portal do cliente:** o `403` não era autorização. A chamada interna de cobranças saía **sem `tenant_id`** (a rota do toca-financial resolve o tenant pela credencial desde o A3 e devolve 400), e o handler do portal traduzia **qualquer** erro em `403` com o texto interno do upstream — o cliente lia "acesso negado" para um defeito de parâmetro. Corrigido nas três pontas (cliente envia o tenant do negócio, serviço separa acesso negado de destino indisponível, handler responde 403/503/500 sanitizado) **e** com invariante de CI nova (`check-internal-tenant-param`, no `make check`), provada por mutação; a invariante ainda encontrou um segundo caso latente (`CalendarClient.DeleteAppointment` sem tenant). Verificação de runtime: 200 para o negócio do cliente, 403 para negócio de terceiro — `evidence/p2/incidente-portal-charges-403.md` (+ `incidente-portal-charges-{mutations,invariante,probe}.txt`).

**A13 (incremento/P2.21) em uma linha:** a comissão avulsa passou a carregar o autor no próprio estado (`RequestedBy`/`ApprovedBy` no JSONB — **sem migration**) e o ciclo recusa criador = aprovador e aprovador = pagador; `financeiro` deixa de fechar sozinho a mesma comissão (admin/gestor mantêm a dispensa vinda do papel autenticado), o atalho `CommissionService.Pay` (pagamento sem ator) foi removido e a recusa de SoD virou **409 com a causa** nos quatro fluxos. Prova: 7/7 mutações detectadas, 3 arquivos de teste novos (serviço, handler, responders), a suíte de integração do módulo rodada contra Postgres real (`toca_review_qa_a13`) — que revelou e corrigiu um efeito colateral do P1 (as jornadas manuais aprovavam e efetivavam o repasse com o mesmo ator; agora usam dois operadores) — e probe de runtime na stack local com três identidades reais: `201` → `409` (solicitante) → `200` (aprovador) → `409` (aprovador pagando) → `200` (terceiro), com `requested_by`/`approved_by` persistidos.

**Incidente de runtime 2 (2026-09-19):** `/api/v1/client-portal/channels` respondia **500** para o cliente do portal (`ERROR: operator does not exist: uuid = text`, SQLSTATE 42883) porque o endurecimento do P1/A3 comparava a coluna `uuid tenant_id` com um parâmetro de texto — o harness de QA escondia o problema criando a coluna como TEXT. Corrigido com cast explícito (`NULLIF($1,'')::uuid`), harness alinhado aos tipos de produção, teste de banco que falha antes/passa depois e verificação de runtime (200 com dados reais) — `evidence/p2/incidente-canais-portal-uuid-text.md`. O M18 também foi refinado: o hint de sessão do portal não gateia mais a restauração (o cookie HttpOnly é a fonte de verdade).

**Incidente de runtime (2026-09-19):** o fail-closed do **M2** deixou `/health` e `/metrics` do `toca-core` em 403 (a guarda é aplicada na engine, e o middleware de auth libera os caminhos públicos sem popular `user_id`), derrubando o healthcheck e o `make up`. Corrigido em `pkg/auth` (não autenticado ≠ autenticado sem papel), com testes em `pkg/auth` e no router real do `toca-core` e verificação de runtime (container `healthy`, `/health` e `/metrics` 200) — `evidence/p2/incidente-probes-m2.md`.

**Estado verificado do P2 (rodada 3):** 14 módulos Go `ok` e 0 falhas (86
pacotes), `make check` ok (agora com as invariantes M8/M16/B1/B8 em
`check-route-guards`), frontend com `tsc` limpo e 178 arquivos/1260 testes sem
falha, sonda de runtime do gateway em release (borda sem `/metrics`, listener
interno servindo o scrape, rate limit de login insensível a `X-Tenant-Id` e
`X-Forwarded-For`). Log: `evidence/p2/final-p2-round3.txt`.

### P1 — progresso

| Item | Achado | Estado | Evidência |
|---|---|---|---|
| P1.1 | **A6** fonte única do catálogo | ✅ concluído | `evidence/p1/A6-catalogo-unico.md` (+ `A6-mutation-silent-drop.txt`, `A6-drift-check.txt`, `A6-fe-save-guard-mutation.txt`) |
| P1.2 | **A4** trilha de auditoria cross-tenant por omissão | ✅ concluído | `evidence/p1/A4-A19-A23-lote1.md` |
| P1.3 | **A19** PII de corretor + resolução de cliente sem tenant | ✅ concluído | idem (+ `A19-mutations.txt`) |
| P1.4 | **A23** gate de aprovação por valor fail-open | ✅ concluído | idem (+ `A4-A19-A23-mutations.txt`) |
| P1.5 | **A5** fonte de decisão única (matriz x `/me/permissions`) | ✅ concluído | `evidence/p1/A5-decisao-unica-e-cache.md` (+ `A5-decisao-unica-mutation.txt`) |
| P1.6 | **A5** invalidação do cache de permissões na escrita | ✅ concluído | idem |
| P1.7 | **A10** permissões explícitas + posse na leitura de lead | ✅ concluído | `evidence/p1/A10-permissoes-explicitas.md` (+ `A10-mutation.txt`) |
| P1.8 | **A3** tenant de rota interna vinculado à credencial | ✅ mecanismo + adoção em signature/crm/financial/ops/calendar/comm | `evidence/p1/A3-credencial-e-tenant.md` (+ `A3-mutation.txt`, `A3-adocao-ops-calendar-comm.md`) |
| P1.12 | **A3** fim do primitivo de envio arbitrário (`POST /notifications/send`) | ✅ concluído | `evidence/p1/A3-envio-arbitrario-comm.md` (+ `A3-mutation-comm-notifications-send.txt`, `A3-mutation-financial-inapp-push.txt`) |
| P1.13 | **A3** `GET /comm/internal/channels?participant=` com tenant | ✅ concluído | `evidence/p1/A9-membership-canal.md` |
| P1.14 | **A9** membership de canal fail-closed + histórico cross-tenant | ✅ concluído (achou e corrigiu regressão do P0/A11 que apagava o chat do portal) | `evidence/p1/A9-membership-canal.md` (+ `A9-mutation.txt`) |
| P1.15 | **A12** manutenção com efeito financeiro exige permissão financeira | ✅ concluído | `evidence/p1/A12-manutencao-financeiro.md` (+ `A12-mutation.txt`) |
| P1.16 | **A13** segregação de funções em repasses, payouts e saques | ✅ concluído (a lacuna da comissão standalone foi fechada no **P2.21**) | `evidence/p1/A13-segregacao-funcoes.md` (+ `A13-mutation.txt`) |
| P1.17 | **A8** catálogo aplicado em `toca-auth` (empresas/membros/convites/grupos) + defaults alinhados à matriz | ✅ concluído (incremento 1) | `evidence/p1/A8-auth-empresas.md` (+ `A8-mutation-auth-companies.txt`) |
| P1.18 | **A8** demais superfícies (calendar, comm, ops, portal, ai) | ✅ concluído nos incrementos 2 a 4 (P1.24–P1.27) | `evidence/p1/A8-{auth-empresas,ops-comm,ai-portal}.md` |
| P1.19 | **A7/M3/M15** permissões mortas: implementar ou remover + regra de CI | ✅ concluído | `evidence/p1/A7-permissoes-mortas.md` (+ `A7-m3-mutation-checklist.txt`) |
| P1.20 | **A20** token do portal (`base64(tenant:deal)`) | ✅ concluído por remoção (capacidade já existe em `/client-portal/*` autenticado) + denylist de borda | `evidence/p1/A20-token-portal-removido.md` (+ `A20-mutation-portal-token.txt`) |
| P1.21 | **A14** troca de senha via Supabase + revogação real de sessões | ✅ concluído (incremento 1) | `evidence/p1/A14-troca-de-senha.md` (+ `A14-mutation-troca-de-senha.txt`) |
| P1.22 | **A14** fluxo local de reset por token removido (rotas, serviço, tela) | ✅ concluído | `evidence/p1/A14-troca-de-senha.md` §"Incremento 2" (+ `A14-mutation-reset-local.txt`) |
| P1.23 | **A15** revogação de vínculo (marca `revoked:{tenant}:{account}` no Redis, conferida por requisição, TTL = vida do token) | ✅ concluído (janela limitada ao TTL; `membership_version` registrada como estado final) | `evidence/p1/A15-revogacao-vinculo.md` (+ `A15-mutation-revogacao.txt`) |
| P1.24 | **A8 incremento 2** agenda do toca-calendar com `deals:read`/`deals:write` (+ `deals:read` alinhado à matriz) | ✅ concluído | `evidence/p1/A8-auth-empresas.md` §"Incremento 2" (+ `A8-mutation-calendar.txt`) |
| P1.25 | **A8 incremento 3** toca-ops (manutenção/chaves/fornecedores) e toca-comm (busca/autocomplete/métricas/templates) | ✅ concluído | `evidence/p1/A8-ops-comm.md` (+ `A8-mutation-ops.txt`, `A8-mutation-comm.txt`) |
| P1.26 | **A8 incremento 4** toca-portal (leads de integração e agregados) e toca-ai (7 rotas do assistente + `ai:use` no painel/página do cliente) | ✅ concluído | `evidence/p1/A8-ai-portal.md` (+ `A8-mutation-portal.txt`, `A8-mutation-ai.txt`) |
| P1.27 | **A8** autorização por tool do agente (toca-ai) | ✅ concluído (tools de escrita exigem a permissão do domínio; leitura pelos guards do destino) | `evidence/p1/A8-ai-portal.md` §"A8/continuação" (+ `A8-mutation-tool-permission.txt`) |
| P1.28 | **A2** rollout de chave por serviço: sinal no boot em produção + regra de CI exigindo `INTERNAL_SERVICE_KEYS` nos stacks | ✅ código/CI concluídos (o rollout em si é configuração de ambiente — checklist na evidência) | `evidence/p1/A2-migration-checklist.txt` |
| P1.29 | **A25** escopo por corretor nos sub-recursos do negócio (`reconcile-signers`, contratos do negócio, contrato por id, documentos do contrato; `GetSignedFile`/`PreviewTerminationFee` idem) | ✅ concluído | `evidence/p1/A25-escopo-sub-recursos.md` (+ `A25-mutation-escopo.txt`) |
| — | **Incidente**: `git checkout` sobre `toca-mcp/main.go` (trabalho não commitado) e reconstrução do C7 a partir da evidência + suíte | ✅ resolvido, suíte verde | `evidence/p1/incidente-checkout-mcp.md` |
| P1.9 | **A26** posse nas mutações de lead + gate de `leads:reassign` | ✅ concluído | `evidence/p1/A26-A24-posse-mutacoes.md` (+ `A26-mutation.txt`) |
| P1.10 | **A24** atribuição de negócio a terceiro exige `deals:approve` | ✅ concluído | idem (+ `A24-mutation.txt`) |
| P1.11 | **B12** UPDATEs de agregado com predicado de tenant + falha alta | ✅ concluído | `evidence/p1/B12-updates-com-tenant.md` (+ `B12-mutation.txt`) |

**A6 em uma linha:** o catálogo Go passou a ser a única fonte; o TS é **gerado**
(`pkg/cmd/gen-permission-catalog`) e o CI falha quando está defasado
(`make check-permission-catalog`); o `PUT /permissions` **rejeita** (400) ids e
papéis fora do catálogo em vez de descartá-los em silêncio; a tela de Permissões
recusa salvar quando a carga falha; e os ids que só existiam no frontend
(`settings:manage_commission`, `company:manage_groups`,
`company:manage_group_members`, `properties:create`, `leads:receive_roulette`)
foram eliminados, com as telas apontando para a capacidade real.

Verificação do A6: frontend **177 arquivos / 1258 testes ok**, `tsc`+boundaries+
build+bundle ok, `pkg` e `toca-core` verdes, `make check` completo ok.

**Lote 3 (A10) em uma linha:** as nove rotas que usavam
`RequirePermission(provider, "")` passaram a exigir a permissão real do catálogo
(`leads:read`, `brokers:read`), e `GET /leads/:id` ganhou **posse** — quem tem
`leads:reassign` lê qualquer lead do tenant; os demais leem o próprio ou o não
atribuído, com 404 (não 403) para o alheio. Na verificação de consumo do
frontend foram evitadas duas regressões: a **lista** de corretores continua dado
de referência (alimenta seletores de captação/comissão/relatórios de vários
papéis) e os defaults de **Leads** foram alinhados à matriz documentada
(`operacoes` e `auditor`), que o backend omitia — sem isso, exigir a permissão
bloquearia um papel de CRM pleno. Suítes: `toca-crm`, `pkg`, frontend (1258
testes) e `make check` verdes.

**Lote 2 (A5) em uma linha:** a regra de autorização vive agora em um só lugar
(`settings.EffectiveRoleMap`), usada tanto pelo enforcement quanto por
`/me/permissions` — o curto-circuito de `admin` saiu, então a tela passou a
prever exatamente o que o servidor aplica; e o cache de 30 s dos consumidores
ganhou **versão de matriz** (`permsver:{tenant}`, incrementada pelo toca-core no
`PUT /permissions`), de modo que uma revogação vale na próxima leitura em vez de
levar até 30 s. Verificação: `pkg` e `toca-core` verdes (com testes de Redis real
e de ida-e-volta da chave), `make check` completo ok.

**Lote 1 (A4/A19/A23) em uma linha:** a trilha de auditoria passou a decidir o
escopo de tenant no servidor (principal de tenant só lê o próprio; cross-tenant
exige credencial de serviço **com** tenant explícito); a leitura de corretor e a
resolução de cliente ficaram tenant-scoped no SQL e nos handlers; e o gate de
aprovação por valor de deals passou a falhar **fechado** (o caminho que ignora o
gate foi renomeado para `UpdateStatusTrusted`, com teste estático impedindo o
handler HTTP de usá-lo). Verificação: `toca-crm` (5 pacotes), `toca-auth` (5) e
`toca-deal` (6) verdes, `pkg` verde, checkers de rota e de catálogo ok.

**Notas de escopo e decisões de produto tomadas durante a implementação:**
1. **A1 com escopo reduzido de propósito**: as guardas valem para o que expõe
   segredo (`/webhooks`, `/api-keys`) ou o mapa de autorização (`/permissions`).
   `GET /company-settings` e `GET /appearance` **continuam legíveis por qualquer
   membro** porque o `ThemeContext` do frontend os carrega para todo usuário
   autenticado (white-label); guardá-los apagaria logo/cores de corretor,
   financeiro e auditor. O estado final desejado é uma projeção pública só com
   campos de branding (P1).
2. **Três permissões foram alinhadas à matriz documentada** porque passaram a ser
   exigidas e o default do backend era mais restritivo que a própria
   documentação: `leads:import_export` (+operacoes, +marketing),
   `rentals:inspect` (+gestor), `contracts:sign` (+financeiro). Sem isso, papéis
   que a documentação diz que podem veriam a ação na tela e levariam 403.
   A reconciliação completa do catálogo (46 divergências) continua no P1/A6.
3. **A11 não toca os grupos do portal**: `/client-portal/*` (deal/crm/financial)
   continuam exigindo o papel `cliente`; `/notifications/inapp`, `/ws`
   (toca-comm), `/settings/*`, `/lgpd/*` e `/auth/*` (toca-auth) seguem
   acessíveis ao portal — todos confirmados por leitura do consumo real do
   frontend do portal antes da mudança, e cobertos pelo novo verificador.
4. **Pendências conscientes** (registradas, não meio-feitas): janela anti-replay
   por timestamp nos webhooks (exige header novo no contrato com os portais);
   gate de permissão em `/integrations/:id/leads` e `/portal-stats/*`;
   `RequirePermission` em manutenção/chaves/fornecedores do toca-ops; escopo de
   tenant no `DELETE` de inspeções/manutenção/chaves (hoje protegidos pelo
   `GetByID` scoped); reconciliação A6 do catálogo; A9 (membership de canal no
   toca-comm), A12/A13 (financeiro), A14/A15 (sessão/revogação), A19/A20
   (brokers/customers e token do portal) e os demais itens de P1/P2.

## 1. Sumário executivo

O modelo documentado (RBAC de 9 perfis funcionais + catálogo de 64 permissões + matriz por tenant) **não é o modelo que o sistema aplica**. Na prática convivem três mecanismos concorrentes e inconsistentes:

1. **Perfil (`owner`/`admin`) = bypass total** — `IsRootProfile()` curto-circuita *todas* as verificações (`pkg/auth/middleware.go:690`, `pkg/auth/core_permission_provider.go:39`).
2. **Papel funcional + matriz por tenant** — consultado em **6 de 13 serviços**, e em vários deles só em parte das rotas.
3. **Checagens ad-hoc de perfil/vínculo dentro dos serviços** — comparações literais de `Profile == "admin"` e escopos **declarados pelo cliente** (`?scope=tenant`, `?assigned_broker_id=`), sem relação com o catálogo.

| Métrica | Valor |
|---|---|
| Permissões no catálogo canônico (`pkg/auth/permission_catalog.go`) | 64 |
| Permissões com **algum** ponto de enforcement no backend | 45 |
| Permissões **nunca verificadas** em nenhum serviço | **19 (30%)** |
| Serviços que **nunca** chamam `RequirePermission` | **5** (`toca-calendar`, `toca-comm`, `toca-portal`, `toca-ai`, `toca-auth` exceto 3 rotas) |
| Rotas somente-autenticação (sem permissão) nos serviços auditados | **~60** |
| Permissões com **defaults divergentes** entre catálogo backend e frontend | **46 de 63**, todas na direção "frontend mais permissivo" |
| Permissões presentes em **apenas um** catálogo | 5 (`properties:capture` só BE; `leads:receive_roulette`, `settings:manage_commission`, `company:manage_groups`, `company:manage_group_members` só FE) |
| Permissões usadas no frontend que **não existem em catálogo algum** | `properties:create` |
| Permissões referenciadas em rotas que **não existem no catálogo** | `finance:delete` (→ rota inalcançável para perfis não-root) |
| RLS como backstop de isolamento | **Inerte** — os serviços conectam com role `BYPASSRLS` (`postgres`, verificado) |

**Conclusão:** a única barreira de autorização efetiva hoje é o código Go, e ela tem buracos estruturais. Os riscos mais graves, em ordem de impacto:

1. **Isolamento de tenant dependente de disciplina por handler** — os repositórios de **leads** (`C9`), **documentos** (`C11`), **integrações do portal** (`C4`), **vistorias** (`C8`), **manutenção/chaves** e **webhooks/API keys** (`C6`) buscam por `id` sem `tenant_id`. Como a role de banco tem `BYPASSRLS`, um `corretor` comum do tenant A **lê e sobrescreve leads do tenant B** — e pode provisionar conta de portal para o lead alheio.
2. **Escalada a root** por dois caminhos: `profile`/`role` sem validação no cadastro de membro (`C3`) e token de convite vazado + aceite público (`C2`).
3. **Integridade documental e contratual comprometida**: assinatura em nome de qualquer signatário com string livre (`C12`) e autoaprovação de checklist que destrava transições de conformidade (`A18`).
4. **Superfícies sem autenticação/autorização**: `toca-mcp` (`C7`), webhook do portal sem HMAC (`C5`) e ~60 rotas operacionais sem nenhuma verificação de permissão (`A8`).
5. **Inconsistência funcional**: 19 permissões sem efeito, 46 defaults divergentes entre frontend e backend (salvar a tela de permissões **escala** privilégios), uma tela inalcançável e uma aba que governa a permissão errada.

---

## 2. Método e evidências

**Estático:** leitura integral de `pkg/auth/*`, dos 13 roteadores, dos handlers/serviços/repositórios das superfícies de usuário, permissão, convite, configuração, portal, financeiro, operações, comunicação e IA; leitura das 86 migrations SQL; leitura do catálogo, do roteamento e do contexto de permissões do frontend.

**Programático (reprodutível):**
- Extração de todas as rotas registradas e da cadeia de middlewares (inline + `Group().Use()`), por serviço.
- Contagem de referências de cada uma das 64 permissões fora do catálogo (permissões mortas e "escapes").
- *Diff* automático entre `pkg/auth/permission_catalog.go` e `toka/src/shared/permissions/catalog.ts` (IDs e `defaultRoles`).

**Runtime (somente leitura, stack local):**

| Prova | Resultado |
|---|---|
| `GET /api/v1/deal/internal/deals/:id` pela borda, sem chave | `401` **do próprio backend** ("unauthorized internal access") → rota interna alcançável pela internet; única barreira é a chave estática |
| `GET /api/v1/signature/internal/envelopes/by-contract/:id` pela borda, sem chave | idem |
| Rotas internas de `toca-financial`, `toca-ops`, `toca-calendar`, `toca-comm`, `toca-crm`, `toca-ai` | **não** são proxiadas pelo gateway — a exposição na borda atinge apenas `deal` e `signature` |
| `POST /api/v1/portals/webhook/:integrationID` sem autenticação e **sem assinatura HMAC** | processado pelo serviço (`integration not found`, HTTP 500) → webhook aberto e HMAC dispensável |
| `GET /metrics` no gateway sem autenticação | `200` |
| `OPTIONS` (preflight) de origem hostil | `403` → **CORS do gateway está correto** |
| Privilégio da role de banco dos serviços | `postgres`, `rolsuper=f`, **`rolbypassrls=t`** |
| Grants em `core.role_permissions` | apenas `postgres` (nenhum grant para `anon`/`authenticated`) |
| Uso de PostgREST/Supabase Data API pelo frontend | nenhum; `@supabase/supabase-js` só para o fluxo de auth |
| Permissões no cliente | **apenas em estado React** (nenhuma lista de permissões em `localStorage`) |
| `lead_postgres.go:62,245` / `document_postgres.go:35` | `SELECT ... WHERE id = $1 AND deleted_at IS NULL` — **sem `tenant_id`** (confirmado por leitura direta) |
| `contract_service.go:773-787` | assina o signatário cujo `ID` veio no **corpo** da requisição; nenhum confronto com a identidade do chamador |

**Não verificado (limitações declaradas):** conteúdo da matriz realmente persistida no banco de um tenant real (pode divergir dos dois catálogos); comportamento do Clicksign quanto a uso único/expiração dos links de assinatura; estado de grants e de schemas expostos **em produção** (o `config.toml` descreve o ambiente local); existência de ingress adicional além do gateway no deploy Hostinger/beta; rotas do `toca-ocr`; guarda da API de assinatura (`/assinatura`).

---

## 3. Como a autorização realmente funciona

### 3.1 Cadeia de decisão

```
JWT (Supabase, RS256/ES256) → pkg/auth.Middleware (ou InternalOrMiddleware)
  ├ app_metadata.tenant_id       → c.Set("tenant_id")         [isolamento]
  ├ app_metadata.permission      → c.Set("permission")        [perfil: owner/admin = ROOT]
  └ app_metadata.functional_role → c.Set("functional_role")   [papel funcional]
        ↓
RequirePermission(provider, "recurso:acao")
  ├ 1. IsRootProfile(permission)?   → LIBERA (bypass total, auditado)
  ├ 2. functional_role vazio?       → 403
  ├ 3. requiredPermission vazio?    → LIBERA (só exige autenticação + papel)   ← 9 rotas
  └ 4. provider.GetRolesMap(tenant, permission)[functional_role]
        └ GET /api/v1/me/permissions no toca-core → core.role_permissions (cache Redis 30 s)
              └ GetEffectivePermissions(): functional_role == "admin" → CATÁLOGO INTEIRO
```

### 3.2 Onde o JWT é emitido (e por que o bypass é alcançável)

`app_metadata` é escrito **somente** pelo toca-auth com a service role do Supabase (`supabase/auth_client.go:297`), a partir do registro de membro:

- `SwitchContext` (`auth_service.go:377-396`): `permission = member.Profile`; perfil `owner` **força** `functional_role = "admin"`.
- `AcceptInvitation`/`AcceptPublicInvitation` (`invitation_service.go:433-436, 522-526`): `profile = "admin"` quando o papel do convite é `admin`.
- `VerifyOTP` (portal): força `functional_role = "cliente"`, `permission = ""`, `tenant_id = acc.ID` (`auth_service.go:659-667`).

O eixo que concede **bypass total** é, portanto, um campo de cadastro de membro — `CompanyMember.Profile` — gravável sem validação em `POST /companies/:id/users` (**C3**).

### 3.3 A matriz é decorativa para quem já é root

- Perfil `owner`/`admin` ignora a matriz inteira.
- `functional_role == "admin"` → `GetEffectivePermissions` devolve **todas** as 64 permissões (`settings_service.go:218-223`), mesmo que o tenant tenha salvado o contrário.
- Consequência: **não existe "admin não-root"**; não é possível restringir, revogar ou auditar via catálogo o que um admin faz. A afirmação de que "Configurações são granulares: nem todo admin-like consegue mudar tudo" (`ROLES-MATRIX.md:120`) não se sustenta — e a tela de permissões reforça a ilusão: um admin que "revoga" a própria permissão vê a mudança salva, mas ela é inócua.

### 3.4 RLS não é backstop

`pkg/database/postgres.go:226` injeta `request.jwt.claims` por conexão (desenho correto), **mas** a URI de conexão aponta para a role `postgres`, com `rolbypassrls = true` (verificado no banco em execução). A própria migration reconhece: *"the policies are defense in depth while the current service pool remains on a BYPASSRLS role"* (`supabase/migrations/20260718150531...sql:11-12`).

**Nenhuma query dos serviços Go é filtrada por RLS.** Todo `WHERE` sem `tenant_id` é vulnerabilidade real. (As políticas seguem válidas para a Data API — que hoje não serve dados ao frontend — e 8 tabelas do `toca_auth`/`core`/`events` não têm RLS alguma.)

---

## 4. Achados — Críticos

### C1. `GET`/`PUT /api/v1/companies/:id` sem verificação de vínculo — leitura e escrita cross-tenant
**Onde:** `toca-auth/internal/api/v1/handlers/auth_handler.go:676-753`; `toca-auth/internal/service/company_service.go:54-63, 156-174`; `routes.go:233-234`

```go
// company_service.go:54 — sem tenant, sem vínculo
func (s *CompanyService) GetCompany(ctx context.Context, id string) (*account.Account, error) {
	acc, err := s.accountRepo.GetByID(ctx, id)
```
```go
// company_service.go:156 — idem
func (s *CompanyService) UpdateCompanyAccount(ctx context.Context, companyID string, req *company.Company) error {
	acc, err := s.accountRepo.GetByID(ctx, companyID)
```

O grupo `/api/v1/companies/*` tem **apenas autenticação** (`InternalOrMiddleware`, `routes.go:225-226`) — é o único grupo de negócio do serviço sem middleware de permissão. O próprio handler registra a pendência: *"Ideally check if user is member of company, but service handles retrieval logic"* (`auth_handler.go:680`).

**Impacto:** qualquer principal autenticado (inclusive `cliente` de portal de outro tenant — o toca-auth **não** aplica `RejectFunctionalRole("cliente")`) pode **ler** razão social, CNPJ, e-mail, telefone, endereço, `owner_id` e a lista de membros com e-mails de **qualquer** empresa (`MapAccountToDTO` → `dto.go:173-185`), e **sobrescrever** esses dados por id.

**Correção:** exigir vínculo (`tenant_id` do contexto == `id`) ou `company:read_members`/`company:manage_members`; usar a projeção mínima já existente (`CompanyLookupResponse`, `auth_handler.go:1318`); nunca resolver o tenant pelo path.

---

### C2. Vazamento de token de convite + aceite público → criação de principal root no tenant
**Onde:** `toca-auth/internal/api/v1/handlers/auth_handler.go:1028-1032`; `internal/domain/invitation/invitation.go:18`; `internal/service/invitation_service.go:194-203, 363-457`; `routes.go:159-160`

```go
// auth_handler.go:1028 — o token é serializado para quem lista convites
// ... token shouldn't be exposed usually, but we'll return it for simplicity ...
response.Success(c, "Invitations retrieved successfully", invites)
```

`GET /api/v1/companies/:id/invitations` exige **apenas ser membro** (`invitation_service.go:194-203`) e devolve o `Invitation` cru, cujo `Token` tem `json:"token"`. Com o token, o endpoint **público** `POST /api/v1/auth/invitations/:token/accept` (`routes.go:160`, sem middleware) autentica — ou **cria** — a conta do e-mail convidado com senha escolhida pelo chamador e grava `app_metadata.permission` a partir de `invite.Role`; convite com papel `admin` produz **perfil admin = root** (`:433-436`). O guard de correspondência de e-mail existe **somente** no caminho autenticado (`:486-488`).

**Impacto:** membro de menor privilégio → **root do tenant**, com bypass de todo o catálogo; sequestro de convite de terceiros (conta criada para e-mail alheio com senha do atacante).

**Correção:** nunca serializar `Token`; restringir a listagem a `owner`/`admin` + `company:manage_members`; no caminho público exigir aceitante autenticado com e-mail verificado correspondente (ou token assinado, de uso único, vinculado a tenant+e-mail+papel) e **não** criar conta automaticamente; limitar o papel do convite à autoridade do convidante.

---

### C3. `POST /api/v1/companies/:id/users` grava `profile`/`role` sem validação → fabricação de principal root
**Onde:** `toca-auth/internal/domain/auth/auth.go:122-134`; `internal/service/company_service.go:376-389`; `pkg/auth/middleware.go:690`

```go
profile := strings.TrimSpace(req.Profile)        // sem allowlist
if profile == "" { profile = "member" }
functionalRole := strings.TrimSpace(req.Role)    // sem validação
compAcc.Company.Members = append(..., company.CompanyMember{
	AccountID: req.AccountID, Profile: profile, FunctionalRole: functionalRole,
})
```

`AddUserRequest.Profile`/`Role` não têm tag de validação; `IsRootProfile` casa `"owner"`/`"admin"` case-insensitive. O convite, por contraste, **valida** o papel (`invitation_service.go:133`) — a inconsistência é do cadastro direto.

**Impacto:** qualquer admin de empresa cria quantos principais root quiser (inclusive para um `account_id` obtido em **C1**), sem aprovação do proprietário e sem auditoria.

**Correção:** validar `Role` com `IsValidFunctionalRole`; permitir `Profile ∈ {member, admin}` **somente** para o `OwnerID`; auditar toda alteração de vínculo/papel.

---

### C4. IDOR nas integrações do portal — `id` vem da URL, tenant nunca é conferido
**Onde:** `toca-portal/internal/handlers/integration_handler.go:129-130,153-189,210`; `handlers/sync_handler.go:30-58`; `internal/repositories/postgres_repos.go:36,49,54,199,207`

```go
// postgres_repos.go:36 — sem tenant
"SELECT metadata FROM portal.integrations WHERE id = $1 AND deleted_at IS NULL"
// :49 — $3 é o tenant DO PRÓPRIO REGISTRO, não o do chamador
"UPDATE portal.integrations SET metadata = $1, ... WHERE id = $2 AND tenant_id = $3 ..."
// :54 — sem tenant
"UPDATE portal.integrations SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL"
```

**Impacto:** qualquer usuário autenticado não-`cliente` (inclusive `auditor`, documentado somente-leitura, e `parceiro`) pode **ler, alterar, apagar e forçar sincronização** de integrações de **outro tenant** sabendo o UUID; a leitura expõe PII de contato, `webhook_url` e filtros da vítima. `FeedToken`/`WebhookSecret` **não** vazam (`json:"-"`). O `webhook_url` vazado é o insumo de **C5**.

**Correção:** `WHERE id = $1 AND tenant_id = $2` com o tenant de `pkg/context`; `404` em divergência; `RequirePermission(..., "settings:manage_integrations")`.

---

### C5. Webhook de leads do portal: HMAC opcional, sem autenticação, sem limite
**Onde:** `toca-portal/internal/services/webhook_service.go:72`; `handlers/router.go:52`

```go
if signature != "" && !ValidateHMAC(rawBody, signature, integ.WebhookSecret) {
	return nil, fmt.Errorf("invalid webhook signature")
}
```

Assinatura **ausente** dispensa a verificação. Não há rate limit, janela de replay nem checagem de status (`:64-74`); o lead é empurrado ao toca-crm com identidade de serviço (`X-Internal-Key` + `X-Tenant-Id: integ.TenantID`, `:178-179`) — *confused deputy* a partir de entrada não autenticada. **Verificado em runtime:** o endpoint processa requisição anônima sem assinatura.

**Impacto:** quem souber um UUID de integração (exposto a qualquer autenticado por **C4**) injeta leads arbitrários no CRM do tenant, sem autenticação e sem throttle. Adicionalmente, o erro cru do driver é devolvido ao chamador anônimo (HTTP 500 com `sql: no rows in result set`).

**Correção:** exigir o header (`signature == "" → 401`) e sempre validar; checar status ativo; limite por integração e janela de timestamp; não devolver erro de driver.

---

### C6. `DELETE /company-settings/webhooks/:id` e `/api-keys/:id` sem `tenant_id` — ação cross-tenant
**Onde:** `toca-core/internal/repositories/webhook_postgres.go:78-81`; `repositories/api_key_postgres.go:60-63`; `services/settings_service.go:293-295, 321-323`; `handlers/settings_handler.go:211-218, 254-261`

```go
"UPDATE core.webhooks SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL"     // sem tenant
"UPDATE core.api_keys SET metadata = jsonb_set(...) WHERE id = $1"                     // sem tenant
```

O handler tem o `tenant_id` no contexto e **não o repassa**; os métodos nem aceitam o parâmetro. O `UpdateWebhook` do mesmo arquivo faz certo (`AND tenant_id = $3`).

**Impacto:** quem tem `settings:manage_integrations` no tenant A **apaga webhooks** e **revoga API keys** do tenant B pelo UUID (DoS cross-tenant). A RLS não impede: role com `BYPASSRLS` (§3.4).

**Correção:** incluir `tenant_id` no `WHERE` e na assinatura dos métodos; tratar `0 rows affected` como `404`.

---

### C7. `toca-mcp` não autentica ninguém: tenant de header, papel de JWT não verificado
**Onde:** `toca-mcp/main.go:2048-2056, 280-318, 253-278, 2127-2167`

```go
server.WithSSEContextFunc(func(ctx context.Context, r *http.Request) context.Context {
	ctx = context.WithValue(ctx, tenantIDKey, r.Header.Get("X-Tenant-Id"))  // header do cliente
	role, perm := decodeJWTClaims(auth)                                      // payload decodificado, sem verificar assinatura
```
```go
b, err := base64.RawURLEncoding.DecodeString(jwtParts[1])  // sem JWKS, sem iss, sem exp
```

Sem middleware de autenticação no router (2061-2115); `/mcp/sse` e `/mcp/messages` abertos. `requireMinRole(ctx, "broker")` — única barreira dos 22 tools de escrita — compara papel de um JWT **não verificado**. O token real do Supabase traz `role: "authenticated"` (rank 1) e o toca-auth nunca grava `app_metadata.user_role`: **nenhum usuário legítimo, nem admin, alcança o rank `broker`** — os 22 tools de escrita estão negados para todos (falha funcional) enquanto a barreira é trivialmente forjável.

**Impacto:** qualquer processo que alcance a porta 8090 (interna em prod via `expose`, publicada no compose de dev, alcançável por qualquer container da `toca-network`) dirige qualquer tool com `X-Tenant-Id` arbitrário e papel forjado. A proteção real acaba sendo a validação do JWT repassado nos serviços de destino — acidente, não decisão.

**Correção:** validar o bearer contra o JWKS (reutilizar `pkg/auth`), derivar tenant e papel das claims verificadas, rejeitar sem token válido, nunca aceitar tenant de header.

---

### C8. Vistoria: leitura **e escrita** cross-tenant (laudo)
**Onde:** `toca-ops/internal/handlers/inspection_handler.go:119-127, 144-160`; `internal/repositories/postgres/inspection_repository.go:33-35, 42-47`

```go
// repo:33 — busca por id, sem tenant
"SELECT metadata FROM ops.inspections WHERE id = $1 AND deleted_at IS NULL"
// repo:42 — grava no tenant DO REGISTRO carregado por id
"UPDATE ops.inspections SET metadata = $1, ... WHERE id = $2 AND tenant_id = $3 ..."
```
```go
// handler:119 e :144 — sem checagem de tenant e sem permissão
func (h *InspectionHandler) GetByID(c *gin.Context) { id := c.Param("id"); h.service.GetByID(ctx, id) }
func (h *InspectionHandler) GenerateLaudo(c *gin.Context) { id := c.Param("id"); h.service.GenerateAndAttachLaudo(ctx, id) }
```

`GenerateAndAttachLaudo` recarrega a inspeção por id e regrava `ReportURL` — e o `UPDATE` "protegido por tenant" usa o **tenant do próprio registro**, de modo que **a escrita cross-tenant se completa**. Compare com `RecordDeductions` (`:247-250`) e `Delete` (`:274-277`), que **fazem** a checagem de tenant — a inconsistência é interna ao mesmo arquivo.

**Impacto:** qualquer token não-`cliente` lê e **sobrescreve o laudo** de vistoria de qualquer tenant (documento com efeito contratual/locatícia).

**Correção:** `tenant_id` no `GetByID` do repositório + guarda de tenant nas duas rotas.

---

### C9. Repositório de leads **sem tenant**: leitura **e escrita** cross-tenant em toda a superfície de mutação de leads
**Onde:** `toca-crm/internal/repository/lead_postgres.go:62-68` (GetByID), `:245-268` (Update), `:445` (Delete); `internal/service/lead_service.go:510, 670-695, 892-911, 991, 1106`; `internal/api/v1/handlers/lead_handler.go:938-947, 1203-1225, 1270-1295`

```go
// lead_postgres.go:62 — SEM tenant
"SELECT metadata, updated_at, updated_seq FROM crm.leads WHERE id = $1 AND deleted_at IS NULL"
// :245 — SEM tenant (o UPDATE "protegido por tenant" tem apenas id)
"UPDATE crm.leads SET metadata = ..., updated_at = NOW(), updated_seq = updated_seq + 1 WHERE id = $2 AND deleted_at IS NULL ..."
```

`LeadService.GetByID(ctx, id)` não recebe tenant; o `Update` relê pelo mesmo `GetByID` sem filtro e grava sem filtro. **Somente o caminho `Patch` filtra por tenant** (`:318-319`). O fluxo de visitas (`lead_visit_service.go:52-56`) e o de matcher (`property_matching.go:247-253`) compensam com checagem **manual** — prova de que a lacuna é conhecida, mas não sistêmica.

**Impacto:** qualquer usuário com `leads:write` (default: `corretor`, `gestor`, `admin`) do tenant A, com um UUID de lead do tenant B, pode:
- **ler** o lead completo (`GET /leads/:id` tem guarda `RP("")`, sem catálogo; ou `PUT /leads/:id` com corpo `{}` → o ramo de "nenhuma alteração" devolve a linha da vítima com `200`);
- **sobrescrever** campos via `POST /leads/:id/notes`, `/convert`, `/disqualify`, `/first-contact`, `PUT /:id/recommended-property` — cada um reescreve o blob de metadata da linha da vítima e **emite eventos no tenant da vítima** (`lead.status_changed`, `lead.assigned`, `LeadUpdatedEvent`), corrompendo automações do outro tenant;
- **provisionar uma conta de portal** para o lead alheio (`InviteClient` envia `l.TenantID` + e-mail da vítima para `auth/internal/accounts/ensure-client`, `lead_service.go:1011-1018`).

**Correção:** exigir `tenantID` em `GetByID`/`Update`/`Delete` do repositório e filtrar no SQL; propagar o tenant do contexto em todos os call sites; manter um método explícito de serviço para os caminhos internos cross-tenant (workers/eventos). Adicionar teste de isolamento por tenant para cada operação (o repositório de exports já tem esse padrão).

---

### C10. Superfície interna do `toca-deal` = leitura cross-tenant de deals, contratos e **bytes de documentos** com um segredo estático
**Onde:** `gateway/internal/handlers/deal.go:25-26`; `toca-deal/internal/api/v1/routes/routes.go:140-149`; `handlers/deal_handler.go:498-512`; `handlers/contract_handler.go:143-160`; `handlers/document_handler.go:393-409`

A borda registra `r.Any("/api/v1/deal/internal/*path")` **sem middleware adicional** e `X-Tenant-Id` é header permitido no CORS (`gateway/cmd/gateway/main.go:65`). O backend protege as três rotas apenas com `RequireInternalKey()` — um segredo estático **sem vínculo de tenant** — e os handlers leem o tenant da **query string** (A3).

**Impacto:** quem obtiver a `INTERNAL_API_KEY` (um único segredo compartilhado por ~10 serviços, presente nos compose) lê, **da internet através do gateway**, qualquer deal, qualquer contrato e **os bytes de qualquer documento** de **qualquer tenant**, informando o tenant desejado. A mesma chave abre `POST /api/v1/leads` em qualquer tenant e `GET /api/v1/exports/:id` (URL pré-assinada de CSV completo de leads, válida por 7 dias).

**Correção:** remover o roteamento de `*/internal/*` na borda; credencial por serviço com allowlist de tenant; derivar o tenant do chamador autenticado, nunca de query/header.

---

### C11. `GET /api/v1/documents/:id` devolve metadados de documento de outro tenant
**Onde:** `toca-deal/internal/api/v1/routes/routes.go:330`; `handlers/document_handler.go:502-510`; `internal/repositories/document_postgres.go:35`

```go
"SELECT metadata FROM deal.documents WHERE id = $1 AND deleted_at IS NULL"   // sem tenant
```
Todos os irmãos (`Download`, `GetDownloadURL`, `GetExtraction`, `GetContentInternal`) checam `d.TenantID != tenantID` (`document_service.go:264-272, 439-446`) — **a checagem foi esquecida só aqui**.

**Impacto:** qualquer usuário com `documents:read` (default admin/gestor/corretor/operacoes/financeiro) lê, pelo UUID, nome, categoria, notas, tags, vínculos, **signatários (nome + e-mail)** e a chave de storage de documentos de outro tenant — insumo para engenharia social e para C10.

**Correção:** `tenantID` em `DocumentService.GetByID` + filtro no SQL; método separado `GetByIDAnyTenant` para consumidores internos.

---

### C12. Assinatura de contrato forjável: `contracts:sign` nunca é aplicada e não há verificação de identidade do signatário
**Onde:** `toca-deal/internal/api/v1/routes/routes.go:284`; `handlers/contract_handler.go:386-414`; `internal/services/contract_service.go:730-787`

```go
contracts.POST("/:id/sign", auth.RequirePermission(permissionProvider, "contracts:write"), contractHandler.Sign)
```
```go
// contract_service.go:773-787 — assina o signatário cujo ID veio no CORPO
for i, sig := range c.Signatories {
	if sig.ID == signatoryID {              // sem confronto com o chamador
		c.Signatories[i].Signature = signature   // string livre do cliente
		c.Signatories[i].SignedAt = &now
```
`SignContractRequest{SignatoryID, Signature}` é inteiramente fornecido pelo cliente e nunca confrontado com a identidade do chamador (account id/e-mail). `grep '"contracts:sign"'` → **nenhum** call site no repositório além do catálogo.

**Impacto:** (a) qualquer usuário com `contracts:write` (admin/gestor/operacoes) **assina em nome de qualquer signatário** — proprietário, comprador, banco, parceiro — com um texto arbitrário; `SyncDealSignersFromContract` propaga e eventos financeiros `contract.signed` disparam. **Não repúdio é inexistente.** (b) Na direção oposta, `financeiro`, `parceiro` e `cliente`, a quem a matriz permite assinar, **não conseguem** usar o endpoint.

**Correção:** exigir `contracts:sign` na rota; confrontar a identidade do chamador com o signatário-alvo (account id ou e-mail do token); registrar atestação gerada no servidor em vez de aceitar a string de assinatura do cliente.

---

## 5. Achados — Altos

### A1. Leituras de configuração **sem permissão** no toca-core expõem segredos e a matriz de segurança
**Onde:** `toca-core/internal/handlers/router.go:145,149,152,155,159,164`

| Rota | Guarda | Devolve |
|---|---|---|
| `GET /company-settings/webhooks` | só autenticação | **`secret` (`whsec_…`) de cada webhook** (`models.go:92`, sem `json:"-"`) |
| `GET /company-settings/api-keys` | só autenticação | nome, prefixo, escopos, validade das API keys |
| `GET /company-settings/permissions` | só autenticação | **a matriz completa de permissões do tenant** |
| `GET /company-settings`, `/appearance`, `/notifications` | só autenticação | configurações da empresa |

As escritas **têm** guarda; as leituras não. Um `corretor`/`auditor` lê o segredo de assinatura dos webhooks (permite forjar entregas para os endpoints do tenant) e a matriz (reconhecimento para as escaladas acima).

**Correção:** `RequirePermission` nas leituras; `Secret` write-only (`json:"-"`, exposto só na criação).

### A2. Rotas `/internal/*` expostas na borda atrás de um segredo estático único
**Onde:** `gateway/internal/handlers/deal.go:25-26`; `gateway/internal/handlers/signature.go:11-12`; `pkg/auth/middleware.go:406-456`

`/api/v1/deal/internal/*path` e `/api/v1/signature/*path` (que casa `/signature/internal/...`) são proxiados; o proxy não filtra headers (`gateway/internal/services/proxy/service.go:41-50`), então o `X-Internal-Key` do cliente chega intacto. **Verificado em runtime:** as requisições chegam ao backend e recebem a mensagem do próprio serviço.

Única barreira: `INTERNAL_API_KEY` — segredo estático compartilhado por ~10 serviços, sem rotação, mTLS ou allowlist de IP; o limiter de 60/min por IP é contornável (**M5**).

**Correção:** não rotear `*/internal/*` na borda (denylist explícita) e/ou credencial por serviço com allowlist de tenant.

### A3. Rotas internas recebem `tenant_id` do chamador (query string)
**Onde:** `toca-signature/.../envelope_handler.go:391, 428, 450`; `toca-ops/.../ticket_handler.go:149,220` e `inspection_handler.go:96`; `toca-calendar/.../appointment_handler.go:86,143,372,447`; `toca-comm/.../message_handler.go:79-113` e `inapp_notification_handler.go:40-51`; `toca-financial/internal/repositories/charge_postgres.go:632-649`

```go
tenantID := c.Query("tenant_id")   // escolhido pelo chamador
```
Pior caso: `GET /api/v1/financial/internal/deals/:id/charges` filtra por contrato/deal e pela parte informada, **sem predicado de tenant**. `GET /comm/internal/channels?participant=` também não filtra tenant (`postgres_repos.go:329-335`). `POST /notifications/send` é um primitivo de envio de e-mail/SMS arbitrário **alcançável pelo gateway** (`comm.go:19-20`).

**Impacto:** com a chave interna (uma só para toda a plataforma), leitura/criação cross-tenant e envio arbitrário de mensagens.

**Correção:** vincular o tenant à credencial de serviço (chave por serviço + allowlist de tenant) ou carregá-lo em token de serviço assinado.

### A4. Trilha de auditoria cross-tenant por omissão de parâmetro
**Onde:** `toca-auth/.../audit_handler.go:71-73`; `pkg/audit/audit.go:306-308`

```go
// comentário do próprio autor:
// ... mas se mandar tenant_id vazio, devolve cross-tenant mesmo.
// Confiamos no permission gate, não no campo manualmente.
f := audit.ListFilters{ TenantID: strings.TrimSpace(c.Query("tenant_id")), ... }
```
O gate é `system:view_audit_trail`, cujos defaults incluem `auditor` e `operacoes` — papéis **de tenant**. Um `auditor` lê eventos de **todos** os tenants (incluindo `auth.banking_updated`, `lgpd.*`).

**Correção:** forçar `TenantID` do contexto; cross-tenant apenas para papel de plataforma ou via chave interna.

### A5. Matriz de permissões: chaves de papel não validadas, IDs descartados em silêncio, cache de 30 s sem invalidação
**Onde:** `toca-core/internal/services/settings_service.go:177-250`; `pkg/clients/core_client.go:48-100`

- `DefaultRole` é validado; **IDs desconhecidos são descartados em silêncio** (`:186-200`) — o operador acredita ter salvo; **nomes de papel dentro de `Permission.Roles` não são validados** (chaves arbitrárias viram concessões vivas).
- `GetEffectivePermissions` curto-circuita `functional_role == "admin"` para o catálogo inteiro, divergindo do caminho do middleware (que consulta a matriz) — **duas fontes de verdade**.
- O resultado de `/me/permissions` é cacheado por `(tenant, account)` com TTL de 30 s **sem invalidação** ao salvar a matriz → revogações levam até 30 s.

### A6. Drift de catálogo FE↔BE: salvar a tela de Permissões **escala privilégios**
**Onde:** `pkg/auth/permission_catalog.go` × `toka/src/shared/permissions/catalog.ts`; `toka/src/shared/pages/Settings/PermissionsTab.tsx:24,34-55,61-66`

A tela envia **toda** a matriz (67 linhas do FE). Dois caminhos levam ao dano:

1. **Caminho de sucesso:** o merge do servidor é correto, mas o `PUT` grava os defaults do FE nas 46 permissões divergentes — **todas na direção FE mais permissivo**, por exemplo:

| Permissão | Papel(éis) | FE | BE |
|---|---|---|---|
| `settings:manage_general` | gestor, operacoes | ✔ | ✘ |
| `settings:manage_integrations` | operacoes, marketing | ✔ | ✘ |
| `system:view_audit_trail` | gestor, financeiro | ✔ | ✘ |
| `company:manage_members` | gestor, operacoes | ✔ | ✘ |
| `documents:write` | **cliente** | ✔ | ✘ |
| `contracts:read` / `contracts:sign` | **cliente**, parceiro | ✔ | ✘ |
| `properties:read` / `properties:publish` / `properties:write` | cliente, parceiro, corretor | ✔ | ✘ |
| `leads:read` / `leads:write` / `leads:delete` | operacoes, marketing | ✔ | ✘ |

2. **Caminho de falha (pior):** o estado inicia em `DEFAULT_MATRIX` (`:24`), a carga é `.catch(console.error)` (`:54`) e o save serializa tudo (`:61-66`). **Uma falha transitória no `GET` + "Salvar" persiste os 46 grants do FE** — incluindo `cliente` com `documents:write`/`contracts:read` e `parceiro` com `properties:write/publish` — com toast de sucesso.

Quatro permissões do FE são descartadas pelo backend (toggles inertes): `leads:receive_roulette`, `settings:manage_commission`, `company:manage_groups`, `company:manage_group_members`.

**Correção:** fonte única de catálogo (gerar o TS a partir do Go ou servir `GET /permissions/catalog`); `PUT` **rejeitando** IDs desconhecidos; desabilitar o save se a carga falhou e enviar somente os IDs devolvidos pelo servidor.

### A7. 19 permissões do catálogo não têm nenhum ponto de enforcement
`module:crm`, `module:portfolio`, `module:rentals`, `module:finance`, `module:intelligence`, `module:admin`, `leads:delete`, `leads:reassign`, `leads:import_export`, `properties:publish`, `contracts:sign`, `documents:validate`, `finance:export`, `rentals:write`, `rentals:inspect`, `reports:read`, `reports:export`, `company:read_members`, `company:manage_members`.

Consequências concretas:
- **`company:manage_members`/`company:read_members`**: toda a gestão de equipe é decidida por `Profile == "admin"` literal — a matriz não delega nem revoga (um `gestor` com a permissão recebe `400 unauthorized`).
- **`rentals:inspect`/`rentals:write`**: vistorias e manutenção sem guarda alguma.
- **`reports:read`/`reports:export`**: relatórios usam `finance:read` — conceder `reports:read` não faz nada e revogar `finance:read` bloqueia relatórios.
- **`contracts:sign`**: existe nos dois catálogos; a assinatura usa `contracts:write` em tudo (`toca-signature/routes.go:109-122`; `toca-deal/routes.go:284`). Não há como separar "editar" de "assinar".
- **`leads:import_export`**: o FE esconde o botão com base nela, mas `POST /leads/export` exige `leads:read` (`toca-crm/routes.go:200`).
- **`leads:delete`/`leads:reassign`/`properties:publish`**: exibidas ao administrador sem endpoint correspondente.
- **`module:*`**: só governam navegação no cliente; nenhum efeito no servidor.

### A8. Serviços sem verificação de permissão (enforcement efetivo ≈ 0)

| Serviço | Rotas | Com `RequirePermission` | Acessível a qualquer autenticado não-`cliente` |
|---|---|---|---|
| `toca-calendar` | 11 | **0** | criar/ler/editar/excluir **qualquer** compromisso |
| `toca-comm` | 40 | **0** | canais, mensagens (editar/excluir as de terceiros), participantes, templates; **sem `RejectFunctionalRole`** — `cliente` também entra |
| `toca-portal` | 14 | **0** | CRUD de integrações (com C4), stats e leads do portal |
| `toca-ai` | 10 | **0** | `/ai/chat`, `/ai/tools` — execução de tools do agente |
| `toca-auth` | 57 | **3** | toda a gestão de empresas/membros/convites/grupos (C1-C3) |
| `toca-ops` | 41 | **6** (só `tickets`) | manutenção (6), chaves (6), fornecedores (6), **vistorias (9)** |
| `toca-mcp` | 4 (+56 tools) | 0 (sem auth) | tudo (C7) |

### A9. Comissão de chat: membership auto-serviço e histórico cross-tenant
**Onde:** `toca-comm/internal/services/message_service_participant.go:12-124`; `repositories/postgres_repos.go:423-430`; `services/message_service.go:256-259, 460-482`; `repositories/postgres_repos.go:237-254`

`AddParticipant`/`RemoveParticipant`/`UpdateStatus` exigem apenas que o chamador **seja membro** do canal. Qualquer membro adiciona **qualquer `account_id`** (sem validação de tenant, pois o INSERT/UPDATE é tenant-less) e remove qualquer um. Leituras de não-membros caem em `GetChannelByID` **sem tenant** (`:460-482`), com a participação como único controle. Além disso, `checkParticipant` retorna `nil` para account id vazio (`:256-259`) e `resolveChannel` faz fallback tenant-less em **qualquer** erro (inclui falha de banco).

**Impacto:** o atacante adiciona um cúmplice (conta de outro tenant) ao canal e esse cúmplice lê o histórico completo — leitura cross-tenant de conversas.

### A10. `leads:read` contornado; escopo de visibilidade **declarado pelo cliente**
**Onde:** `toca-crm/internal/api/v1/routes/routes.go:176-183, 250-253`; `handlers/lead_handler.go:515, 570-578, 802`; `repositories/lead_postgres.go:528-544`

```go
// routes.go:176 — "Everyone who is logged in should be able to read leads"
leadsProtected.GET("", auth.RequirePermission(permissionProvider, ""), leadHandler.List)
leadsProtected.GET("/:id", auth.RequirePermission(permissionProvider, ""), leadHandler.GetByID)
```
```go
// lead_handler.go:515 — o CLIENTE escolhe o escopo
scope := c.DefaultQuery("scope", "broker")
// :576 — só quem não é "elevated" é restringido, e apenas se não pedir tenant
if !isElevated { if scope != "tenant" { brokerID = accountID } }
// :802 — o filtro de corretor também vem da query
AssignedBrokerID: c.Query("assigned_broker_id"),
```

`requiredPermission == ""` só exige autenticação + papel. O repositório **suporta** o escopo por corretor (`BrokerScopeID`, `lead_postgres.go:540-544`), mas o escopo é escolhido pela query string: `GET /leads?scope=tenant&search=ab` devolve a base do tenant (limite 10, busca ≥ 2 caracteres), e `GET /leads/:id` **não tem escopo algum**.

**Impacto:** qualquer papel (inclusive `financeiro`, que não tem `leads:read` em catálogo algum) lista e lê **todos** os leads do tenant com PII; o "corretor só vê os próprios leads" existe **apenas no frontend** (`Leads.tsx:98-99,791-793`). Os mesmos `""` aparecem em `GET /brokers`, `/brokers/:id` e `/brokers/me/qualification` (9 ocorrências no total, 1 legítima em `/me/permissions`).

**Correção:** permissão explícita nas 8 rotas; derivar o escopo do papel/identidade no servidor, nunca da query.

### A11. Isolamento de portal incompleto: `cliente` não é rejeitado em 4 serviços
Presentes: `toca-core/router.go:57`, `toca-crm/routes.go:158`, `toca-financial/router.go:345`, `toca-ops/router.go:57`, `toca-calendar/router.go:48`, `toca-ai/router.go:119`, `toca-portal/router.go:60`.
**Ausentes:** `toca-deal/routes.go:155`, `toca-signature/routes.go:87`, `toca-comm/routes.go:59-113`, `toca-auth/routes.go:193-252`.

Um token de `cliente` (OTP força `functional_role="cliente"`, `permission=""`) alcança `POST /documents` (`documents:write`), `GET /contracts`, os endpoints de assinatura, `/api/v1/channels*` e toda a superfície de empresas/configurações do toca-auth, ficando sujeito **apenas** à matriz armazenada — e, por **A6**, `cliente` tem `documents:write`/`contracts:read` nos defaults do FE.

### A12. Manutenção move dinheiro sem permissão financeira
**Onde:** `toca-ops/internal/handlers/maintenance_handler.go:49-88, 109-120, 222-242` → `toca-financial/internal/services/maintenance_billing.go:22-40`

`CreateMaintenanceRequest`/`Update` aceitam `estimated/actual cost`, `payer_role` e `billing_target` (`next_charge` | `next_transfer` | `standalone`), que o toca-financial converte em cobranças e deduções de repasse. As rotas não exigem `finance:*`/`charges:*`.

### A13. Segregação de funções existe só no fluxo de managed bills
Garantida em `managed_bill_service.go:260, 434` (pagador ≠ aprovador; estornador ≠ pagador) e testada (`separation_of_duties_test.go:48-112`). **Ausente** em `TransferService.Approve` (`transfer_service.go:1092-1111`), `PayoutOrderService.Approve` (`payout_order_service.go:157-176`), `Withdrawal.Approve` (`domain/withdrawal.go:112-122`) e comissões (`commission_handler.go:340-405`). Como `financeiro` detém `finance:write` **e** `finance:approve_transfer`, um único ator cria, aprova e paga. A premissa documentada em `finance_authority.go:14-17` é factualmente incorreta: o catálogo **não** dá `finance:write`/`finance:approve_transfer` ao `gestor`.

### A14. Recuperação/alteração de senha inoperante e revogação de sessão inexistente
**Onde:** `toca-auth/internal/service/password_service.go:99-142, 163-192`; `repository/password_reset_postgres.go`; `infrastructure/session/{store,blacklist}.go`

- `passwordResetRepo.Create` **nunca é chamado** → `/auth/reset-password` e `/verify` não têm como funcionar.
- `UpdatePassword` grava em `toca_auth.credentials`, que **nenhum caminho de login lê** → trocar a senha não troca a senha.
- `LogoutAll(ctx, cred.AccountID)` passa um **account id** onde o Supabase espera access token, e o erro é descartado (`_ =`) → **nenhuma sessão é invalidada** após reset/troca.
- `session.Store`/`Blacklist` (Redis) está morto; o middleware nunca revalida sessão, vínculo ou estado da conta.

**Impacto:** credencial comprometida **não pode ser revogada** pelo usuário; o controle "sessões invalidadas" não existe.

### A15. Revogação de acesso: remover membro não invalida o token
`DELETE /companies/:id/members/:member_id` remove o registro, mas o JWT vigente mantém `tenant_id` e passa em todas as verificações por até 1 h (`jwt_expiry = 3600`). Não há `membership_version`/`authz_version` nem blacklist. Também não há fluxo de **desativar** usuário: `Individual.IsActive` é escrito `true` e **nunca lido**.

### A16. Rate limit e identidade de borda controlados pelo cliente
`gateway/internal/middleware/rate_limit.go:66-106`; `cmd/gateway/main.go:34` (sem `SetTrustedProxies`); `pkg/auth/middleware.go:408`.

`c.ClientIP()` honra `X-Forwarded-For` do cliente (só o toca-signature configura proxies confiáveis) e o bucket é `ip + "|" + X-Tenant-Id` — **dois headers controláveis** geram buckets infinitos. O `authRateLimit = 20/min` de `/auth/login|register|forgot-password` e o limiter de 60/min do `RequireInternalKey` caem. O mesmo arquivo zera o header para `/api/v1/client-errors` ("untrusted headers cannot rotate diagnostic buckets", `:94`) — a correção consciente foi aplicada só ao diagnóstico.

### A17. A guarda de rota no cliente é a única guarda em várias superfícies administrativas
`toka/src/shared/components/RequirePermission.tsx:15-25`; `adminRouteRegistry.tsx:72-74,143`

`RequirePermission` é um componente comum lendo estado de contexto e é importado por **um único arquivo** — é toda a camada de proteção de rota do cliente. Não há asserção assinada nem RBAC na borda. A proteção real depende de cada rota de backend estar guardada — o que, como este relatório mostra, não é verdade em ~60 rotas. Adicionar ao CI um teste que exija guarda de servidor para cada rota guardada no cliente.

### A18. Autoaprovação de checklist: `documents:validate` nunca é aplicada e o gate de conformidade é contornável
**Onde:** `toca-deal/routes.go:258`; `handlers/deal_handler_checklist.go:30-33, 156-186`; `internal/domain/deal/deal.go:1056-1075`; `internal/services/checklist_gate.go`

`UpdateChecklistItemStatusRequest.Status` é apenas `binding:"required"` (sem `oneof`) e `Deal.UpdateChecklistItemStatus` atribui o status **literalmente**, marcando `ReviewedAt` quando `APPROVED`. A rota exige `deals:write`, que o `corretor` tem por default; `documents:validate` (matriz: admin/gestor/operacoes) **não é checada em lugar algum**.

**Impacto:** um corretor marca todos os documentos obrigatórios como `APPROVED` e destrava as transições `ANALYSIS`/`CONTRACT` mesmo com `TOCA_REQUIRE_CHECKLIST_GATE_*` habilitado — a separação de conformidade é inaplicável.

**Correção:** `oneof` no DTO e exigir `documents:validate` nas transições `APPROVED`/`REJECTED` (checagem in-handler com `auth.HasPermission`, que falha fechado).

### A19. Leituras cross-tenant sem catálogo: `GET /brokers/:id` e toda a família `/customers/:id*`
**Onde:** `toca-crm/internal/repository/broker_postgres.go:37` (`WHERE id = $1`); `handlers/broker_handler.go:213-221`; `handlers/customer_handler.go:71-95` (+ `:97, 119, 173`)

`BrokerHandler.GetByID` passa só o id do path a uma query sem `tenant_id`, com guarda `RP("")`. `CustomerHandler.resolveCustomer` chama primeiro `leadRepo.GetByID(ctx, id)` (**sem filtro**); se a linha existir em **qualquer** tenant, ela é devolvida como `primary_lead` — só a chamada secundária (`ListByAccountID`) é tenant-scoped.

**Impacto:** PII completa de corretores (nome, e-mail, telefone, papel, pesos de capacidade) e de leads de outros tenants, acessível ao papel não-portal de menor privilégio — o oposto da matriz (`Corretores` R, `Leads` R/W com escopo).

### A20. Token do portal é `base64(tenantID:dealID)` sem assinatura
**Onde:** `toca-deal/internal/api/v1/handlers/deal_handler_portal_public.go:18-32, 138-148`; rotas `:164-166`

`decodePortalToken` = `base64` + split em `:` — sem HMAC, sem expiração; o **tenant vem do token**, não do JWT; `GetByID(tenantID, dealID, "")` desliga o escopo de corretor. A única barreira é o claim `email` do JWT coincidir com um `deal.Signers[].Email`.

**Impacto:** o token é um identificador, não um segredo — quem conhece o par `(tenant, deal)` o forja. Uma caixa postal compartilhada ou um claim de e-mail comprometido expõe o deal, o checklist e a **mutação de upload** do checklist; a existência do deal é confirmável para UUIDs arbitrários.

**Correção:** token com HMAC/JWT vinculando tenant e TTL curto, mantendo a checagem de e-mail como defesa em profundidade.

### A21. `/exports/*`: sem permissão, sem dono e alcançável por chave interna
**Onde:** `toca-crm/routes.go:273-277`; `handlers/export_handler.go:98-114`; `pkg/exports/job.go:88-108`

O grupo não tem `RequirePermission` **nem `RejectFunctionalRole("service")`**; `GetExport` escopa só por tenant e a resposta inclui `ResultURL` (CSV completo de leads, URL pré-assinada de 7 dias), `Filters` e `RequestedBy`.

**Impacto:** qualquer autenticado não-`cliente` (incluindo `auditor`/`marketing`) — ou um chamador com a chave interna e `X-Tenant-Id` arbitrário — obtém o export de outro usuário, contornando a visibilidade por papel dos leads.

### A22. Export em massa de leads PII gated por `leads:read`
**Onde:** `toca-crm/routes.go:200`; `handlers/export_handler.go:48-87`

`POST /leads/export` exige `leads:read` (o comentário admite "quem pode listar pode exportar"); `leads:import_export` existe no catálogo e **não é aplicada em lugar algum**.

**Impacto:** extração em massa de PII disponível a `marketing` e `corretor`, que a matriz não lista para import/export, e negada a `operacoes`, que a matriz lista.

### A23. Gate de aprovação de deals **falha aberto** quando o provider é nil
**Onde:** `toca-deal/handlers/deal_handler.go:594-607`; `internal/services/deal_lifecycle.go:66-68`

`HasPermission` em si falha fechado (tenant do contexto, `false` para provider nil/erro), mas o **call site** defaulta permissivo: `actorCanApprove := true; if h.permissionProvider != nil { ... }`, e `UpdateStatus` **hardcoda `true`** para chamadores não-HTTP.

**Impacto:** qualquer regressão de wiring (provider nil — explicitamente previsto no comentário) desliga silenciosamente a exigência de aprovação por valor nas transições `ANALYSIS`/`CONTRACT`, permitindo que um corretor empurre negócios altos.

**Correção:** default `false` e uma variante explícita "internal/trusted" em vez do default permissivo.

### A24. `POST /deals` aceita `broker_id`/`owner_id` arbitrários (primitivo de fraude de comissionamento)
**Onde:** `toca-deal/routes.go:212`; `handlers/deal_handler.go:186, 203`; `internal/services/deal_service.go:362-430`

`CreateDealRequest.BrokerID` é usado literalmente; a única validação é de **tenant** de imóvel/lead; não há checagem de que `broker_id == chamador` (o chamador nem precisa ser corretor).

**Impacto:** qualquer usuário com `deals:write` cria negócios atribuídos a terceiros, que passam a dirigir a distribuição de comissões (`broker_participations`) e o próprio escopo de propriedade aplicado nas outras rotas.

### A25. Papel/escopo ausente em sub-recursos do deal
**Onde:** `deal_handler_portal_operations.go:422-443` (`POST /deals/:id/appointments`), `deal_handler.go:647-663` (`/reconcile-signers`), `deal_handler_proposals.go:143-175` (`/accept-counter-offer`), `contract_handler.go:150-171` e `:94-127` (`GET /deals/:id/contracts`, `GET /contracts/:id`), `document_handler.go:802-823` (`GET /contracts/:id/documents`)

Esses handlers não chamam `scopedBrokerID` (usado por 30+ endpoints vizinhos) nem `canAccessDeal`; as consultas são apenas tenant-scoped.

**Impacto:** dentro do tenant, um `corretor` cria compromissos em e de outro corretor, força ressincronização de signatários, e com `contracts:read` lê contratos de clientes de outros corretores — o escopo por corretor que a matriz promete não se sustenta nesses caminhos.

### A26. Reatribuição de lead pelo PATCH genérico (`leads:reassign` morta)
**Onde:** `toca-crm/handlers/lead_handler.go:423-425`; `repository/lead_postgres.go:528-542`; catálogo `:21`

`assigned_broker_id` é aceito do corpo e aplicado sem comparar o chamador com o dono atual; `leads:reassign` (matriz: admin/gestor/operacoes) **não tem call site**.

**Impacto:** um `corretor` toma qualquer lead do tenant para si — a única checagem real de posse está em accept/reject-assignment.

---

## 6. Achados — Médios e Baixos

| ID | Achado | Evidência | Impacto | Correção |
|---|---|---|---|---|
| M1 | **RLS não protege os serviços** (role `BYPASSRLS`); 8 tabelas sem RLS (`toca_auth.accounts`, `credentials`, `invitations`, `password_resets`, `groups`, `user_preferences`, `core.partnerships`, `events.processed_events`) | `pkg/database/postgres.go:171-198`; runtime | Sem backstop: todo `WHERE` sem tenant é explorável | Documentar isolamento app-side; role de aplicação sem `BYPASSRLS` nos caminhos tenant-scoped |
| M2 | `RejectFunctionalRole` **libera** quando `functional_role` está vazio | `pkg/auth/middleware.go:528-537` | Token sem papel passa por grupos "protegidos" | Fail-closed |
| M3 | `finance:delete` **não existe** no catálogo (só em `router.go:441`) | catálogo L61-64 | `DELETE /transactions/:id` inalcançável para todo papel funcional (só root) | Criar a permissão ou usar `finance:write` |
| M4 | Falhas de autorização devolvidas como **HTTP 500 / 400** | `group_handler.go:38,57`; `auth_handler.go:788-795` | Sem 403, sem métrica, sem trilha de negação | Mapear para 403 + `audit.Record` |
| M5 | **Sem auditoria** de eventos de controle de acesso (membro, papel/perfil, convite, grupo, segredo, matriz) | ausência de `audit.Record` nesses serviços | Não há como reconstituir quem elevou quem | Auditar toda mutação de vínculo/segredo/configuração |
| M6 | **Sem endpoint** para alterar papel/perfil de membro existente; papéis mudam por `AddUserToCompany.Role` (não validado), papel do convite ou efeito colateral de grupo; grupos gravam `RoleID` `"custom_"+uuid` que nunca casa com papel do catálogo | `routes.go:225-252`; `group_service.go:77-97,161,379-411` | Lacuna funcional vs. "Empresa & Equipe — gerenciar" | `PATCH /companies/:id/members/:member_id` com validação + auditoria |
| M7 | Sem desativação/suspensão de usuário | `IsActive` nunca lido | Não há como bloquear sem remover | Checar `IsActive` no middleware/login |
| M8 | Duas rotas internas com comparação **não constante** de `X-Internal-Key`, sem rate limit/auditoria | `toca-auth/routes.go:170-186` vs `:168` | Inconsistente com a política do próprio repo | Usar `RequireInternalKey()` |
| M9 | Conflação `user_id` × `tenant_id` para `cliente` | `pkg/auth/middleware.go:222-224`; `invitation_service.go:439`; `company_service.go:196-197` | `cliente` convidado passa a ter como identidade o **id da empresa**; `/lgpd/me/account` e `/members` operam sobre a empresa | Claim dedicada; remover o atalho `tenantID == companyID` |
| M10 | Webhooks de comm **falham aberto** quando o segredo não está configurado | `whatsapp_webhook_handler.go:84-90`; `sms_webhook_handler.go:65-70` | Injeção de mensagens | Fail-closed |
| M11 | Waive/adjust de valores sem limiar nem aprovador (cobranças e deduções de comissão) | `charge_handler.go:382-493`; `router.go:371-372` | Um ator altera valores sem segunda assinatura (o padrão existe em `deal_handler.go:604` com `deals:approve`) | Limiar + `HasPermission` dedicada |
| M12 | Sem MFA/step-up; `two_factor_enabled` é só preferência | `preferences_service.go:83-97` | Usuário declara 2FA sem que exista | Remover a flag ou implementar |
| M13 | Exclusão LGPD é no-op silencioso com resposta de sucesso | `user_anonymizer.go:58-68` (schema `auth.accounts` inexistente; erro engolido) | Atestação falsa de conformidade | Corrigir schema e falhar alto |
| M14 | Enumeração de contas e OTP sem limite por contato | `GET /auth/check-email|check-phone`; `/auth/otp/request` (ramo WhatsApp com `create_user=true`) | Enumerar usuários; custo de envio; criação de usuários para números arbitrários | Limitar por contato; resposta genérica; gate de existência |
| M15 | Divergências de item: `settings:manage_commission` (aba "Comissões") **não existe no BE** → aba invisível a não-root, embora a API use `finance:write`; `properties:capture` só no BE → **não configurável** pelo tenant; `properties:create` **não existe em catálogo algum** mas é usado em `Properties.tsx:71,199` e `PropertyDetails.tsx:197` | catálogos; `Settings/_constants.ts:45` | Aba inalcançável; capacidade ingovernável; botão que gera 403 | Unificar catálogos; alinhar a aba a `finance:write`; remover `properties:create` |
| M16 | Swagger público em auth, crm, comm, portal, signature, core | `toca-signature/routes.go:86` (antes do `v1.Use`); `toca-portal/router.go:56` | Mapa da API exposto; em alguns casos a auth só é exigida por acaso da ordem de registro | Desabilitar em release |
| M17 | Erros internos (SQL) devolvidos ao cliente | runtime em C5; `settings_handler.go` | Vazamento de detalhe | Normalizar mensagens |
| M18 | Token de portal em `localStorage` (`portal_access_token`) | `apps/portal/services/portal-api.ts:18,22-38` | XSS/extensão/dispositivo compartilhado colhem um bearer de `cliente` | Token em memória + refresh em cookie HttpOnly |
| M19 | Rotas sem `permissions` no cliente, inclusive catch-all dentro do `Layout` e `/inteligencia` | `adminRouteRegistry.tsx:77,119-121,154`; `app/routes.tsx:49` | `/configuracoes` para todos; página de IA abre sem `module:intelligence` | Declarar permissões; mover o catch-all para fora do `Layout` |
| M20 | `/parceiros` declara só `module:intelligence` (subdeclarado vs `partnerships:read/write`) | `adminRouteRegistry.tsx:109` | Consistência da matriz | Alinhar |
| B1 | `/metrics` anônimo no gateway (verificado `200`), toca-auth, etc.; `/health` público | `gateway/internal/handlers/infra.go:11-17`; `docker-compose.beta.yml:20-21` | Exposição de métricas | Restringir na borda |
| B2 | Asserções de tipo não verificadas em `RequirePermission`/`RequireAnyPermission` | `middleware.go:663,671,742,750` | 500 em vez de 403 se a chave virar não-string (latente) | Asserção segura |
| B3 | `HasPermission` retorna `true` para permissão vazia e `false` sem tenant | `middleware.go:613-623` | Armadilha latente se adotado em novas rotas | Endurecer contrato |
| B4 | Preferências de segurança controladas pelo cliente (`two_factor_enabled`, `last_company_id` sem validação de vínculo); `avatar_url` aceito do corpo | `preferences_service.go:83-97`; `auth_service.go:499-501` | Estado de segurança falsificável | Validar/remover |
| B5 | Guarda de CORS do toca-ai é desligável por header | `toca-ai/router.go:102-108` (`if X-Forwarded-Host != "" → c.Next()`) | Interruptor não autenticado de middleware | Remover o atalho |
| B6 | Fallbacks de tenant em corpo/query em ops/calendar/comm | `maintenance_handler.go:100-103`…; `appointment_handler.go:84-87`… | Mortos nas rotas JWT de hoje; **vivos** nas internas (A3) | Remover |
| B7 | Escopo de leads e `isAdmin=role.includes(...)` só no cliente | `Leads.tsx:98-99`; `LeadsContext.tsx:142` | Falsa sensação de autorização | Ver A26 |
| B8 | `r.Static("/uploads", "./uploads")` sem autenticação no toca-deal | `toca-deal/routes.go:64` | Se o storage local gravar documentos aí, leitura sem credencial (não verificado se é o mesmo diretório de `STORAGE_DIR`) | Remover o mount ou servir apenas por URL assinada |
| B9 | Chave de contexto errada no download do portal: lê `c.GetString("account_id")`, mas o middleware grava `user_id` | `deal_handler_portal_checklist.go:100-101` vs `pkg/auth/middleware.go:256` | Degrada silenciosamente para checagem só por e-mail (não explorável hoje) | Ler `user_id` ou publicar `account_id` |
| B10 | Fallback de `tenant_id` para `accountID` em handlers do crm | `lead_handler.go:122-130, 385-393, 554-563…`; `broker_handler.go:355-364` | Em token pessoal (`type=individual`) transforma "sem tenant" em "meu próprio id como tenant" | Remover o fallback |
| B11 | Endpoints de reparo operacional gated por permissão de conteúdo | `toca-deal/routes.go:352` (`documents:write` para `backfill-signed`), `:244` (`deals:write` para `reconcile-signers`) | Um corretor dispara reprocessamento em massa e reescreve projeções de signatários | Permissão administrativa dedicada |
| B12 | `UPDATE`/`DELETE` de agregados sem predicado de tenant (latentes) | `deal_postgres.go:68,82`; `contract_postgres.go:77,132`; `document_postgres.go:47`; `lead_postgres.go:445` | Seguros só enquanto todo chamador fizer `GetByID` com tenant antes — exatamente o modo de falha de C9 | `AND tenant_id = $n` em todos + teste/lint |

---

## 7. Fluxos não cobertos (mapa)

**7.1 Gestão de usuários, equipe e convites (`toca-auth`)**
1. Ler dados cadastrais completos de qualquer empresa por id — **C1**
2. Alterar dados cadastrais de qualquer empresa por id — **C1**
3. Adicionar usuário com `profile`/`role` arbitrários — **C3**
4. Listar convites (e tokens) para qualquer membro — **C2**
5. Cancelar convite — qualquer membro (`invitation_service.go:305-314`)
6. Listar membros e e-mails — qualquer membro (matriz diz admin/gestor/operacoes)
7. Grupos (criar/editar/excluir/membros/mover) — sem permissão; só `Profile == "admin"`
8. Remover membro — sem permissão; sem auditoria; sem invalidação de token (**A15**)
9. Alterar papel/perfil de membro — **não existe** (**M6**)
10. Desativar/suspender usuário — **não existe** (**M7**)
11. Ler a matriz de permissões do tenant — sem guarda (**A1**)
12. Ler segredos de webhook / metadados de API key — sem guarda (**A1**)
13. Trilha de auditoria de outros tenants — **A4**

**7.2 CRM/esteira: isolamento e integridade**
14. Lead: leitura **e escrita** cross-tenant em toda a superfície de mutação — **C9**
15. `GET /brokers/:id` e `/customers/:id*` sem catálogo e cross-tenant — **A19**
16. Reatribuição de lead pelo PATCH genérico; `leads:reassign` morta — **A26**
17. Export em massa de PII por `leads:read`; `/exports/*` sem permissão, sem dono e alcançável por chave interna — **A21/A22**
18. Escopo por corretor declarado pelo cliente (`?scope=tenant`) — **A10**
19. `POST /deals` com `broker_id`/`owner_id` arbitrários — **A24**
20. Gate de aprovação por valor falha aberto sem provider — **A23**
21. Escopo de corretor/parte ausente em appointments, reconcile-signers, accept-counter-offer, contratos e documentos do contrato — **A25**

**7.3 Integridade documental e contratual**
22. Assinatura forjável: `contracts:sign` morta + identidade do signatário não verificada — **C12**
23. Autoaprovação de checklist; `documents:validate` morta; gate de conformidade contornável — **A18**
24. `GET /documents/:id` cross-tenant (metadados e signatários) — **C11**
25. Internas de assinatura com tenant por query e expostas na borda — **A2/A3**
26. Identidade de assinatura fraca: método padrão é token por e-mail; nada exige `selfie`/`icp_brasil`; um operador com `contracts:write` pode reapontar o e-mail de um signatário pendente (`envelope_service.go:1164,729`) — sem trilha da troca
27. Grupo legado `/api/v1/portal/:token` (toca-deal) é **token sem assinatura** com tenant vindo do token — **A20**

**7.4 Perfil/portal (`cliente`/`parceiro`)**
28. `cliente` não é rejeitado em `toca-deal`, `toca-signature`, `toca-comm`, `toca-auth` — **A11**
29. Conflação identidade/tenant para `cliente` — **M9**
30. `parceiro` **não é roteado** para `/portal/*` (é um papel de shell admin); nada no código o distingue de um usuário admin — a matriz promete acesso ao Portal
31. Posse de recursos em `/client-portal/*`: **verificada corretamente em amostra relevante** de `toca-deal` (ex.: `GetMyDeal`, `deal_handler_portal.go:232-266`, resolve a coleção por `ListBySignerIdentity(accountID, email)` e testa o id contra ela); demais handlers seguem o mesmo padrão — revisão linha a linha das 35 rotas permanece recomendada
32. Fallback de busca global de e-mail no overview do portal devolve lead de outro tenant — **A19** (mesma raiz: `FindByEmailGlobal` sem tenant)

**7.5 Operação (vistorias, manutenção, chaves, fornecedores, agenda)**
33. `toca-calendar`: todas as 11 rotas — **A8**
34. `toca-ops`: manutenção, chaves, fornecedores e vistorias — **A8**
35. Vistoria: leitura **e escrita** cross-tenant — **C8**; manutenção/chaves: leitura cross-tenant por id (`maintenance_service.go:49-63`, `key_service.go:29-31`, repos `WHERE id=$1`)
36. Manutenção → cobrança/dedução sem permissão financeira — **A12**
37. `rentals:write`/`rentals:inspect` sem enforcement — **A7**

**7.6 Comunicação e IA**
38. `toca-comm`: 40 rotas sem permissão e sem rejeição de `cliente` — **A8/A11**
39. Membership de canal auto-serviço → histórico cross-tenant — **A9**
40. `toca-ai`: `/ai/chat` e `/ai/tools` sem permissão por tool — **A8**; autorização repousa em (a) rank forjável no MCP e (b) guardas dos destinos
41. `/inteligencia` sem permissão no cliente — **M19**

**7.7 Integrações e webhooks**
42. CRUD/sync de integrações do portal com IDOR — **C4**
43. Webhook de entrada de leads sem HMAC obrigatório — **C5**
44. Superfície interna do `toca-deal` na borda com tenant por query — **C10**
45. Webhooks de comm falham aberto sem segredo — **M10**

**7.8 Configurações**
46. Chaves de papel arbitrárias na matriz; IDs desconhecidos descartados em silêncio — **A5**
47. Cache de permissões de 30 s sem invalidação ao salvar — **A5**
48. Salvar permissões grava defaults do FE (46 grants) e, em falha de carga, grava sempre — **A6**
49. Aba "Comissões" governada por permissão inexistente; `properties:capture` não configurável; `properties:create` fantasma — **M15**
50. Auto-lockout real para detentor não-admin de `settings:manage_permissions`; "revogação" pelo admin é inócua — **A6/§3.3**

**7.9 Plataforma/borda**
51. Gateway não autentica, não autoriza e não sanitiza headers — **A2/A16**
52. `toca-mcp` sem autenticação — **C7**
53. `/metrics` anônimo (verificado) e Swagger público em 6 serviços — **B1/M16**
54. Sem rate limit interno em portal/signature/ai/mcp — **A16**
55. Segregação de funções ausente em repasses, payouts, saques e comissões — **A13**
56. Sem superfície HTTP para journal (create/close/reverse/list) nem para reverter transferência processada (apenas estorno de managed bill e `transactions/:id/reverse`)

---

## 8. Enforcement efetivo por serviço

| Serviço | Rotas | Com `RequirePermission` | Situação |
|---|---|---|---|
| `toca-signature` | 16 | 12 | **Bom** (JWT); internas com chave única e `?tenant_id` |
| `toca-financial` | 141 | 136 | **Bom**; 1 rota com permissão inexistente (**M3**); rota interna sem tenant; SoD parcial (**A13**) |
| `toca-deal` | 115 | 75 | **Parcial**: plano admin guardado (115 rotas verificadas), mas `contracts:sign`/`documents:validate` mortas (C12/A18), `GET /documents/:id` cross-tenant (C11), internas expostas (C10), sem rejeição de `cliente` (A11), escopo de corretor ausente em 5 rotas (A25) |
| `toca-crm` | 51 | 49 | **Parcial**: repositório de leads sem tenant → cross-tenant read/write (**C9**), 8 leituras com `""` (**A10**), `/exports/*` sem guarda (**A21**), `/customers/:id*` e `/brokers/:id` cross-tenant (**A19**) |
| `toca-core` | 42 | 34 | **Parcial**: 6 leituras de configuração/segredos abertas (**A1**) |
| `toca-ops` | 41 | 8 | **Fraco**: 23 de 30 rotas só-autenticação; C8 |
| `toca-auth` | 57 | 10 | **Fraco**: C1-C3; só 3 rotas consultam o catálogo |
| `toca-comm` | 40 | 3 | **Fraco**: sem permissão e sem rejeição de `cliente`; A9 |
| `toca-portal` | 14 | 1 | **Fraco** + IDOR (C4) |
| `toca-calendar` | 11 | 2 | **Fraco**: sem permissão sequer no catálogo |
| `toca-ai` | 10 | 3 | **Fraco**: sem permissão por tool |
| `toca-mcp` | 4 (+56 tools) | 0 | **Crítico**: sem autenticação (C7) |

---

## 9. O que está correto (para não regredir)

- **Isolamento por tenant** consistente em `toca-core` (properties, parcerias, update de webhooks), `toca-financial` (charges, comissões, `tenant_financial_settings`, `tenant_commission_rules`, journal, managed bills) e no `pkg/exports` (com teste dedicado: `exports/service_test.go:238 TestService_GetByID_TenantIsolation`). Nos serviços de CRM/deal, **a maioria** das consultas é tenant-scoped — as exceções são as listadas em C9/C11/A19.
- **Segregação de funções** no fluxo de managed bills, com testes (`separation_of_duties_test.go:48-112` — inclui o caso "corpo não pode conceder waiver").
- **Posse no portal do cliente**: `toca-deal` deriva a coleção da identidade (`ListBySignerIdentity(accountID, email)`) e testa o id contra ela (`deal_handler_portal.go:232-266`) — padrão a generalizar.
- **O mecanismo de permissão em si é correto**: todas as strings usadas nas rotas de crm/deal existem no catálogo; `RequirePermission`/`RequireAnyPermission` falham fechado para tenant/perfil/papel/provider ausentes e para erro de provider; `auth.HasPermission` lê o tenant do contexto e falha fechado; o bypass de root é auditado e **não** é alcançável por token de portal OTP (`permission = ""`).
- **Plano admin do `toca-deal` com permissão em todas as rotas**: verificação exaustiva das 115 rotas — as que não têm guarda inline pertencem ao grupo `internal` (`RequireInternalKey`), ao grupo `client-portal` (`RequireFunctionalRole("cliente")` + consultas derivadas da identidade) ou ao grupo legado `/portal/:token` (que herda o JWT do `v1`). O que falha no deal não é a ausência de guarda, e sim o **mapeamento** (C12/A18), o **isolamento** (C10/C11) e o **escopo** (A25).
- **Portal do crm corretamente isolado**: `clientPortal` é montado no root (não herda `RejectFunctionalRole("cliente")` do `v1`) com `RequireFunctionalRole("cliente")` + checagens de posse nas cinco rotas.
- **Chaves de correção em `RequireInternalKey`**: comparação em tempo constante, rate limit e log com fingerprint (o padrão que as rotas inline do toca-auth devem seguir); falha fechado quando `INTERNAL_API_KEY` está vazia.
- **Middleware rejeita** refresh token como access token, `account_id` vazio e tipo de token inválido.
- **Frontend falha fechado**: erro, lista vazia ou ausência de provedor/empresa → conjunto vazio → "Acesso negado" (`PermissionsContext.tsx:61-95`); guarda de corrida por escopo (`useRequestScopeGuard`); **nenhuma permissão em `localStorage`**.
- **CORS do gateway** com allowlist explícita, sem wildcard em release e origem hostil recusada (verificado).
- **Sem `SECURITY DEFINER`** em nenhuma função SQL → sem escalada por função de banco.
- **Convites** validam papel, expiram em 48 h, são de uso único e conferem e-mail no fluxo autenticado.
- **Nenhum segredo** exposto em `FeedToken`/`WebhookSecret` (`json:"-"`).

---

## 10. Plano de remediação priorizado

### P0 — corrigir antes de qualquer exposição (dias)
1. **C9** `toca-crm`: `tenant_id` em `LeadRepository.GetByID/Update/Delete` + propagação em todos os call sites (maior impacto individual: leitura **e escrita** cross-tenant com um token comum de corretor).
2. **C10** `gateway` + `toca-deal`: parar de rotear `/api/v1/deal/internal/*` na borda e vincular o tenant à credencial de serviço.
3. **C1** `toca-auth`: exigir vínculo/tenant em `GET`/`PUT /companies/:id`.
4. **C2** `toca-auth`: remover `Token` das respostas; restringir listagem a owner/admin; endurecer o aceite público (sem auto-signup; vínculo ao e-mail verificado).
5. **C3** `toca-auth`: validar `Profile`/`Role`; `owner` só pelo proprietário; auditar.
6. **C12** `toca-deal`: exigir `contracts:sign` em `/contracts/:id/sign` e verificar a identidade do chamador contra o signatário-alvo.
7. **C11** `toca-deal`: `tenantID` em `DocumentService.GetByID` + filtro no SQL.
8. **C4/C5** `toca-portal`: tenant sempre do contexto; HMAC obrigatório; rate limit; status ativo; erro genérico.
9. **C6** `toca-core`: `tenant_id` no `WHERE` de `Delete`/`Revoke` (e na interface); `404` em 0 linhas.
10. **C7** `toca-mcp`: validar JWT contra JWKS; tenant do token; rejeitar sem token.
11. **C8** `toca-ops`: tenant no `GetByID` de inspeções + guarda nas rotas de vistoria.
12. **A1** `toca-core`: guarda de permissão nas leituras de configuração/segredos; `Secret` write-only.
13. **A18** `toca-deal`: `oneof` no status do checklist + `documents:validate` para `APPROVED`/`REJECTED`.
14. **A21** `toca-crm`: permissão e checagem de dono em `/exports/*`; `RS` no grupo.
15. **A11/A17**: aplicar `RejectFunctionalRole("cliente")` centralmente (deal, signature, comm, auth) e adicionar ao CI a checagem "rota guardada no cliente ⇒ rota guardada no servidor".

### P1 — fechar a lacuna estrutural (2–3 semanas)
16. **A19**: tenant em `brokerRepo.GetByID`, `FindByEmailGlobal` e no caminho de resolução de `customers`.
17. **A2/A3**: remover `*/internal/*` da borda; credencial por serviço + tenant vinculado (não em query).
18. **A4**: `tenant_id` do contexto na trilha de auditoria.
19. **A8/A9/A12**: aplicar o catálogo onde não existe — `toca-calendar`, `toca-ops` (incl. efeitos financeiros de manutenção), `toca-comm` (permissões de canal + tenant no membership), `toca-portal`, `toca-ai` (permissão por tool), `toca-auth` (`company:read_members`/`company:manage_members`).
20. **A10**: substituir `RequirePermission(provider, "")` por permissão explícita (exceto `/me/permissions`) e derivar o escopo de leads do papel/identidade no servidor.
21. **A26/A24/A25**: `leads:reassign` no PATCH (ou remover o campo do corpo), validar `broker_id`/`owner_id` em `POST /deals` e aplicar `scopedBrokerID`/`canAccessDeal` nas 5 rotas sem escopo.
22. **A23**: `actorCanApprove` default `false` e variante explícita para chamadores internos.
23. **A7/M3/M15**: para cada permissão morta/inexistente, **implementar ou remover** do catálogo (19 + `finance:delete` + `properties:create`).
24. **A6**: fonte única de catálogo; `PUT /permissions` rejeitando IDs desconhecidos; desabilitar o save em falha de carga e enviar somente IDs devolvidos pelo servidor.
25. **A5**: validar chaves de papel; invalidar o cache ao salvar a matriz; uma só fonte de decisão (remover o curto-circuito de `admin` ou alinhá-lo ao middleware).
26. **A13**: estender segregação de funções a repasses, payouts, saques e comissões (criador ≠ aprovador), com testes.
27. **A14/A15**: consertar reset/troca de senha via Supabase, invalidar sessões de fato e definir a janela de revogação (TTL curto ou versão de vínculo/`membership_version`).
28. **A20/B12**: token de portal assinado com TTL; `AND tenant_id` em todos os `UPDATE`/`DELETE` de agregados + teste que exija o predicado.

### P2 — consistência, observabilidade e endurecimento
29. **M4/M5**: 403 + auditoria de negações e de toda mutação de vínculo/segredo/configuração/matriz.
30. **M1**: role de aplicação sem `BYPASSRLS` para caminhos tenant-scoped; RLS nas 6 tabelas de identidade do `toca_auth`.
31. **M6/M7**: `PATCH` de membro (papel/perfil) e desativação de usuário; alinhar grupos ao catálogo.
32. **A16/M8/M16/B1**: trusted proxies, chave de rate limit por identidade, `RequireInternalKey` em todas as internas, Swagger e `/metrics` fora da borda em release; remover `r.Static("/uploads")` (**B8**).
33. **M2/M10/B3**: fail-closed em papel ausente e em segredo de webhook ausente.
34. **M9/M13/B9/B10**: claim dedicada de identidade; corrigir LGPD e falhar alto; corrigir a chave `account_id`×`user_id`; remover o fallback de tenant para `accountID`.
35. **M11/M12/M14/M17/M18/M19/M20**: limiares de aprovação em valores, política de MFA/step-up, limites por contato, normalização de erros, token de portal fora do `localStorage`, permissões declaradas nas rotas do cliente.
36. **Regressão**: para cada P0/P1, um teste que falha antes e passa depois (padrões já existentes em `separation_of_duties_test.go`, `exports/service_test.go`, `deal_handler_portal_appointments_test.go`) — em particular: teste de isolamento por tenant para **cada** operação de lead, documento, vistoria, manutenção, chave e integração; e teste que exija `AND tenant_id` em todo `UPDATE`/`DELETE` de agregado.

---

## 11. Anexos

### A. Evidência de runtime (comandos)
```bash
# rotas internas alcançáveis pela borda (401 do próprio backend)
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/v1/deal/internal/deals/00000000-0000-4000-8000-000000000001
curl -s http://localhost:8080/api/v1/signature/internal/envelopes/by-contract/00000000-0000-4000-8000-000000000001
# → {"success":false,"message":"unauthorized internal access",...}

# webhook do portal sem auth e sem HMAC: processado pelo serviço
curl -s -X POST http://localhost:8080/api/v1/portals/webhook/00000000-0000-4000-8000-000000000009 \
     -H 'Content-Type: application/json' -d '{"name":"probe"}'
# → 500 "integration not found: ... sql: no rows in result set"

# /metrics anônimo no gateway
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/metrics   # → 200

# CORS recusa origem hostil
curl -s -i -X OPTIONS http://localhost:8080/api/v1/companies/abc \
     -H 'Origin: https://evil.example' -H 'Access-Control-Request-Method: PUT' | head -1   # → 403

# role do banco usada pelos serviços
psql -h 127.0.0.1 -p 54322 -U postgres -d postgres \
  -c "select current_user, rolsuper, rolbypassrls from pg_roles where rolname = current_user;"
# → postgres | f | t   (RLS ignorada)
```

### B. Diff de catálogo — 46 permissões (todas `FE=true, BE=false`)
`gestor` (12): `brokers:delete`, `company:manage_members`, `contracts:delete`, `documents:delete`, `finance:export`, `fiscal:read`, `rentals:inspect`, `rentals:write`, `settings:manage_appearance`, `settings:manage_general`, `system:view_audit_trail`, `templates:delete` · `corretor` (6): `brokers:read`, `company:read_members`, `contracts:read`, `documents:write`, `properties:publish`, `rentals:read` · `operacoes` (23): `brokers:delete`, `brokers:write`, `company:manage_members`, `deals:delete`, `deals:write`, `finance:export`, `finance:read`, `fiscal:generate`, `fiscal:read`, `leads:configure_roulette`, `leads:delete`, `leads:import_export`, `leads:read`, `leads:reassign`, `leads:write`, `properties:delete`, `properties:publish`, `reports:export`, `settings:manage_appearance`, `settings:manage_general`, `settings:manage_integrations`, `templates:delete`, `templates:write` · `financeiro` (10): `brokers:read`, `company:read_members`, `contracts:sign`, `deals:approve`, `deals:read`, `documents:validate`, `properties:read`, `rentals:read`, `rentals:write`, `system:view_audit_trail` · `marketing` (7): `brokers:read`, `company:read_members`, `leads:import_export`, `leads:write`, `properties:write`, `reports:export`, `settings:manage_integrations` · `auditor` (10): `brokers:read`, `charges:read`, `company:read_members`, `contracts:read`, `deals:read`, `documents:read`, `leads:read`, `properties:read`, `rentals:read`, `templates:read` · `parceiro` (6): `contracts:sign`, `module:intelligence`, `module:portfolio`, `properties:publish`, `properties:read`, `properties:write` · `cliente` (9): `contracts:read`, `contracts:sign`, `documents:read`, `documents:write`, `module:portfolio`, `module:rentals`, `properties:read`, `rentals:read`, `tickets:read` · `admin`: 0.

Drift adicional **catálogo × `ROLES-MATRIX.md`** (financeiro/locação): `finance:read` sem `operacoes`; `finance:approve_transfer` sem `gestor` (a matriz diz que gestor aprova); `charges:write` sem `operacoes`; `charges:read` sem `auditor`; `fiscal:read` sem `gestor`/`operacoes`; `fiscal:generate` sem `operacoes`; `rentals:read` sem `corretor`/`financeiro`/`auditor`; `rentals:write` sem `gestor`/`financeiro`; `rentals:inspect` sem `gestor`.

### C. Permissões do catálogo sem enforcement
`module:crm`, `module:portfolio`, `module:rentals`, `module:finance`, `module:intelligence`, `module:admin`, `leads:delete`, `leads:reassign`, `leads:import_export`, `properties:publish`, `contracts:sign`, `documents:validate`, `finance:export`, `rentals:write`, `rentals:inspect`, `reports:read`, `reports:export`, `company:read_members`, `company:manage_members`.

### D. Verificação pendente
- Conteúdo da matriz persistida em um tenant real (os dois catálogos podem divergir do banco).
- Revisão linha a linha das 35 rotas de `/client-portal/*` (amostra verificada correta em `toca-deal`).
- Estado de grants/schemas expostos em produção (o isolamento via RLS depende da **ausência** de grants, não de um controle positivo).
- Comportamento do Clicksign quanto a uso único/expiração dos links de assinatura.
- Ingress adicional além do gateway no deploy Hostinger/beta; distribuição/rotação da `INTERNAL_API_KEY`.
- Rotas do `toca-ocr` e guarda da API de assinatura (`/assinatura`).
