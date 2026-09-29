# lang: pt-BR

Funcionalidade: Repositório de Documentos (Central de Documentos)
Como um usuário da imobiliária
Quero buscar, organizar e baixar documentos centralizados (contratos, propostas, vistorias, anexos)
Para acessar a documentação com agilidade e manter notas/tags atualizadas

Contexto: Acessar o repositório
Dado que estou autenticado com permissão "documents:read"
E acesso "https://app.suitee.com.br/documentos"
Então vejo o título "Central de Documentos"
E vejo o subtítulo "Repositório unificado de contratos, propostas e due diligence"
E vejo o toggle de visualização (List / Grid)

# ────────────────────────────────────────────────────────────────────────────
# KPIs DO TOPO
# ────────────────────────────────────────────────────────────────────────────

@kpis
Cenário: 4 KPIs com ícones
Dado que existem documentos cadastrados
Então vejo os KPIs em grid (2 cols mobile, 4 cols desktop):
  | kpi         | fonte                                                            | icone           | cor       |
  | Total       | `documents.length`                                               | FolderOpen      | neutro    |
  | Assinados   | count(status === "assinado")                                     | CheckCircle2    | verde     |
  | Pendentes   | count(status in ["pendente_assinatura", "parcialmente_assinado"]) | Clock          | laranja   |
  | Contratos   | count(category === "contrato")                                   | FileText        | azul      |

# ────────────────────────────────────────────────────────────────────────────
# BUSCA E FILTROS
# ────────────────────────────────────────────────────────────────────────────

@busca
Cenário: Search bar centralizada com placeholder
Então vejo o campo de busca com placeholder "Buscar por nome, responsável ou cliente..."
Quando digito um termo
Então `searchTerm` é debounced via `useDeferredValue`
E o backend recebe `params.q` para filtrar

@sidebar @folder-tree
Cenário: Sidebar de pastas/filtros (DocumentFolderTree)
Dado que estou em viewport desktop
Então vejo a sidebar com seções:
  | secao        | itens                                                |
  | Todas        | "all" (default)                                       |
  | Inteligente  | Rascunhos, Aguardando Assinatura, Últimos 7 dias      |
  | Categorias   | Contratos, Aditivos, Vistorias, Laudos, Procurações, Recibos, Outros |
  | Tags         | top 5 tags + counts                                    |

@filtros @category
Esquema do Cenário: Filtrar por categoria do documento
Quando seleciono o folder "category:<categoria>"
Então `params.category = "<categoria>"`
E só vejo documentos daquela categoria
Exemplos:
  | categoria   |
  | contrato    |
  | aditivo     |
  | vistoria    |
  | laudo       |
  | procuracao  |
  | recibo      |
  | outros      |

@filtros @smart
Esquema do Cenário: Filtros inteligentes (smart folders)
Quando seleciono "<smart>"
Então o backend filtra por "<criterio>"
Exemplos:
  | smart                            | criterio                                |
  | smart:rascunho                   | params.status = "rascunho"              |
  | smart:waiting                    | params.status = "pendente_assinatura"   |
  | smart:recent (Últimos 7 dias)    | cutoff client-side = Date.now() - 7d    |

@filtros @tags
Cenário: Filtrar por tag
Quando seleciono "tag:<tag>" na sidebar
Então `params.tags = [tag]` é enviado ao backend

@filtros @pin
Cenário: Pinar/despinar folder
Quando clico no ícone Star de um folder
Então `togglePinFolder(folder)` atualiza `viewPrefs.pinnedFolders`
E o folder fica destacado/desdestacado

# ────────────────────────────────────────────────────────────────────────────
# TOGGLE LIST / GRID
# ────────────────────────────────────────────────────────────────────────────

@vista @toggle
Esquema do Cenário: Alternar entre lista e grid
Quando clico no toggle "<modo>"
Então `setViewPrefs({viewMode: "<modo>"})` é chamado
E a renderização muda
Exemplos:
  | modo  |
  | list  |
  | grid  |

# ────────────────────────────────────────────────────────────────────────────
# VISTA LISTA (padrão)
# ────────────────────────────────────────────────────────────────────────────

@vista @lista @card
Cenário: Card de documento exibe dados completos
Dado que estou na vista lista
Então cada card mostra:
  | bloco                                              |
  | ícone FileText (verde se assinado)                 |
  | name (truncate)                                    |
  | metadata: uploadedBy (badge) + contrato ref        |
  | badges: categoria + status                          |
  | tags (slice 0,3 + "+N")                            |
  | footer: uploadDate (formatado pt-BR) + fileSize    |

