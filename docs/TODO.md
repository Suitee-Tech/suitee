# TODO consolidado e priorizado

**Atualizado em:** 17 de julho de 2026  
**Fonte:** [diagnóstico técnico](./ANALISE_DIAGNOSTICO.md), Graphify e validações locais

Este é o backlog técnico canônico. Documentos em `architecture/plans/` e `features/e2e/` fornecem contexto histórico, mas não substituem este estado.
O [resumo revalidado das jornadas](features/e2e/VALIDATION-SUMMARY.md) funciona
como registro subordinado dos 23/61/19 gaps funcionais residuais; fechar P1-07
significa manter esse inventário atual, não declarar esses gaps implementados.

## P0 — eliminar risco de produção

- [x] **P0-01 — Unificar a camada de serviços do `toca-deal`.** `internal/services` foi confirmado como a única árvore usada pelos dois entrypoints; a cópia obsoleta `internal/service` foi removida, as referências documentais foram corrigidas e ambos os binários passaram em testes e build.
- [x] **P0-02 — Alinhar a cadeia de IA/OCR entre Makefile, CI e produção.** MCP, OCR e IA integram build/CI/deploy; produção publica OCR com cache e limites, usa readiness real e alertas, e o runtime Docker do `toca-deal` agora registra o subscriber e as rotas de extração sem perder as rotas do portal.
- [x] **P0-03 — Tornar o deploy verificável.** O workflow usa environment `production`, serializa releases por SHA, promove somente após smoke público e faz rollback automático/manual para last-known-good; scripts possuem testes e o runbook documenta operação e recuperação.
- [x] **P0-04 — Remover artefato de backup já versionado.** O arquivo foi removido do índice no commit `34dc75ce`, `*.bak` está ignorado e o blob histórico não contém padrões de chaves/credenciais conhecidos. O arquivo local ignorado pode ser apagado pelo proprietário quando não for mais necessário.

## P1 — qualidade, segurança e confiabilidade

- [x] **P1-01 — Aplicar coverage gate no CI.** Cada módulo Go agora é comparado isoladamente com o baseline verificado e elevado aos valores atuais em `scripts/coverage-baselines.tsv`; regressões falham no CI sem média global, e o arquivo registra o próximo marco de 50%, a ser elevado em passos de 5 pontos até 70%.
- [x] **P1-02 — Executar E2E no CI.** O workflow `e2e.yml` constrói e serve um artefato frontend local, usa API de contenção com seed fixo e executa 174 testes Playwright em 11 specs: login, recuperação, cadastro, onboarding, dashboard, CRM e smoke sem `pageerror`; traces/screenshots sobem apenas quando há falha. A classificação impede specs novas de ficarem sem dono. Todas as oito antigas specs UI deferred foram estabilizadas e promovidas; o gate não usa Supabase hospedado. As cinco specs full-stack continuam separadas e documentadas em `toka/e2e/README.md`, sem serem apresentadas como isoladas.
- [x] **P1-03 — Reduzir bundles frontend.** Editor e PDF permanecem lazy e mapas/gráficos acompanham seus chunks de feature; o shell inicial tem dois chunks (maior: 338,5 kB gzip), sem ciclos Rollup. `pnpm build:ci` aplica o orçamento de 500 kB gzip pelo manifest, e o Playwright abre o artefato de produção e falha diante de `pageerror`.
- [ ] **P1-04 — Decompor god files.** A rodada backend está concluída: o `ChatService` caiu de 2.826 para 526 linhas; o `DealService` central, de 3.978 para 973 linhas, agora separa lifecycle/status (330), parties/signers/due-diligence (546), brokers/checklist (305), portal (máximo 1.171), propostas, convites e eventos; nenhum desses arquivos de produção excede 1.200 linhas. Os handlers canônico/legado de deals caíram para 727 linhas cada. No frontend, `Finance.tsx` caiu de 3.268 para 1.878 linhas ao extrair componentes coesos de cobranças (558), repasses (468), conciliação (383) e contas (261). `ContractTab.tsx` caiu de 2.091 para 1.039 linhas ao separar o painel de assinatura (668), o builder de variáveis DOCX (378), o ciclo do envelope Clicksign (227) e o card de requisitos (45). `Rentals.tsx` caiu de 3.144 para 1.596 linhas ao separar a visão de detalhe e suas seis abas (1.107), configurações (634), listagem responsiva (345) e apresentação compartilhada (60); UI e ações foram preservadas, com lint, 375 testes e `build:ci` aprovados. O item permanece aberto até a decomposição de `Messages.tsx` e a validação final integrada de `ContractTab.tsx`.
- [ ] **P1-05 — Testar integrações externas em sandbox.** Clicksign, Meta WhatsApp, Zenvia, Resend e DeepSeek agora têm contratos determinísticos sem rede real, timeout explícito e circuit breaker testado. Permanece aberto porque NFS-e é apenas um stub local e pagamentos são manuais, sem provedor/gateway externo para contratar; escolher e implementar esses dois providers é o restante verificável. Inventário e comandos: `docs/architecture/external-integration-contracts.md`.
- [x] **P1-06 — Fechar configuração do approval gate.** A política v1 vive em `toca_auth.tenant_settings`, possui revisão monotônica e APIs de leitura/gestão protegidas; o `toca-deal` a consome com cache fresh/stale, timeout e fallback explícito, e audita tanto mudanças (`tenant.approval_policy_updated`) quanto overrides autorizados (`deal.approval_override`). Contrato e operação: `toca-deal/docs/approval-policy.md`.
- [x] **P1-07 — Revalidar as 10 jornadas E2E.** As dez auditorias foram confrontadas com o grafo, código, rotas e testes em 17/07/2026; as contagens e lacunas residuais estão registradas no [resumo E2E](features/e2e/VALIDATION-SUMMARY.md). Este fechamento é documental: os gaps funcionais permanecem no backlog e não foram implicitamente marcados como implementados.
- [ ] **P1-08 — Promover as jornadas E2E full-stack ao gate.** Provisionar Auth/GoTrue, Postgres com todas as migrations, Storage, RabbitMQ e seed idempotente em ambiente efêmero; então executar no PR `auth`, `health`, `deal-pipeline`, `roulette-pipeline` e `contract-financial`, sem usar o projeto Supabase hospedado.

