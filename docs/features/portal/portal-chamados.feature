# lang: pt-BR

Funcionalidade: Chamados e Suporte no Portal
Como cliente ou parceiro do Portal
Quero abrir e acompanhar chamados de suporte, manutenção, financeiro e documentação
Para resolver pendências sobre meu imóvel e contrato

Contexto: Acessar chamados no portal
Dado que estou autenticado no Portal
E acesso "/portal/chamados" (lista) ou "/portal/suporte" (canais de contato)

# ════════════════════════════════════════════════════════════════════════════
# PARTE 1 — /portal/chamados (PortalChamados.tsx)
# ════════════════════════════════════════════════════════════════════════════

@header @sticky
Cenário: Header sticky com DealSwitcher e abas
Dado que acesso "/portal/chamados"
Então vejo o header sticky
E vejo o `DealSwitcher` se tenho múltiplas transações
E vejo as abas: "Todos", "Suporte", "Manutenção", "Financeiro"
E vejo o campo de busca com placeholder dinâmico

@busca @placeholder
Esquema do Cenário: Placeholder muda conforme aba
Quando estou na aba "<aba>"
Então o placeholder é "<placeholder>"
Exemplos:
  | aba         | placeholder              |
  | Suporte     | Buscar chamados...        |
  | Manutenção  | Buscar solicitações...    |
  | Financeiro  | Buscar chamados...        |
  | Todos       | Buscar chamados...        |

@filtros @tabs
Esquema do Cenário: Abas filtram por tipo
Quando clico na aba "<aba>"
Então a lista mostra apenas tickets com `type === "<tipo>"`
Exemplos:
  | aba          | tipo         |
  | Todos        | (sem filtro) |
  | Suporte      | support      |
  | Manutenção   | maintenance  |
  | Financeiro   | billing      |

@filtros @busca
Cenário: Busca filtra por subject, category ou description
Dado que digito um termo
Então a lista filtra case-insensitive em `subject`, `category` ou `description`

# ────────────────────────────────────────────────────────────────────────────
# LISTAGEM DE TICKETS
# ────────────────────────────────────────────────────────────────────────────

@listagem @ticket
Cenário: Cada ticket mostra dados resumidos
Então observo:
  | campo      |
  | subject    |
  | category   |
  | type       |
  | status     |
  | priority   |
  | data       |

@listagem @status
Esquema do Cenário: Badges de status
Dado que o ticket está em "<status_raw>"
Então vejo "<label>"
Exemplos:
  | status_raw        | label              |
  | open              | Aberto             |
  | assigned          | Atribuído          |
  | in_progress       | Em progresso       |
  | awaiting_client   | Aguardando cliente |
  | resolved          | Resolvido          |
  | closed            | Fechado            |

@listagem @prioridade
Esquema do Cenário: Badges de prioridade
Dado que o ticket tem prioridade "<prio>"
Então vejo "<label>"
Exemplos:
  | prio    | label    |
  | low     | Baixa    |
  | medium  | Média    |
  | high    | Alta     |
  | urgent  | Urgente  |

@listagem @manutencao @timeline
Cenário: Manutenção tem timeline visual de 4 fases
Dado que um ticket de manutenção está aberto
Então vejo a timeline:
  | fase         |
  | Abertura     |
  | Análise      |
  | Agendamento  |
  | Conclusão    |

@listagem @vazio
Esquema do Cenário: Empty states por aba
Dado que a lista está vazia na aba "<aba>"
Então vejo "<texto>"
Exemplos:
  | aba         | texto                    |
  | Todos       | Nenhum chamado            |
  | Suporte     | Nenhum chamado            |
  | Manutenção  | Nenhuma solicitação       |
  | Financeiro  | Nenhum chamado            |

@listagem @loading
Cenário: Skeleton rows aparecem durante carregamento

# ────────────────────────────────────────────────────────────────────────────
# ABRIR NOVO CHAMADO / NOVA SOLICITAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@novo @chamado @abrir
Cenário: Botão "Novo chamado" abre formulário inline
Dado que estou em "Suporte" / "Financeiro"
Quando clico em "Novo chamado"
Então um Card expansível abre com o formulário

@novo @chamado @campos
Cenário: Campos do formulário de chamado
Então vejo:
  | campo        | valores                                       |
  | type         | support / billing / documentation / general    |
  | category     | text                                           |
  | priority     | Baixa / Média / Alta                           |
  | subject      | text (obrigatório)                             |
  | description  | textarea (obrigatório)                         |

@novo @chamado @validacao
Cenário: Validação de campos obrigatórios
Dado que deixei subject ou description vazios
Quando clico em enviar
Então vejo o toast "Preencha assunto e descrição para abrir o chamado."

@novo @chamado @sucesso
Cenário: Chamado criado com sucesso
Dado que preenchi os campos obrigatórios
Quando clico em "Abrir chamado"
Então `useCreateDealTicket()` é chamado
E vejo o toast "Chamado aberto com sucesso!"
E o formulário fecha
E o ticket aparece na lista

