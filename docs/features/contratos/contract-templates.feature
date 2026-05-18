# lang: pt-BR

Funcionalidade: Modelos de Contrato (Templates DOCX)
Como admin, gestor ou operações
Quero criar e manter modelos reutilizáveis de contrato com variáveis dinâmicas
Para padronizar a documentação e acelerar a geração de contratos

Contexto: Acessar a página de Modelos
Dado que estou autenticado com permissão "templates:read"
E acesso "https://app.suitee.com.br/modelos-contrato"
Então vejo o título "Modelos de Contrato"
E vejo o subtítulo "Gerencie os templates de contratos para a esteira digital"
E vejo o botão "Novo Modelo" (se tenho "templates:write")

# ────────────────────────────────────────────────────────────────────────────
# LISTAGEM (GRID DE CARDS)
# ────────────────────────────────────────────────────────────────────────────

@listagem @grid
Cenário: Grid responsivo de cards
Dado que existem modelos cadastrados
Então vejo um grid com 3 colunas em desktop (lg:grid-cols-3)
E cada card tem:
  | bloco                                          |
  | ícone FileText em pill azul                    |
  | nome + descrição                               |
  | preview de até 3 variáveis                     |
  | data "Atualizado em {data}"                    |
E ao hover, vejo `shadow-md`

@listagem @loading
Cenário: Carregando mostra placeholder
Dado que `templateService.list()` ainda não retornou
Então vejo "Carregando modelos..."

@listagem @vazio
Cenário: Empty state quando não há modelos
Dado que `list()` retornou vazio
Então vejo o `EmptyState` com ícone FileText
E vejo o título "Nenhum modelo encontrado"
E vejo a mensagem "Crie seu primeiro modelo de contrato para usar na esteira digital."
E vejo o botão "Criar Modelo"

# ────────────────────────────────────────────────────────────────────────────
# CRIAÇÃO E EDIÇÃO
# ────────────────────────────────────────────────────────────────────────────

@criar @admin @gestor @operacoes
Cenário: Botão "Novo Modelo" abre o editor com DOCX em branco
Dado que tenho permissão "templates:write"
Quando clico em "Novo Modelo"
Então `handleCreateNew()` carrega `BlankDOCX`
E o modal/editor abre em modo de criação

@editar @abrir
Cenário: Clicar em card abre o editor
Dado que clico em um modelo existente
Então `handleEdit(tpl)` carrega o `file` em base64
E o nome + descrição vêm pré-preenchidos
E o editor SuperDoc renderiza o conteúdo

@duplicar @admin @gestor @operacoes
Cenário: Duplicar modelo cria cópia
Dado que clico no ícone "Copy" de um modelo
Então `handleDuplicate(tpl)` chama `templateService.create({...tpl, name: "${tpl.name} (Cópia)"})`
E vejo o toast "Modelo duplicado"

@duplicar @erro
Cenário: Falha ao duplicar mostra toast
Dado que a operação falha
Então vejo o toast "Erro ao duplicar modelo"

@excluir @admin @gestor @operacoes
Cenário: Excluir modelo pede confirmação
Dado que clico no ícone "Trash" de um modelo
Então um confirm aparece: "Tem certeza que deseja excluir este modelo?"
Quando confirmo
Então `templateService.delete(id)` é chamado
E vejo o toast "Modelo excluído com sucesso"

@excluir @cancelar
Cenário: Cancelar exclusão não chama API
Quando clico em "Cancelar" no confirm
Então nenhuma requisição é feita

@excluir @erro
Cenário: Falha na exclusão mostra toast
Dado que `templateService.delete()` falha
Então vejo o toast "Erro ao excluir modelo"

# ────────────────────────────────────────────────────────────────────────────
# EDITOR SUPERDOC
# ────────────────────────────────────────────────────────────────────────────

@editor @toolbar
Cenário: Toolbar do editor mostra controles
Dado que abri o editor
Então vejo na toolbar:
  | controle                          |
  | Botão close (X)                   |
  | Input "Nome do modelo"            |
  | Input "Descrição"                 |
  | Botão "Texto → Variável"          |
  | Botão "Importar .docx"            |
  | Botão fullscreen                  |
  | Botão "Salvar" (primário)         |

