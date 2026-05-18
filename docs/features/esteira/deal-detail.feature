# lang: pt-BR

Funcionalidade: Detalhe do Negócio (EsteiraDealDetails)
Como um usuário envolvido no funil de negócios
Quero abrir um deal e executar as ações pertinentes ao seu estágio
Para conduzir a negociação até o fechamento

Contexto: Acessar o detalhe de um deal
Dado que estou autenticado com permissão "deals:read"
E acesso "https://app.suitee.com.br/esteira/deals/{id}" (ou abro o painel a partir do Kanban)
Então o painel/rota "EsteiraDealDetails" é renderizado
E vejo o cabeçalho com avatar/inicial do cliente, nome, ID curto (NEG-XXX), tipo (Venda/Locação) e valor em BRL
E vejo as seguintes abas, na ordem:
  | aba         | icone         | badge_significado                                        |
  | Propostas   | FileCheck     | contagem de propostas abertas                            |
  | Partes      | UserPlus      | contagem de partes; alerta se faltam partes primárias    |
  | Documentos  | UploadCloud   | contagem do checklist; alerta se pendentes > 0           |
  | Análise     | ShieldCheck   | status de análise (sem badge numérico)                   |
  | Assinatura  | PenTool       | "X/Y" — X assinantes obrigatórios concluídos             |

# ────────────────────────────────────────────────────────────────────────────
# CARREGAMENTO E ESTADO INICIAL
# ────────────────────────────────────────────────────────────────────────────

@detalhe @loading
Cenário: Skeleton aparece durante o carregamento
Dado que acabei de abrir o detalhe de "DEAL-001"
E o fetch do deal ainda não retornou
Então vejo placeholders de carregamento nos campos
E as abas mostram skeleton em vez de badges

@detalhe @erro @carregar
Cenário: Falha ao carregar detalhes exibe mensagem específica
Dado que abro o detalhe de "DEAL-001"
Quando `fetchDeal("DEAL-001")` falha
Então vejo o painel de erro
E vejo o toast "Não foi possível carregar os detalhes completos."

@detalhe @erro @404
Cenário: Acessar deal inexistente exibe tela "Deal não encontrado"
Dado que acesso "/esteira/deals/inexistente"
Quando o backend retorna 404
Então vejo a tela "Deal não encontrado" com botão "Voltar"

# ────────────────────────────────────────────────────────────────────────────
# ABA "PROPOSTAS"
# ────────────────────────────────────────────────────────────────────────────

@aba @propostas @visualizar
Cenário: Aba "Propostas" lista propostas com status
Dado que abri a aba "Propostas"
Então vejo cada proposta com data, valor proposto, condições e status (Aberta, Aceita, Recusada, Substituída)
E a contagem total aparece no badge da aba

@aba @propostas @editar @admin @gestor @corretor @operacoes
Cenário: Editar parâmetros da proposta abre drawer
Dado que tenho permissão "deals:write"
Quando clico em "Editar parâmetros"
Então o `ProposalSettingsDrawer` abre
E posso alterar valor, condições e prazos

@aba @propostas @cliente-aceita
Cenário: Cliente aceita proposta via Portal e estado atualiza no detalhe
Dado que o cliente aceita uma proposta no Portal
Quando o evento `proposal_update` chega via WebSocket
Então a aba "Propostas" é re-renderizada com o novo status
E o badge da aba atualiza

# ────────────────────────────────────────────────────────────────────────────
# ABA "PARTES"
# ────────────────────────────────────────────────────────────────────────────

@aba @partes @visualizar
Cenário: Aba "Partes" lista os envolvidos com papéis
Dado que abri a aba "Partes"
Então vejo cada parte com nome, papel (CLIENT, TENANT, OWNER, GUARANTOR, etc.) e contato
E vejo um alerta no badge da aba se faltam "partes primárias"

@aba @partes @adicionar @admin @gestor @operacoes
Cenário: Adicionar nova parte ao deal
Dado que tenho permissão "deals:write"
Quando clico em "Adicionar parte"
Então abre o formulário para informar papel, nome e contato
E ao salvar, a parte aparece na lista

