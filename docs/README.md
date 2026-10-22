# 📚 Documentação da Plataforma Suitee

Bem-vindo à central de documentação do projeto **Suitee**. Aqui você encontrará guias, diagramas e detalhes arquiteturais da plataforma para facilitar o entendimento, desenvolvimento e operação.

---

## 🗺️ Índice de Conteúdos

### Comece por aqui

- **[Guia do Projeto (`toca`) — compêndio e trilha de leitura](./GUIA-DO-PROJETO.md)**: o mapa do território para quem entra no código. Explica os cinco conceitos que sustentam a arquitetura, a jornada de uma requisição, a anatomia de um serviço, `pkg/`, identidade/RLS, eventos, banco/migrations, frontend, integrações, deploy/observabilidade, o que cada verificação automática fiscaliza, uma **trilha de leitura em 7 etapas**, receitas práticas (rota, evento, migration, tela, depuração de erro) e as **armadilhas conhecidas** que já custaram tempo de alguém.
  - 📄 **[Versão em PDF (36 páginas)](./GUIA-DO-PROJETO.pdf)** — gerada a partir do Markdown, que é a fonte da verdade. Regenere com `make docs-guide-pdf`.

### Estado atual e prioridades

- **[Diagnóstico técnico consolidado](./ANALISE_DIAGNOSTICO.md)**: estado verificado por código, configuração, testes, segurança e beta em **03/10/2026** (seção "Estado atual" no topo; histórico de julho preservado abaixo).
- **[Diagnóstico detalhado da rodada de outubro](./diagnostics/2026-10-03-diagnostico-estado-atual.md)**: auditoria completa por área (serviços, segurança, qualidade, dívida e documentação).
- **[Diagnóstico de consistência e qualidade de UX do frontend — 21/10/2026](./diagnostics/2026-10-21-consistencia-qualidade-ux.md)**: auditoria da experiência do `toka` (cabeçalhos, estados, formulários, acessibilidade, mobile e microcopy), com evidências de navegador e plano de correção em ondas.
- **[Onda 0 da consistência de UX — implementação e beta](./diagnostics/2026-10-21-onda-0-implementacao.md)**: correções P1 (Configurações, Comissões, exclusões, estados de Leads/Contratos/Imóveis e cabeçalho de Imóveis), validação e roteiro de beta.
- **[Wave 1A — navegação acessível e títulos de rota](./diagnostics/2026-10-21-wave-1a-navegacao.md)**: skip link, `document.title` por rota, foco preso no menu mobile e bloqueio de navegação com edições em Configurações.
- **[P2-06 — copy em pt-BR, acentuação e jargão](./diagnostics/2026-10-21-p2-06-copy.md)**: revisão das telas principais, “Trilha de auditoria”, `tenant`/`payout` na copy e trava `lint:copy`.
- **[P2-03 — labels, erros e obrigatoriedade nos formulários](./diagnostics/2026-10-21-p2-03-formularios.md)**: primitivas de formulário, Configurações e criação de Lead com nome, erro e obrigatoriedade acessíveis.
- **[P2-03b — formulário de cobrança de Locação](./diagnostics/2026-10-21-p2-03b-locacao.md)**: labels, obrigatoriedade, erros anunciados e grupos de categoria/recorrência no fluxo de Nova Cobrança.
- **[P2-03c — Locação e Financeiro com controles crus](./diagnostics/2026-10-21-p2-03c-locacao-financeiro.md)**: labels, obrigatoriedade e erros associados em `ContractRentalTab`, `UtilityAccountModal` e `UtilityChargeModal`.
- **[P2-03d — BillingPlanWizard e Financeiro cru](./diagnostics/2026-10-21-p2-03d-financeiro.md)**: labels, obrigatoriedade, nomes contextuais na composição e estado dos modos de recebimento.
- **[P2-04 — contraste de status e marca clara](./diagnostics/2026-10-21-p2-04-contraste.md)**: tokens de texto de status, preenchimentos em AA e `--primary-text` aplicado no claro e no escuro.
- **[P2-01 — PageHeader compartilhado](./diagnostics/2026-10-21-p2-01-page-header.md)**: contrato de título/descrição/ações e migração de 10 telas principais.
- **[P2-05 — tabelas responsivas](./diagnostics/2026-10-21-p2-05-tabelas-responsivas.md)**: `ResponsiveTable` com caption/scope e cards em 8 tabelas de produto.
- **[P2-07 — PageState, skeletons e erros](./diagnostics/2026-10-21-p2-07-page-state.md)**: contrato único de loading/erro/vazio e correção do sucesso em lote de repasses.
- **[P2-08 — menu financeiro e rótulos de tela](./diagnostics/2026-10-21-p2-08-menu-rotulos.md)**: grupo Financeiro colapsável e alinhamento entre menu, `<h1>` e título da rota.
- **[P3 — CTAs, KPIs e piso de texto](./diagnostics/2026-10-21-p3-ajustes.md)**: CTA único de Lead, KPIs 2×2 no mobile e piso de 11 px com lint.
- **[Ordens de pagamento — contexto de venda × locação](./diagnostics/2026-10-21-payout-order-context.md)**: copy contextual de cobertura e fim do fechamento duplicado.
- **[Deploy de produção — 21/10/2026](./diagnostics/2026-10-21-production-deploy.md)**: publicação da onda de UX em `app.suitee.com.br`.
- **[Incidente — webhook Clicksign em produção](./diagnostics/2026-10-21-clicksign-webhook-producao.md)**: causa do 405, correção do proxy e passos de reativação.
- **[Configurações — 400 ao salvar Geral & Sistema](./diagnostics/2026-10-21-settings-save-tzdata.md)**: tzdata embutido no core e deploy em beta/produção.
- **[Relatórios — empresa real no cabeçalho](./diagnostics/2026-10-21-relatorios-branding.md)**: extrato do proprietário com imobiliária e proprietário reais.
- **[Editor de modelos — UX do painel de variáveis](./diagnostics/2026-10-22-variaveis-editor-ux.md)**: busca contextual, cópia explícita, fixadas/recentes, painel responsivo e acessível.
- **[Auditoria de variáveis de contrato](./diagnostics/2026-10-22-auditoria-variaveis-contratos.md)**: cobertura, objetos/listas por papel, signatários, empresa e lacunas.
- **[Referência de variáveis de contrato](./contratos/VARIAVEIS-CONTRATO.md)**: tabela completa, sintaxe, loops, datas e solução de problemas.
- **[Produção — variáveis e Ajuda](./diagnostics/2026-10-22-producao-variaveis.md)**: release `e24e69e5` publicada com o catálogo e a documentação.
- **[Suitee Intelligence — UX](./diagnostics/2026-10-22-suitee-intelligence-ux.md)**: cabeçalho, largura de leitura, tabelas responsivas e resultados localizados.
- **[TODO consolidado](./TODO.md)**: backlog canônico P0/P1/P2 e critérios de conclusão.
- **[Grafo de conhecimento](../graphify-out/README.md)**: consultas estruturais para IA e esquema navegável do monorepo.

