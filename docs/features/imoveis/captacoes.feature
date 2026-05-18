# lang: pt-BR

Funcionalidade: Captações de Imóveis
Como corretor, gestor ou operações encarregado de captação
Quero acompanhar o pipeline de prospecção até a publicação
Para transformar oportunidades em imóveis disponíveis no portfólio

Contexto: Acessar o pipeline de captação
Dado que estou autenticado com permissão "properties:capture"
E acesso "https://app.suitee.com.br/captacoes"
Então vejo o título "Captações" com ícone Briefcase
E vejo o subtítulo "Imóveis no portfólio antes de virarem negócio"
E vejo o campo de busca com placeholder "Buscar por título ou ID…"
E vejo o toggle de vista (List / Kanban)
E vejo o botão "Iniciar Captação"

# ────────────────────────────────────────────────────────────────────────────
# FILTROS CHIPS POR ESTÁGIO
# ────────────────────────────────────────────────────────────────────────────

@filtros @chips
Cenário: Chips por estágio com contadores
Dado que existem 3 imóveis em "Em Captação" e 2 em "Em Portfólio"
Então vejo os chips:
  | chip                  | estado_padrao   |
  | Todas (5)             | ativo           |
  | Em Captação (3)       | inativo         |
  | Em Portfólio (2)      | inativo         |
  | Anunciado (X)         | inativo         |
E o chip ativo tem `bg-primary-600 text-white`

@filtros @chips @selecionar
Esquema do Cenário: Selecionar chip filtra por estágio
Quando clico em "<chip>"
Então vejo apenas imóveis com `status == "<estagio>"`
Exemplos:
  | chip            | estagio       |
  | Em Captação     | Em Captação   |
  | Em Portfólio    | Em Portfólio  |
  | Anunciado       | Anunciado     |

# ────────────────────────────────────────────────────────────────────────────
# VISTA LISTA (PADRÃO)
# ────────────────────────────────────────────────────────────────────────────

@vista @lista
Cenário: Vista lista exibe tabela com 4 colunas
Dado que a vista padrão é "List"
Então vejo a tabela com colunas:
  | coluna       | conteudo                                                 |
  | Imóvel       | título truncate (max-w-280px) + ID primeiros 8 chars     |
  | Proprietário | ícone User + nome do lead vinculado (ou "—")             |
  | Captador     | nome do agent captador (ou "—")                          |
  | Status       | badge com cor por estágio                                |

@vista @lista @click
Cenário: Clicar em linha navega para detalhe
Quando clico no nome do imóvel na linha
Então sou levado para "/imoveis/{id}"

@vista @lista @owner
Cenário: Clicar no proprietário navega para o lead
Quando clico no nome do proprietário
Então sou levado para "/leads/{lead_id}"

# ────────────────────────────────────────────────────────────────────────────
# VISTA KANBAN
# ────────────────────────────────────────────────────────────────────────────

@vista @kanban @toggle
Cenário: Toggle altera para vista Kanban
Quando clico no botão Kanban
Então a vista muda para grid de 3 colunas

@vista @kanban @colunas
Cenário: 3 colunas representam os estágios
Então vejo:
  | coluna        | cor_bg_classes                                  |
  | Em Captação   | bg-stage-contract/10 / text-stage-contract      |
  | Em Portfólio  | bg-primary-50 / text-primary-700                |
  | Anunciado     | bg-status-info-soft / text-status-info          |
E cada coluna mostra heading + contador no topo
E os cards ficam empilhados verticalmente

@vista @kanban @card
Cenário: Card no Kanban exibe dados essenciais
Então cada card mostra:
  | bloco                                                  |
  | Título (line-clamp-2)                                  |
  | Ícone User + nome do proprietário                      |
  | Ícone Building2 + nome do captador                     |
E hover adiciona `shadow-md` e `border-primary-300`

@vista @kanban @click
Cenário: Clicar em card navega para detalhe do imóvel
Quando clico em um card
Então sou levado para "/imoveis/{id}"

@vista @kanban @vazio
Cenário: Coluna sem imóveis exibe "Vazio"
Dado que a coluna "Anunciado" não tem imóveis
Então vejo "Vazio" centralizado e em itálico

# ────────────────────────────────────────────────────────────────────────────
# BUSCA
# ────────────────────────────────────────────────────────────────────────────

@busca
Cenário: Buscar imóvel por título ou ID
Dado que existem imóveis com títulos variados
Quando digito no campo de busca
Então o filtro é aplicado em tempo real por `título` ou `id`

# ────────────────────────────────────────────────────────────────────────────
# WIZARD DE NOVA CAPTAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@wizard @abrir @admin @gestor @corretor @operacoes
Cenário: "Iniciar Captação" abre CaptacaoWizard
Dado que tenho permissão "properties:capture"
Quando clico em "Iniciar Captação"
Então `wizardOpen = true`
E o `CaptacaoWizard` abre

@wizard @passo @origem
Cenário: Passo 1 — Origem
Então vejo radio buttons: "Novo" ou "Existente"

