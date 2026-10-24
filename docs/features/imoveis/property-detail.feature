# lang: pt-BR

Funcionalidade: Detalhe do Imóvel
Como um usuário com acesso ao portfólio
Quero consultar e editar todos os dados de um imóvel
Para mantê-lo atualizado e exposto a leads e parceiros

Contexto: Acessar o detalhe de um imóvel
Dado que estou autenticado com permissão "properties:read"
E acesso "https://app.suitee.com.br/imoveis/{id}"
Então vejo o breadcrumb "Estoque de Imóveis > REF: {id}"
E vejo o botão de voltar (ArrowLeft)
E vejo a galeria de mídia à esquerda (55%)
E vejo o bloco de informações à direita (45%)
E vejo as 4 abas:
  | aba                      |
  | Detalhes & Características|
  | Financeiro & Avaliação   |
  | Documentação             |
  | Histórico & CRM          |

# ────────────────────────────────────────────────────────────────────────────
# CARREGAMENTO E ERROS
# ────────────────────────────────────────────────────────────────────────────

@loading
Cenário: Mensagem de carregamento aparece
Dado que acabei de acessar a página
E `propertyService.getById()` ainda não retornou
Então vejo "Carregando imóvel…"

@erro @404
Cenário: Imóvel inexistente exibe mensagem
Dado que `propertyService.getById()` rejeita ou retorna null
Então vejo "Imóvel não encontrado"

# ────────────────────────────────────────────────────────────────────────────
# GALERIA DE MÍDIA
# ────────────────────────────────────────────────────────────────────────────

@galeria @carousel
Cenário: Carousel com loop exibe imagens
Dado que o imóvel tem 3 imagens
Então vejo o carousel com controles prev/next
E as URLs são proxificadas via `getImgproxyUrl()` + `toGatewayUrl()` (1200×720)

@galeria @fallback
Cenário: Galeria usa fallback de imagem única
Dado que `property.images` está vazio mas `property.image` está preenchido
Então o carousel mostra apenas a imagem única

@galeria @status-dropdown @admin @gestor @corretor @operacoes
Cenário: Dropdown de status atualiza o estado do imóvel
Dado que tenho permissão "properties:write"
Quando clico no badge de status na galeria
Então abre dropdown com 14 estados disponíveis
Quando seleciono "Vendido"
Então `updatePropertyStatus()` é chamado
E o badge atualiza

@galeria @ver-fotos
Cenário: Botão "Ver Fotos (X)" abre lightbox
Dado que o imóvel tem 8 imagens
Então vejo o botão "Ver Fotos (8)" com ícone ImageIcon
Quando clico
Então o lightbox abre com todas as imagens

# ────────────────────────────────────────────────────────────────────────────
# CORE INFO — MODO VIEW
# ────────────────────────────────────────────────────────────────────────────

@info @view
Cenário: Bloco de informações em modo view
Dado que NÃO estou em modo edição
Então vejo:
  | bloco           | conteudo                                              |
  | Tipo            | pill (primary-50)                                     |
  | Título          | h1 (3xl/4xl)                                          |
  | Endereço        | ícone MapPin + endereço formatado, box muted          |
  | Métricas        | 5 colunas (Quartos/Suítes/Banheiros/Vagas/Área)       |
  | Valor de Venda  | "VALOR DE VENDA" + valor 3xl/4xl bold formatado BRL   |
E vejo botões Heart, Share e "Editar Imóvel"

# ────────────────────────────────────────────────────────────────────────────
# CORE INFO — MODO EDIT
# ────────────────────────────────────────────────────────────────────────────

@info @editar @admin @gestor @corretor @operacoes @marketing @parceiro
Cenário: Botão "Editar Imóvel" entra em modo de edição
Dado que tenho permissão "properties:write"
Quando clico em "Editar Imóvel"
Então os campos viram inputs
E vejo os botões "Cancelar" e "Salvar Alterações"

@info @edit @campos
Cenário: Campos editáveis no modo edit
Então vejo:
  | campo     | tipo               | observacao                        |
  | Título    | input text         |                                   |
  | Endereço  | grid 6 cols        | Rua, Nº, Complemento, Bairro, Cidade, UF, CEP |
  | Tipo      | select             | Apartamento/Casa/Cobertura/Studio/Loft/Comercial |
  | Valor     | input money        | formatação BRL0                   |
  | Métricas  | grid 3/5 cols      | Quartos, Suítes, Banheiros, Vagas, Área |

@info @salvar @sucesso
Cenário: Salvar alterações persiste mudanças
Dado que alterei campos válidos
Quando clico em "Salvar Alterações"
Então `propertyService.update()` é chamado
E vejo o toast "Alterações salvas"
E o modo edição é desativado