## P2 — manutenibilidade e operação

- [x] **P2-01 — Implementar verificação/unificação de endereço.** `toca-core` normaliza endereços antes de criar/atualizar imóveis, verifica CEPs brasileiros por adapter ViaCEP desacoplado, ignora `is_verified` fornecido pelo cliente e usa cache local limitado com TTL. Os modos `best_effort`, `strict` e `disabled` definem explicitamente o fallback; testes cobrem sucesso, cache/expiração, CEP inexistente, timeout, indisponibilidade e endereço internacional sem rede real.
- [x] **P2-02 — Finalizar `ServicePool` para outbox/DLQ.** Outbox, métricas e DLQ usam as operações `QueryService*`/`ExecService`; ambientes release agora exigem `DATABASE_URI_SERVICE` explícita e diferente da URI tenant-scoped, com testes unitários para a política de fallback local.
- [x] **P2-03 — Corrigir configuração pnpm.** `overrides` e `ignoredBuiltDependencies` foram movidos para `toka/pnpm-workspace.yaml`; instalação com lockfile congelado e lint passaram sem o warning anterior.
- [x] **P2-04 — Rotular comunidades do Graphify.** A rotulagem reproduzível por domínio/tópico eliminou os placeholders e `graphify-out/queries/domains.json` adicionou oito consultas salvas, executáveis por `scripts/graphify-query-domain.sh`.
- [x] **P2-05 — Automatizar verificação documental.** O CI verifica links locais (com baseline explícito da dívida histórica e bloqueio de links novos), fences Mermaid, status de todos os planos e sincronismo do inventário gerado de 682 rotas e 147 vínculos de eventos.
- [x] **P2-06 — Medir SLOs na prática.** O Prometheus carregado pelos Composes agora avalia disponibilidade/error budget, p99 HTTP/IA/eventos, outbox/DLQ, drift/webhook de assinatura, OCR e circuit breakers/falhas de provedores; o CI valida a configuração com `promtool` e há runbook de degradação.
- [ ] **P2-07 — Executar drill de DR em staging.** O controle local já fez dump/drop/restore real com integridade, RTO de 186 ms e RPO de 0 s, deixou evidência versionada e ganhou workflow trimestral. Falta provisionar um alvo de staging isolado e executar nele o restore de snapshot de produção/storage para validar o RTO/RPO operacional, sem colocar dados reais em risco.

## Definition of Done

- Código na árvore canônica e sem duplicação equivalente.
- Testes unitários/integração; E2E quando atravessar serviços.
- RLS, permissão, idempotência e auditoria revisadas para dados multi-tenant.
- Métricas/alertas e runbook quando houver efeito operacional.
- Documentos de arquitetura/serviço atualizados e Graphify incrementado.
- CI verde com o novo gate aplicável.
