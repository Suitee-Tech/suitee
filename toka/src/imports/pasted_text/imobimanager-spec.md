# 📋 Especificação Funcional Completa — ImobiManager

> Sistema de gestão de locações imobiliárias para administradoras de imóveis.  
> **Stack:** React + Vite + TypeScript + Tailwind CSS + Shadcn/UI + Lovable Cloud (Supabase)

---

## 1. Visão Geral

O **ImobiManager** é um sistema completo de administração de locações imobiliárias que cobre todo o ciclo de vida da gestão: cadastro de imóveis, proprietários e inquilinos, contratos de locação, emissão e controle de cobranças, repasses a proprietários, gestão de inadimplência, conciliação bancária e obrigações fiscais.

### 1.1 Público-Alvo
- Administradoras de imóveis
- Imobiliárias com carteira de locação
- Gestores de patrimônio imobiliário

### 1.2 Arquitetura de Informação

```
ImobiManager
├── Dashboard (visão geral)
├── Locações
│   ├── Contratos Ativos
│   ├── Imóveis
│   ├── Proprietários
│   └── Inquilinos
├── Financeiro
│   ├── Cobranças
│   ├── Repasses
│   ├── Contas de Consumo
│   └── Conciliação Bancária
├── Cobrança
│   └── Inadimplentes
├── Relatórios
│   ├── Gerenciais
│   └── Fiscais
└── Configurações
```

---

## 2. Módulos e Funcionalidades

### 2.1 Dashboard (`/`)

Visão consolidada do estado financeiro e operacional.

| Funcionalidade | Status | Descrição |
|---|---|---|
| Cards de estatísticas | ⚠️ Mock | Recebimentos do mês, contratos ativos, valores em atraso, taxa de adimplência |
| Pagamentos recentes | ⚠️ Mock | Lista dos últimos pagamentos recebidos com status (pago/pendente/em atraso) |
| Próximos vencimentos | ⚠️ Mock | Cobranças com vencimento próximo com contagem regressiva |
| Ações rápidas | ⚠️ Mock | Atalhos para novo contrato, nova cobrança, registrar pagamento |
| Pipecash Balance | ⚠️ Mock | Card de saldo da conta Pipecash integrada |
| Pipecash Profile | ⚠️ Mock | Card de perfil da conta Pipecash |

**Dados esperados (quando conectado ao backend):**
- Total de recebimentos no mês corrente
- Quantidade de contratos ativos
- Valor total em atraso
- Percentual de adimplência
- Últimos 10 pagamentos registrados
- Próximas 10 cobranças a vencer

---

### 2.2 Locações

#### 2.2.1 Contratos (`/contratos` e `/contratos/:id`)

Módulo central do sistema. Gerencia todo o ciclo de vida dos contratos de locação.

| Funcionalidade | Status | Descrição |
|---|---|---|
| Listagem de contratos | ✅ Backend | Tabela paginada com busca por inquilino/imóvel/número, filtro por status, ordenação por múltiplos campos |
| Criar contrato | ✅ Backend | Dialog com: número do contrato, inquilino, proprietário, imóvel, valor do aluguel, dia de vencimento, datas início/fim, taxas (admin, intermediação), multa e juros |
| Detalhes do contrato | ✅ Backend | Página dedicada com todas as informações, histórico e ações contextuais |
| Editar contrato | ✅ Parcial | Alteração de dados do contrato existente |
| Configurar régua de cobrança | ✅ Backend | Definição de multa (%), juros (%), taxa de administração (%), taxa de intermediação |
| Configurar contas de consumo | ✅ Backend | Vincular tipos de conta (água, luz, gás, IPTU, condomínio) ao contrato com responsável pelo pagamento |
| Visualizar contas vinculadas | ✅ Backend | Dialog listando contas de consumo configuradas no contrato |
| Reajuste de contrato | ✅ Backend | Aplicação de reajuste por índice (IGPM, IPCA, IGP-DI) com registro de valor antigo/novo |
| Histórico de reajustes | ✅ Backend | Listagem de todos os reajustes aplicados ao contrato |
| Renovação de contrato | ✅ Parcial | Extensão do contrato com novas datas e valores opcionalmente ajustados |
| Rescisão de contrato | ✅ Backend | Registro com tipo (judicial/amigável), motivo, devolução de caução, saldo devedor |
| Repasse automático | ✅ Backend | Habilitação por contrato com dia do repasse e valor mínimo |
| Reajuste automático | ✅ Backend | Habilitação por contrato com mês, dia e índice de reajuste |

