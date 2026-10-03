# TODO consolidado e priorizado

> **⚠ Rodada de 03/10/2026:** o diagnóstico completo está em
> [`docs/diagnostics/2026-10-03-diagnostico-estado-atual.md`](./diagnostics/2026-10-03-diagnostico-estado-atual.md).
> Itens concluídos nesta rodada e novas pendências estão na seção
> "## Rodada 2026-10 (outubro)" logo abaixo. Os números de god files abaixo
> foram atualizados; a base histórica (julho/agosto) permanece como contexto.

## Rodada 2026-10 (outubro) — concluído

- [x] **F0–F6 de e-mail transacional (Resend)** — dispatcher, gates, preferências, lembrete de chat **um por grupo de não lidas** e régua de follow-up de proposta com idempotência por grupo (proposta + estágio). Doc: `features/comunicacao/notificacoes-email-beta.md`.
- [x] **Motores temporais sob RLS** — régua financeira e inadimplência voltaram a enxergar tenants/cobranças (pool de serviço + `WithTenantID`); follow-up de proposta com varredura no pool de serviço e mark atômico. Regra documentada para código novo.
- [x] **env.js sem credencial** — supabase-js removido do navegador; reset de senha mediado pelo backend (`POST /auth/reset-password`); entrypoint com allowlist + fail-fast; `check-frontend-env` no `make check`; `check-bundle-secrets.mjs` no `build:ci`.
- [x] **Recuperação de sessão após inatividade** — retry de 401/rede/5xx com backoff; renovação single-flight compartilhada; `SessionRecoveryProvider` + portão no `ProtectedRoute`; permissões não degradam em falha transitória; boot com retry.
- [x] **Prazo do contrato de locação** — campo no plano pré-contrato (padrão 30; `default_lease_term_months` por imobiliária), término derivado com ancoragem de fim de mês, prévia de pró-rata/residual e projeção com as datas do plano.
- [x] **Extrato do proprietário com intermediação** — painel, PDF e portal mostram o desconto da intermediação, a parte destinada a comissões e o saldo a descontar.
- [x] **Acesso financeiro na esteira** — painel pré-contrato exige `finance:read`/`charges:write` com estado restrito explicativo.

## Rodada 2026-10 (outubro) — novas pendências

- [ ] **T-01 — Servidor validar o plano financeiro antes de gerar/enviar contrato.** O guard de "plano concluído" é só de frontend; sem draft de recebimento o `contract.signed` cai no fallback à vista (venda financiada materializa cobrança errada).
- [ ] **T-02 — Desligar signup público no Supabase** (`enable_signup=true` no config.toml) ou tornar a decisão explícita: o `Register` usa a API admin, então o desligamento não quebra o app e elimina usuários órfãos criados direto no provedor.
- [ ] **T-03 — Cobrir o portal no fluxo de recuperação de sessão** (PortalAuthContext usa `/auth/portal/refresh`; o interceptor deliberadamente não renova 401 em `/portal`).
- [ ] **T-04 — Regenerar `toca-auth/docs/swagger.json`** (`make swagger-all`): 10 paths vs ~20+ rotas registradas, incluindo `/auth/reset-password`.
- [ ] **T-05 — Extrato anual do proprietário com a linha de intermediação** (hoje só o demonstrativo mensal).
- [ ] **T-06 — Corrigir os 3 `ineffassign` de toca-financial** e os 2 avisos de lint do frontend (destrava CI 100% verde).
- [ ] **T-07 — Retomar P1-04 (god files)**: Finance.tsx 2.650, Messages.tsx 2.099, Reports.tsx 2.086, DocumentsTab.tsx 2.011, LeadRoulette.tsx 1.972, AIChat.tsx 1.934, Rentals.tsx 1.882, Calendar.tsx 1.788, PortalDealDetail.tsx 1.641, Maintenance.tsx 1.624, ContractTab.tsx 1.389.
- [ ] **T-08 — `INTERNAL_API_KEY` legada** segue aceita sem vínculo de tenant: concluir a migração para `INTERNAL_SERVICE_KEYS` nos serviços que ainda não aderiram.
- [x] **T-09 — Suíte Go 100% verde.** Os testes P0 do `toca-portal` esperavam 403 de um provider de permissão inalcançável — depois do incidente de agenda de 2026-09-21 a semântica correta é **503 fail-closed** (falha de infraestrutura nunca vira "sem permissão"). Testes realinhados e caso explícito de provider inalcançável adicionado. 14/14 módulos verdes.
- [ ] **T-10 — Chamador com `X-Internal-Key` em rota de permissão de USUÁRIO** responde 503 "provider sem token" — avaliar negar com 403 explícito e mensagem própria (mais claro que fail-closed por infraestrutura; hoje é seguro, porém ruidoso).

