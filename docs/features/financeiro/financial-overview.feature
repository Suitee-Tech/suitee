# lang: pt-BR

Funcionalidade: Painel Financeiro
Como um usuário responsável pelo financeiro da imobiliária
Quero acompanhar cobranças, repasses, contas, conciliação e lançamentos
Para manter o caixa em dia e dar visibilidade aos stakeholders

Contexto: Acessar o painel financeiro
Dado que estou autenticado com permissão "finance:read"
E acesso "https://app.suitee.com.br/financeiro"
Então vejo o título da página e KPIs no topo
E vejo as 5 abas principais:
  | aba         |
  | Cobranças   |
  | Repasses    |
  | Contas      |
  | Conciliação |
  | Lançamentos |

# ────────────────────────────────────────────────────────────────────────────
# KPIs DO TOPO
# ────────────────────────────────────────────────────────────────────────────

@kpis @visualizar
Cenário: 4 KPIs principais aparecem no topo
Dado que a página foi carregada
Então vejo os KPIs com valores formatados em BRL:
  | kpi                | fonte                                 |
  | Total Receitas     | soma de transactions tipo "receita"   |
  | Comissões Geradas  | soma de comissões dos deals fechados  |
  | Pendentes          | cobranças com status PENDING/OVERDUE  |
  | Contratos Ativos   | count de contratos ACTIVE/SIGNED      |

@kpis @loading
Cenário: Skeleton aparece nos KPIs enquanto carregam
Dado que acabei de acessar "/financeiro"
E as queries de cobranças/repasses ainda não retornaram
Então vejo placeholders animados em cada KPI

# ────────────────────────────────────────────────────────────────────────────
# ABA "COBRANÇAS"
# ────────────────────────────────────────────────────────────────────────────

@cobrancas @listar
Cenário: Listar cobranças com tabela responsiva
Dado que estou na aba "Cobranças"
Então vejo a tabela com colunas:
  | coluna              |
  | Contrato            |
  | Valor               |
  | Vencimento          |
  | Status              |
  | Data Pagamento      |
  | Método Pagamento    |
  | Ações               |
E em viewport menor vejo cards equivalentes

@cobrancas @filtros @status
Esquema do Cenário: Filtrar cobranças por status
Dado que estou na aba "Cobranças"
Quando seleciono "<status>" no dropdown
Então apenas cobranças com aquele status aparecem
E o badge tem a cor correspondente
Exemplos:
  | status     | cor                                |
  | Todos      | sem filtro                         |
  | Pendente   | bg-status-warning-soft             |
  | Pago       | bg-status-ok-soft                  |
  | Atrasado   | bg-status-critical-soft            |

@cobrancas @busca
Cenário: Buscar cobrança por contrato
Dado que estou na aba "Cobranças"
Quando digito o ID do contrato no campo de busca
Então apenas cobranças vinculadas àquele contrato aparecem

@cobrancas @nova @admin @financeiro @operacoes
Cenário: Criar nova cobrança via NovaCobrancaModal
Dado que tenho permissão "finance:write"
Quando clico em "Nova Cobrança"
Então o `NovaCobrancaModal` abre com os campos obrigatórios:
  | campo            | tipo    | obrigatorio |
  | Contrato         | select  | sim         |
  | Valor            | money   | sim         |
  | Vencimento       | date    | sim         |
  | Tipo             | select  | sim         |
  | Descrição        | text    | não         |
  | Mês de Referência| month   | não         |
E o seletor "Tipo" lista: RENT, MAINTENANCE, CONDOMINIO, IPTU, FEE, OTHER

@cobrancas @nova @validacao
Esquema do Cenário: Validações bloqueiam criação de cobrança
Dado que o `NovaCobrancaModal` está aberto
Quando submeto com "<problema>"
Então vejo a mensagem "<mensagem>"
E nenhuma chamada é feita
Exemplos:
  | problema                     | mensagem                                                |
  | contrato_vazio               | Selecione um contrato ou negócio antes de prosseguir.   |
  | valor_zero_ou_negativo       | O valor deve ser maior que zero.                        |
  | campos_obrigatorios_vazios   | Preencha os campos obrigatórios                         |

@cobrancas @nova @sucesso
Cenário: Submissão bem-sucedida exibe toast e fecha modal
Dado que preenchi o `NovaCobrancaModal` com dados válidos
Quando clico em "Criar Cobrança"
Então `POST /charges` é chamado via `chargeService.create()`
E vejo o toast "Cobrança criada com sucesso"
E o modal fecha
E a nova cobrança aparece na tabela