**Campos do contrato:**
```
- contract_number (obrigatório)
- tenant_name, tenant_email, tenant_phone, tenant_id
- owner_name, owner_email, owner_id, owner_bank_account
- property_address, property_id, property_type
- rent_amount, rent_due_day
- start_date, end_date
- late_fee_percent (padrão: 2%)
- interest_rate_percent (padrão: 1%)
- admin_fee_percent (padrão: 10%)
- brokerage_fee_amount, brokerage_fee_installments
- readjustment_index (igpm/ipca/igp-di)
- readjustment_month, readjustment_day
- auto_readjustment_enabled
- auto_transfer_enabled, auto_transfer_day, auto_transfer_min_amount
- status (active/expiring/expired/cancelled)
```

**Ícones por tipo de imóvel:** Casa, Apartamento, Comercial, Lote, Galpão, Chácara

**Stats exibidos:** Contratos ativos, Receita mensal, Renovações próximas

---

#### 2.2.2 Imóveis (`/imoveis`)

Cadastro e gestão do portfólio de imóveis administrados.

| Funcionalidade | Status | Descrição |
|---|---|---|
| Listagem de imóveis | ⚠️ Mock | Tabela com código, endereço, bairro, cidade, tipo, quartos, banheiros, área, status, proprietário, valor aluguel |
| Cadastrar imóvel | 🔲 Pendente | Formulário completo (tabela `properties` já existe no banco) |
| Editar imóvel | 🔲 Pendente | Alteração de dados cadastrais |
| Filtros e busca | ⚠️ Mock | Busca por endereço/código, filtro por status |

**Campos do imóvel:**
```
- code (obrigatório, único)
- registration_number (matrícula)
- property_type (apartment/house/commercial/land/warehouse/farm)
- address, neighborhood, city, state, zip_code, complement, unit_number, building_name
- owner_id (FK → owners)
- area_m2, bedrooms, bathrooms, parking_spaces, floor_number
- amenities (JSON array)
- purchase_value, current_market_value
- iptu_annual_value, iptu_code
- condominium_fee
- energy_account_number, water_account_number, gas_account_number
- status (available/rented/maintenance/inactive)
- description, notes
```

**Status possíveis:** Disponível, Alugado, Em Manutenção, Inativo  
**Sincronização automática:** Status atualizado via trigger `sync_property_status` quando contrato muda de status.

---

#### 2.2.3 Proprietários (`/proprietarios`)

Cadastro de proprietários dos imóveis com dados bancários para repasse.

| Funcionalidade | Status | Descrição |
|---|---|---|
| Listagem de proprietários | ⚠️ Mock | Tabela com nome, CPF/CNPJ, email, telefone, tipo, quantidade de imóveis |
| Cadastrar proprietário | 🔲 Pendente | Formulário completo (tabela `owners` já existe) |
| Editar proprietário | 🔲 Pendente | Alteração de dados cadastrais e bancários |

**Campos do proprietário:**
```
- name (obrigatório)
- tax_id (CPF/CNPJ, obrigatório)
- owner_type (individual/company)
- email, phone
- address (JSON: rua, número, bairro, cidade, estado, cep)
- bank_code, bank_name, agency, account_number, account_type
- pix_key, pix_type (cpf/cnpj/email/phone/random)
- is_active
- notes
```

---

#### 2.2.4 Inquilinos (`/inquilinos`)

Cadastro de inquilinos com informações de contato e documentação.

| Funcionalidade | Status | Descrição |
|---|---|---|
| Listagem de inquilinos | ⚠️ Mock | Tabela com nome, CPF, email, telefone, contrato ativo |
| Cadastrar inquilino | 🔲 Pendente | Formulário completo (tabela `tenants` já existe) |
| Editar inquilino | 🔲 Pendente | Alteração de dados cadastrais |

**Tabelas relacionadas:**
- `tenants` — dados do inquilino
- `guarantors` — fiadores vinculados ao inquilino

---

### 2.3 Financeiro

#### 2.3.1 Cobranças (`/cobrancas`)

