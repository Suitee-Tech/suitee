# lang: pt-BR

Funcionalidade: Trilha de Auditoria (Audit Trail)
Como admin, gestor, operações, financeiro ou auditor
Quero consultar o histórico completo de alterações da plataforma
Para investigar incidentes, compliance e analisar comportamento

Contexto: Acessar a trilha de auditoria
Dado que estou autenticado com permissão "system:view_audit_trail"
E acesso "https://app.suitee.com.br/audit-trail"
Então vejo o título "Audit Trail" com ícone History
E vejo o subtítulo "Histórico completo de alterações do sistema"

# ────────────────────────────────────────────────────────────────────────────
# CARDS DE ESTATÍSTICAS
# ────────────────────────────────────────────────────────────────────────────

@stats @cards
Cenário: 7 cards de stats no topo
Dado que existem entries no audit log
Então vejo os cards:
  | card        | conteudo                                        |
  | Total       | total de entries com filtros aplicados          |
  | Transações  | count de `entityType="transaction"`             |
  | Contratos   | count de `entityType="contract"`                |
  | Documentos  | count de `entityType="document"`                |
  | Tickets     | count de `entityType="ticket"`                  |
  | Negociações | count de `entityType="deal"`                    |
  | Imóveis     | count de `entityType="property"`                |

@stats @click-card
Cenário: Clicar em card de stat reseta paginação
Dado que estou na página 3
Quando clico em um card
Então `setCurrentPage(1)` é chamado
E vejo a primeira página dos resultados filtrados

# ────────────────────────────────────────────────────────────────────────────
# FILTROS
# ────────────────────────────────────────────────────────────────────────────

@filtros @busca
Cenário: Buscar por usuário, ID, campo ou valor
Dado que o campo de busca tem placeholder "Buscar por usuario, ID, campo ou valor..."
Quando digito um termo
Então a lista filtra em tempo real

@filtros @entidade
Esquema do Cenário: Filtro de entidade
Quando seleciono "<entidade_raw>" no dropdown
Então a lista mostra apenas eventos daquela entidade
Exemplos:
  | entidade_raw | label                |
  | (todos)      | Todos                |
  | transaction  | Transação            |
  | contract     | Contrato             |
  | document     | Documento            |
  | ticket       | Ticket               |
  | deal         | Negociação           |
  | property     | Imóvel               |

@filtros @acao
Esquema do Cenário: Filtro de tipo de ação
Quando seleciono "<acao_raw>"
Então a lista mostra apenas aquele tipo
Exemplos:
  | acao_raw       | label                  |
  | (todos)        | Todos                  |
  | criacao        | Criacao                |
  | edicao         | Edicao                 |
  | status_change  | Alteracao de Status    |
  | exclusao       | Exclusao               |

@filtros @usuario
Cenário: Filtro de usuário com dropdown dinâmico
Dado que existem usuários no log
Então vejo um dropdown com a lista de usuários extraída do audit log
E posso filtrar por usuário específico

@filtros @data
Cenário: Range de datas via inputs separados
Então vejo dois inputs type="date" separados por " ate "
E o filtro casa quando `timestamp >= dateFrom && timestamp <= dateTo`

@filtros @limpar
Cenário: Botão "Limpar" só aparece com filtros ativos
Dado que tenho ao menos um filtro aplicado
Então vejo o botão "Limpar todos os filtros"
Quando clico
Então todos os filtros resetam

# ────────────────────────────────────────────────────────────────────────────
# TIMELINE DE EVENTOS
# ────────────────────────────────────────────────────────────────────────────

@timeline @colunas
Cenário: Cada entry mostra campos consolidados
Dado que existe uma entry
Então observo:
  | campo       | conteudo                                                       |
  | Timestamp   | data + hora ("{date} as {time}")                               |
  | Autor       | usuário ou "sistema"                                            |
  | Ação        | label localizada                                                |
  | Entidade    | tipo + ID                                                       |
  | Diff        | resumo ou "{N} campos alterados"                                 |

@timeline @timestamp-relativo
Esquema do Cenário: Timestamps relativos legíveis
Dado que a entry foi criada "<intervalo>" atrás
Então o timestamp relativo mostra "<texto>"
Exemplos:
  | intervalo       | texto              |
  | < 1 minuto      | Agora mesmo        |
  | 5 minutos       | Ha 5 min           |
  | 2 horas         | Ha 2h              |
  | 3 dias          | Ha 3 dias          |
  | > 7 dias        | data formatada     |

@timeline @ordenacao
Cenário: Ordenação fixa por data desc
Então vejo "Ordenado por data (mais recente)"