> Documentos em `architecture/plans/` são propostas/RFCs. Documentos em `features/e2e/` são snapshots de auditorias e podem conter itens já corrigidos. Para estado atual, prevalecem o diagnóstico, o TODO e o código testado.

### 🏗️ Arquitetura
Esta seção descreve como a plataforma foi desenhada, as escolhas tecnológicas e as interações entre os componentes.

- **[Visão Geral do Sistema](./architecture/system-overview.md)**: Entenda a topologia dos microsserviços, gateway e fluxo de dados.
- **[Microsserviços (Papéis e Relacionamentos)](./architecture/microservices.md)**: O que cada serviço faz, quais rotas expõe e como integra via HTTP e eventos.
- **[Serviços (Docs por Serviço)](./architecture/services/README.md)**: Uma pasta por serviço com rotas, eventos e integrações.
- **[Auditoria de Consistência e Confiabilidade Enterprise](./architecture/data-consistency-audit.md)**: snapshot histórico de maio, com adendo de estado atual para os achados de projeções, eventos e RLS.
- **[Inventário gerado de rotas e eventos](./architecture/generated/routes-events.md)**: snapshot produzido pelo checker versionado a partir do código atual; o workflow correspondente volta a protegê-lo quando o Actions estiver operacional.
- **[Contratos de integrações externas](./architecture/external-integration-contracts.md)**: providers, timeouts, circuit breakers, testes locais e lacunas de homologação.
- **[Schemas e relacionamentos em DBML](./database/README.md)**: modelo físico completo, visão lógica dos vínculos JSONB e inventário por schema.
- **[Arquitetura de Storage e Banco de Dados](./architecture/storage.md)**: Postgres (local ou Supabase Postgres) com JSONB + RLS (quando aplicável) e armazenamento via provider (Supabase Storage opcional, MinIO em dev/local).
- **[Permissões (RBAC)](./architecture/permissions.md)**: Como o catálogo de permissões e o middleware se conectam.
- **[Política de aprovação de deals](../toca-deal/docs/approval-policy.md)**: contrato versionado por tenant, cache/fallback, APIs e eventos de auditoria.
- **[Code Wiki (Glossário)](./architecture/code-wiki.md)**: Dicionário de termos técnicos e de negócio utilizados no código.
- **[Plano de Refatoração Frontend](./architecture/frontend-refactoring-plan.md)**: Guias de padronização e estruturação do frontend.
- **[Planos e Especificações](./architecture/plans/README.md)**: RFCs e planos de trabalho (podem não estar implementados).
- **Diagramas de Entidades:**
  - [Visão Geral das Entidades](./architecture/diagrams/entities.md)
  - [Entidades em Detalhe](./architecture/diagrams/entities-detailed.md)
  - [Modelo de Permissões (RBAC/ABAC)](./architecture/diagrams/permissions.md)