@aba @partes @conjuge
Cenário: Faltar cônjuge bloqueia avanço de estágio
Dado que o deal está em "Análise" e o backend exige cônjuge cadastrado
Quando tento avançar para "Contrato"
Então vejo o toast "É necessário cadastrar o cônjuge…"

# ────────────────────────────────────────────────────────────────────────────
# ABA "DOCUMENTOS"
# ────────────────────────────────────────────────────────────────────────────

@aba @documentos @checklist
Cenário: Aba "Documentos" mostra checklist por status
Dado que abri a aba "Documentos"
Então vejo cada item do checklist com status "pending", "rejected" ou "approved"
E o badge da aba mostra contagem total + alerta se pendentes > 0

@aba @documentos @solicitar @admin @gestor @operacoes
Cenário: Solicitar documento marca item como "solicited"
Dado que tenho permissão "deals:write"
Quando clico em "Solicitar" em um item pendente
Então o backend marca `solicited: true`
E o evento `checklist_solicited` é disparado para a parte responsável

@aba @documentos @aprovar @admin @gestor @operacoes
Cenário: Aprovar documento move item para "approved"
Dado que recebi um documento na análise
Quando clico em "Aprovar"
Então o item muda para status "approved"
E o badge da aba é recalculado

@aba @documentos @reprovar @admin @gestor @operacoes
Cenário: Reprovar documento move item para "rejected" com motivo
Dado que recebi um documento que não atende ao checklist
Quando clico em "Reprovar" e informo motivo
Então o item muda para status "rejected"
E o motivo fica visível à parte solicitada

# ────────────────────────────────────────────────────────────────────────────
# ABA "ANÁLISE"
# ────────────────────────────────────────────────────────────────────────────

@aba @analise @visualizar @auditor
Cenário: Aba "Análise" mostra status atual e auditoria
Dado que abri a aba "Análise"
Então vejo o status (Pendente, Aprovada, Reprovada)
E vejo o histórico de quem analisou e quando

@aba @analise @aprovar @admin @gestor @operacoes
Cenário: Aprovar análise exige "deals:approve"
Dado que sou aprovador com "deals:approve"
Quando clico em "Aprovar Análise"
Então o deal avança para "Contrato"
E o histórico registra o aprovador

@aba @analise @reprovar @admin @gestor @operacoes
Cenário: Reprovar análise move deal para "Perdido" com motivo
Dado que sou aprovador com "deals:approve"
Quando clico em "Reprovar Análise (Perdido)"
E informo motivo
Então o deal vai para "Perdido"

# ────────────────────────────────────────────────────────────────────────────
# ABA "ASSINATURA"
# ────────────────────────────────────────────────────────────────────────────

@aba @assinatura @visualizar
Cenário: Aba "Assinatura" mostra signatários e progresso
Dado que abri a aba "Assinatura"
Então vejo a lista de signatários obrigatórios e opcionais
E vejo o badge "X/Y" onde X = assinaram e Y = obrigatórios
E vejo o status do envelope Clicksign (PENDING, FINISHED, REFUSED, CANCELED, EXPIRED)

@aba @assinatura @signed-respect
Cenário: Quando contrato está SIGNED, badge ignora divergência com deal.signers
Dado que `latestContract.status === "SIGNED"`
E `deal.signers` pode estar atrás de webhooks
Então a aba "Assinatura" exibe `contractFullySigned = true`
E o badge mostra "X/X"

@aba @assinatura @sincronizar @admin @gestor @operacoes
Cenário: Botão "Sincronizar status" força refresh do envelope
Dado que tenho permissão "deals:write"
Quando clico em "Sincronizar status"
Então a UI chama `signatureService.getByContract(contract.id)`
E vejo o toast "Status sincronizado."

@aba @assinatura @cancelar @admin @gestor @operacoes
Cenário: Cancelar assinatura em andamento
Dado que o envelope está em PENDING
Quando clico em "Cancelar assinatura" e confirmo
Então a UI chama o endpoint de cancelamento
E vejo o toast "Assinatura cancelada."

@aba @assinatura @adicionar-signer @admin @gestor @operacoes
Cenário: Adicionar signatário a envelope existente
Dado que tenho permissão "deals:write"
Quando adiciono um signatário com método de auth válido
Então vejo o toast "Signatário adicionado ao envelope."