@wizard @origem @existente
Cenário: Origem "Existente" usa PropertyPicker
Dado que selecionei "Existente"
Quando avanço
Então vejo `PropertyPicker` (combobox) para selecionar imóvel já cadastrado

@wizard @origem @novo
Cenário: Origem "Novo" desbloqueia os demais passos
Dado que selecionei "Novo"
Quando avanço
Então passo para "Proprietário", "Imóvel", "Endereço", "Captadores", "Revisão"

@wizard @passo @proprietario
Cenário: Passo 2 — Proprietário (lead)
Então vejo um combobox de leads filtrados por `leadType=captacao/lead`
E posso criar um novo lead inline

@wizard @passo @imovel
Cenário: Passo 3 — Imóvel
Então vejo os campos:
  | campo         | valores                                              |
  | title         | text                                                 |
  | type          | apartment / house / land / commercial                |
  | listing_type  | sale / rent / exchange                               |
  | condition     | new / used / under_construction                      |
  | valor         | money                                                |

@wizard @passo @endereco
Cenário: Passo 4 — Endereço
Então vejo os campos com máscara:
  | campo        |
  | CEP          |
  | Rua          |
  | Número       |
  | Complemento  |
  | Bairro       |
  | Cidade       |
  | Estado       |
  | UF           |

@wizard @passo @captadores
Cenário: Passo 5 — Captadores (mínimo 1)
Então vejo um array de brokers com pelo menos 1 entrada
E cada entrada exige:
  | campo               | tipo                                |
  | broker_id           | seletor                             |
  | brokerage_type      | captacao / atendimento / visita     |
  | commission_pct      | percentual                          |
  | creci               | text                                |

@wizard @passo @revisao
Cenário: Passo 6 — Revisão antes de submeter
Então vejo um resumo de todos os campos preenchidos
E posso voltar para corrigir qualquer passo

@wizard @validacao @zod
Cenário: Validação Zod bloqueia submit com campos faltantes
Dado que deixei um campo obrigatório vazio
Quando tento submeter
Então vejo um toast de erro do Zod
E o formulário destaca os campos inválidos

@wizard @submit @novo @sucesso
Cenário: Submeter origem "Novo" cria captação
Dado que preenchi todos os campos
Quando submeto
Então `POST /captacao` é chamado com `CaptacaoOwnerInput + CaptacaoCapturingBrokerInput[]`
E vejo o toast "Captação criada"
E o modal fecha e a lista atualiza
E `convertToClient(ownerLeadId)` é chamado em paralelo

@wizard @submit @existente
Cenário: Submeter origem "Existente" atualiza imóvel + owner
Dado que selecionei imóvel existente
E preenchi proprietário e captadores
Quando submeto
Então `PUT /properties/:id` é chamado
E o owner é convertido para cliente

@wizard @midia
Cenário: Wizard suporta upload de imagens (opcional)
Dado que estou no passo do imóvel
Quando faço upload de imagens
Então elas são incluídas como `images` (url ou pending_file)

@wizard @cancelar
Cenário: Cancelar wizard descarta dados
Quando clico em "Cancelar" no wizard
Então a confirmação é solicitada
E ao confirmar, `wizardOpen = false` e os dados são descartados

# ────────────────────────────────────────────────────────────────────────────
# EMPTY STATE
# ────────────────────────────────────────────────────────────────────────────

@vazio
Cenário: Nenhuma captação no momento
Dado que não há imóveis no pipeline
Então vejo o ícone Briefcase
E vejo a mensagem "Nenhuma captação no momento. Use o botão Iniciar Captação para começar."

# ────────────────────────────────────────────────────────────────────────────
# RESOLUÇÃO DE DADOS (FALLBACK)
# ────────────────────────────────────────────────────────────────────────────

@resolucao @owner
Cenário: Owner vem do CRMContext via `ownerOf()`
Dado que um imóvel tem `property.owners[0].id`
Então `ownerOf()` resolve o lead via `leads.find()`
E o nome aparece na lista/kanban

@resolucao @captador
Cenário: Captador vem do CRMContext via `captadorOf()`
Dado que um imóvel tem `property.capturingBrokers[captador role].id`
Então `captadorOf()` resolve o agent via `agents.find()`

@resolucao @sem-dado
Cenário: Sem owner ou captador exibe "—"
Dado que o imóvel não tem owner ou captador resolvido
Então a coluna exibe "—"

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @sem-capture @auditor
Cenário: Auditor vê pipeline em leitura, sem botão de wizard
Dado que sou auditor (sem "properties:capture")
Então o botão "Iniciar Captação" fica oculto via `<Can permission="properties:capture">`
E posso navegar e ver listas/kanban

@permissoes @cliente @financeiro
Cenário: Cliente/Financeiro/Parceiro são redirecionados
Dado que sou cliente, financeiro ou parceiro (sem "properties:capture")
Quando acesso "/captacoes"
Então sou redirecionado para "/access-denied"