**Atualizado em:** 3 de outubro de 2026


## P0 — risco direto de produção e entrega

- [x] **P0-01 — Unificar a camada de serviços do `toca-deal`.** `internal/services` é a única árvore usada pelos entrypoints; a cópia obsoleta foi removida e os binários foram testados.
- [x] **P0-02 — Alinhar IA/OCR entre build e produção.** MCP, OCR e IA fazem parte das 15 imagens da release, com readiness, métricas, alertas e rotas/subscriber no runtime publicado.
- [x] **P0-03 — Tornar o deploy verificável.** O caminho operacional `make deploy-prod` exporta o commit com `git archive`, publica um snapshot remoto write-once por SHA, constrói na VPS, executa readiness/smoke e só então promove; o estado suporta rollback para last-known-good. O workflow Actions/GHCR permanece para CI e publicação de imagens, mas o deploy remoto por Actions foi removido até P0-05.
- [x] **P0-04 — Remover artefato de backup versionado.** O `.bak` saiu do índice, o padrão está ignorado e o blob histórico foi verificado contra padrões conhecidos de segredo.
- [ ] **P0-05 — Restaurar GitHub Actions e a proteção de branch.** As execuções recentes terminam em `startup_failure`, inclusive o push de `main`, e o PR #811 foi mesclado sem checks. Investigar billing/spending e as demais causas de inicialização anteriores aos jobs, revalidar os workflows e exigir os gates aplicáveis antes de novos merges. O job que alterava a VPS foi removido: só deve voltar depois de reutilizar integralmente o protocolo do deploy direto, sem segundo ledger ou caminho de promoção. Até lá, executar o checklist completo localmente e operar pelo deploy direto.
- [ ] **P0-06 — Integrar migrations ao deploy direto.** A implementação local usa snapshot `git archive` write-once; locks de pipeline/deploy/Postgres; watchdog do container real e do grupo de processos; dotenv regular, owner-only e copiado para `0600`; credencial DDL separada; alvo de banco vinculado write-once por ambiente; ledger append-only sem grants de runtime e com invariantes de catálogo/roles verificadas; apply retomável; manifesto de todos os image IDs (serviços e infraestrutura) validado antes do SQL e depois do `up`; bootstrap seguro de release legada; e promoção em duas fases com ACK da liberação controlada do advisory lock. Há 33 cenários unitários do gate, 8 de integração do orquestrador e 7 do wrapper SSH (15 de integração), além da suíte de estado/rollback da release. O item permanece aberto: falta executar o fluxo completo, guardar evidência em beta e então repetir em produção.

## P1 — qualidade, segurança e confiabilidade

