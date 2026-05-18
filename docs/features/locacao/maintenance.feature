# lang: pt-BR

Funcionalidade: Manutenção e Vistorias
Como gestor, corretor ou operações
Quero registrar e acompanhar manutenções e vistorias dos imóveis
Para manter o portfólio em bom estado e cumprir obrigações contratuais

Contexto: Acessar a fila de manutenção
Dado que estou autenticado com permissão "rentals:inspect"
E acesso "https://app.suitee.com.br/manutencao"
Então vejo o título "Manutenção"
E vejo o subtítulo "Gerencie ordens de serviço, integre com atendimento e lance cobranças no financeiro"
E vejo os botões "Atualizar", "Histórico" e "Nova Solicitação" no header

# ────────────────────────────────────────────────────────────────────────────
# KPIs
# ────────────────────────────────────────────────────────────────────────────

@kpis
Cenário: 4 KPIs aparecem no topo
Dado que a página foi carregada
Então vejo os KPIs:
  | kpi                  | fonte           | icone        | cor                     |
  | Total de Solicitações| kpis.total      | Wrench       | neutro                  |
  | Em Análise           | kpis.emAnalise  | Clock        | status-warning-soft     |
  | Em Andamento         | kpis.emAndamento| AlertCircle  | primary-100             |
  | Concluídas           | kpis.concluidas | CheckCircle2 | status-ok-soft          |

# ────────────────────────────────────────────────────────────────────────────
# ABAS
# ────────────────────────────────────────────────────────────────────────────

@abas
Esquema do Cenário: 3 abas filtram por tipo de OS
Quando clico na aba "<aba>"
Então `activeTab` muda e a tabela mostra apenas itens com `type === "<filtro>"`
Exemplos:
  | aba          | filtro        |
  | Todas        | (sem filtro)  |
  | Manutenções  | manutencao    |
  | Vistorias    | vistoria      |

# ────────────────────────────────────────────────────────────────────────────
# BUSCA
# ────────────────────────────────────────────────────────────────────────────

@busca
Cenário: Buscar por ID, imóvel ou solicitante
Dado que o campo de busca tem placeholder "Buscar por ID, imóvel ou solicitante..."
Quando digito um termo
Então a tabela filtra por `id`, `property_title` ou `requester`

# ────────────────────────────────────────────────────────────────────────────
# TABELA E STATUS
# ────────────────────────────────────────────────────────────────────────────

@tabela @colunas
Cenário: Tabela desktop tem 6 colunas + botões
Então vejo:
  | coluna             | conteudo                                              |
  | Ticket             | ícone de prioridade + ID + Data de criação            |
  | Tipo/Categoria     | ícone (Wrench/ClipboardCheck) + Tipo + Categoria      |
  | Imóvel/Contrato    | título do imóvel + id do contrato                     |
  | Solicitante        | nome + profile (Inquilino/Proprietário/Sistema)       |
  | Status             | badge colorido                                        |
  | Ações              | 4 botões de integração                                |

@tabela @status
Esquema do Cenário: Status do ticket tem cor adequada
Dado que o ticket está com status "<status>"
Então o badge tem cor "<cor>"
Exemplos:
  | status         | cor                              |
  | Em Análise     | bg-status-warning-soft           |
  | Em Andamento   | bg-primary-100 text-primary-800  |
  | Concluído      | bg-status-ok-soft                |
  | Cancelado      | bg-status-critical-soft          |

@tabela @prioridade
Esquema do Cenário: Ícone de prioridade indica urgência
Dado que o ticket está com prioridade "<prioridade>"
Então o ícone é "<icone>" com cor "<cor>"
Exemplos:
  | prioridade | icone        | cor          |
  | Alta       | AlertCircle  | vermelho     |
  | Média      | Clock        | amarelo      |
  | Baixa      | CheckCircle2 | verde        |

# ────────────────────────────────────────────────────────────────────────────
# AÇÕES POR LINHA (4 BOTÕES)
# ────────────────────────────────────────────────────────────────────────────