@editor @layout
Cenário: Workspace split tem sidebar + canvas
Então o layout é:
  | area                                | tamanho                            |
  | Sidebar de variáveis                | md:w-80, h-[35vh] mobile / h-full  |
  | Canvas editor SuperDoc              | flex-1, centered, max-w-[850px]    |

@editor @drag-indicator
Cenário: Indicador visual ao arrastar variável
Dado que estou arrastando uma variável da sidebar
Quando o cursor entra na área do editor
Então o canvas ganha `ring-2 ring-primary-400`

@editor @nao-inicializado
Cenário: Erro se editor não inicializou
Dado que cliquei em alguma ação antes do editor carregar
Então vejo o toast "Editor não inicializado"

# ────────────────────────────────────────────────────────────────────────────
# SIDEBAR DE VARIÁVEIS
# ────────────────────────────────────────────────────────────────────────────

@variaveis @sidebar
Cenário: Sidebar tem busca + tabs
Dado que o editor está aberto
Então vejo:
  | elemento                                   |
  | Input de busca "Buscar variável..."        |
  | Tab "Sistema" (CONTRACT_VARIABLES)         |
  | Tab "No Documento" (detectadas no editor)  |

@variaveis @stats
Cenário: Sidebar mostra contagens identificadas vs pendentes
Então vejo:
  | stat                              | icone                                |
  | "{N} identificadas"               | CheckCircle verde                    |
  | "{N} pendentes"                   | AlertTriangle laranja                |

@variaveis @categorias
Cenário: Variáveis "Sistema" agrupadas por categoria
Então a tab "Sistema" lista:
  | categoria   |
  | Pessoas     |
  | Imóvel      |
  | Negócio     |
  | Negociação  |
  | Financeiro  |
  | Contrato    |
  | Data        |

@variaveis @copiar
Cenário: Clicar em variável copia para o clipboard
Quando clico em uma variável na sidebar
Então o conteúdo `{{key}}` é copiado
E vejo o toast "Copiado: {{key}}"

@variaveis @drag-drop @sucesso
Cenário: Arrastar variável para o editor a insere no documento
Dado que arrasto uma variável da sidebar
Quando solto dentro do canvas
Então a variável é inserida no documento
E vejo o toast "Variável {{text}} inserida no documento"

@variaveis @drag-drop @fallback
Cenário: Drag-drop em fallback usa clipboard
Dado que o drag-drop nativo não funciona
Então a variável é copiada para o clipboard
E vejo "Variável {{text}} copiada — cole no documento com Ctrl+V"

@variaveis @detectar
Cenário: Plugin ProseMirror detecta variáveis automaticamente
Dado que o editor está carregado
Então o regex `\{\{([#\/^]?[a-zA-Z0-9_.]+)\}\}` identifica variáveis
E cada uma recebe classe "variable-highlight" (fundo verde, monospace)
E o hook `useVariableDetection` expõe `identifiedVars`, `unidentifiedKeys`, `allFoundKeys`

# ────────────────────────────────────────────────────────────────────────────
# MAPEAR / REMAPEAR / SUBSTITUIR
# ────────────────────────────────────────────────────────────────────────────

@variaveis @clicar
Cenário: Clicar em variável no editor abre dialog de mapeamento
Dado que clico em uma variável renderizada no documento
Então o CustomEvent `variable-clicked` é disparado
E o `VariableMappingDialog` abre

@variaveis @mapear @admin @gestor @operacoes
Cenário: Mapear variável não identificada para campo do sistema
Dado que o dialog está em modo "map"
Quando seleciono uma chave conhecida (do CONTRACT_VARIABLES)
Então a variável local fica vinculada
E vejo o toast "Variável atualizada para {{newKey}}"

@variaveis @remapear @admin @gestor @operacoes
Cenário: Remapear variável existente
Dado que o dialog está em modo "remap" com `oldKey` definido
Quando seleciono uma nova chave
Então `handleReplaceVariable(oldKey, newKey, isSingleReplace=false)` é chamado
E vejo o toast "Variável {{oldKey}} substituída por {{newKey}}"