Emissão, controle e acompanhamento de cobranças aos inquilinos.

| Funcionalidade | Status | Descrição |
|---|---|---|
| Listagem unificada | ✅ Backend | Tabs: Todas / Cobranças / Repasses. Tabela com busca, filtro por status, ordenação |
| Criar cobrança | ✅ Parcial | Dialog com: contrato (combobox com busca), tipo, período de referência, data de vencimento, descrição, itens (descrição + valor) com total calculado |
| Detalhes da cobrança | ✅ Backend | Dialog com informações completas, itens e histórico de notificações |
| Registrar pagamento | ✅ Backend | Dialog com: método de pagamento, data, valor pago, confirmação |
| Reemitir cobranças | ✅ Backend | Seleção em lote de cobranças vencidas para reemissão com novos cálculos de multa/juros |
| Reenviar notificação | ✅ Backend | Reenvio de cobrança por email ao inquilino (cria registro em `charge_notifications`) |
| Configurar régua | ✅ Backend | Regras de comunicação automática (canal, template, dias antes/depois do vencimento) |

**Tipos de cobrança:**
- `rent` — Aluguel
- `brokerage_fee` — Taxa de Intermediação
- `admin_fee` — Taxa de Administração
- `utility` — Conta Inclusa
- `late_fee` — Multa
- `interest` — Juros

**Status de pagamento:** `pending` → `overdue` (automático via função SQL) → `paid`

**Campos da cobrança:**
```
- contract_id (FK → contracts)
- charge_type
- reference_period (date)
- due_date
- original_amount, late_fee_amount, interest_amount, total_amount
- payment_status (pending/overdue/paid)
- payment_date, payment_method, payment_confirmation
- description
```

**Itens da cobrança (`charge_items`):**
```
- charge_id (FK → charges)
- description
- amount
- item_type (main/additional)
```

**Stats exibidos:** Total pendente, Total em atraso, Total recebido no mês, Quantidade por status

---

#### 2.3.2 Repasses a Proprietários (`/repasses`)

Cálculo e controle de repasses financeiros aos proprietários.

| Funcionalidade | Status | Descrição |
|---|---|---|
| Listagem de repasses | ⚠️ Mock | Tabela com código, proprietário, imóvel, período, aluguel recebido, taxa admin, valor líquido, data, status |
| Criar repasse manual | ✅ Parcial | Dialog com seleção de contrato e cálculo automático |
| Extrato de repasse | ✅ Parcial | Dialog detalhado com composição (aluguel - admin - intermediação - contas = líquido) |
| Repasses automáticos | ✅ Backend | Edge function + função SQL para processamento em lote |
| Botão de processamento | ✅ Backend | Trigger manual para processar repasses automáticos do período |

**Campos do repasse:**
```
- contract_id (FK → contracts)
- reference_period
- rent_received
- admin_fee
- brokerage_fee
- utilities_paid
- other_deductions, other_additions
- net_amount (calculado)
- transfer_date, transfer_method, transfer_confirmation
- status (pending/completed/cancelled)
- notes
```

**Itens do repasse (`transfer_items`):**
```
- transfer_id (FK → owner_transfers)
- item_type (income/deduction)
- description
- amount
- reference
```

**Cálculo automático:**
```
net_amount = rent_received - admin_fee - brokerage_fee - utilities_paid
```

---

#### 2.3.3 Contas de Consumo (`/contas`)

Gestão de contas bancárias, contas a pagar e transações financeiras.

| Funcionalidade | Status | Descrição |
|---|---|---|
| Contas bancárias | ✅ Backend | Cadastro com banco, agência, conta, tipo, saldo, PIX |
| Contas a pagar | ✅ Backend | Registro de despesas com fornecedor, categoria, vencimento, status |
| Transações | ✅ Backend | Lançamentos de crédito/débito com atualização automática de saldo |
| Registrar pagamento de utility | ✅ Backend | Dialog com tipo, contrato, valor, data, comprovante |
| Pipecash integration | ⚠️ Mock | Saldo e operações via Pipecash |

**Tabelas envolvidas:** `bank_accounts`, `accounts_payable`, `transactions`, `utility_payments`, `cost_centers`

---

#### 2.3.4 Conciliação Bancária (`/conciliacao-bancaria`)

