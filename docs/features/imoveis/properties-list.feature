# lang: pt-BR

Funcionalidade: Listagem de Imóveis (Estoque)
Como um usuário com acesso ao portfólio
Quero navegar, filtrar e buscar imóveis cadastrados
Para encontrar rapidamente o imóvel certo para um lead

Contexto: Acessar a listagem de imóveis
Dado que estou autenticado com permissão "properties:read"
E acesso "https://app.suitee.com.br/imoveis"
Então vejo o título "Estoque de Imóveis"
E vejo o subtítulo "Busque e gerencie os imóveis do portfólio"
E vejo o campo de busca com placeholder "Buscar por ID, bairro ou título…"
E vejo o botão "Novo Cadastro" (se tenho permissão "properties:write")
E vejo as tabs de status:
  | tab                       |
  | Todos                     |
  | Captação & Portfólio      |
  | Anunciado                 |
  | Em Negociação             |
  | Fechados                  |

# ────────────────────────────────────────────────────────────────────────────
# VISUALIZAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@listagem @grid
Cenário: Grid responsivo de cards
Dado que existem imóveis cadastrados
Então vejo o grid com 1 coluna mobile, 2 md, 3 xl, 4 2xl
E cada card tem imagem com zoom no hover e gradient overlay

@listagem @card
Cenário: Card de imóvel exibe informações principais
Dado que vejo um card
Então no canto superior esquerdo vejo o badge de status
E no canto inferior esquerdo vejo a pill de tipo
E no canto inferior direito vejo "REF: {id_curto}"
E no canto superior direito vejo o menu de 3 pontos
E vejo o título, endereço (formatado via `formatPropertyAddress`)
E vejo métricas (Quartos/Banheiros/Área) em grid de 3 colunas
E vejo o rótulo "VALOR VENDA" + valor formatado em BRL

@listagem @loading
Cenário: Skeleton aparece durante o carregamento

@listagem @empty-portfolio
Cenário: Sem imóveis cadastrados exibe empty state com CTA
Dado que não há imóveis na empresa
Então vejo o ícone Building2
E vejo a mensagem "Seu portfólio está vazio"
E vejo o botão "Adicionar Novo Imóvel"

@listagem @empty-search
Cenário: Filtros sem resultado exibem empty state contextual
Dado que apliquei filtros que retornam 0 resultados
Então vejo o ícone Search
E vejo "Nenhum imóvel encontrado…"
E vejo o botão "Limpar Filtros"

# ────────────────────────────────────────────────────────────────────────────
# TABS DE STATUS
# ────────────────────────────────────────────────────────────────────────────

@tabs @filtrar
Esquema do Cenário: Cada tab agrupa estados específicos
Quando clico na tab "<tab>"
Então a lista exibe imóveis com `status` em "<estados>"
Exemplos:
  | tab                       | estados                                                                       |
  | Todos                     | (sem filtro)                                                                  |
  | Captação & Portfólio      | Em Captação, Em Portfólio                                                     |
  | Anunciado                 | Anunciado, Disponível                                                         |
  | Em Negociação             | Em Atendimento, Em Negociação, Em Proposta, Em Análise, Em Contrato           |
  | Fechados                  | Alugado, Vendido, Em Administração, Em Rescisão, Inativo                      |

# ────────────────────────────────────────────────────────────────────────────
# FILTROS AVANÇADOS (SIDEBAR COLLAPSÍVEL)
# ────────────────────────────────────────────────────────────────────────────

@filtros @tipo
Esquema do Cenário: Filtrar por tipo de imóvel
Quando seleciono "<tipo>"
Então apenas imóveis daquele tipo aparecem
Exemplos:
  | tipo        |
  | Todos       |
  | Apartamento |
  | Casa        |
  | Cobertura   |
  | Studio      |
  | Loft        |

@filtros @preco
Esquema do Cenário: Filtrar por faixa de preço
Quando seleciono "<faixa>"
Então apenas imóveis dentro da faixa aparecem
Exemplos:
  | faixa        |
  | Todos        |
  | Até 1M       |
  | 1M - 3M      |
  | Acima 3M     |

@filtros @quartos
Esquema do Cenário: Filtrar por número mínimo de quartos
Quando seleciono "<qtde>"
Então apenas imóveis com `quartos >= valor` aparecem
Exemplos:
  | qtde |
  | Qqr  |
  | 1+   |
  | 2+   |
  | 3+   |
  | 4+   |

@filtros @badge
Cenário: Badge exibe contador de filtros ativos
Dado que apliquei 3 filtros
Então vejo um badge com "3" no botão "Filtros"

@filtros @limpar
Cenário: Botão "Limpar Filtros" reseta seleções
Dado que tenho filtros ativos
Quando clico em "Limpar Filtros"
Então todos os filtros voltam ao padrão

# ────────────────────────────────────────────────────────────────────────────
# STATUS COLORS
# ────────────────────────────────────────────────────────────────────────────

@status @cores
Esquema do Cenário: Badge de status tem cor adequada
Dado que um imóvel está no status "<status>"
Então o badge tem cor "<cor>"
Exemplos:
  | status            | cor                                  |
  | Em Captação       | bg-stage-contract                    |
  | Em Portfólio      | primary-500                          |
  | Anunciado         | (cor própria)                        |
  | Em Atendimento    | (cor própria)                        |
  | Em Negociação     | (cor própria)                        |
  | Em Proposta       | (cor própria)                        |
  | Em Análise        | (cor própria)                        |
  | Em Contrato       | (cor própria)                        |
  | Alugado           | (cor própria)                        |
  | Vendido           | status-critical                      |
  | Em Administração  | (cor própria)                        |
  | Em Rescisão       | (cor própria)                        |
  | Disponível        | (cor própria)                        |
  | Inativo           | (cor própria)                        |

# ────────────────────────────────────────────────────────────────────────────
# BUSCA
# ────────────────────────────────────────────────────────────────────────────

@busca
Cenário: Buscar imóvel por ID, bairro ou título
Dado que existem imóveis com titulos variados
Quando digito um termo no campo de busca
Então a tabela filtra em tempo real por `id`, `endereço` ou `título`

# ────────────────────────────────────────────────────────────────────────────
# NAVEGAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@navegacao @abrir
Cenário: Clicar em card abre detalhe do imóvel
Dado que estou na lista
Quando clico em um card
Então sou levado para "/imoveis/{id}"

@novo-cadastro @admin @gestor @corretor @operacoes @marketing @parceiro
Cenário: Botão "Novo Cadastro" só aparece com permissão "properties:write"
Dado que tenho permissão "properties:write"
Então vejo o botão "Novo Cadastro" (com ícone "+")
Quando clico
Então o modal de criação de imóvel abre

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @sem-write @auditor @financeiro @cliente
Cenário: Auditor, financeiro e cliente veem listagem sem ações de escrita
Dado que sou auditor, financeiro ou cliente
Então o botão "Novo Cadastro" fica oculto
E posso filtrar e navegar normalmente

@permissoes @cliente
Cenário: Cliente acessa propriedades pelo Portal
Dado que sou cliente autenticado no admin
Quando acesso "/imoveis"
Então sou redirecionado para "/portal/imoveis"

# ────────────────────────────────────────────────────────────────────────────
# ERROS
# ────────────────────────────────────────────────────────────────────────────

@erro @rede
Cenário: Falha de rede ao carregar exibe estado de erro com retry
Dado que `propertyService.list()` falha
Então vejo o estado de erro com botão "Tentar novamente"