@vista @lista @hover @acoes
Cenário: Ações aparecem no hover
Dado que pairo o mouse sobre um card
Então vejo os ícones:
  | acao      | icone      | condicao                            |
  | Visualizar| Eye        | sempre                              |
  | Baixar    | Download   | apenas se `fileUrl` está definido   |
  | Excluir   | Trash      | sempre                              |

# ────────────────────────────────────────────────────────────────────────────
# VISTA GRID
# ────────────────────────────────────────────────────────────────────────────

@vista @grid @cards
Cenário: Grid responsivo de DocumentGridCards
Dado que estou na vista grid
Então vejo um grid: 1 col mobile, 2 cols sm, 3 cols lg, 4 cols xl
E cada card é um `DocumentGridCard`

# ────────────────────────────────────────────────────────────────────────────
# DETALHE DO DOCUMENTO (DRAWER)
# ────────────────────────────────────────────────────────────────────────────

@detalhe @abrir
Cenário: Clicar em card abre `DocumentDetailDrawer`
Dado que clico em um documento
Então `setShowDocDetail(doc)` é chamado
E o `ExpandableSidePanel` abre (tamanho 2xl, expansível para full)
E o título exibido é "Detalhes do Documento"

@detalhe @nome
Cenário: Nome do documento é editável inline
Dado que abri o detalhe
Então o nome aparece em um input
E posso editar diretamente
E as alterações disparam autosave

@detalhe @metadados
Cenário: Metadata em grid de 2 colunas
Então vejo os labels:
  | label         | conteudo            |
  | Formato       | file_type           |
  | Tamanho       | fileSize formatado  |
  | Upload em     | data formatada      |
  | Enviado por   | uploaded_by         |

@detalhe @tags
Cenário: Tags editáveis com MultiSelectTagPicker
Dado que o componente de tags aceita criação
Então vejo o input com `allowCreate=true`
E `knownTags` (de `documentService.listKnownTags()`) servem de sugestão

@detalhe @notas
Cenário: Notas em textarea autosalvável
Então vejo o label "Notas"
E vejo a textarea com placeholder "Anotações internas sobre este documento"
E `min-h-[80px]`

@detalhe @autosave @status
Esquema do Cenário: Indicador de status do autosave
Dado que estou editando metadados do documento
Quando o status é "<status>"
Então vejo a label "<texto>"
Exemplos:
  | status   | texto                                  |
  | saving   | Salvando…                              |
  | error    | Erro: {error ?? 'tente novamente'}     |
  | saved    | Salvo às HH:MM                         |
  | idle     | Edições são salvas automaticamente     |

@detalhe @preview @disponivel
Cenário: Botão de preview habilitado quando arquivo está pronto
Dado que o documento tem `fileUrl` e não é rascunho
Então vejo o botão "Visualizar arquivo"

@detalhe @preview @indisponivel
Cenário: Botão de preview desabilitado para rascunhos
Dado que o documento é "rascunho" sem fileUrl
Então o botão mostra "Arquivo ainda não disponível" (desabilitado)

@detalhe @preview @abrir
Cenário: Abrir viewer modal
Quando clico em "Visualizar arquivo"
Então `setViewerOpen(true)`
E o `DocumentViewerDialog` renderiza PDF/imagem/DOCX baseado em `contentType`

# ────────────────────────────────────────────────────────────────────────────
# DOWNLOAD
# ────────────────────────────────────────────────────────────────────────────

@download @sucesso
Cenário: Baixar documento tenta presignedUrl primeiro
Dado que clico em "Baixar"
Quando `documentService.getPresignedDownloadUrl(id)` retorna URL válida
Então `window.open` abre a URL

@download @fallback
Cenário: Falha do presignedUrl usa fallback blob
Dado que `presignedUrl` falha
Então o serviço faz fallback para blob download

@download @erro
Cenário: Falha completa mostra toast
Dado que ambos os métodos de download falham
Então vejo o toast "Não foi possível baixar este documento."

# ────────────────────────────────────────────────────────────────────────────
# EXCLUIR
# ────────────────────────────────────────────────────────────────────────────

@excluir @admin @gestor @operacoes
Cenário: Excluir documento (sem confirm dialog)
Dado que tenho permissão "documents:delete"
Quando clico no ícone Trash
Então `deleteDocFromCrm(id)` é chamado diretamente
E `queryClient.invalidateQueries(["documents"])` recarrega a lista
E se o detalhe estava aberto, ele fecha

@excluir @erro
Cenário: Falha ao excluir mostra toast
Dado que a deleção falha
Então vejo o toast "Não foi possível excluir este documento."

# ────────────────────────────────────────────────────────────────────────────
# AUDIT TRAIL
# ────────────────────────────────────────────────────────────────────────────