- [x] **P1-01 — Versionar o coverage gate.** Cada módulo Go é comparado com seu baseline em `scripts/coverage-baselines.tsv`; os workflows falham em regressão quando conseguem executar. Elevar os baselines gradualmente continua trabalho recorrente, não um novo projeto.
- [x] **P1-02 — Versionar o E2E isolado.** O workflow constrói o frontend e contém 174 testes Playwright determinísticos em 11 specs, sem depender do Supabase hospedado. A indisponibilidade atual de Actions é tratada em P0-05.
- [x] **P1-03 — Aplicar orçamento de bundle.** `pnpm build:ci` executa Vite e o limite de 500 kB gzip; o build atual passa.
- [ ] **P1-04 — Concluir a decomposição dos god files.** O backend já foi dividido. No frontend ainda permanecem (números de 03/10): `Finance.tsx` (2.650), `Messages.tsx` (2.099), `Rentals.tsx` (1.882) e `ContractTab.tsx` (1.389) — todos cresceram desde a última medição. O arquivo órfão e truncado `ConversationThread.tsx` foi removido; falta concluir a divisão dos componentes realmente utilizados por domínio e revalidar o comportamento integrado.
- [ ] **P1-05 — Testar integrações externas em sandbox.** Clicksign, Meta, Zenvia, Resend e DeepSeek têm contratos determinísticos, timeout e circuit breaker. Falta escolher/implementar providers externos para NFS-e e pagamentos.
- [x] **P1-06 — Fechar a configuração do approval gate.** Política v1 por tenant, revisão monotônica, APIs protegidas, cache/fallback e auditoria estão implementados; `tenant_settings` possui RLS.
- [x] **P1-07 — Revalidar as dez jornadas E2E.** O inventário foi confrontado com grafo, rotas, código e testes; os gaps residuais permanecem no resumo E2E.
- [ ] **P1-08 — Promover as jornadas full-stack ao gate.** Provisionar Auth/GoTrue, Postgres com migrations, Storage, RabbitMQ e seed idempotente em ambiente efêmero; executar `auth`, `health`, `deal-pipeline`, `roulette-pipeline` e `contract-financial` sem o projeto hospedado.
- [x] **P1-09 — Restaurar o typecheck global.** A extração truncada e sem consumidores `ConversationThread.tsx` foi removida, os erros TypeScript residuais foram corrigidos e os gates versionados executam typecheck, fronteiras, Vitest e `build:ci`. A validação local fechou com 70 arquivos/497 testes e bundle dentro do orçamento.
- [x] **P1-10 — Concluir o hardening Supabase.** Migrations forward-only ativaram RLS/policies nas 43 tabelas pendentes, corrigiram dois `search_path`, reconciliaram `20260522120000`, mantêm partições de auditoria e normalizaram policies. O banco vivo tem 67/67 objetos tenant-scoped com RLS; 65 possuem policy e dois são deny-by-default por desenho.
- [x] **P1-11 — Compatibilizar imóveis legados.** O mapper normaliza `media` ausente, nulo ou no formato `{}` antes de usar `images`; testes cobrem os formatos antigos e o hotfix está na release da VPS.
- [ ] **P1-12 — Reconciliar o commit financeiro órfão.** Avaliar `358f5d99` das branches históricas de payout sobre a árvore atual; testar idempotência e vínculo comissão↔repasse 1:1 e então reaplicar o patch ou registrar formalmente sua rejeição. Não fazer merge cego da branch antiga.
- [ ] **P1-13 — Adicionar antivírus ao funil de uploads.** Escolher sidecar/serviço, verificar todo byte em `DocumentService.Upload`, falhar fechado com estado auditável e cobrir upload de operador, portal e PDF assinado.
- [ ] **P1-14 — Tornar credenciais Clicksign tenant-scoped e rotacionáveis.** Definir armazenamento de segredo, migration, resolver por tenant, endpoint administrativo protegido, versionamento/rotação e trilha de auditoria; hoje o carregamento é global por ambiente.
- [ ] **P1-15 — Confirmar a proteção contra senhas vazadas no Auth hospedado.** O advisor não aponta mais a recomendação, mas o MCP não expõe a flag. Conferir `Auth > Providers > Email` no Dashboard ou Management API, habilitar HIBP se necessário e guardar evidência operacional; `supabase/config.toml` descreve apenas o ambiente local.
- [ ] **P1-16 — Promover artefatos OCI por digest entre ambientes.** O deploy direto congela e revalida localmente todos os image IDs de cada release, inclusive infraestrutura, mas beta e produção ainda resolvem/buildam bases upstream de forma independente. Fixar por digest as bases e imagens de infraestrutura restantes e, quando P0-05 restaurar o caminho remoto, publicar uma vez e promover os mesmos digests/attestations; tags SHA no GHCR, isoladamente, continuam mutáveis no registry.
- [x] **P1-17 — Restaurar a consistência financeira ponta a ponta.** FIN-COM-01 a FIN-COM-15 concluídos: resolução canônica com PlanHash, configuração atômica (imobiliária + 100%), paridade preview/materialização, inbox unificada Commission↔Transaction, baixa por origem, lifecycle unificado Commission↔PayoutOrder, idempotência de assinatura/payout, pipeline transacional com BestEffort + audit, remoção de beneficiários sintéticos, Party.SharePct não gera comissão, idempotência do sale_billing_plan, criação manual integrada às regras, KPIs server-side, reconciliação dry-run (duplicatas/órfãos/excesso/subalocação/consistência) e teste full-stack (settings→preview→sign→commission→ledger→payout→baixa).