@acoes @chat
Cenário: Botão MessageSquare abre modal de atendimento
Quando clico no ícone MessageSquare
Então `openModal('chat', item)` é chamado
E o modal "Atendimento Integrado" abre

@acoes @agendamento
Cenário: Botão Calendar abre modal de agendamento
Quando clico no ícone Calendar
Então `openModal('agendamento', item)` é chamado

@acoes @cobranca
Cenário: Botão DollarSign abre modal de cobrança financeira
Quando clico no ícone DollarSign
Então `openModal('cobranca', item)` é chamado

@acoes @historico
Cenário: Botão History abre audit trail
Quando clico no ícone History
Então `setAuditEntityId(item.id)` é chamado
E o `AuditTrailPanel` abre com `entityType="ticket"`

# ────────────────────────────────────────────────────────────────────────────
# MODAL: NOVA SOLICITAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@modal @nova @admin @gestor @corretor @operacoes
Cenário: Abrir "Nova Solicitação"
Dado que tenho permissão "rentals:inspect"
Quando clico em "Nova Solicitação"
Então o modal abre com:
  | bloco                                   |
  | Header "Nova Solicitação"               |
  | Subtítulo "Criar OS ou agendar Vistoria"|

@modal @nova @campos
Cenário: Campos do formulário "Nova Solicitação"
Então vejo:
  | campo                | tipo                  | obrigatorio |
  | Tipo                 | select (Manutenção/Vistoria) | sim         |
  | Prioridade           | select (Baixa/Média/Alta)    | sim         |
  | Categoria/Serviço    | text (placeholder "Ex: Elétrica, Hidráulica, Pintura...") | sim |
  | Imóvel Referência    | PropertyPicker        | sim         |
  | Contrato Referência  | Popover search        | não         |
  | Perfil Solicitante   | select (Inquilino/Proprietário/Sistema) | sim |
  | Nome Solicitante     | Popover search (leads com isClient=true) | sim |
  | Descrição Problema   | textarea              | sim         |

@modal @nova @submit
Cenário: Submeter "Nova Solicitação" cria ticket
Dado que preenchi todos os campos obrigatórios
Quando clico em "Criar Solicitação"
Então `addTicket({...})` é chamado
E o modal fecha
E o ticket aparece na lista

@modal @nova @cancelar
Cenário: Cancelar fecha sem criar ticket
Quando clico em "Cancelar"
Então o modal fecha sem chamar `addTicket`

# ────────────────────────────────────────────────────────────────────────────
# MODAL: CHAT / ATENDIMENTO
# ────────────────────────────────────────────────────────────────────────────

@modal @chat
Cenário: Modal de atendimento exibe histórico de mensagens
Quando abro o modal "Atendimento Integrado"
Então vejo histórico em bubbles
E vejo o composer com botões "Paperclip" (anexar) e "Send"

@modal @chat @enviar
Cenário: Enviar mensagem adiciona ao histórico
Dado que digito uma mensagem
Quando clico em "Send"
Então a mensagem é adicionada e enviada

# ────────────────────────────────────────────────────────────────────────────
# MODAL: COBRANÇA
# ────────────────────────────────────────────────────────────────────────────

@modal @cobranca @abrir
Cenário: Modal de cobrança mostra info da integração financeira
Quando abro o modal "Integração Financeira"
Então vejo info box "Lançamento de Cobrança — Defina quem será responsável..."

@modal @cobranca @campos
Cenário: Campos do modal de cobrança
Então vejo:
  | campo                       | tipo                       | obrigatorio |
  | Valor do Serviço            | money (formatMoneyBR)       | sim         |
  | Responsabilidade Financeira | radio (3 opções)            | sim         |
  | Descrição na Fatura         | text                       | sim         |

@modal @cobranca @responsabilidade
Esquema do Cenário: Responsabilidade financeira define destino da cobrança
Quando seleciono "<opcao>"
Então o destino é "<destino>"
Exemplos:
  | opcao                       | destino                                      |
  | Cobrar do Inquilino         | adicionar ao próximo boleto do inquilino     |
  | Descontar do Proprietário   | deduzir no repasse automático                |
  | Cobrança Avulsa             | gerar link de pagamento/Pix avulso           |

