# lang: pt-BR

Funcionalidade: Fiscal
Como administrador, financeiro ou operações
Quero gerar declarações fiscais (DIMOB), notas fiscais de serviço (NFS-e) e informes de rendimentos
Para atender obrigações tributárias da imobiliária e dos proprietários

Contexto: Acessar a página fiscal
Dado que estou autenticado com permissão "fiscal:read"
E acesso "https://app.suitee.com.br/fiscal"
Então vejo o título "Fiscal"
E vejo o subtítulo "Declarações fiscais obrigatórias, notas fiscais de serviço e informes de rendimentos"
E vejo o badge com o ano corrente (ex.: "Ano 2026")
E vejo o botão "Atualizar"

# ────────────────────────────────────────────────────────────────────────────
# CARDS DE AÇÃO (3 PRINCIPAIS)
# ────────────────────────────────────────────────────────────────────────────

@cards @principais
Cenário: 3 cards de ação principais aparecem no topo
Dado que a página foi carregada
Então vejo 3 cards:
  | card                       | descricao                                                  | frequencia |
  | DIMOB                      | Declaração de Atividades Imobiliárias                       | Anual      |
  | NFS-e                      | Nota Fiscal de Serviço de administração                     | Mensal     |
  | Informe de Rendimentos     | Para proprietários - Comprovante anual                      | Anual      |

# ────────────────────────────────────────────────────────────────────────────
# DIMOB
# ────────────────────────────────────────────────────────────────────────────

@dimob @info
Cenário: Card DIMOB mostra informações do exercício
Dado que estou na página
Então o card "DIMOB" mostra contagem de locações e vendas do ano
E mostra o status atual ("Disponível" ou "Gerando...")

@dimob @gerar @admin @financeiro @operacoes
Cenário: Gerar DIMOB com sucesso
Dado que tenho permissão "fiscal:generate"
Quando clico em "Gerar DIMOB"
Então `POST /fiscal/dimob/generate` é chamado
E enquanto roda vejo o botão com texto "Gerando..." e desabilitado
Quando a resposta retorna sucesso
Então vejo o toast "DIMOB gerada com sucesso!"
E o arquivo aparece no histórico de relatórios

@dimob @gerar @erro
Cenário: Falha ao gerar DIMOB exibe toast
Dado que `POST /fiscal/dimob/generate` falha
Então vejo o toast "Erro ao gerar DIMOB."
E o botão volta a "Gerar DIMOB"

@dimob @permissoes
Cenário: Perfil sem "fiscal:generate" não vê o botão de gerar
Dado que sou auditor (sem "fiscal:generate")
Então o botão "Gerar DIMOB" fica oculto via `<Can permission="fiscal:generate">`

# ────────────────────────────────────────────────────────────────────────────
# NFS-e
# ────────────────────────────────────────────────────────────────────────────

@nfse @info
Cenário: Card NFS-e mostra status disponível
Dado que estou na página
Então o card "NFS-e" mostra status "Disponível" e frequência "Mensal"

@nfse @emitir @admin @financeiro @operacoes
Cenário: Clicar em "Ir para Emissão" inicia fluxo
Dado que tenho permissão "fiscal:generate"
Quando clico em "Ir para Emissão"
Então `POST /fiscal/nfse` é chamado via `issueNfse()`
E vejo o toast "Redirecionando para emissão de NFS-e..."

@nfse @origem
Esquema do Cenário: NFS-e pode ser emitida a partir de diferentes origens
Dado que vou emitir uma NFS-e
Quando a origem é "<origem>"
Então o payload da NFS-e é montado com os campos correspondentes
Exemplos:
  | origem                                       |
  | comissão de venda (deal concluído)           |
  | administração mensal de contrato de locação  |
  | serviço avulso                               |

# ────────────────────────────────────────────────────────────────────────────
# INFORME DE RENDIMENTOS
# ────────────────────────────────────────────────────────────────────────────

@informe @gerar @admin @financeiro
Cenário: Gerar informes em lote
Dado que tenho permissão "fiscal:generate"
Quando clico em "Gerar Informes"
Então `POST /fiscal/informes/generate` é chamado
E enquanto processa vejo "Gerando..." com botão desabilitado
Quando a resposta retorna sucesso
Então vejo o toast "Informes de rendimentos gerados!"

@informe @por-proprietario
Cenário: Cada proprietário recebe um informe individual
Dado que existem proprietários ativos no exercício
Quando os informes são gerados
Então cada proprietário tem um informe vinculado ao seu CPF/CNPJ

@informe @enviar-email
Cenário: Enviar informe para email do proprietário
Dado que um informe foi gerado
Quando aciono "Enviar por email"
Então o destinatário recebe email com PDF anexado

