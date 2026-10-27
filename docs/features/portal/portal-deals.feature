# lang: pt-BR

Funcionalidade: Negociações e Interesses no Portal
Como cliente ou parceiro do Portal
Quero acompanhar o progresso de cada negócio e meus interesses
Para responder ações pendentes e ver próximos passos

Contexto: Acessar negociações no portal
Dado que estou autenticado no Portal
E acesso "/portal/deals/{id}" (detalhe) ou "/portal/leads" (interesses)

@multitenant @parties
Cenário: Negócio de outra imobiliária aparece com isolamento
Dado que sou parte em um negócio da imobiliária A
E também sou parte em um negócio da imobiliária B
E tenho um lead de locação na imobiliária C
Quando o portal carrega meus negócios
Então vejo os negócios de A e B, mesmo que ainda não exista signatário
E cada negócio mantém tenant_id, imobiliária, imóvel e papel corretos
E um negócio em que não sou parte não aparece
E os dados de imóvel, financeiro e agenda são lidos no tenant do negócio, sem misturar imobiliárias
E a lista é ordenada do negócio mais recente para o mais antigo

# ════════════════════════════════════════════════════════════════════════════
# PARTE 1 — /portal/deals/:id (PortalDealDetail.tsx)
# ════════════════════════════════════════════════════════════════════════════

@deal @header
Cenário: Header sticky com botão voltar, título e badge de papel
Dado que abri o detalhe de um deal
Então vejo o botão de voltar
E vejo o título "Minha transação"
E vejo o badge com meu papel (Inquilino, Comprador, Proprietário, Fiador/Avalista, Testemunha)
E vejo a localização

@deal @resumo
Cenário: Card resumo mostra imóvel + status
Então vejo um card com:
  | elemento                              |
  | imagem pequena (60×60)                |
  | endereço                              |
  | status "Em andamento" com dot verde   |

@deal @stepper
Cenário: DealStageStepper percorre 5 estágios
Então vejo o stepper:
  | estagio       |
  | NEGOTIATION   |
  | PROPOSAL      |
  | ANALYSIS      |
  | CONTRACT      |
  | CONVERTED     |
E cada um mostra: círculo (completed=check, current=dot, future=empty), chevron, timestamp

# ────────────────────────────────────────────────────────────────────────────
# ESTÁGIO NEGOTIATION
# ────────────────────────────────────────────────────────────────────────────

@negotiation @descricao
Cenário: Estágio "Em Negociação" mostra resumo de visitas
Dado que o deal está em NEGOTIATION
Então vejo o texto "Sua transação iniciou. Abaixo você pode conferir as visitas agendadas."

@negotiation @agendar @botao
Cenário: Botão "Agendar visita" disponível
Então vejo o botão "Agendar visita" (azul)
Quando clico
Então o `AppointmentPickerDialog` abre

@negotiation @visitas @lista
Cenário: Listar visitas agendadas
Dado que existem appointments
Então cada item mostra ícone Clock + título + data/hora + status

@negotiation @visitas @vazio
Cenário: Sem visitas exibe empty state
Dado que não há appointments
Então vejo "Nenhuma visita agendada."

# ────────────────────────────────────────────────────────────────────────────
# ESTÁGIO PROPOSAL
# ────────────────────────────────────────────────────────────────────────────

@proposal @card
Cenário: Card "Proposta Atual" exibe dados
Dado que o deal está em PROPOSAL
Então vejo um card com:
  | campo     |
  | Valor     |
  | Pagamento |
  | Status    |

@proposal @status
Esquema do Cenário: Badges de status da proposta
Dado que a proposta tem status "<status_raw>"
Então vejo o badge "<label>"
Exemplos:
  | status_raw      | label          |
  | DRAFT           | Rascunho       |
  | SENT            | Enviada        |
  | ACCEPTED        | Aceita         |
  | REJECTED        | Rejeitada      |
  | COUNTER_OFFER   | Contraproposta |

@proposal @aceitar @sucesso
Cenário: Aceitar proposta SENT/COUNTER_OFFER
Dado que a proposta está em SENT
Quando clico em "Aceitar"
Então `portalService.acceptProposal(dealId, proposalId)` é chamado
E vejo o toast "Proposta aceita! A imobiliária será notificada."

@proposal @aceitar @erro
Cenário: Falha ao aceitar mostra toast
Dado que a operação falha
Então vejo o toast "Erro ao aceitar proposta."

