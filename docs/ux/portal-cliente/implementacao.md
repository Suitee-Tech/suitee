# Portal do Cliente — Implementação do diagnóstico

**Data:** 27/10/2026  
**Objetivo:** aplicar o contexto de relacionamento e multi-tenant sem remover nenhum fluxo existente.

## Entregue

### Contexto e multi-tenant

- lista de negócios resolve a identidade em **parties E signers**, por
  `account_id` ou e-mail case-insensitive; antes, negócios só com party (sem
  signatário) desapareciam do portal;
- retorno ordenado por `created_at DESC`, determinístico para o seletor;
- cada negócio mantém seu `tenant_id`; imóvel, financeiro e agenda continuam
  escopados pelo tenant do negócio.

- overview do lead agora expõe `status`, `created_at`, `updated_at`, `last_interaction` e `display_id`;
- identidade da imobiliária (`AgencyIdentity`) reutilizada em home, atendimentos, imóveis, negócios e financeiro;
- link para o site público da imobiliária a partir do atendimento;
- `RelationshipSwitcher` único para negócios e atendimentos, com imobiliária, imóvel, etapa e papel;
- negócios de tenants diferentes são distinguíveis no seletor;
- seleção do atendimento persistida em `portal_active_lead_id`.

### Home

- overview de leads sempre carregado, mesmo com negócio ativo;
- home lead-only com:
  - status efetivo (inclui visita confirmada mesmo que o CRM ainda esteja em CONTACTED);
  - jornada Contato → Atendimento → Visita → Proposta → Negócio;
  - próxima ação;
  - imobiliária, corretor, última atualização;
  - link “Ver atendimento completo”;
- home com negócio ativo adiciona “Seus outros atendimentos” e mantém o acompanhamento atual;
- o layout de negócio, stepper, lembretes, recomendações e acesso rápido foram preservados.

### Atendimentos

- `/portal/leads` passou a usar o mesmo overview da home (fim da divergência que mostrava “Nenhum interesse” com lead existente);
- cards ricos com imóvel, status, imobiliária, corretor, visita e próximo caminho;
- nova rota `/portal/atendimentos/:id` com jornada, recomendação, site, visita, chat, imóveis e acesso ao negócio;
- menu passa a oferecer “Meus atendimentos”.

### Imóveis e busca

- `/portal/imoveis` agrupa imóveis por atendimento/imobiliária, mostrando corretor, status e quantidade;
- imóveis do atendimento continuam com link para o site e para o detalhe;
- busca lead-only ganhou filtros de tipo de imóvel, cidade/bairro e preço máximo, com limpeza de filtros;
- locações exibem a identidade da imobiliária;
- estado vazio de imóveis passou a oferecer “Explorar imóveis”.

### Financeiro

- seletor de transações no financeiro usa o mesmo componente com imobiliária/imóvel;
- a visão de pagamentos/repasses existente foi preservada.

## Validação executada

- `pnpm vitest run --maxWorkers=2`: **303 arquivos / 2.287 testes**;
- `go test ./...` no `toca-crm`;
- `playwright test` dos 23 cenários de portal contra o build real (incluindo regressão de botão de voltar duplicado):
  - lead-only com visita;
  - múltiplos atendimentos;
  - negócio + atendimento;
  - dois negócios multiempresa;
  - filtros de busca;
  - estado vazio;
  - personas comprador, locatário, vendedor, locador e detalhe do negócio;
- fluxo real com OTP e Mailpit do cliente Dieggo Santos;
- `make check`, documentação e `make sites-smoke`;
- endpoints `/portal` e `/portal/atendimentos/:id` respondendo 200.

## O que permanece

- chat por lead/negócio, visitas, `.ics`, recomendações, favoritos;
- busca, detalhe do imóvel e link para a vitrine;
- stepper, próxima ação, documentos, propostas e assinatura;
- financeiro, repasses, informe de rendimentos e locações;
- notificações, suporte, perfil, LGPD e termos;
- isolamento cross-tenant por posse da conta/e-mail.

## Próximos refinamentos (não bloqueantes)

- título real do imóvel nas locações (hoje a API só entrega `property_id` e a tela mostra a identidade da imobiliária);
- filtros de busca no servidor para portfólios acima do limite atual da lista;
- persistir a última seleção também no detalhe do negócio;
- reduzir a repetição do card de boas-vindas na home lead-only em uma próxima rodada de conteúdo.