@audit @abrir
Cenário: Botão "Histórico" abre AuditTrailPanel
Dado que tenho permissão "system:view_audit_trail"
Quando clico em "Histórico" no drawer
Então `setAuditDocId(id)` é chamado
E o `AuditTrailPanel` abre com `entityType="document"`

# ────────────────────────────────────────────────────────────────────────────
# CATEGORIAS E STATUS
# ────────────────────────────────────────────────────────────────────────────

@status
Esquema do Cenário: Status do documento e cor
Dado que o documento tem status "<status>"
Então vejo a label "<label>" com ícone "<icone>" e cor "<cor>"
Exemplos:
  | status                  | label                  | icone         | cor             |
  | assinado                | Assinado               | CheckCircle2  | status-ok       |
  | pendente_assinatura     | Aguardando Assinatura  | Clock         | status-warning  |
  | parcialmente_assinado   | Parcialmente Assinado  | Clock         | status-warning  |
  | rascunho                | Rascunho               | FileText      | muted           |

# ────────────────────────────────────────────────────────────────────────────
# ESTADOS
# ────────────────────────────────────────────────────────────────────────────

@loading
Cenário: ListSkeleton com 4 placeholders animados
Dado que `documentService.getAll()` ainda não retornou
Então vejo 4 linhas com `animate-pulse`

@vazio
Cenário: Empty state quando lista filtrada está vazia
Dado que filtros retornam vazio
Então vejo o `EmptyState` com ícone FolderOpen
E vejo a mensagem "Nenhum documento encontrado"
E o card tem border `border-dashed`

# ────────────────────────────────────────────────────────────────────────────
# REAL-TIME
# ────────────────────────────────────────────────────────────────────────────

@realtime @ws
Cenário: WebSocket invalida queries de documentos
Dado que o WebSocket está conectado
Quando recebo eventos relacionados a contracts/documents/deals
Então `queryClient.invalidateQueries({queryKey: ["documents"]})` é chamado
E a lista é re-buscada

# ────────────────────────────────────────────────────────────────────────────
# COMPROVANTES FINANCEIROS CENTRALIZADOS
# ────────────────────────────────────────────────────────────────────────────

@financeiro @comprovante
Cenário: Comprovante financeiro aparece na Central
Dado que um comprovante é enviado via POST /proofs (toca-financial)
Quando o evento "financial.proof_uploaded" é consumido pelo toca-deal
Então um Document é materializado com:
  | campo        | valor                                        |
  | category     | comprovante                                  |
  | source       | toca-financial                               |
  | entity_type  | financial                                    |
  | status       | pendente (não exige assinatura)              |
  | tags         | ["financeiro", <kind>]                       |
E o comprovante aparece na origem "financeiro" com nome "Comprovante <kind> — <filename>"

@financeiro @materializacao
Cenário: Bytes do comprovante são copiados para o bucket de documentos
Dado que o serviço de storage implementa DownloadService
Então os bytes do bucket financial-proofs são copiados para o bucket de documentos
E o Document fica com persistence_status "stored" (preview/download funcionam sem depender do endpoint /proofs autenticado)

@financeiro @idempotencia
Cenário: Redelivery do evento não duplica o comprovante
Dado que o mesmo "financial.proof_uploaded" é entregue duas vezes
Então apenas um Document é criado (id derivado do object_key)

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor vê documentos e histórico mas não consegue alterar
Dado que sou auditor
Então os botões de excluir ficam ocultos via `<Can permission="documents:delete">`
E o autosave (que exige documents:write) não dispara

@permissoes @cliente
Cenário: Cliente acessa documentos via Portal
Dado que sou cliente
Quando tento acessar "/documentos" admin
Então sou redirecionado para "/portal/locacao/{id}" (cliente vê documentos via locação no portal)

@permissoes @marketing @parceiro
Cenário: Perfis sem "documents:read" são redirecionados
Dado que sou marketing ou parceiro
Quando acesso "/documentos"
Então sou redirecionado para "/access-denied"

# ────────────────────────────────────────────────────────────────────────────
# EDGE CASES
# ────────────────────────────────────────────────────────────────────────────

@edge @data-invalida
Cenário: Data inválida exibe "—"
Dado que `upload_date` é inválida ou nula
Então `formatUploadDate()` retorna "—"

@edge @tamanho-zero
Cenário: Tamanho do arquivo zero para rascunhos
Dado que o documento é rascunho sem arquivo
Então `formatFileSize()` retorna "—"
Dado que o documento tem 0 bytes (não rascunho)
Então `formatFileSize()` retorna "0 B"

@edge @tags-overflow
Cenário: Mais de 3 tags são truncadas
Dado que o documento tem 5 tags
Então vejo as primeiras 3 tags + label "+2"