## P2 — manutenibilidade e operação

- [x] **P2-01 — Implementar verificação/unificação de endereço.** `toca-core` normaliza e valida CEP por adapter desacoplado, com cache, modos de falha e testes determinísticos.
- [x] **P2-02 — Finalizar `ServicePool` para outbox/DLQ.** Operações internas usam a URI de serviço; release exige `DATABASE_URI_SERVICE` explícita e distinta da conexão tenant-scoped.
- [x] **P2-03 — Corrigir configuração pnpm.** Configuração foi movida para `pnpm-workspace.yaml`, a instalação com lockfile congelado não exibe o warning anterior e o lint global voltou a passar após o fechamento de P1-09.
- [x] **P2-04 — Rotular comunidades Graphify.** Rótulos determinísticos e oito consultas salvas por domínio substituíram placeholders. O snapshot incremental atual registra 15.971 nós, 36.522 relações e 891 comunidades.
- [x] **P2-05 — Automatizar verificação documental.** O checker valida links locais, Mermaid, status de planos e sincronismo do inventário gerado de 685 rotas e 146 vínculos de eventos. O gate está versionado; P0-05 cobre sua execução no GitHub.
- [x] **P2-06 — Medir SLOs.** Prometheus avalia disponibilidade/error budget, latência, outbox/DLQ, drift, OCR e providers; regras e runbook estão versionados.
- [ ] **P2-07 — Executar drill de DR em staging.** O drill local comprovou dump/drop/restore com RTO de 186 ms e RPO de 0 s. Falta restaurar snapshot de produção e storage em alvo isolado para validar o procedimento operacional sem expor dados reais.
- [ ] **P2-08 — Triar advisors de performance do Supabase.** Investigar a FK sem índice em `ai.tool_invocations`, observar os 114 índices classificados como sem uso por uma janela representativa e revisar a alocação fixa do pool de Auth. Não remover índices automaticamente.
- [ ] **P2-09 — Formalizar a política da Data API.** O schema `public` não contém tabelas de negócio, portanto não há exposição imediata. Decidir se a Data API será desabilitada ou quais schemas/grants explícitos serão permitidos e testar essa configuração antes de [30/10/2026](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically), quando o novo comportamento alcança projetos existentes.
- [ ] **P2-10 — Revisar as oito tabelas não tenant-scoped sem RLS.** Hoje elas não têm `tenant_id`, RLS nem grants para `anon`/`authenticated`, logo não estão expostas pela API. Documentar a justificativa por tabela e habilitar RLS deny-by-default onde isso reduzir risco sem quebrar workers internos.
- [ ] **P2-11 — Regenerar o snapshot Graphify após a revisão documental.** A atualização AST de 21/07 incorporou os scripts novos e regenerou os artefatos canônicos com 15.971 nós, 36.522 relações e 891 comunidades. Falta reextrair semanticamente os Markdown alterados, revisar o diff documental do grafo e guardar essa evidência.
- [x] **P2-12 — Unificar build, testes e deploy por ambiente.** O Makefile agora é uma interface fina sobre um único resolvedor de `local`, `test`, `beta` e `prod`, com `help`, `doctor`, `config`, build sequencial, healthchecks reais, logs/restart por serviço e aliases compatíveis. Node/pnpm/Go, CI, Compose de teste e gates do frontend foram alinhados; o deploy parametrizado continua obrigatoriamente dentro do protocolo de snapshot, locks, migration evidence, smoke, promoção e rollback.

## Definition of Done

- Código na árvore canônica e sem duplicação equivalente.
- Testes unitários/integração; E2E quando a mudança atravessar serviços.
- Typecheck/build aplicáveis sem erro.
- RLS, permissão, idempotência e auditoria revisadas para dados multi-tenant.
- Métricas/alertas e runbook quando houver efeito operacional.
- Documentos de arquitetura/serviço atualizados e Graphify incrementado.
- Evidência de execução local ou no ambiente alvo; workflow apenas versionado não basta.
