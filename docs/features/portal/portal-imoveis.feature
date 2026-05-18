# lang: pt-BR

Funcionalidade: Imóveis no Portal (Meus Imóveis + Buscar)
Como cliente ou parceiro do Portal
Quero acessar meus imóveis e buscar oportunidades no catálogo
Para acompanhar o portfólio e demonstrar interesse em novos imóveis

Contexto: Acessar imóveis no portal
Dado que estou autenticado no Portal
E acesso "/portal/imoveis" (meus imóveis) ou "/portal/buscar" (catálogo)

# ════════════════════════════════════════════════════════════════════════════
# PARTE 1 — /portal/imoveis (PortalImoveis.tsx)
# ════════════════════════════════════════════════════════════════════════════

@meus-imoveis @header
Cenário: Header simples com botão de voltar
Dado que acesso "/portal/imoveis"
Então vejo o botão ArrowLeft (navigate -1)
E vejo o título "Meus Imóveis"

@meus-imoveis @filtro
Cenário: Lista filtra imóveis onde sou proprietário (owner ou both)
Dado que `portalService.getMyRentals()` retorna rentals
Então só aparecem aqueles com `my_role === "owner"` ou `"both"`

@meus-imoveis @card
Cenário: Card de imóvel mostra dados consolidados
Então cada card exibe:
  | bloco                            |
  | Ícone Building2 (em círculo)     |
  | Título "Imóvel #{property_id.substring(0,8)}" |
  | Data início: "Locação ativa desde {start_date}"|
  | Status badge                     |
  | Aluguel: "Aluguel mensal: {valor BRL}" |

@meus-imoveis @status
Esquema do Cenário: Badge de status reflete estado da locação
Dado que a locação tem status "<status>"
Então vejo "<label>" com cor "<cor>"
Exemplos:
  | status      | label       | cor                       |
  | ACTIVE      | Locado      | bg-status-ok-soft         |
  | ENDED       | Encerrado   | bg-muted                  |
  | RESCINDED   | Rescindido  | bg-status-critical-soft   |

@meus-imoveis @click
Cenário: Clicar no card navega para detalhe da locação
Dado que clico no card de uma locação
Então sou levado para "/portal/locacao/{rental.id}"

@meus-imoveis @vazio
Cenário: Empty state sem imóveis cadastrados
Dado que `getMyRentals()` retorna vazio
Então vejo o título "Sem imóveis cadastrados"
E vejo a mensagem "Os imóveis que você captou pelo nosso sistema aparecerão aqui."

@meus-imoveis @loading
Cenário: Loader2 + "Carregando…"
Dado que `getMyRentals()` ainda não retornou
Então vejo o spinner com texto "Carregando…"

@meus-imoveis @erro
Cenário: Falha exibe PortalError com retry
Dado que `getMyRentals()` falha
Então vejo o componente `PortalError` com botão de retry

# ════════════════════════════════════════════════════════════════════════════
# PARTE 2 — /portal/buscar (PortalBuscar.tsx)
# ════════════════════════════════════════════════════════════════════════════

@buscar @header
Cenário: Header com título "Buscar" e DealSwitcher (se múltiplos deals)
Dado que acesso "/portal/buscar"
Então vejo o título "Buscar"
E vejo o `DealSwitcher` se tenho múltiplos deals ativos

@buscar @input
Cenário: Campo de busca com placeholder e ícone
Então vejo o input com placeholder "Buscar por bairro, cidade..."
E vejo o ícone de lupa à esquerda
Quando digito um termo
Então `portalService.searchProperties(dealId, { q, listing_type, limit })` é chamado

@buscar @toggle
Esquema do Cenário: Toggle de tipo de transação
Quando clico em "<botao>"
Então `listingType` muda para "<valor>"
Exemplos:
  | botao   | valor |
  | Aluguel | rent  |
  | Compra  | sale  |

@buscar @grid @card
Cenário: Grid de cards de imóveis disponíveis
Dado que existem imóveis no resultado
Então cada card mostra:
  | bloco                                  |
  | Imagem carrossel (160px)               |
  | Heart button (favoritar)               |
  | Localização "Bairro · Cidade"          |
  | Título "X · Y quartos · Zm²"           |
  | Preço + sufixo ("/mês" se rent)        |
  | Botões "Agendar visita" e "Ver detalhes"|

@buscar @favoritar
Cenário: Heart filled vs outline para favoritos
Dado que um imóvel é meu favorito
Então o ícone Heart aparece com fill vermelho
Dado que não é favorito
Então o ícone aparece outline cinza

@buscar @favoritar @toggle
Cenário: Toggle de favorito é otimista
Quando clico no Heart
Então `portalService.toggleDealFavorite(dealId, propertyId, favorite)` é chamado
E o estado muda imediatamente
E em caso de erro vejo o toast "Não foi possível atualizar favoritos."

@buscar @agendar @abrir
Cenário: Botão "Agendar visita" abre AppointmentPickerDialog
Quando clico em "Agendar visita"
Então o dialog abre para escolher data/hora

@buscar @agendar @sucesso
Cenário: Agendar visita com sucesso mostra toast
Dado que preenchi data e hora válidas
Quando submeto a visita
Então `useCreateDealAppointment(dealId).mutateAsync()` é chamado
E vejo o toast "Visita agendada com sucesso! O corretor entrará em contato."

@buscar @agendar @loading
Cenário: Botão fica em estado "Agendando..."
Dado que cliquei em submit
Quando a mutation está em andamento
Então o texto do botão muda para "Agendando..."

@buscar @agendar @erro
Cenário: Falha ao agendar visita mostra toast
Dado que a mutation falha
Então vejo o toast "Erro ao agendar visita. Tente novamente."

@buscar @ver-detalhes
Cenário: Botão "Ver detalhes" leva ao deal ativo
Quando clico em "Ver detalhes"
Então sou levado para "/portal/deals/{activeDeal.id}"

@buscar @vazio @sem-deal
Cenário: Empty state sem deal ativo
Dado que `activeDeal` é null
Então vejo o título "Nenhum negócio encontrado"
E vejo a mensagem "Nenhum negócio encontrado para esta conta."

@buscar @vazio @sem-resultado
Cenário: Empty state com busca sem resultados
Dado que `searchProperties` retornou vazio
Então vejo o título "Nenhum imóvel"
E vejo a mensagem "Nenhum imóvel encontrado para esta busca."

@buscar @erro
Cenário: Falha na busca mostra toast
Dado que `searchProperties` falha
Então vejo o toast "Erro ao buscar imóveis."

# ════════════════════════════════════════════════════════════════════════════
# PERMISSÕES E ISOLAMENTO
# ════════════════════════════════════════════════════════════════════════════

@permissoes @escopo
Cenário: Backend filtra por account_id automaticamente
Dado que sou cliente autenticado
Então `getMyRentals()` retorna apenas locações vinculadas ao meu `account_id`
E `searchProperties()` exige `activeDeal.id` para filtrar imóveis relevantes

@permissoes @nao-autenticado
Cenário: Sem sessão é redirecionado
Dado que NÃO estou autenticado
Quando acesso "/portal/imoveis" ou "/portal/buscar"
Então sou redirecionado para "/portal/login"