### 🚀 Deployment & DevOps
Guias focados na infraestrutura de produção e implantação.

- **[Deployment na Hostinger VPS](./deployment/hostinger.md)**: pipeline operacional direto por SSH/rsync, build das imagens na VPS, smoke, promoção e rollback por SHA; migrations são uma etapa separada.
- **[Deploy produtivo do zero](./deployment/production-deploy.md)**: Supabase novo, roles/grants, VPS, `.env.prod`, Clicksign, AbacatePay, Resend, release, go-live e backup/restore.
- **[Otimização de Dockerfile](./deployment/dockerfile-optimization.md)**: Práticas adotadas para reduzir o tamanho e acelerar o build das imagens Docker.
- **[Gestão Segura de Segredos (ENV e GitHub Secrets)](./deployment/secrets-management.md)**: Plano de ação, boas práticas locais, CI/CD e proteção de senhas no servidor.
- **[Runbook de Deploy e Rollback](./operations/runbooks/deploy-rollback.md)**: Smoke pós-deploy, release imutável por SHA e recuperação automática/manual.

### 🔐 Supabase
Documentos de referência para configuração de Auth/DB/Storage no Supabase.

- **[Guia de migrations Supabase](./supabase/migration.md)**: variáveis tenant/service, dry-run/push seguro, colisão histórica e separação do deploy Hostinger.
- **[Status verificado de produção](./supabase/status.md)**: ledger, RLS/grants, advisors, `search_path`, Auth e pendências de defesa em profundidade.
- **[README do schema versionado](../supabase/README.md)**: entrada curta para quem trabalha diretamente em `supabase/migrations/`.
- **[Buckets e Convenções de Storage](./supabase/storage_buckets.md)**: Buckets, paths e regras recomendadas.

### 🧰 Operações
Guias para o dia-a-dia de produção (acesso, troubleshooting, rotinas operacionais).

- **[Acesso à Produção (SSH, túneis e observabilidade)](./operations/access-production.md)**: Como acessar serviços internos e ferramentas (Grafana, Prometheus, RabbitMQ, etc.).
- **[SLOs / SLIs](./operations/slos.md)**: Compromissos formais de disponibilidade, latência e consistência por serviço.
- **[Disaster Recovery (RTO / RPO)](./operations/dr.md)**: Estratégia de backup, restore, drill trimestral.
- **[Evidência do drill local de DR](./operations/evidence/dr-drill-2026-Q3-local.md)**: dump/drop/restore isolado, fingerprint e RTO/RPO medidos.
- **[On-Call Playbook](./operations/oncall.md)**: Rotação, severidades, mapa de alertas → runbook, comunicação.
- **[Runbooks de incidente](./operations/runbooks/README.md)**: Outbox, DLQ, RabbitMQ down, drift de signers, deadlock, tenant breach, rotação de segredos, LGPD.
- **[Postmortem Template](./operations/postmortem-template.md)**: Estrutura para incidentes que viram aprendizagem.

### 💻 Desenvolvimento e Testes
Instruções para quem vai colocar a mão no código.

- **[Como Rodar Localmente](./development/run-local.md)**: Guia para preparar seu ambiente de desenvolvimento.
- **[Testes e Validação](./development/testing.md)**: evidências locais atuais, gates versionados e limitação operacional temporária do GitHub Actions.
- **[Suítes Playwright e isolamento do CI](../toka/e2e/README.md)**: classificação entre jornadas determinísticas e full-stack, seed e política de artefatos.
- **[Criando Novos Microsserviços](./development/creating-microservices.md)**: Um passo a passo para estender a arquitetura criando um novo domínio/serviço.

### 🏢 Domínio e Negócios
Documentação sobre as regras de negócio e o produto em si.

- **[Visão Geral do Produto](../docs/product/plataforma-suite-imobiliarias.md)**: O que é a plataforma Suitee, qual o público-alvo e as principais funcionalidades.
- **[Funcionalidades (Implementado)](./product/features/README.md)**: Documentação de features já implementadas.
- **[Roleta de Leads](./domain/leads-roulette.md)**: Regras de distribuição automática de leads para corretores.
- **[Refatoração Financeira](./domain/financial-refactor.md)**: Modelagem e fluxos do serviço de faturamento e comissionamento.
- **[Envio de Emails (Resend)](./domain/email-resend.md)**: Estratégias e configurações para disparo de notificações e e-mails transacionais.