Comparação entre movimentações do sistema e extratos bancários.

| Funcionalidade | Status | Descrição |
|---|---|---|
| Criar conciliação | ✅ Backend | Selecionar conta, período, saldo de abertura/fechamento, saldo do extrato |
| Matching de transações | ✅ Backend | Associar transações do sistema com itens do extrato |
| Aprovação | ✅ Backend | Fluxo de aprovação com registro de quem conciliou e aprovou |

**Status:** `in_progress` → `completed` → `approved`

---

### 2.4 Cobrança / Inadimplência

#### 2.4.1 Gestão de Inadimplência (`/inadimplencia`)

Ferramentas para recuperação de créditos e gestão de devedores.

| Funcionalidade | Status | Descrição |
|---|---|---|
| Listagem de inadimplentes | ⚠️ Mock | Tabela com contrato, inquilino, valor em atraso, dias, último contato, ações realizadas |
| Registrar procedimento de cobrança | ✅ Backend | Dialog com tipo (telefone/email/carta/visita/whatsapp), pessoa contatada, resposta, próxima ação |
| Acionamento de garantia | ✅ Backend | Dialog com tipo de garantia (fiador/seguro/caução), valor, dados do garantidor |
| Rescisão contratual | ✅ Backend | Dialog com tipo (judicial/amigável/desocupação), motivo, devolução de caução, saldo devedor, entrega de chaves |
| Ação judicial | ✅ Backend | Dialog com tipo (despejo/cobrança/execução), número do processo, tribunal, advogado, custas, audiências |
| Negociação de dívida | ✅ Backend | Dialog com valor original, desconto, valor negociado, parcelas, plano de pagamento |

**Tabs:** Inadimplentes / Procedimentos / Garantias / Ações Judiciais

**Procedimentos de cobrança (`collection_procedures`):**
```
- contract_id, charge_id
- procedure_type (phone_call/email/letter/visit/whatsapp)
- contact_date, contacted_person
- response, next_action, next_action_date
- status (pending/in_progress/resolved/escalated)
```

**Negociações (`debt_negotiations`):**
```
- contract_id
- original_amount, discount_amount, negotiated_amount
- installments, first_due_date, payment_plan
- status (proposed/accepted/active/completed/defaulted)
```

---

### 2.5 Relatórios

#### 2.5.1 Relatórios Gerenciais (`/relatorios`)

| Funcionalidade | Status | Descrição |
|---|---|---|
| Cards de relatórios | ⚠️ Mock | Listagem de relatórios disponíveis com descrição |

**Relatórios planejados:**
- Receitas por período
- Inadimplência por contrato
- Desempenho por imóvel
- Fluxo de caixa
- Comparativo mensal
- Ocupação do portfólio

---

#### 2.5.2 Relatórios Fiscais (`/relatorios-fiscais`)

| Funcionalidade | Status | Descrição |
|---|---|---|
| DIMOB | ✅ Backend | Declaração de Informações sobre Atividades Imobiliárias (obrigação anual à Receita Federal) |
| Informe de rendimentos | ✅ Backend | Geração por proprietário/ano com totais de aluguel bruto, taxas, deduções, IR retido, líquido |
| Nota fiscal de serviço (NFS-e) | ✅ Backend | Emissão com cálculo automático de impostos via trigger |
| Calendário fiscal | ✅ Parcial | Visualização de obrigações e prazos fiscais |
| Configurações fiscais | ✅ Backend | Regime tributário, alíquotas padrão, certificado digital |
| Retenções tributárias | ✅ Backend | Registro de retenções (ISS, PIS, COFINS, IR, CSLL, INSS) |

**DIMOB (`dimob_reports` + `dimob_items`):**
```
- reference_year, competence
- total_contracts, total_owners, total_properties, total_rent_amount
- status (draft/generated/submitted/corrected)
- Itens por contrato/propriedade/proprietário/inquilino
```

**NFS-e (`service_invoices`):**
```
- invoice_number, nfse_number, verification_code
- provider (CNPJ, nome, cidade)
- customer (CNPJ/CPF, nome, email, endereço)
- gross_amount, deductions
- ISS, PIS, COFINS, INSS, IR, CSLL (calculados automaticamente)
- total_taxes, net_amount
- status (draft/issued/cancelled)
```

