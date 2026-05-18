# lang: pt-BR

Funcionalidade: Chamados (Tickets)
Como operações, gestor, corretor ou admin
Quero triar e resolver chamados de clientes em tempo real
Para garantir atendimento dentro do SLA

Contexto: Acessar a fila de chamados
Dado que estou autenticado com permissão "tickets:read"
E acesso "https://app.suitee.com.br/chamados"
Então vejo o título "Chamados"
E vejo o subtítulo "Acompanhe e responda chamados do portal em tempo real."
E o layout é dividido em duas colunas (lista à esquerda, detalhe à direita)

# ────────────────────────────────────────────────────────────────────────────
# LISTAGEM E FILTROS
# ────────────────────────────────────────────────────────────────────────────

@listagem
Cenário: Lista mostra cada chamado com campos essenciais
Dado que existem chamados cadastrados
Então cada item mostra:
  | campo                       |
  | Assunto + Categoria (subtítulo xs) |
  | Tipo (label)                |
  | Prioridade (badge)          |
  | Status (badge)              |

@filtros @status
Esquema do Cenário: Filtro de status mapeia código interno para label PT-BR
Dado que estou na lista
Quando seleciono "<status_raw>"
Então só aparecem chamados com aquele status
Exemplos:
  | status_raw       | label             |
  | open             | Aberto            |
  | assigned         | Atribuído         |
  | in_progress      | Em andamento      |
  | awaiting_client  | Aguardando cliente|
  | resolved         | Resolvido         |
  | closed           | Fechado           |

@filtros @tipo
Esquema do Cenário: Filtro de tipo
Quando seleciono o tipo "<tipo_raw>"
Então apenas chamados desse tipo aparecem
Exemplos:
  | tipo_raw       | label         |
  | support        | Suporte       |
  | maintenance    | Manutenção    |
  | billing        | Financeiro    |
  | documentation  | Documentação  |
  | general        | Geral         |

@filtros @prioridade
Esquema do Cenário: Badge de prioridade tem variante
Dado que um chamado tem prioridade "<prioridade>"
Então o badge usa a variante "<variante>"
Exemplos:
  | prioridade | label    | variante     |
  | urgent     | Urgente  | destructive  |
  | high       | Alta     | default      |
  | medium     | Média    | secondary    |
  | low        | Baixa    | outline      |

@busca
Cenário: Busca filtra por assunto, categoria ou descrição
Quando digito um termo no campo de busca
Então a lista filtra em tempo real por `subject`, `category` ou `description`

# ────────────────────────────────────────────────────────────────────────────
# DETALHE DO CHAMADO
# ────────────────────────────────────────────────────────────────────────────

@detalhe @abrir
Cenário: Selecionar chamado renderiza o painel de detalhes
Dado que cliquei em um chamado na lista
Então o painel direito mostra:
  | campo              | valor                                                          |
  | Assunto            | `subject`                                                       |
  | Categoria + Tipo   | `category` + label do tipo                                      |
  | Prioridade         | badge no topo-direito                                           |
  | Status             | badge no topo-direito                                           |
  | Descrição          | texto pré-formatado (`whitespace-pre-wrap`)                    |
  | Solicitante        | `requester_name` ou `requester_email` ou `requester_account_id` ou "-" |
  | Atribuído a        | `assigned_to_name` (se houver)                                 |

@detalhe @sem-selecao
Cenário: Sem chamado selecionado exibe instrução
Dado que estou na lista mas nenhum chamado foi clicado
Então o painel direito mostra "Selecione um chamado para ver detalhes."

# ────────────────────────────────────────────────────────────────────────────
# AÇÕES PRINCIPAIS
# ────────────────────────────────────────────────────────────────────────────

@acoes @assignar @admin @gestor @operacoes
Cenário: "Atribuir a mim" assume o chamado
Dado que o chamado não tem responsável
E tenho permissão "tickets:write"
Quando clico em "Atribuir a mim" (ícone CircleUser)
Então `ticketService.assign(id, user.id, displayName)` é chamado
E o status muda para "Atribuído"
E o campo "Atribuído a" mostra meu nome

