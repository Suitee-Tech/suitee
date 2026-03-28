# Refatoração do Sistema de Geração Financeira e Assinaturas

## 1. Nomenclatura e Papéis de Assinatura

**Objetivo:** Padronizar as variáveis de nomenclatura de partes (signatários) no back-end e facilitar a busca inteligente no front-end.

- **Backend (`toca-deal`)**: Substituição de strings mágicas (`"comprador"`, `"inquilino"`, etc.) por constantes tipadas (`SignatoryRole`). Isso garante maior segurança de tipo, padroniza as regras do negócio de ponta a ponta e previne erros de preenchimento. A validação das partes de acordo com o tipo de contrato (Venda vs Locação) foi centralizada e está protegida por testes unitários (`deal_test.go`).
- **Backend (`toca-crm`)**: Atualização do endpoint de listagem de Leads (`GET /leads`) para aceitar novos parâmetros de filtro: `role` e `is_client`. Isso permite buscas direcionadas por perfil.
- **Frontend (`suitee`)**: Na tela de Detalhes da Esteira (`EsteiraDealDetails.tsx`), a adição de novos assinantes agora conta com um **Sistema de Busca Inteligente**. Ao selecionar um papel (ex: Comprador), o sistema realiza um *debounce search* na base de leads e clientes filtrando exatamente por aquele papel. Os resultados exibem o nome, e-mail e um indicativo se o contato já é "Cliente" da imobiliária.

## 2. Otimização da Geração Financeira Automática

**Objetivo:** Mover a responsabilidade de criação de registros financeiros do frontend para o backend, garantindo segurança, integridade, aplicação de regras de negócio e logs de auditoria.

- **Antes:** O frontend (`CRMContext.tsx`) disparava múltiplas requisições sequenciais (criar contrato, criar cobrança, criar repasse, criar comissões) logo após a geração do contrato (antes mesmo da assinatura).
- **Depois:** O frontend agora foca apenas na Criação do Contrato. A geração financeira tornou-se um processo **orientado a eventos (Event-Driven)** gerenciado pelo backend (`toca-financial`), ocorrendo de forma assíncrona assim que o contrato for **Assinado**.

### Arquitetura de Eventos Implementada:
1. **Disparo do Evento**: Quando todos os signatários assinam, o `toca-deal` enriquece o payload e dispara o evento `contract.signed` no RabbitMQ, contendo detalhes do negócio (Valor, % Comissão, Partes Envolvidas e Split de Corretores).
2. **Recepção e Processamento**: O `toca-financial` possui um handler (`NewContractSignedEventHandler`) dedicado a escutar este evento.

### Regras de Negócio e Cálculos Aplicados:
- **Cobranças (Charges)**: O sistema gera automaticamente uma cobrança (Aluguel ou Parcela de Venda) com vencimento para 5 dias.
- **Repasses (Transfers)**: É gerado um repasse ao proprietário (`OwnerTransfer`) onde o valor líquido é calculado automaticamente descontando-se a comissão da imobiliária (Taxa de Administração).
- **Comissões (Transactions)**: O sistema processa a matriz de *Broker Participations*. Se houver divisão (ex: 50% Captação, 50% Fechamento), o sistema rateia o valor da comissão proporcionalmente para cada corretor.

### Auditoria e Validações:
- O processamento valida se o valor do contrato é maior que zero e se a comissão está no intervalo correto (0 a 100).
- Adicionado um log de auditoria `[AUDIT]` no processamento, permitindo rastrear facilmente a origem das gerações automáticas via logs do container.

### Cobertura de Testes:
- Criados testes unitários completos em `toca-financial/internal/service/event_handler_test.go` utilizando *mocks* em memória para garantir que:
  - Cálculos matemáticos de comissão e repasses estão precisos.
  - A divisão de comissão entre corretores gera as transações corretas.
  - Validações preventivas de negócio (valores zerados ou partes ausentes) bloqueiam o processo adequadamente.