@info @cancelar
Cenário: Cancelar reverte alterações sem salvar
Dado que tenho mudanças pendentes
Quando clico em "Cancelar"
Então os valores voltam ao estado original
E o modo edição é desativado

# ────────────────────────────────────────────────────────────────────────────
# SEÇÃO DE MÍDIA (PropertyMediaSection — somente em edit)
# ────────────────────────────────────────────────────────────────────────────

@midia @editar
Cenário: Seção de mídia aparece em modo edit
Dado que entrei em modo edição
Então a seção `PropertyMediaSection` aparece (não visível em view)

@midia @upload @drag-drop
Cenário: Upload via drag-drop
Quando arrasto arquivos para a área
Então cada arquivo é adicionado como `pending:{uuid}` em `pendingFilesRef`

@midia @url-externa
Cenário: Adicionar URL de imagem externa
Quando colo uma URL no campo
Então a imagem é adicionada à lista pendente

@midia @reorder
Cenário: Reorder via drag-drop atualiza a ordem
Quando arrasto uma imagem para nova posição
Então a ordem fica persistida no submit

@midia @capa
Cenário: Marcar imagem como capa
Quando clico em "Definir como capa"
Então essa imagem vira o cover do imóvel

@midia @excluir
Cenário: Excluir imagem adiciona à lista de pending deletes
Quando clico em excluir uma imagem existente
Então o filename é adicionado a `pendingDeletesRef`
E ao salvar, `propertyService.deleteImage()` é chamado para cada

@midia @upload @erro
Cenário: Falha no upload mostra erro mas mantém demais
Dado que faço upload de 3 imagens
E uma falha no servidor
Quando salvo
Então vejo o toast "{N} imagem(ns) não foram enviadas. Tente novamente."
E as outras imagens são persistidas

# ────────────────────────────────────────────────────────────────────────────
# ABA "DETALHES & CARACTERÍSTICAS"
# ────────────────────────────────────────────────────────────────────────────

@aba @detalhes @descricao
Cenário: Descrição em modo view vs edit
Dado que estou na aba "Detalhes & Características"
Em modo view, a descrição é renderizada com `whitespace-pre-wrap`
Em modo edit, vejo uma textarea de 32 linhas

@aba @detalhes @comodidades
Cenário: Comodidades em view vs edit
Em modo view, vejo grid 2/3 colunas com ícone Home + cada comodidade
Em modo edit, vejo um input comma-separated

# ────────────────────────────────────────────────────────────────────────────
# ABA "FINANCEIRO & AVALIAÇÃO"
# ────────────────────────────────────────────────────────────────────────────

@aba @financeiro
Cenário: Cards de custos recorrentes
Dado que estou na aba "Financeiro & Avaliação"
Então vejo 2 cards:
  | card        | conteudo                       |
  | Condomínio  | "R$/mês"                       |
  | IPTU        | "R$/ano"                       |

@aba @financeiro @comissao
Cenário: Comissão reflete a configuração da imobiliária
Dado que estou na aba "Financeiro & Avaliação"
Então o card "Comissão" mostra o percentual padrão do tenant para a finalidade do imóvel
  | disponível para | listing_type | finalidade usada                  | rótulo                            |
  | locação         | sale         | locação (available_for manda)     | "Comissão ({pct}% do 1º aluguel)" |
  | venda           | rent         | venda (available_for manda)       | "Comissão ({pct}% total)"         |
  | venda + locação | rent         | listing_type (finalidade principal) | conforme a principal           |
  | vazio           | rent         | listing_type                      | "Comissão ({pct}% do 1º aluguel)" |
E mostra o rateio das regras por papel (ex.: 30% imobiliária + 70% corretor)
E quando a configuração não tem nenhuma regra por papel, explico "Sem distribuição por papel" em vez de exibir 0% / 0%
E quando a leitura falha, mostro "Não foi possível carregar" com opção de tentar novamente — nunca um percentual fixo de tela

@aba @financeiro @avaliacao
Cenário: Avaliação de mercado mostra preço sugerido
Dado que o imóvel tem avaliação de mercado calculada
Então vejo o preço sugerido formatado em BRL

# ────────────────────────────────────────────────────────────────────────────
# ABA "DOCUMENTAÇÃO"
# ────────────────────────────────────────────────────────────────────────────

@aba @documentacao @listar
Cenário: Lista de documentos
Dado que estou na aba "Documentação"
Então vejo o cabeçalho "Documentos do Imóvel" + botão "+ Novo Documento"
E vejo cada documento com ícone FileText, nome, data (pt-BR), tipo e badge de status

@aba @documentacao @status
Esquema do Cenário: Status do documento tem cor adequada
Dado que um documento está em status "<status>"
Então o badge tem cor "<cor>"
Exemplos:
  | status   | cor          |
  | Válido   | verde        |
  | Assinado | verde        |
  | Pendente | warning      |
  | outro    | muted        |