@proposal @contraproposta @abrir
Cenário: "Contraproposta" abre dialog de motivo
Quando clico em "Contraproposta"
Então um dialog abre com:
  | campo                  | placeholder                              |
  | Valor da contraproposta| R$ 0,00 (opcional)                       |
  | Motivo/contraproposta  | Digite o motivo ou sua contraproposta... |

@proposal @contraproposta @validacao
Cenário: Submeter sem motivo é bloqueado
Dado que deixei o campo "Motivo" vazio
Quando clico em enviar
Então vejo o toast "O motivo é obrigatório."

@proposal @contraproposta @sucesso
Cenário: Enviar contraproposta com sucesso
Dado que preenchi o motivo
Quando submeto
Então `portalService.rejectProposal(dealId, proposalId, reason, counterValue)` é chamado
E vejo o toast "Contraproposta enviada com sucesso."

@proposal @historico
Cenário: Histórico de propostas em ordem reversa
Então vejo a seção "Histórico" listando propostas anteriores

# ────────────────────────────────────────────────────────────────────────────
# ESTÁGIO ANALYSIS
# ────────────────────────────────────────────────────────────────────────────

@analysis @checklist
Cenário: Checklist por categoria
Dado que o deal está em ANALYSIS
Então vejo itens agrupados por categoria:
  | categoria  |
  | financeiro |
  | pessoal    |
  | imovel     |
  | juridico   |
  | outros     |

@analysis @item @status
Esquema do Cenário: Status do item do checklist tem ícone próprio
Dado que um item está em status "<status>"
Então vejo o ícone "<icone>" com cor "<cor>"
Exemplos:
  | status    | icone         | cor      |
  | approved  | CheckCircle2  | verde    |
  | uploaded  | Clock         | amarelo  |
  | pending   | FileText      | cinza    |
  | rejected  | XCircle       | vermelho |

@analysis @item @rejeitado
Cenário: Item rejeitado mostra motivo
Dado que um item está em REJECTED
Então vejo "Recusado: {rejection_reason}"

@analysis @upload
Cenário: FileDropzone para upload em itens pendentes/recusados
Dado que um item está PENDING, REJECTED ou UPLOADED
Então vejo a área de upload para esse item

@analysis @upload @sucesso
Cenário: Upload com sucesso atualiza checklist
Dado que faço upload de um documento
Quando `portalService.uploadChecklistItem(dealId, itemId, file)` retorna sucesso
Então vejo o toast "Documento enviado com sucesso!"
E o checklist é re-buscado

@analysis @upload @erro
Cenário: Falha no upload mostra toast
Dado que o upload falha
Então vejo o toast "Erro ao enviar documento."

@analysis @visualizar
Cenário: Documento aprovado/enviado tem link de visualização
Dado que um item está APPROVED ou UPLOADED com `file_url`
Então vejo o link "Visualizar documento enviado"

@analysis @vazio
Esquema do Cenário: Empty states de análise
Dado que o estado é "<estado>"
Então vejo a mensagem "<mensagem>"
Exemplos:
  | estado                  | mensagem                                                |
  | sem itens               | Aguardando documentos para iniciar a análise.            |
  | aprovada                | Análise aprovada com sucesso.                            |
  | com_score_serasa        | Score Serasa: {score}                                    |

# ────────────────────────────────────────────────────────────────────────────
# ESTÁGIO CONTRACT
# ────────────────────────────────────────────────────────────────────────────

@contract @signature-panel
Cenário: ClientSignaturePanel com ClicksignWidget
Dado que o deal está em CONTRACT
E o `signerKey` está disponível para mim
Então o `ClicksignWidget` é renderizado para assinar

@contract @sucesso
Cenário: Assinatura registrada
Dado que assinei o contrato
Então vejo "Sua assinatura foi registrada. O contrato foi finalizado."

@contract @aguardando
Cenário: Aguardando outros signatários
Dado que assinei mas faltam outros
Então vejo o toast "Assinatura registrada! Aguardando os demais signatários."

@contract @signers-list
Cenário: Lista de signatários com status
Então vejo cada signatário com badge de status
E os dados pessoais são filtrados (PII filtering)

@contract @baixar-assinado
Cenário: Link para baixar contrato assinado
Dado que todas as partes assinaram
Então vejo o link "Baixar contrato assinado"

@contract @nao-enviado
Cenário: Contrato ainda não disponível
Dado que o contrato não foi enviado para assinatura
Então vejo "O contrato ainda não foi enviado para assinatura. Você será notificado assim que estiver disponível."

@contract @aguardando-aprovacao
Cenário: Aguardando análise antes do contrato
Dado que a análise não foi aprovada ainda
Então vejo "O contrato será gerado após a aprovação da análise."