@acoes @status
Esquema do Cenário: Botões de status acionam transições
Dado que o chamado está em "<antes>"
Quando clico em "<botao>" (ícone "<icone>")
Então `updateStatus("<depois_raw>")` é chamado
E o status passa para "<depois>"
Exemplos:
  | antes              | botao           | icone       | depois_raw       | depois             |
  | Aberto             | Iniciar         | Play        | in_progress      | Em andamento       |
  | Em andamento       | Solicitar info  | Info        | awaiting_client  | Aguardando cliente |
  | Em andamento       | Resolver        | BadgeCheck  | resolved         | Resolvido          |
  | Aguardando cliente | Resolver        | BadgeCheck  | resolved         | Resolvido          |
  | Resolvido          | Fechar          | X           | closed           | Fechado            |

# ────────────────────────────────────────────────────────────────────────────
# COMENTÁRIOS
# ────────────────────────────────────────────────────────────────────────────

@comentarios @listar
Cenário: Comentários aparecem como cards
Dado que abri um chamado com comentários
Então vejo cada comentário com:
  | campo       | valor                                                       |
  | Autor       | nome do autor                                              |
  | Badge       | "Cliente" / "Você" (se `author_id === user.id`) / "Operador"|
  | Data        | `new Date(c.created_at).toLocaleString("pt-BR")`           |
  | Conteúdo    | texto preservando quebras de linha                          |

@comentarios @novo
Cenário: Adicionar novo comentário ao chamado
Dado que estou na conversa
Quando digito texto no campo "Novo comentário"
Então o botão "Enviar" fica habilitado

@comentarios @enviar @sucesso
Cenário: Submeter comentário válido
Dado que digitei um comentário
Quando clico em "Enviar"
Então `ticketService.addComment(id, content)` é chamado
E o comentário aparece na lista
E o campo é limpo

@comentarios @vazio
Cenário: Botão "Enviar" desabilitado com campo vazio
Dado que o campo está vazio ou sem usuário autenticado
Então o botão "Enviar" fica desabilitado

# ────────────────────────────────────────────────────────────────────────────
# REAL-TIME
# ────────────────────────────────────────────────────────────────────────────

@realtime @ws @ticket_update
Cenário: Atualização de outro usuário aparece sem reload
Dado que estou vendo um chamado
Quando o `useWsSubscription("ticket_update", ...)` recebe evento
Então a lista e o detalhe são recarregados

@realtime @ws @ticket_comment
Cenário: Novo comentário aparece em tempo real
Dado que estou na aba de comentários
Quando o evento `ticket_comment` chega
Então o comentário aparece no histórico imediatamente

# ────────────────────────────────────────────────────────────────────────────
# ESTADOS
# ────────────────────────────────────────────────────────────────────────────

@loading
Cenário: Carregamento exibe placeholder
Dado que acabei de acessar a página
E `ticketService.list()` ainda não retornou
Então vejo "Carregando..."

@vazio
Cenário: Sem chamados exibe empty state
Dado que `ticketService.list()` retorna lista vazia
Então vejo "Nenhum chamado encontrado."

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor vê chamados em modo leitura
Dado que sou auditor
Então os botões "Atribuir a mim", "Iniciar", "Resolver" e "Fechar" ficam ocultos
E o campo de novo comentário fica desabilitado

@permissoes @cliente
Cenário: Cliente é redirecionado para o portal
Dado que sou cliente autenticado no admin
Quando acesso "/chamados"
Então sou redirecionado para "/portal/chamados"

@permissoes @financeiro @marketing @parceiro
Cenário: Perfis sem "tickets:read" são redirecionados
Dado que sou financeiro, marketing ou parceiro
Quando acesso "/chamados"
Então sou redirecionado para "/access-denied"