@cobrancas @nova @erro
Cenário: Falha ao criar cobrança mostra toast de erro
Dado que `POST /charges` falha
Então vejo o toast "Erro ao criar cobrança"
E o modal permanece aberto preservando os dados

@cobrancas @rascunho-localstorage
Cenário: Rascunho de cobrança é restaurado automaticamente
Dado que comecei a preencher o `NovaCobrancaModal` e fechei sem salvar
Quando reabro o modal
Então vejo o toast "Rascunho restaurado"
E os campos vêm pré-preenchidos com o rascunho do localStorage

@cobrancas @marcar-pago @admin @financeiro @operacoes
Cenário: Marcar cobrança como paga via MarkPaidModal
Dado que tenho permissão "finance:write"
Quando clico em "Marcar Pago" numa cobrança PENDING
Então o `MarkPaidModal` abre com campos:
  | campo            | tipo    | obrigatorio |
  | Método Pagamento | select  | sim         |
  | Valor Pago       | money   | sim         |
Quando submeto com dados válidos
Então `POST /charges/:id/pay` é chamado
E vejo o toast "Pagamento registrado com sucesso"
E o status da cobrança muda para "Pago"

@cobrancas @notificar
Cenário: Enviar lembrete para cobrança pendente
Dado que uma cobrança está em status "Pendente"
Quando clico em "Notificar"
Então `POST /charges/:id/notify` é chamado
E vejo um toast confirmando o envio

# ────────────────────────────────────────────────────────────────────────────
# ABA "REPASSES"
# ────────────────────────────────────────────────────────────────────────────

@repasses @listar
Cenário: Listar repasses com valores e descontos
Dado que estou na aba "Repasses"
Então vejo cada repasse com: Contrato, Mês, Valor Bruto, Taxa Admin, IRRF, Outros Descontos, Repasse Líquido, Status

@repasses @filtros
Esquema do Cenário: Filtrar repasses por status
Quando seleciono "<status>"
Então a tabela mostra apenas repasses naquele estado
Exemplos:
  | status     |
  | Todos      |
  | Pendente   |
  | Aprovado   |
  | Processado |

@repasses @novo @admin @financeiro
Cenário: Criar repasse via NovoRepasseModal
Dado que tenho permissão "finance:write"
Quando clico em "Novo Repasse"
Então o `NovoRepasseModal` abre com campos:
  | campo             | tipo    | obrigatorio |
  | Contrato          | select  | sim         |
  | Mês               | month   | sim         |
  | Valor Bruto       | money   | sim         |
  | Taxa Admin        | money   | não         |
  | IRRF              | money   | não         |
  | Outros Descontos  | money   | não         |
E o "Repasse Líquido" é calculado em tempo real: bruto - admin - IRRF - outros

@repasses @novo @sucesso
Cenário: Repasse criado com sucesso
Dado que preenchi o modal com dados válidos
Quando clico em "Agendar Repasse"
Então `POST /transfers` é chamado via `transferService.create()`
E vejo o toast "Repasse agendado com sucesso"

@repasses @aprovar @admin @gestor @financeiro
Cenário: Aprovar repasse exige permissão específica
Dado que um repasse está em "Pendente"
E tenho permissão "finance:approve_transfer"
Quando clico em "Aprovar"
Então `POST /transfers/:id/approve` é chamado
E o status passa para "Aprovado"

@repasses @processar @admin @financeiro
Cenário: Processar repasse aprovado dispara transferência
Dado que um repasse está em "Aprovado"
Quando clico em "Processar"
Então `POST /transfers/:id/process` é chamado
E o status passa para "Processado"
E posso baixar o comprovante via `GET /transfers/:id/receipt`

@repasses @bloqueio @operacoes
Cenário: Operações pode criar/editar repasses mas não aprovar
Dado que sou operações (sem "finance:approve_transfer")
Então o botão "Aprovar" fica oculto via `<Can>`

# ────────────────────────────────────────────────────────────────────────────
# ABA "CONTAS"
# ────────────────────────────────────────────────────────────────────────────

@contas @listar
Cenário: Aba "Contas" lista contas bancárias da empresa
Dado que estou na aba "Contas"
Então vejo banco, agência, conta, saldo e tipo
E posso editar dados se tenho permissão "finance:write"

# ────────────────────────────────────────────────────────────────────────────
# ABA "CONCILIAÇÃO"
#
# NOTA (FIN-E2E-35): os cenários de importação de extrato (OFX/CSV) e matching
# automático abaixo descrevem funcionalidade NÃO implementada. O fluxo atual é
# manual: cobranças são marcadas como pagas via /pay ou reconciliação manual.
# ────────────────────────────────────────────────────────────────────────────

