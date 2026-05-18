# lang: pt-BR

Funcionalidade: Mensagens
Como qualquer membro da equipe ou parceiro autorizado
Quero trocar mensagens em canais contextualizados em tempo real
Para alinhar a operação, responder clientes e colaborar com a equipe

Contexto: Acessar a central de mensagens
Dado que estou autenticado e tenho acesso ao módulo CRM
E acesso "https://app.suitee.com.br/mensagens"
Então vejo o split-panel: lista de canais à esquerda (340px) + conversa à direita
E vejo o título "Mensagens" com badge contador de não-lidas (ex.: "99+")
E vejo o botão "Métricas" (ícone ActivitySquare)
E vejo o botão "+" para criar canal
E vejo o input "Buscar conversas..."
E vejo o input "Buscar em todas mensagens..."

# ────────────────────────────────────────────────────────────────────────────
# LISTA DE CANAIS
# ────────────────────────────────────────────────────────────────────────────

@canais @tipos
Esquema do Cenário: 9 tipos de canal com ícone e label
Dado que existem canais cadastrados
Então cada tipo tem identidade visual:
Exemplos:
  | tipo      | icone           | label      | cor              |
  | direct    | MessageSquare   | Direto     | status-info      |
  | group     | Users           | Grupo      | violet           |
  | support   | Shield          | Suporte    | status-critical  |
  | lead      | UserCircle      | Lead       | status-warning   |
  | deal      | Briefcase       | Negócio    | status-ok        |
  | property  | Building2       | Imóvel     | sky              |
  | contract  | FileText        | Contrato   | primary          |
  | team      | Hash            | Equipe     | teal             |
  | partner   | Handshake       | Parceiro   | orange           |

@canais @ordenacao
Cenário: Canais ordenados por pinned + última atividade
Dado que existem canais com `is_pinned = true` e outros sem
Então canais fixados aparecem primeiro
E depois ordenados por última atividade (DESC)

@canais @card
Cenário: Cada item de canal mostra dados resumidos
Dado que vejo um canal na lista
Então observo:
  | elemento                                     |
  | Avatar (foto para direct, ícone para grupo)  |
  | Ícone pin (se `is_pinned`)                   |
  | Nome do canal ou nome do participante         |
  | Timestamp ("HH:MM" hoje, "Seg" semana, "DD/MM" antigo) |
  | Última mensagem prévia                       |
  | CheckCheck (✓✓) se foi minha mensagem        |
  | Badge de não-lidas                            |
  | Ícone BellOff (se silenciado)                |

@canais @filtros @chips
Esquema do Cenário: Filter chips por tipo + arquivados
Quando clico no chip "<chip>"
Então a lista filtra para aquele grupo
Exemplos:
  | chip       |
  | Todos      |
  | Direct     |
  | Group      |
  | Support    |
  | Lead       |
  | Deal       |
  | Property   |
  | Contract   |
  | Team       |
  | Partner    |
  | Arquivados |

@canais @vazio
Cenário: Sem canais exibe empty state
Dado que `getChannels()` retorna vazio
Então vejo "Nenhum canal ainda"
E vejo "Clique em + para criar um novo canal"

@canais @busca @global
Cenário: Busca global procura em todas as mensagens
Dado que digito no campo "Buscar em todas mensagens..."
Quando aguardo o debounce
Então vejo "{N} resultados encontrados"
E os resultados são exibidos com a query destacada em amarelo

# ────────────────────────────────────────────────────────────────────────────
# CRIAR NOVO CANAL
# ────────────────────────────────────────────────────────────────────────────

@criar @form
Cenário: Form de novo canal expande quando clico no "+"
Dado que clico no botão "+" no header da lista
Então o form animado abre com:
  | campo                         | obrigatorio |
  | Nome do canal                 | sim         |
  | Descrição (opcional)          | não         |
  | Tipo (grid 3 colunas, 9 tipos)| sim         |
E vejo os botões "Cancelar" e "Criar Canal"

@criar @disabled
Cenário: Botão "Criar Canal" desabilitado sem nome
Dado que o campo "Nome do canal" está vazio
Então "Criar Canal" fica desabilitado

@criar @sucesso
Cenário: Criar canal com nome válido dispara API
Dado que preenchi nome e selecionei tipo
Quando clico em "Criar Canal"
Então `messageService.createChannel()` é chamado
E vejo o toast "Canal criado!"
E o canal aparece no topo da lista

@criar @erro
Cenário: Falha ao criar canal mostra erro
Dado que a API falha
Então vejo o toast "Erro ao criar canal"

# ────────────────────────────────────────────────────────────────────────────
# CONVERSA — HEADER
# ────────────────────────────────────────────────────────────────────────────