@variaveis @substituir-selecao
Cenário: Substituir apenas a ocorrência selecionada
Dado que `isSingleReplace=true`
Quando confirmo a substituição
Então apenas a ocorrência selecionada muda
E demais ocorrências de `{{oldKey}}` permanecem

@variaveis @substituir-bulk
Cenário: Substituir em massa via PizZip (XML DOCX)
Dado que `isSingleReplace=false`
Quando confirmo a substituição
Então o documento DOCX é re-parseado via PizZip
E todas as ocorrências de `{{oldKey}}` viram `{{newKey}}`

@variaveis @substituir @erro
Cenário: Falha na substituição mostra toast
Dado que a substituição falha
Então vejo o toast "Erro ao substituir variável no documento"

@variaveis @criar-do-texto
Cenário: Criar variável a partir de texto selecionado
Dado que selecionei texto no editor
Quando aciono "Texto → Variável" via `TextToVariablePopover`
Então o texto selecionado vira `{{newKey}}`
E vejo o toast "Variável {{key}} copiada. Substitua o texto selecionado manualmente." quando não consegue substituir automaticamente

# ────────────────────────────────────────────────────────────────────────────
# IMPORTAR DOCX
# ────────────────────────────────────────────────────────────────────────────

@importar @docx @admin @gestor @operacoes
Cenário: Importar arquivo DOCX
Quando seleciono um arquivo `.docx`
Então `handleImportDocx(file)` valida o MIME type e a extensão
E o conteúdo é carregado no editor
E vejo o toast "Documento importado com sucesso!"

@importar @docx @erro @formato
Cenário: Importar arquivo não-DOCX mostra erro
Dado que tento importar um `.pdf` ou `.txt`
Então vejo o toast "Por favor, selecione um arquivo .docx válido"

# ────────────────────────────────────────────────────────────────────────────
# SALVAR TEMPLATE
# ────────────────────────────────────────────────────────────────────────────

@salvar @validacao
Cenário: Submeter sem nome bloqueia
Dado que o campo "Nome" está vazio
Quando clico em "Salvar"
Então vejo o toast "Nome do modelo é obrigatório"

@salvar @gerar-arquivo @erro
Cenário: Falha ao gerar arquivo do modelo
Dado que o export do DOCX falha
Então vejo o toast "Erro ao gerar arquivo do modelo"

@salvar @com-variaveis-pendentes
Cenário: Confirmar salvar com variáveis não identificadas
Dado que `detection.unidentifiedKeys.length > 0`
Quando clico em "Salvar"
Então um confirm aparece: "Existem {N} variáveis não identificadas no modelo (...). Deseja salvar mesmo assim?"
Quando confirmo
Então o template é salvo

@salvar @criar @sucesso
Cenário: Salvar novo modelo dispara create
Dado que preenchi nome e conteúdo
Quando clico em "Salvar"
Então `templateService.create()` é chamado
E vejo o toast "Modelo criado com sucesso"

@salvar @atualizar @sucesso
Cenário: Salvar modelo existente dispara update
Dado que estou editando um modelo existente
Quando clico em "Salvar"
Então `templateService.update(id, payload)` é chamado
E vejo o toast "Modelo atualizado com sucesso"

@salvar @erro
Cenário: Falha ao salvar mostra toast
Dado que a chamada de save falha
Então vejo o toast "Erro ao salvar modelo"

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor vê lista mas não cria/edita
Dado que sou auditor (apenas "templates:read")
Então os botões "Novo Modelo", "Editar", "Duplicar" e "Excluir" ficam ocultos
E posso clicar em cards para visualizar (read-only)

@permissoes @corretor @financeiro @marketing @cliente @parceiro
Cenário: Perfis sem "templates:read" são redirecionados
Dado que sou corretor, financeiro, marketing, cliente ou parceiro
Quando acesso "/modelos-contrato"
Então sou redirecionado para "/access-denied"