**Alíquotas padrão (`tax_settings`):**
```
- ISS: 2.00%
- PIS: 0.65%
- COFINS: 3.00%
- IR: 1.50%
- CSLL: 1.00%
- INSS: 0.00%
```

---

## 3. Modelo de Dados Completo

### 3.1 Tabelas Principais

| Tabela | Registros Relacionados | Descrição |
|---|---|---|
| `contracts` | charges, owner_transfers, utilities | Contratos de locação |
| `properties` | contracts, documents | Imóveis cadastrados |
| `owners` | contracts, bank_accounts, income_reports | Proprietários |
| `tenants` | contracts, guarantors | Inquilinos |
| `charges` | charge_items, charge_notifications | Cobranças emitidas |
| `owner_transfers` | transfer_items | Repasses a proprietários |

### 3.2 Tabelas Financeiras

| Tabela | Descrição |
|---|---|
| `bank_accounts` | Contas bancárias com saldo automático |
| `transactions` | Movimentações financeiras (crédito/débito) |
| `accounts_payable` | Contas a pagar (despesas) |
| `bank_reconciliations` | Conciliações bancárias |
| `reconciliation_items` | Itens de conciliação |
| `cost_centers` | Centros de custo hierárquicos |

### 3.3 Tabelas de Cobrança/Inadimplência

| Tabela | Descrição |
|---|---|
| `collection_procedures` | Procedimentos de cobrança |
| `guarantee_claims` | Acionamentos de garantia |
| `guarantors` | Fiadores cadastrados |
| `legal_proceedings` | Ações judiciais |
| `debt_negotiations` | Negociações de dívida |
| `contract_terminations` | Rescisões contratuais |

### 3.4 Tabelas Fiscais

| Tabela | Descrição |
|---|---|
| `service_invoices` | Notas fiscais de serviço |
| `tax_settings` | Configurações tributárias |
| `tax_withholdings` | Retenções de impostos |
| `dimob_reports` | Declarações DIMOB |
| `dimob_items` | Itens das declarações DIMOB |
| `income_reports` | Informes de rendimentos |

### 3.5 Tabelas de Suporte

| Tabela | Descrição |
|---|---|
| `documents` | Documentos anexados a entidades |
| `document_types` | Tipos de documento configuráveis |
| `document_signatures` | Assinaturas digitais |
| `notifications` | Notificações do sistema |
| `charge_communication_rules` | Regras da régua de cobrança |
| `charge_notifications` | Histórico de notificações enviadas |
| `audit_logs` | Log de auditoria completo |

### 3.6 Views Materializadas

| View | Descrição |
|---|---|
| `mv_financial_dashboard` | Dados consolidados do dashboard financeiro |
| `mv_contract_delinquency` | Inadimplência por contrato |
| `mv_property_performance` | Desempenho por imóvel |
| `vw_expiring_contracts` | Contratos próximos do vencimento |

---

## 4. Funções de Backend (PostgreSQL)

### 4.1 Funções de Processamento

| Função | Tipo | Descrição |
|---|---|---|
| `process_automatic_transfers(date)` | Batch | Processa repasses automáticos para todos os contratos habilitados no período |
| `calculate_automatic_transfer(uuid, date)` | Cálculo | Calcula valores do repasse: aluguel pago - taxa admin - intermediação - contas |
| `update_contract_status()` | Manutenção | Atualiza contratos expirados automaticamente (end_date < hoje) |
| `update_charges_status()` | Manutenção | Marca cobranças vencidas como "overdue" (due_date < hoje) |
| `refresh_materialized_views()` | Manutenção | Atualiza todas as views materializadas |

### 4.2 Triggers

| Função | Tabela | Evento | Descrição |
|---|---|---|---|
| `update_bank_account_balance()` | transactions | INSERT/UPDATE/DELETE | Atualiza saldo da conta bancária automaticamente |
| `calculate_invoice_taxes()` | service_invoices | INSERT/UPDATE | Calcula impostos da NFS-e com base nas alíquotas configuradas |
| `sync_property_status()` | contracts | UPDATE | Sincroniza status do imóvel (disponível/alugado) com status do contrato |
| `update_next_readjustment_date()` | contracts | UPDATE | Recalcula data do próximo reajuste |
| `update_updated_at_column()` | várias | UPDATE | Atualiza campo `updated_at` automaticamente |