@aba @documentacao @vazio
Cenário: Empty state na documentação
Dado que não há documentos
Então vejo o ícone FileText
E a mensagem "Nenhum documento cadastrado"

@aba @documentacao @novo @admin @gestor @corretor @operacoes
Cenário: Adicionar documento abre modal
Dado que tenho permissão "documents:write"
Quando clico em "+ Novo Documento"
Então o modal de upload abre

# ────────────────────────────────────────────────────────────────────────────
# ABA "HISTÓRICO & CRM"
# ────────────────────────────────────────────────────────────────────────────

@aba @historico @timeline
Cenário: Timeline vertical lista eventos do imóvel
Dado que estou na aba "Histórico & CRM"
Então vejo timeline com dots coloridos por ação:
  | acao            | cor                  |
  | criacao         | primary              |
  | status_change   | status-ok            |
  | update          | muted-foreground     |
E cada evento mostra autor + data/hora em pt-BR

@aba @historico @eventos
Esquema do Cenário: Textos dos eventos
Dado que um evento é "<acao>"
Então o texto exibido é "<texto>"
Exemplos:
  | acao           | texto                                |
  | criacao        | Imóvel cadastrado                    |
  | status_change  | Status alterado para X               |
  | update         | Informações atualizadas              |

@aba @historico @vazio
Cenário: Empty state na timeline
Dado que não há eventos
Então vejo o ícone Clock

# ────────────────────────────────────────────────────────────────────────────
# SIDEBAR DIREITA
# ────────────────────────────────────────────────────────────────────────────

@sidebar @crm-leads
Cenário: Sidebar mostra leads ativos com match
Dado que existem leads com interesse neste imóvel
Então vejo o card "CRM: Leads Ativos" com badge "{X} matches"
E cada lead aparece como card clicável → "/leads/{id}"
E vejo o status badge com cor por estágio

@sidebar @crm-leads @vazio
Cenário: Sem leads exibe empty state
Dado que não há leads vinculados
Então vejo "Nenhum lead em atendimento"
E vejo o CTA "Cruzamento Inteligente"

@sidebar @negocios
Cenário: Card "Negócios" só aparece se há deals vinculados
Dado que `propertyDeals.length > 0`
Então vejo o card "Negócios"
E cada deal mostra: client name + type • stage + ícone ExternalLink
E o clique navega para "/esteira/deals/{id}"
E se houver mais de 5, vejo "+N outros negócios"

@sidebar @performance
Cenário: Card "Performance Web" mostra métricas
Então vejo o card "Performance Web" com gradient dark-slate
E vejo status "Ativo" (publicado) ou "Rascunho" (draft)
E vejo "Visualizações (7d)" e "Leads Gerados (3xl black)"
E vejo o CTA "Ver Relatório de Mídia"

@sidebar @proprietario
Cenário: Card "Dados do Proprietário"
Dado que estou em qualquer modo
Então vejo o card "DADOS DO PROPRIETÁRIO" com bg warning-soft
E vejo a lista de owners com link "/leads/{id}" + telefone + email

@sidebar @proprietario @adicionar @admin @gestor @operacoes
Cenário: Adicionar proprietário em modo edit
Dado que estou em modo edição
Quando clico em "+ Adicionar"
Então combobox de leads aparece + input de % de ownership

@sidebar @proprietario @vazio
Cenário: Sem proprietário vinculado
Dado que não há owners cadastrados
Então vejo "Nenhum proprietário vinculado a este imóvel"

@sidebar @corretores
Cenário: Card "Corretores (Captação)"
Então vejo o card "CORRETORES (CAPTAÇÃO)" com bg primary-50
E vejo cada corretor com avatar + nome + role (captador/co-captador)

@sidebar @corretores @vazio
Cenário: Sem corretores cadastrados
Então vejo "Nenhum corretor captador vinculado"

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor vê tudo em modo leitura
Dado que sou auditor (apenas "properties:read")
Então o botão "Editar Imóvel" fica oculto
E não vejo botões de upload, status dropdown nem CTAs de ação

@permissoes @cliente
Cenário: Cliente é redirecionado para o Portal
Dado que sou cliente autenticado no admin
Quando acesso "/imoveis/:id"
Então sou redirecionado para o portal

# ────────────────────────────────────────────────────────────────────────────
# ERROS
# ────────────────────────────────────────────────────────────────────────────

@erro @rede @salvar
Cenário: Falha de rede ao salvar mostra retry preservando dados
Dado que estou editando o imóvel
E `propertyService.update()` falha por rede
Então vejo o toast de erro
E os dados continuam preenchidos no formulário