@novo @chamado @loading
Cenário: Botão exibe "Enviando..." durante a requisição

@novo @manutencao @campos
Cenário: Manutenção tem campos específicos
Dado que estou em "Manutenção"
Quando clico em "Nova solicitação"
Então vejo:
  | campo       | obrigatorio |
  | type        | sim         |
  | category    | sim         |
  | priority    | sim         |
  | description | sim         |
  | fotos       | max 5       |

@novo @manutencao @validacao
Cenário: Solicitação sem descrição é bloqueada
Dado que deixei description vazio
Quando clico em "Solicitar manutenção"
Então vejo o toast "Descreva o problema para solicitar manutenção."

@novo @manutencao @fotos @limite
Cenário: Upload acima de 5 fotos é rejeitado
Dado que tento enviar 6 fotos
Então vejo o toast "Envie no máximo 5 fotos por solicitação."

@novo @manutencao @sucesso
Cenário: Solicitação criada com sucesso
Dado que preenchi todos os campos
Quando submeto
Então vejo o toast "Solicitação de manutenção enviada!"

# ────────────────────────────────────────────────────────────────────────────
# DETALHE E COMENTÁRIOS
# ────────────────────────────────────────────────────────────────────────────

@detalhe @abrir
Cenário: Clicar em ticket abre detalhe
Dado que clico em um ticket
Então vejo o detalhe com comentários cronológicos
E vejo author_type ("Cliente" ou "Operador") + timestamp + anexos

@comentario @vazio
Cenário: Sem comentários exibe placeholder
Dado que o ticket não tem comentários
Então vejo "Nenhum comentário ainda."

@comentario @enviar
Cenário: Adicionar comentário com texto e/ou fotos
Quando digito texto e/ou anexo fotos e envio
Então o comentário aparece na lista
E o status pode ser "Enviando..." enquanto roda

@comentario @falha
Cenário: Falha exibe opção de reenviar
Dado que o envio falhou
Então vejo o toast "Não foi possível enviar. Toque em reenviar."
E vejo um botão de retry com ícone AlertCircle

# ────────────────────────────────────────────────────────────────────────────
# REAL-TIME
# ────────────────────────────────────────────────────────────────────────────

@realtime @ws @ticket
Cenário: Eventos de WebSocket atualizam lista e detalhe
Dado que o WebSocket está conectado
Quando recebo o evento `ticket_update` ou `ticket_comment`
E o `deal_id` bate
Então a lista e o detalhe são re-buscados

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES E ISOLAMENTO
# ────────────────────────────────────────────────────────────────────────────

@permissoes @escopo
Cenário: Cliente só vê tickets onde `requester_account_id` bate
Dado que sou cliente autenticado
Então o backend filtra automaticamente por meu `account_id`

@permissoes @parceiro
Cenário: Parceiro vê tickets vinculados a parcerias
Dado que sou parceiro
Então vejo apenas tickets onde estou ligado como stakeholder

# ════════════════════════════════════════════════════════════════════════════
# PARTE 2 — /portal/suporte (PortalSupport.tsx)
# ════════════════════════════════════════════════════════════════════════════

@suporte @header
Cenário: Header simples "Suporte" com DealSwitcher opcional
Dado que acesso "/portal/suporte"
Então vejo o título "Suporte"
E vejo o `DealSwitcher` se tenho múltiplos deals

@suporte @corretor @card-verde
Cenário: Card destacando "Seu Corretor"
Então vejo um card verde (`status-ok`) com:
  | bloco          | conteudo                                                                |
  | título         | Seu Corretor                                                            |
  | descricao      | {brokerName} está acompanhando seu processo. Entre em contato pelos canais abaixo: |
E vejo o nome do broker (fallback "Equipe Toca")

@suporte @canais
Cenário: 3 botões de contato em grid
Então vejo:
  | botao    | acao                            |
  | Ligar    | tel:{brokerPhone}               |
  | E-mail   | mailto:{brokerEmail}            |
  | WhatsApp | https://wa.me/... (target=_blank)|

@suporte @manutencao
Cenário: Card "Precisa de manutenção?"
Então vejo o card com:
  | bloco       | texto                                                  |
  | título      | Precisa de manutenção?                                  |
  | descrição   | Abra um chamado para reparos no seu imóvel.             |
  | botão       | Abrir Chamado                                           |
Quando clico em "Abrir Chamado"
Então sou levado a "/portal/chamados"

@suporte @faq
Cenário: FAQ com 3 perguntas estáticas
Então vejo a seção "Dúvidas Frequentes" com:
  | pergunta                                            | resposta_inicio                                       |
  | Como acompanho a aprovação do meu crédito?          | Você será notificado por e-mail...                     |
  | Como funciona a assinatura do contrato?             | O contrato será enviado para o seu e-mail...           |
  | Como solicito uma nova visita?                      | Vá até a aba "Buscar"...                               |

@suporte @loading
Cenário: Skeleton aparece durante carregamento
Dado que ainda não carreguei dados do broker
Então vejo skeletons 32px e 48px