@conversa @header
Cenário: Header da conversa selecionada
Dado que selecionei um canal
Então vejo no topo:
  | elemento        |
  | Botão voltar (ChevronLeft, em mobile) |
  | Avatar + nome do canal/participante   |
  | Descrição (se grupo)                  |
  | Botão Info (ícone Info)               |
  | Botão Vídeo                           |
  | Botão Telefone                        |
  | Menu (MoreHorizontal)                 |

# ────────────────────────────────────────────────────────────────────────────
# CONVERSA — HISTÓRICO DE MENSAGENS
# ────────────────────────────────────────────────────────────────────────────

@mensagens @separador
Esquema do Cenário: Separadores de data agrupam mensagens
Dado que existem mensagens em datas variadas
Então vejo separadores formatados como "<formato>"
Exemplos:
  | formato                |
  | Hoje                   |
  | Ontem                  |
  | Seg, 15 mai            |
  | 15 de maio de 2026     |

@mensagens @bubble
Cenário: Bubble mostra dados da mensagem
Dado que vejo uma mensagem no histórico
Então observo:
  | elemento                                |
  | Avatar do remetente (esquerda)          |
  | Nome (`sender_name`)                    |
  | Timestamp ("14:30")                     |
  | Conteúdo com markdown                   |
  | Reações inline (ex.: "👍 2")            |
  | Sufixo "(editada)" se `is_edited`       |

@mensagens @status @indicadores
Esquema do Cenário: Indicadores de status da mensagem
Dado que enviei uma mensagem com status "<status>"
Então vejo o ícone "<icone>"
Exemplos:
  | status     | icone      |
  | enviando   | (sem ícone)|
  | entregue   | Check      |
  | lida       | CheckCheck |

@mensagens @typing
Cenário: Indicador "digitando" aparece em tempo real
Dado que outro usuário está digitando no canal
Quando o evento `typing` chega
Então vejo "{nome} está digitando..."
E o indicador some após 3s de inatividade

@mensagens @reply
Cenário: Resposta a mensagem cria bubble referenciado
Dado que estou respondendo à mensagem de outro usuário
Então a bubble mostra a área de "Respondendo a: [nome] / [preview]" em cinza

# ────────────────────────────────────────────────────────────────────────────
# COMPOSER
# ────────────────────────────────────────────────────────────────────────────

@composer @autoresize
Cenário: Textarea com auto-resize até 160px
Dado que digito várias linhas no composer
Então a área de texto cresce até no máximo 160px

@composer @mention
Cenário: Digitar @ abre autocomplete de usuários
Quando digito "@" no composer
Então uma lista de usuários filtrados aparece
Quando seleciono um usuário
Então a menção é inserida e o usuário é notificado quando a mensagem é enviada

@composer @hashtag
Cenário: Digitar # abre autocomplete de tags
Quando digito "#" no composer
Então uma lista de tags filtradas aparece

@composer @commands
Esquema do Cenário: Digitar / abre comandos
Quando digito "/" no composer
Então vejo os comandos disponíveis
Exemplos:
  | comando    | acao                       |
  | /encerrar  | encerra canal              |
  | /arquivar  | arquiva canal              |
  | /ping      | envia ping ao participante |

@composer @anexo
Cenário: Anexar arquivo via botão ou paste
Quando clico em Paperclip ou colo um arquivo
Então o arquivo aparece como card no preview
E posso remover via botão X

@composer @emoji
Cenário: Emoji picker abre por categorias
Quando clico em Smile
Então vejo 5 categorias com 30+ emojis cada

@composer @templates
Cenário: Templates de resposta rápida
Quando clico em LayoutTemplate
Então vejo dropdown com templates pré-cadastrados
E posso inserir no composer

@composer @enviar
Cenário: Enviar mensagem dispara envio otimista
Dado que digitei uma mensagem
Quando clico em Send
Então a mensagem aparece imediatamente com status "enviando"
E após confirmação do servidor, vira "entregue"

@composer @erro-envio
Cenário: Falha de envio mostra erro
Dado que `sendMessage()` falha
Então vejo o toast "Erro ao enviar mensagem"
E o texto permanece no composer para retry

# ────────────────────────────────────────────────────────────────────────────
# AÇÕES POR MENSAGEM
# ────────────────────────────────────────────────────────────────────────────

@acao @menu
Cenário: Hover ou right-click abre menu de ações
Dado que pairo o mouse sobre uma mensagem
Então vejo o menu "MoreHorizontal" com:
  | acao        |
  | Responder   |
  | Editar (própria) |
  | Copiar      |
  | Reagir      |
  | Fixar       |
  | Remover (própria/admin) |

@acao @responder
Cenário: Responder cria contexto no composer
Quando clico em "Responder"
Então o composer mostra mini-card "Respondendo a: [nome] [preview]"
E ao enviar, a mensagem é vinculada como resposta

