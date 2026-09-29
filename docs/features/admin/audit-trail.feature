# lang: pt-BR

Funcionalidade: Trilha de Auditoria (Audit Trail)
Como admin, gestor, operações, financeiro ou auditor
Quero consultar o histórico central de mutações da plataforma
Para investigar incidentes, compliance e analisar comportamento

A página consome o endpoint central `GET /api/v1/audit-trail` (toca-auth),
que lê `audit.events` — o schema único onde TODOS os serviços gravam via
`pkg/audit.Record` (writes pós-commit pelo pool de serviço, particionamento
mensal, retenção de 5 anos). A página não usa mais o log client-side.

Contexto: Acessar a trilha de auditoria
Dado que estou autenticado com permissão "system:view_audit_trail"
E acesso "https://app.suitee.com.br/audit-trail"
Então vejo o título "Audit Trail" com ícone History
E vejo o subtítulo "Auditoria centralizada do sistema — todas as mutações de todos os serviços"

# ────────────────────────────────────────────────────────────────────────────
# CARREGAMENTO E PAGINAÇÃO (CURSOR)
# ────────────────────────────────────────────────────────────────────────────

@carregar
Cenário: Primeira página vem do servidor
Quando a página abre
Então `GET /api/v1/audit-trail?limit=50` é chamado
E a lista mostra os 50 eventos mais recentes primeiro (created_at DESC)

@carregar @falha
Cenário: Falha de carregamento mostra estado de erro
Dado que o endpoint responde erro
Então vejo "Não foi possível carregar" com a mensagem do erro
E a timeline não renderiza parcial

@paginacao @cursor
Cenário: "Carregar mais" usa cursor created_before
Dado que a primeira página veio cheia (50 registros)
Então vejo o botão "Carregar mais"
Quando clico
Então `GET /api/v1/audit-trail?created_before=<created_at do último item>&limit=50` é chamado
E os registros são anexados sem duplicar IDs já carregados

@paginacao @contador
Cenário: Contador reflete a página carregada
Dado que 50 registros foram carregados
Então vejo "50 registros carregados (mais antigos disponíveis)"

# ────────────────────────────────────────────────────────────────────────────
# FILTROS
# ────────────────────────────────────────────────────────────────────────────

@filtros @busca
Cenário: Busca textual filtra a página carregada
Dado que o campo de busca tem placeholder "Buscar na página por ação, entidade, ID ou valor..."
Quando digito um termo
Então a lista filtra em tempo real (ação, label da entidade, entity_id, ator e valores de before/after)

@filtros @entidade
Cenário: Filtro de entidade é servidor-side
Quando seleciono uma entidade no dropdown "Todas as entidades"
Então `GET /api/v1/audit-trail?entity_type=<tipo>` é chamado
E o dropdown lista os entity_type distintos da página carregada, com labels traduzidos
E a página recarrega da primeira posição

@filtros @acao
Cenário: Filtro de ação é servidor-side (match exato)
Quando seleciono uma ação no dropdown "Todas as ações"
Então `GET /api/v1/audit-trail?action=<acao>` é chamado
E o dropdown lista as ações distintas (formato dot-notation, ex.: "deal.status_changed")

@filtros @data
Cenário: Range de datas via inputs separados
Então vejo dois inputs type="date" separados por "até"
E o filtro envia `from=<data>` e `to=<data>T23:59:59` ao servidor

@filtros @limpar
Cenário: Botão "Limpar" só aparece com filtros ativos
Dado que tenho ao menos um filtro aplicado
Então vejo o botão "Limpar"
Quando clico
Então todos os filtros resetam e a primeira página recarrega

# ────────────────────────────────────────────────────────────────────────────
# TIMELINE DE EVENTOS
# ────────────────────────────────────────────────────────────────────────────

@timeline @badges
Cenário: Cada entry mostra os campos consolidados
Dado que existe uma entry
Então observo:
  | campo     | conteudo                                  |
  | ação      | dot-notation (ex.: "deal.status_changed") com ícone por tipo (create/update/delete/status) |
  | entidade  | label traduzido + entity_id               |
  | resumo    | "Campo X alterado" ou "N campos alterados" |
  | relativo  | "Agora mesmo", "Há 5 min", "Há 2h", "Há 3 dias", ou data formatada |

@timeline @ordenacao
Cenário: Ordenação fixa por data desc
Então vejo "Ordenado por data (mais recente)"

# ────────────────────────────────────────────────────────────────────────────
# DETALHE EXPANDIDO
# ────────────────────────────────────────────────────────────────────────────

@detalhe @expandir
Cenário: Clicar em entry expande o detalhe
Dado que clico em uma entry
Então vejo:
  | bloco     | conteudo                                  |
  | Ator      | actor_id (actor_type) + request_id quando presente |
  | Timestamp | data + hora completa                      |
  | Diff      | campos alterados entre before/after       |

@detalhe @diff
Cenário: Diff mostra oldValue → newValue
Dado que uma entry tem campo alterado
Então observo:
  | elemento | estilo                             |
  | oldValue | strike-through + bg-status-critical |
  | seta     | ícone ArrowRight                   |
  | newValue | bg-status-ok                       |

@detalhe @criacao
Cenário: Criação mostra apenas newValue
Dado que a entry não tem before para um campo
Então vejo apenas o newValue (sem oldValue/seta)

# ────────────────────────────────────────────────────────────────────────────
# EXPORTAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@exportar @csv
Cenário: Exportar CSV com BOM e separador `;`
Dado que há registros carregados na página
Quando clico em "Exportar CSV"
Então o arquivo é gerado com BOM `﻿` e separador `;`
E o filename é `audit-trail-global-{data}.csv`
E o CSV tem uma linha por campo alterado: Data/Hora, Usuário, Entidade, ID, Ação, Campo, Valor Anterior, Novo Valor
E valores PII são mascarados via `maskAuditValue`

# ────────────────────────────────────────────────────────────────────────────
# EMPTY STATE
# ────────────────────────────────────────────────────────────────────────────

@vazio @sem-filtros
Cenário: Sem registros e sem filtros
Dado que o audit log está vazio
Então vejo "Nenhum registro de alteração encontrado"
E vejo "As mutações do sistema aparecerão aqui"

@vazio @com-filtros
Cenário: Sem registros após filtros
Dado que apliquei filtros que retornam vazio
Então vejo "Nenhum registro de alteração encontrado"
E vejo "Tente ajustar os filtros ou busca" com ação "Limpar todos os filtros"

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES E ISOLAMENTO
# ────────────────────────────────────────────────────────────────────────────

@permissoes @tenant-isolation
Cenário: Escopo de tenant é decidido no servidor
Dado que pertenço à empresa A
Então o backend deriva o tenant do token JWT (nunca do query string)
E nunca vejo events da empresa B

@permissoes @meta-audit
Cenário: Consultar a própria auditoria é auditado
Quando a página carrega
Então o servidor grava o evento "audit.trail_queried" (EntityType "AuditTrail")

@permissoes @sem-acesso
Cenário: Perfis sem "system:view_audit_trail" são redirecionados
Dado que sou corretor, marketing, cliente ou parceiro
Quando acesso "/audit-trail"
Então sou redirecionado para "/access-denied"