@contract @pronto
Cenário: Contrato pronto para assinatura
Dado que o contrato foi enviado mas não assinei
Então vejo "O contrato está pronto para assinatura digital."

# ────────────────────────────────────────────────────────────────────────────
# ESTÁGIO CONVERTED
# ────────────────────────────────────────────────────────────────────────────

@converted
Cenário: Estágio "Concluído" mostra histórico
Dado que o deal está em CONVERTED
Então vejo entries de `HistoryEntry` com notas (se existirem)

# ────────────────────────────────────────────────────────────────────────────
# CTA CARD "O QUE FAZER AGORA"
# ────────────────────────────────────────────────────────────────────────────

@cta @descricoes
Esquema do Cenário: CTA muda conforme estágio
Dado que o deal está no estágio "<estagio>"
Então o CTA mostra título "<label>" e descrição "<descricao>"
Exemplos:
  | estagio   | label              | descricao                                                                |
  | CONTRACT  | Assinar contrato   | Assine o contrato digitalmente para avançar para a próxima etapa.        |
  | ANALYSIS  | Enviar documentos  | Envie os documentos solicitados para avançar na análise.                  |
  | PROPOSAL  | Ver proposta       | Acompanhe o andamento da proposta e envie contraproposta se necessário.   |

# ────────────────────────────────────────────────────────────────────────────
# AGENDAR VISITA (PROPRIO DETALHE)
# ────────────────────────────────────────────────────────────────────────────

@agendar @sucesso
Cenário: Agendar visita a partir do detalhe
Dado que cliquei em "Agendar visita"
Quando preencho data/hora
Então `portalService.createDealAppointment(dealId, payload)` é chamado
E vejo o toast "Visita solicitada!"

@agendar @erro
Cenário: Falha ao agendar mostra toast
Dado que a chamada falha
Então vejo o toast "Não foi possível agendar a visita."

# ────────────────────────────────────────────────────────────────────────────
# REAL-TIME (WebSocket)
# ────────────────────────────────────────────────────────────────────────────

@realtime @signature
Cenário: Evento signature_update atualiza widget
Dado que o WebSocket está conectado
Quando recebo o evento `signature_update`
Então o `ClicksignWidget` é re-renderizado via `signatureRealtimeNonce`

@realtime @proposal
Cenário: Evento proposal_update invalida cache
Quando recebo o evento `proposal_update`
Então `invalidateDeal()` é chamado e a UI atualiza

# ────────────────────────────────────────────────────────────────────────────
# ESTADOS E ERROS
# ────────────────────────────────────────────────────────────────────────────

@loading
Cenário: Loading com 5 rows
Então vejo o `PortalLoading` com 5 placeholders

@erro @404
Cenário: Deal não encontrado exibe PortalEmpty
Dado que o deal não existe ou não tenho acesso
Então vejo o título "Negócio não encontrado"
E vejo "Esse negócio pode ter sido encerrado ou você não tem mais acesso a ele."

@erro @carregar
Cenário: Falha de carregamento redireciona para "/portal"
Dado que `getDealProperty()` falha
Então vejo o toast "Não foi possível carregar o negócio."
E sou levado para "/portal"

# ════════════════════════════════════════════════════════════════════════════
# PARTE 2 — /portal/leads (PortalLeads.tsx)
# ════════════════════════════════════════════════════════════════════════════

@leads @header
Cenário: Header "Meus Interesses"
Dado que acesso "/portal/leads"
Então vejo o título "Meus Interesses"

@leads @listar
Cenário: Listar leads do cliente
Dado que `portalService.getLeads()` retorna PortalLead[]
Então vejo cada lead como card com:
  | bloco                                                |
  | título (property_title ou preferred_location ou "Interesse") |
  | ID                                                    |
  | badge com status                                      |

@leads @vazio
Cenário: Empty state sem interesses
Dado que `getLeads()` retorna vazio
Então vejo o título "Nenhum interesse registrado"
E vejo a mensagem "Seus imóveis favoritos e interesses aparecerão aqui."

@leads @loading
Cenário: Loading com 3 rows
Então vejo o `PortalLoading` com 3 placeholders

@leads @erro
Cenário: Falha exibe PortalError
Dado que `getLeads()` falha
Então vejo o `PortalError` com botão de retry

@leads @realtime
Cenário: Evento lead_status_changed invalida cache
Dado que o WebSocket está conectado
Quando recebo o evento `lead_status_changed`
Então `queryClient.invalidateQueries(portalKeys.leads())` é chamado