### 4.3 Funções Utilitárias

| Função | Descrição |
|---|---|
| `create_audit_log(...)` | Registra ação no log de auditoria com valores antigos/novos |
| `check_expired_documents()` | Retorna documentos próximos do vencimento (30 dias) |
| `notify_expired_documents()` | Cria notificações para documentos vencendo |

---

## 5. Edge Functions

| Função | Endpoint | Descrição |
|---|---|---|
| `process-automatic-transfers` | POST | Dispara processamento de repasses automáticos. Chama `process_automatic_transfers()` do banco |

---

## 6. Componentes de UI

### 6.1 Componentes Globais

| Componente | Descrição |
|---|---|
| `Layout` | Wrapper com sidebar e área de conteúdo |
| `AppSidebar` | Menu lateral hierárquico com collapsible groups e badges dinâmicos |
| `PageHeader` | Cabeçalho de página com título, descrição e ações |
| `Breadcrumbs` | Navegação contextual |
| `StatsGrid` | Grid de cards de estatísticas |
| `StatCard` | Card individual de estatística com ícone, valor e variação |
| `FilterBar` | Barra de busca e filtros reutilizável |
| `TableScrollContainer` | Container com scroll horizontal para tabelas |
| `EmptyState` | Estado vazio com ícone e mensagem |
| `DrawerSheet` | Dialog responsivo (drawer no mobile, sheet no desktop) |

### 6.2 Dialogs Específicos

| Componente | Módulo | Descrição |
|---|---|---|
| `CreateContractDialog` | Contratos | Formulário de criação de contrato |
| `EditContractDialog` | Contratos | Edição de contrato existente |
| `ContractReadjustmentDialog` | Contratos | Aplicação de reajuste |
| `ReadjustmentHistoryDialog` | Contratos | Histórico de reajustes |
| `ContractRenewalDialog` | Contratos | Renovação de contrato |
| `ContractTerminationDialog` | Inadimplência | Rescisão contratual |
| `ContractUtilitiesDialog` | Contratos | Configurar contas de consumo |
| `ViewContractUtilitiesDialog` | Contratos | Visualizar contas configuradas |
| `CreateChargeDialog` | Cobranças | Criar nova cobrança com itens |
| `ChargeDetailDialog` | Cobranças | Detalhes da cobrança |
| `PaymentDialog` | Cobranças | Registrar pagamento |
| `ReissueChargesDialog` | Cobranças | Reemissão em lote |
| `ConfigureChargesDialog` | Cobranças | Régua de cobrança |
| `OwnerTransferDialog` | Repasses | Criar repasse ao proprietário |
| `TransferStatementDialog` | Repasses | Extrato detalhado do repasse |
| `UtilityPaymentDialog` | Contas | Registrar pagamento de conta |
| `CollectionProcedureDialog` | Inadimplência | Procedimento de cobrança |
| `GuaranteeClaimDialog` | Inadimplência | Acionamento de garantia |
| `LegalProceedingDialog` | Inadimplência | Ação judicial |
| `DebtNegotiationDialog` | Inadimplência | Negociação de dívida |
| `DimobDialog` | Fiscal | Geração DIMOB |
| `IncomeReportDialog` | Fiscal | Informe de rendimentos |
| `ServiceInvoiceDialog` | Fiscal | Emissão de NFS-e |
| `AccountDetailDialog` | Contas | Detalhes da conta bancária |

---

## 7. Hooks Customizados

| Hook | Descrição |
|---|---|
| `useMenuBadges` | Busca contagens do banco para badges do menu lateral (contratos, cobranças pendentes, inadimplentes, repasses, imóveis, proprietários, inquilinos) |
| `useMobile` | Detecta viewport mobile |
| `useToast` | Sistema de notificações toast |

---

## 8. Segurança

### 8.1 Estado Atual

| Item | Status | Observação |
|---|---|---|
| Autenticação | 🔲 Não implementada | Sistema aberto — qualquer pessoa com URL acessa tudo |
| RLS (Row Level Security) | ⚠️ Permissivo | Todas as tabelas usam política `Allow all` — permite tudo |
| Roles de usuário | 🔲 Não implementada | Sem distinção de perfis (admin, operador, visualizador) |
| Audit log | ✅ Implementado | Função `create_audit_log` registra ações |
| SQL Injection | ✅ Protegido | Supabase SDK usa queries parametrizadas |
| Secrets | ✅ Configurados | Chaves armazenadas como secrets do projeto |

