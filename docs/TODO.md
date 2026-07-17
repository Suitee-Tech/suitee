# TODO consolidado e priorizado

**Atualizado em:** 17 de julho de 2026  
**Fonte:** [diagnóstico técnico](./ANALISE_DIAGNOSTICO.md), Graphify e validações locais

Este é o backlog técnico canônico. Documentos em `architecture/plans/` e `features/e2e/` fornecem contexto histórico, mas não substituem este estado.

## P0 — eliminar risco de produção

- [ ] **P0-01 — Unificar `toca-deal/internal/service` e `internal/services`.** Inventariar imports/runtime, comparar os pares divergentes, eleger `internal/services` como candidato canônico, migrar diferenças com testes e remover a árvore duplicada.
- [ ] **P0-02 — Alinhar a cadeia de IA/OCR entre Makefile, CI e produção.** O Compose principal inclui `toca-mcp`, `toca-ai` e `toca-ocr`, mas o target `make build` não constrói os três e o deploy não publica/inclui OCR. Corrigir build/push, Compose de produção, healthcheck, limites, cache de modelos e alerta de indisponibilidade.
- [ ] **P0-03 — Tornar o deploy verificável.** Adicionar smoke pós-deploy, rollback documentado por SHA e alinhar o environment GitHub (`staging` versus produção real).
- [ ] **P0-04 — Remover artefato de backup já versionado.** Retirar `toca-crm/internal/service/lead_service.go.bak` do índice e confirmar ausência de segredos no histórico.

## P1 — qualidade, segurança e confiabilidade

- [ ] **P1-01 — Aplicar coverage gate no CI.** Reusar `make test-coverage-gate`, definir baseline por módulo e elevar gradualmente de 50% para 70% sem média mascarar módulos críticos.
- [ ] **P1-02 — Executar E2E no CI.** Subir stack isolada, seed determinístico e Playwright para jornadas críticas; publicar traces/screenshots apenas em falha.
- [ ] **P1-03 — Reduzir bundles frontend.** Lazy-load do editor/PDF/gráficos, `manualChunks`, orçamento de bundle e gate de regressão. Meta inicial: nenhum chunk inicial >500 kB gzip.
- [ ] **P1-04 — Decompor god files.** Prioridade: DealService/handlers, Finance, Rentals, AI ChatService, Messages e ContractTab; manter testes de contrato durante extração.
- [ ] **P1-05 — Testar integrações externas em sandbox.** Clicksign, Meta WhatsApp, Zenvia, Resend, DeepSeek, NFS-e e pagamentos com contract tests e circuit breaker/timeout explícitos.
- [ ] **P1-06 — Fechar configuração do approval gate.** Mover regra temporária para `tenant_settings`, versionar política e auditar override.
- [ ] **P1-07 — Revalidar as 10 jornadas E2E.** Atualizar contagens e fechar/reabrir gaps apenas com evidência atual; começar pelas jornadas financeira, portal e LGPD.

## P2 — manutenibilidade e operação

- [ ] **P2-01 — Implementar verificação/unificação de endereço** com provider desacoplado, cache e comportamento de falha definido.
- [ ] **P2-02 — Finalizar `ServicePool` para outbox/DLQ** e remover fallback implícito de credenciais de banco.
- [ ] **P2-03 — Corrigir configuração pnpm** movendo overrides/ignored built dependencies para o formato suportado.
- [ ] **P2-04 — Rotular comunidades do Graphify** e criar consultas salvas por domínio para aumentar precisão em diagnósticos amplos.
- [ ] **P2-05 — Automatizar verificação documental.** Link checker, validação Mermaid, inventário de rotas/eventos e alerta quando um plano sem status for alterado.
- [ ] **P2-06 — Medir SLOs na prática.** Garantir alertas para disponibilidade, latência, DLQ/outbox, drift de signers, OCR e falhas de provedores.
- [ ] **P2-07 — Executar drill de DR** com evidência de restore, RPO/RTO medidos e revisão trimestral.

## Definition of Done

- Código na árvore canônica e sem duplicação equivalente.
- Testes unitários/integração; E2E quando atravessar serviços.
- RLS, permissão, idempotência e auditoria revisadas para dados multi-tenant.
- Métricas/alertas e runbook quando houver efeito operacional.
- Documentos de arquitetura/serviço atualizados e Graphify incrementado.
- CI verde com o novo gate aplicável.