@conciliacao @importar @admin @financeiro
Cenário: Importar extrato bancário em OFX ou CSV
Dado que estou na aba "Conciliação"
Quando faço upload de arquivo OFX ou CSV
Então a UI mostra cada lançamento com candidato a matching (cobrança/repasse)

@conciliacao @matching
Cenário: Sistema sugere matching automático
Dado que importei um extrato
Quando há lançamentos com valor/data próximos a uma cobrança pendente
Então a UI sugere o matching e exibe % de confiança

@conciliacao @confirmar @admin @financeiro
Cenário: Confirmar matching marca cobrança como paga
Dado que confirmo um matching sugerido
Quando submeto
Então a cobrança é marcada como "Pago" com data e método derivados do extrato

@conciliacao @divergencia
Cenário: Lançamento sem matching fica em pendência
Dado que um lançamento do extrato não tem cobrança correspondente
Então ele aparece em "Pendente de conciliação" para revisão manual

# ────────────────────────────────────────────────────────────────────────────
# ABA "LANÇAMENTOS"
# ────────────────────────────────────────────────────────────────────────────

@lancamentos @listar
Cenário: Aba "Lançamentos" mostra histórico unificado
Dado que estou na aba "Lançamentos"
Então vejo receitas, comissões e repasses com distribuição por participantes
E vejo filtro de período (dateFrom, dateTo)

@lancamentos @criar @admin @financeiro
Cenário: Adicionar lançamento manual (receita ou despesa)
Dado que tenho permissão "finance:write"
Quando clico em "Novo Lançamento"
Então abre modal pedindo: tipo, categoria, valor, data, descrição

@lancamentos @anexo
Cenário: Anexar comprovante ao lançamento
Dado que estou criando um lançamento manual
Quando faço upload de comprovante
Então o anexo fica vinculado ao lançamento

# ────────────────────────────────────────────────────────────────────────────
# EXPORTAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@exportar @admin @gestor @financeiro @operacoes @auditor
Cenário: Exportar relatório financeiro abre ExportReportModal
Dado que tenho permissão "finance:export"
Quando clico em "Exportar"
Então o `ExportReportModal` abre com opções de formato (CSV, XLSX)
E posso escolher o período exportado

# ────────────────────────────────────────────────────────────────────────────
# AUDIT TRAIL
# ────────────────────────────────────────────────────────────────────────────

@audit @entityId
Cenário: Histórico de cobrança ou repasse abre painel de audit trail
Dado que tenho permissão "system:view_audit_trail"
Quando clico no ícone de histórico de uma linha
Então `setAuditEntityId(id)` e `setAuditEntityLabel(label)` são chamados
E o `AuditTrailPanel` abre com os filtros corretos

@audit @auditor
Cenário: Auditor vê painel em modo leitura
Dado que sou auditor (sem "finance:write" nem "finance:approve_transfer")
Então não vejo botões "Nova Cobrança", "Novo Repasse", "Aprovar" nem "Processar"
E posso abrir o AuditTrailPanel normalmente

# ────────────────────────────────────────────────────────────────────────────
# ESTADOS E ERROS
# ────────────────────────────────────────────────────────────────────────────

@erro @carregar
Cenário: Falha ao carregar faturas exibe toast
Dado que `chargeService.list()` falha
Então vejo o toast "Erro ao carregar faturas"
E a tabela mostra estado de erro com botão "Tentar novamente"

@erro @rede
Cenário: Falha de rede ao salvar mostra retry preservando dados
Dado que estou criando uma cobrança
E a requisição POST falha por rede
Então vejo toast de erro
E o modal mantém os dados preenchidos

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES (RESUMO)
# ────────────────────────────────────────────────────────────────────────────

@permissoes @bloqueios
Esquema do Cenário: Perfil sem permissão tem botão oculto
Dado que sou perfil "<perfil>"
Então o botão "<botao>" fica oculto via `<Can permission="<permissao>">`
Exemplos:
  | perfil      | botao              | permissao                |
  | auditor     | Nova Cobrança      | finance:write            |
  | auditor     | Novo Repasse       | finance:write            |
  | auditor     | Aprovar Repasse    | finance:approve_transfer |
  | operacoes   | Aprovar Repasse    | finance:approve_transfer |
  | corretor    | (acesso à página)  | finance:read             |
  | marketing   | (acesso à página)  | finance:read             |
  | cliente     | (acesso à página)  | finance:read             |
  | parceiro    | (acesso à página)  | finance:read             |