# ────────────────────────────────────────────────────────────────────────────
# CALENDÁRIO FISCAL
# ────────────────────────────────────────────────────────────────────────────

@calendario @carregar
Cenário: Calendário fiscal carrega via API
Dado que a página foi carregada
Então `GET /fiscal/calendar?year=<ano>` é chamado
E vejo os deadlines listados em ordem cronológica

@calendario @status
Esquema do Cenário: Cor e estilo do prazo refletem status
Dado que um prazo fiscal está com status "<status>"
Então o card tem cor "<cor>"
Exemplos:
  | status     | cor                             |
  | UPCOMING   | primary-50 / primary-100        |
  | DUE_SOON   | status-critical-soft            |
  | OVERDUE    | status-critical-soft            |
  | COMPLETED  | status-ok-soft                  |

@calendario @alerta
Cenário: Banner de alerta aparece para prazos próximos
Dado que existem prazos com status "DUE_SOON" ou "OVERDUE"
Então vejo o banner "Atenção: Existem obrigações fiscais com prazo próximo..."

@calendario @vazio
Cenário: Sem prazos cadastrados exibe empty state
Dado que `GET /fiscal/calendar` retorna lista vazia
Então vejo "Nenhum prazo fiscal encontrado."

# ────────────────────────────────────────────────────────────────────────────
# HISTÓRICO DE RELATÓRIOS
# ────────────────────────────────────────────────────────────────────────────

@historico @listar
Cenário: Histórico mostra últimos 10 relatórios gerados
Dado que a página foi carregada
Então `GET /fiscal/reports?limit=10` é chamado
E vejo cada relatório com: nome, data de geração, status

@historico @tipos
Esquema do Cenário: Tag de tipo tem cor própria
Dado que um relatório é do tipo "<tipo>"
Então a tag tem cor "<cor>"
Exemplos:
  | tipo     | cor                  |
  | DIMOB    | primary              |
  | NFSE     | bg-status-ok-soft    |
  | INFORME  | bg-status-warning-soft|

@historico @download
Cenário: Baixar relatório
Dado que um relatório está em status "READY"
Quando clico no ícone de download
Então `GET /fiscal/reports/:id/download` é chamado
E o arquivo é baixado

@historico @download @erro
Cenário: Falha no download mostra toast
Dado que o download falha
Então vejo o toast "Erro ao baixar relatório."

@historico @vazio
Cenário: Sem relatórios exibe empty state
Dado que ainda não foram gerados relatórios
Então vejo "Nenhum relatório gerado ainda."

# ────────────────────────────────────────────────────────────────────────────
# AÇÃO "ATUALIZAR"
# ────────────────────────────────────────────────────────────────────────────

@refresh
Cenário: Clicar em "Atualizar" recarrega dados
Dado que estou na página
Quando clico em "Atualizar"
Então as queries do calendário, status de DIMOB e histórico são re-buscadas

# ────────────────────────────────────────────────────────────────────────────
# CARREGAMENTO E ERROS
# ────────────────────────────────────────────────────────────────────────────

@loading
Cenário: Loader aparece durante carregamento
Dado que `GET /fiscal/calendar` ou `GET /fiscal/reports` está pendente
Então vejo o ícone `Loader2` com animação spin

@erro @geral
Cenário: Falha geral mostra toast
Dado que uma query inicial falha
Então vejo o toast "Erro ao carregar dados fiscais."

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor vê calendário e histórico mas não gera nada
Dado que sou auditor (sem "fiscal:generate")
Então os botões "Gerar DIMOB", "Ir para Emissão" e "Gerar Informes" ficam ocultos
E continuo vendo o calendário e o histórico

@permissoes @gestor
Cenário: Gestor sem "fiscal:generate" tem acesso limitado
Dado que sou gestor padrão
E não tenho "fiscal:generate"
Então os botões de geração ficam ocultos
E vejo somente leitura

@permissoes @corretor @marketing @cliente @parceiro
Cenário: Perfis sem "fiscal:read" são redirecionados
Dado que sou corretor, marketing, cliente ou parceiro
Quando acesso "/fiscal"
Então sou redirecionado para "/access-denied"

# ────────────────────────────────────────────────────────────────────────────
# AUDITORIA
# ────────────────────────────────────────────────────────────────────────────

@audit @historico
Cenário: Geração e cancelamento são registrados na audit trail
Dado que gerei uma DIMOB e cancelei uma NFS-e
Quando abro o audit-trail filtrando por tipo fiscal
Então vejo entries com autor, ação e timestamp