@modal @cobranca @submit
Cenário: Submeter cobrança lança transação no financeiro
Dado que preenchi todos os campos
Quando clico em "Lançar no Financeiro"
Então `handleCreateCobranca()` é chamado
E `addTransaction({type: 'despesa', ...})` registra o lançamento

# ────────────────────────────────────────────────────────────────────────────
# MODAL: AGENDAMENTO
# ────────────────────────────────────────────────────────────────────────────

@modal @agendamento
Cenário: Modal de agendamento mostra contrato vinculado
Quando abro o modal "Gestão da Locação"
Então vejo o info box com contrato vinculado
E o botão "Ver Contrato" abre o detalhe

@modal @agendamento @campos
Cenário: Campos do agendamento
Então vejo:
  | campo                         | tipo                | obrigatorio |
  | Profissional/Fornecedor       | select              | sim         |
  | Data Agendada                 | date                | sim         |
  | Horário                       | time                | sim         |
  | Instruções p/ Fornecedor      | textarea            | não         |
  | Notificar via WhatsApp        | checkbox            | não         |

@modal @agendamento @submit
Cenário: Confirmar agendamento muda status para "Em Andamento"
Dado que preenchi os campos
Quando clico em "Confirmar Agendamento"
Então `updateTicket(selectedItem.id, {status: 'Em Andamento'})` é chamado
E o modal fecha

# ────────────────────────────────────────────────────────────────────────────
# CARDS MOBILE
# ────────────────────────────────────────────────────────────────────────────

@mobile @cards
Cenário: Em mobile cada ticket vira card
Dado que estou em viewport pequeno
Então o ticket aparece como card com:
  | bloco                           |
  | ID + Status badge no topo       |
  | Tipo • Categoria                |
  | Imóvel, Contract ID              |
  | Solicitante • Profile           |
  | Data criação                    |
  | 4 botões ação (Chat, Agendamento, Cobrança, Histórico) |

# ────────────────────────────────────────────────────────────────────────────
# ESTADOS
# ────────────────────────────────────────────────────────────────────────────

@loading
Cenário: 3 skeleton rows aparecem durante carregamento

@vazio
Cenário: Sem tickets exibe empty state
Dado que `tickets` retorna vazio
Então vejo "Nenhuma solicitação encontrada."

@erro @rede
Cenário: Falha no carregamento mostra retry
Dado que `reloadTickets` falha
Então vejo botão "Tentar novamente"

# ────────────────────────────────────────────────────────────────────────────
# AUDITORIA
# ────────────────────────────────────────────────────────────────────────────

@audit @entityId
Cenário: Histórico de ticket específico
Dado que tenho permissão "system:view_audit_trail"
Quando clico no botão History de uma linha
Então o painel abre com `entityId={ticket.id}` e `entityType="ticket"`

@audit @todos
Cenário: Histórico geral de manutenções
Quando clico em "Histórico" no header
Então o painel abre com `entityId="__all_tickets__"`

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor vê lista mas sem ações de edição
Dado que sou auditor (sem "rentals:write" nem "rentals:inspect")
Então os botões "Nova Solicitação", "Chat", "Agendamento" e "Cobrança" ficam ocultos
E o botão "Histórico" continua disponível

@permissoes @financeiro
Cenário: Financeiro vê manutenção em leitura para fins de custo
Dado que sou financeiro
Então vejo tudo mas não consigo criar OS

@permissoes @marketing @cliente @parceiro
Cenário: Perfis sem "rentals:inspect" são redirecionados
Dado que sou marketing, cliente ou parceiro
Quando acesso "/manutencao"
Então sou redirecionado para "/access-denied"

# ────────────────────────────────────────────────────────────────────────────
# REFRESH
# ────────────────────────────────────────────────────────────────────────────

@refresh
Cenário: Botão "Atualizar" recarrega lista
Quando clico em "Atualizar"
Então `reloadTickets()` é chamado
E os tickets são re-buscados
