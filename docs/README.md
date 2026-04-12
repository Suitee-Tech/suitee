# 📚 Documentação da Plataforma Suitee

Bem-vindo à central de documentação do projeto **Suitee**. Aqui você encontrará guias, diagramas e detalhes arquiteturais da plataforma para facilitar o entendimento, desenvolvimento e operação.

---

## 🗺️ Índice de Conteúdos

### 🏗️ Arquitetura
Esta seção descreve como a plataforma foi desenhada, as escolhas tecnológicas e as interações entre os componentes.

- **[Visão Geral do Sistema](./architecture/system-overview.md)**: Entenda a topologia dos microsserviços, gateway e fluxo de dados.
- **[Arquitetura de Storage e Banco de Dados](./architecture/storage.md)**: Detalhes sobre a modelagem multi-tenant no MongoDB, Redis e armazenamento S3/MinIO.
- **[Code Wiki (Glossário)](./architecture/code-wiki.md)**: Dicionário de termos técnicos e de negócio utilizados no código.
- **[Plano de Refatoração Frontend](./architecture/frontend-refactoring-plan.md)**: Guias de padronização e estruturação do frontend.
- **Diagramas de Entidades:**
  - [Visão Geral das Entidades](./architecture/diagrams/entities.md)
  - [Entidades em Detalhe](./architecture/diagrams/entities-detailed.md)
  - [Modelo de Permissões (RBAC/ABAC)](./architecture/diagrams/permissions.md)

### 🚀 Deployment & DevOps
Guias focados na infraestrutura de produção e implantação.

- **[Deployment na Hostinger VPS](./deployment/hostinger.md)**: Passo a passo de como o sistema está hospedado atualmente e como fazer deploy de novas versões.
- **[Otimização de Dockerfile](./deployment/dockerfile-optimization.md)**: Práticas adotadas para reduzir o tamanho e acelerar o build das imagens Docker.
- **[Gestão Segura de Segredos (ENV e GitHub Secrets)](./deployment/secrets-management.md)**: Plano de ação, boas práticas locais, CI/CD e proteção de senhas no servidor.

### 💻 Desenvolvimento e Testes
Instruções para quem vai colocar a mão no código.

- **[Como Rodar Localmente](./development/run-local.md)**: Guia para preparar seu ambiente de desenvolvimento.
- **[Testes e Validação](./development/testing.md)**: Padrões de testes unitários, integração e E2E adotados na plataforma.
- **[Criando Novos Microsserviços](./development/creating-microservices.md)**: Um passo a passo para estender a arquitetura criando um novo domínio/serviço.

### 🏢 Domínio e Negócios
Documentação sobre as regras de negócio e o produto em si.

- **[Visão Geral do Produto](../docs/product/plataforma-suite-imobiliarias.md)**: O que é a plataforma Suitee, qual o público-alvo e as principais funcionalidades.
- **[Roleta de Leads](./domain/leads-roulette.md)**: Regras de distribuição automática de leads para corretores.
- **[Refatoração Financeira](./domain/financial-refactor.md)**: Modelagem e fluxos do serviço de faturamento e comissionamento.
- **[Envio de Emails (Resend)](./domain/email-resend.md)**: Estratégias e configurações para disparo de notificações e e-mails transacionais.