@timeline @paginacao
Cenário: 25 entries por página
Dado que existem 100 entries
Então vejo "Mostrando 1-25 de 100 registros"
E vejo botões "Anterior" / "Próximo"

@timeline @paginacao @singular-plural
Esquema do Cenário: Contador respeita singular/plural
Dado que existem "<count>" entries
Então vejo "<texto>"
Exemplos:
  | count | texto                       |
  | 0     | Nenhum registro encontrado  |
  | 1     | 1 registro encontrado       |
  | 25    | 25 registros encontrados    |

# ────────────────────────────────────────────────────────────────────────────
# DETALHE EXPANDIDO
# ────────────────────────────────────────────────────────────────────────────

@detalhe @expandir
Cenário: Clicar em entry expande o detalhe
Dado que clico em uma entry
Então vejo:
  | bloco       | conteudo                                              |
  | Usuário     | nome + email                                          |
  | Timestamp   | data + hora completa                                  |
  | Campos      | lista de campos alterados                             |

@detalhe @diff
Cenário: Diff mostra oldValue → newValue
Dado que uma entry tem campo alterado
Então observo:
  | elemento         | estilo                              |
  | oldValue         | strike-through + bg-status-critical  |
  | seta             | ícone ArrowRight                    |
  | newValue         | bg-status-ok                        |

@detalhe @criacao
Cenário: Entry de criação mostra apenas newValue
Dado que a ação é "criacao"
Então vejo apenas o newValue (sem oldValue/seta)

@detalhe @label
Esquema do Cenário: Label do detalhe varia conforme campos
Dado que existem "<n>" campos alterados
Então vejo "<texto>"
Exemplos:
  | n  | texto                     |
  | 1  | Campo 'nome' alterado     |
  | 3  | 3 campos alterados        |

# ────────────────────────────────────────────────────────────────────────────
# EXPORTAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@exportar @csv
Cenário: Exportar CSV com BOM e separador `;`
Dado que tenho filtros aplicados
Quando clico em "Exportar CSV"
Então o arquivo é gerado com BOM `﻿`
E separador `;`
E o filename é `audit-trail-global-{data}.csv`

@exportar @pdf
Cenário: Exportar PDF com cabeçalho Suitee
Quando clico em "Exportar PDF"
Então um popup de impressão abre
E o cabeçalho é "Historico de Alteracoes Completo"
E a metadata mostra "Gerado em {dateStr} as {timeStr} | {N} registro(s)"
E o rodapé é "Documento gerado automaticamente pelo suitee - Audit Trail Global"

@exportar @async
Cenário: Período grande move exportação para fila assíncrona
Dado que o período exportado excede o limite síncrono
Então a UI mostra "Processando em segundo plano..."
E recebo notificação quando o arquivo está pronto

# ────────────────────────────────────────────────────────────────────────────
# EMPTY STATE
# ────────────────────────────────────────────────────────────────────────────

@vazio @sem-filtros
Cenário: Sem registros e sem filtros
Dado que o audit log está vazio
Então vejo "Nenhum registro de alteração encontrado"
E vejo "O histórico será preenchido automaticamente"

@vazio @com-filtros
Cenário: Sem registros após filtros
Dado que apliquei filtros que retornam vazio
Então vejo "Nenhum registro de alteração encontrado"
E vejo "Tente ajustar os filtros ou busca"

# ────────────────────────────────────────────────────────────────────────────
# RETENÇÃO E LGPD
# ────────────────────────────────────────────────────────────────────────────

@retencao
Cenário: Política de retenção arquiva entries antigas
Dado que o sistema tem política definida
Quando o período expira
Então as entries são marcadas como arquivadas
E podem ser restauradas sob solicitação

@lgpd @mascarar
Cenário: Dados sensíveis aparecem mascarados
Dado que uma entry contém CPF/dados pessoais
Então o campo aparece mascarado (ex.: "***.***.***-XX")

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES E ISOLAMENTO
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor tem acesso completo (read-only)
Dado que sou auditor
Então vejo todas as entries da minha empresa
E posso filtrar, exportar e expandir detalhes

@permissoes @tenant-isolation
Cenário: Cada empresa vê apenas suas próprias entries
Dado que pertenço à empresa A
Então o backend filtra `tenant_id` automaticamente
E nunca vejo entries da empresa B

@permissoes @sem-acesso
Cenário: Perfis sem "system:view_audit_trail" são redirecionados
Dado que sou corretor, marketing, cliente ou parceiro
Quando acesso "/audit-trail"
Então sou redirecionado para "/access-denied"