@acao @editar @sucesso
Cenário: Editar mensagem própria dispara toast
Dado que a mensagem é minha
Quando clico em "Editar", altero e envio
Então `editMessage()` é chamado
E vejo o toast "Mensagem editada"
E o sufixo "(editada)" aparece

@acao @copiar
Cenário: Copiar conteúdo da mensagem
Quando clico em "Copiar"
Então o conteúdo é enviado para o clipboard
E vejo o toast "Copiado!"

@acao @reagir
Cenário: Adicionar reação com emoji
Quando seleciono um emoji no picker
Então a reação aparece inline na bubble
E o contador incrementa para outros usuários (via WebSocket)

@acao @fixar @erro
Cenário: Falha ao fixar mensagem
Dado que a operação falha
Então vejo o toast "Erro ao fixar mensagem"

@acao @remover @sucesso
Cenário: Remover mensagem própria
Dado que `sender_id === userId`
Quando clico em "Remover"
Então `deleteMessage()` é chamado
E vejo o toast "Mensagem apagada"

@acao @remover @erro
Cenário: Falha ao remover mostra erro
Dado que a operação falha
Então vejo o toast "Erro ao apagar mensagem"

# ────────────────────────────────────────────────────────────────────────────
# PAINEL DE DETALHES DO CANAL
# ────────────────────────────────────────────────────────────────────────────

@detalhes @abrir
Cenário: Botão Info abre painel de detalhes
Quando clico no ícone Info do header
Então o painel "Detalhes do Canal" abre

@detalhes @acao @adicionar-participante
Cenário: Adicionar participante
Dado que sou admin do canal
Quando clico em UserPlus, busco e adiciono usuário
Então vejo o toast "Participante adicionado!"

@detalhes @acao @remover-participante
Cenário: Remover participante
Quando clico no X de um participante
Então `removeParticipant()` é chamado
E vejo o toast "Participante removido"

@detalhes @acao @fixar
Cenário: Fixar canal o sobe na lista
Quando clico em Pin
Então vejo o toast "Canal fixado"
E o canal sobe para o topo

@detalhes @acao @silenciar
Cenário: Silenciar pausa notificações
Quando clico em BellOff
Então vejo o toast "Canal silenciado"

@detalhes @acao @arquivar
Cenário: Arquivar canal o move para "Arquivados"
Quando clico em Archive
Então vejo o toast "Canal arquivado"

@detalhes @acao @encerrar
Cenário: Encerrar canal o finaliza
Quando clico em X (encerrar)
Então vejo o toast "Canal encerrado"

# ────────────────────────────────────────────────────────────────────────────
# REAL-TIME (WEBSOCKET)
# ────────────────────────────────────────────────────────────────────────────

@realtime @eventos
Esquema do Cenário: Eventos WebSocket atualizam UI
Dado que o WebSocket está conectado
Quando recebo o evento "<evento>"
Então a UI faz "<efeito>"
Exemplos:
  | evento                | efeito                                                |
  | new_message           | adiciona mensagem ao histórico + atualiza última prévia|
  | typing                | mostra "X está digitando..." por 3s                   |
  | reaction_added        | adiciona emoji à reactions array                      |
  | reaction_removed      | remove emoji da reactions array                       |
  | channel_created       | prepende novo canal na lista                          |
  | message_edited        | atualiza conteúdo + adiciona sufixo "(editada)"       |
  | message_deleted       | remove mensagem do histórico                          |
  | channel_removed       | remove canal da lista + limpa se ativo                |
  | channel_updated       | atualiza status do canal                              |
  | participant_added     | sincroniza lista de participantes                     |
  | participant_removed   | sincroniza lista de participantes                     |

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES E SEGURANÇA
# ────────────────────────────────────────────────────────────────────────────

@permissoes @editar-propria
Cenário: Apenas o autor pode editar sua própria mensagem
Dado que `sender_id !== userId`
Então o item "Editar" não aparece no menu de ações

@permissoes @admin-remove
Cenário: Admin do canal pode remover participantes
Dado que sou criador ou admin do canal
Então posso clicar no X de outros participantes

@permissoes @cliente @parceiro
Cenário: Cliente/Parceiro acessam mensagens via Portal
Dado que sou cliente ou parceiro
Quando acesso "/mensagens" admin
Então sou redirecionado para "/portal/mensagens"

# ────────────────────────────────────────────────────────────────────────────
# ESTADOS
# ────────────────────────────────────────────────────────────────────────────

@loading
Cenário: Spinner aparece durante carregamento
Dado que canais estão sendo carregados
Então vejo `Loader2` girando

@vazio @sem-mensagens
Cenário: Canal vazio mostra empty state
Dado que selecionei canal sem mensagens
Então vejo "Sem mensagens" em itálico