@aba @assinatura @reenviar
Cenário: Reenviar email ao signatário pendente
Dado que um signatário está em PENDING
Quando clico em "Reenviar"
Então a API envia novo convite e registra a tentativa

# ────────────────────────────────────────────────────────────────────────────
# AÇÕES POR ESTÁGIO (CONTEXTUAIS)
# ────────────────────────────────────────────────────────────────────────────

@acoes @por-estagio
Esquema do Cenário: Ações disponíveis no painel mudam por estágio do deal
Dado que o deal está no estágio "<estagio>"
Então vejo as ações "<acoes_principais>"
E as ações exigem as permissões "<permissoes>"
Exemplos:
  | estagio        | acoes_principais                                                                              | permissoes                              |
  | Em Negociação  | Editar parâmetros, Avançar para Proposta, Marcar como Perdido                                  | deals:write                             |
  | Proposta       | Ver prévia, Editar proposta, Avançar para Análise, Voltar para Negociação, Marcar como Perdido | deals:write                             |
  | Análise        | Editar análise, Aprovar Análise, Reprovar Análise                                              | deals:write + deals:approve para aprovar|
  | Contrato       | Editar contrato, Sincronizar status, Concluir Negócio, Cancelar (Perdido)                      | deals:write                             |
  | Concluído      | Editar registro, Arquivar Negócio                                                              | deals:write + deals:delete para arquivar|
  | Perdido        | Reativar Negócio, Excluir Definitivamente                                                      | deals:write + deals:delete para excluir |

# ────────────────────────────────────────────────────────────────────────────
# RESPONSIVO E LAYOUT
# ────────────────────────────────────────────────────────────────────────────

@responsivo @mobile
Cenário: Em mobile, labels das abas ocultam (apenas ícones)
Dado que estou em viewport menor que sm
Então cada aba mostra apenas o ícone (className "hidden sm:inline" oculta o texto)

@responsivo @expandir
Cenário: Painel pode ser expandido para tela cheia
Dado que abri o painel `EsteiraDealDetails` (defaultSize "4xl")
Quando clico no botão de expandir
Então o painel passa para `expandedSize "full"` ocupando toda a tela

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES (RESUMO)
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor vê tudo em modo leitura
Dado que sou auditor (apenas "deals:read" + "system:view_audit_trail")
Então não vejo botões de edição em nenhuma aba
E posso abrir "Histórico de Alterações" do deal

@permissoes @corretor @analise
Cenário: Corretor vê aba "Análise" mas não consegue aprovar
Dado que sou corretor (sem "deals:approve")
Quando abro a aba "Análise"
Então os botões "Aprovar Análise" e "Reprovar Análise" ficam ocultos via `<Can>`

@permissoes @cliente
Cenário: Cliente é redirecionado ao tentar acessar URL admin de deal
Dado que estou autenticado como cliente
Quando acesso "/esteira/deals/123"
Então sou redirecionado para "/portal/login" (área isolada do cliente)

# ────────────────────────────────────────────────────────────────────────────
# AUDITORIA E HISTÓRICO
# ────────────────────────────────────────────────────────────────────────────

@audit @historico
Cenário: Histórico de alterações do deal mostra autor e timestamp
Dado que tenho permissão "system:view_audit_trail"
Quando abro "Histórico de Alterações" pelo menu do deal
Então o painel "AuditTrailPanel" abre com `entityType="deal"` e `entityId` correto
E vejo entries cronológicas com diff de campos

@audit @timeline
Cenário: Cada checklist item solicitado aparece na timeline interna
Dado que solicitei um documento na aba "Documentos"
Então a timeline integrada (via `dealChecklists[dealId]`) registra o evento
E mostra autor + timestamp

# ────────────────────────────────────────────────────────────────────────────
# ERROS DE REDE
# ────────────────────────────────────────────────────────────────────────────

@erro @rede
Cenário: Falha de rede ao salvar mostra toast com retry
Dado que edito um campo no painel
Quando o PATCH /deals/{id} falha por rede
Então vejo um toast de erro com botão "Tentar novamente"
E o valor anterior fica preservado no formulário