### 8.2 Requisitos para Produção

1. **Implementar autenticação** (signup/login com verificação de email)
2. **Criar tabela `user_roles`** com enum (admin/manager/viewer)
3. **Reescrever políticas RLS** vinculando a `auth.uid()` e roles
4. **Usar função `has_role()`** com `SECURITY DEFINER` para evitar recursão
5. **Proteger Edge Functions** com verificação de token

---

## 9. Integrações

| Integração | Status | Descrição |
|---|---|---|
| Pipecash | ⚠️ Mock | Conta digital para recebimentos e pagamentos |
| Email (notificações) | 🔲 Pendente | Envio de cobranças e notificações por email |
| WhatsApp | 🔲 Pendente | Envio de cobranças e lembretes |
| Nota Fiscal Eletrônica | ✅ Estrutura | Dados modelados, integração com prefeitura pendente |
| Receita Federal (DIMOB) | ✅ Estrutura | Dados modelados, transmissão pendente |

---

## 10. Roadmap de Implementação

### Fase 1 — Fundação (Concluída ✅)
- [x] Estrutura de navegação hierárquica
- [x] Modelo de dados completo (34 tabelas)
- [x] Funções SQL de processamento
- [x] CRUD de contratos conectado ao banco
- [x] Cobranças conectadas ao banco
- [x] Badges dinâmicos no menu
- [x] Separação Cobranças vs Repasses

### Fase 2 — Cadastros Base (Próxima 🔴)
- [ ] CRUD completo de Imóveis (conectar ao banco)
- [ ] CRUD completo de Proprietários (conectar ao banco)
- [ ] CRUD completo de Inquilinos (conectar ao banco)
- [ ] Autenticação de usuários (login/signup)
- [ ] Dashboard conectado a dados reais

### Fase 3 — Financeiro Avançado (🟡)
- [ ] Emissão de cobrança antecipada (lote para meses futuros)
- [ ] Conciliação bancária completa
- [ ] Contas a pagar com recorrência
- [ ] Fluxo de caixa projetado

### Fase 4 — Experiência do Usuário (🟢)
- [ ] Busca global no header
- [ ] Wizard multi-step para criação de contrato
- [ ] Páginas de detalhes para imóveis/proprietários/inquilinos
- [ ] Filtros persistentes com localStorage
- [ ] Exportação PDF/Excel
- [ ] Notificações em tempo real

### Fase 5 — Integrações e Produção (🟢)
- [ ] Envio de emails de cobrança
- [ ] Integração WhatsApp
- [ ] Integração NFS-e com prefeitura
- [ ] Transmissão DIMOB
- [ ] Roles e permissões de usuário
- [ ] RLS adequado para produção

---

## 11. Convenções Técnicas

### 11.1 Padrões de Código
- **Linguagem:** TypeScript strict
- **Estilização:** Tailwind CSS com tokens semânticos do design system
- **Componentes UI:** Shadcn/UI com variantes customizadas
- **Estado:** React hooks + TanStack Query para dados do servidor
- **Formulários:** React Hook Form + Zod validation
- **Roteamento:** React Router v6
- **Formatação monetária:** `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })`
- **Formatação de data:** `date-fns` com locale `pt-BR`

### 11.2 Padrões de Banco
- UUIDs como primary keys (`gen_random_uuid()`)
- `created_at` e `updated_at` com `now()` padrão
- Soft delete via campo `status` (não delete físico)
- Triggers com `SECURITY DEFINER` e `search_path` fixo
- Validation triggers ao invés de CHECK constraints para validações temporais

### 11.3 Nomenclatura
- Tabelas: snake_case, plural (`contracts`, `charge_items`)
- Colunas: snake_case (`due_date`, `payment_status`)
- Componentes React: PascalCase (`CreateChargeDialog`)
- Hooks: camelCase com prefixo `use` (`useMenuBadges`)
- Páginas: PascalCase em `/src/pages/`
- Rotas: kebab-case em português (`/conciliacao-bancaria`)
