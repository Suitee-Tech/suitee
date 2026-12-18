# 📚 Documentação da Plataforma Suitee

Bem-vindo à central de documentação do projeto **Suitee**. Aqui você encontrará guias, diagramas e detalhes arquiteturais da plataforma para facilitar o entendimento, desenvolvimento e operação.

---

## 🗺️ Índice de Conteúdos

### Comece por aqui

- **[Guia do Projeto (`toca`) — compêndio e trilha de leitura](./GUIA-DO-PROJETO.md)**: o mapa do território para quem entra no código. Explica os cinco conceitos que sustentam a arquitetura, a jornada de uma requisição, a anatomia de um serviço, `pkg/`, identidade/RLS, eventos, banco/migrations, frontend, integrações, deploy/observabilidade, o que cada verificação automática fiscaliza, uma **trilha de leitura em 7 etapas**, receitas práticas (rota, evento, migration, tela, depuração de erro) e as **armadilhas conhecidas** que já custaram tempo de alguém.

### Estado atual e prioridades

- **[Referência de variáveis de contrato](./contratos/VARIAVEIS-CONTRATO.md)**: tabela completa, sintaxe, loops, datas e solução de problemas.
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
Guias focados na construção e otimização de containers.

- **[Otimização de Dockerfile](./deployment/dockerfile-optimization.md)**: Práticas adotadas para reduzir o tamanho e acelerar o build das imagens Docker.

### 🔐 Supabase
Documentos de referência para configuração de Auth/DB/Storage no Supabase.

- **[Guia de migrations Supabase](./supabase/migration.md)**: variáveis tenant/service, dry-run/push seguro, colisão histórica e separação do deploy Hostinger.
- **[Status verificado de produção](./supabase/status.md)**: ledger, RLS/grants, advisors, `search_path`, Auth e pendências de defesa em profundidade.
- **[README do schema versionado](../supabase/README.md)**: entrada curta para quem trabalha diretamente em `supabase/migrations/`.
- **[Buckets e Convenções de Storage](./supabase/storage_buckets.md)**: Buckets, paths e regras recomendadas.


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
