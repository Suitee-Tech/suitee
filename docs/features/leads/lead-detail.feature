# lang: pt-BR

Funcionalidade: Detalhe do Lead
Como corretor, gestor, operações ou marketing
Quero abrir um lead e gerenciar dados, estágio, atividades e conversões
Para qualificar o relacionamento e evoluir até a venda/locação

Contexto: Acessar o detalhe de um lead
Dado que estou autenticado com permissão "leads:read"
E acesso "https://app.suitee.com.br/leads/{id}"
Então vejo o header sticky com avatar + nome + ID + data de criação
E vejo o pipeline visual horizontal com 7 estágios
E vejo as abas dinâmicas:
  | aba          | condicao_visivel                                   |
  | Informações  | sempre                                             |
  | Negócios     | sempre                                             |
  | Agenda       | sempre                                             |
  | Contratos    | se lead tem contratos vinculados                   |
  | Locações     | se lead é locatário                                |
  | Cobranças    | se lead tem cobranças                              |
  | Manutenção   | se lead tem tickets                                |

# ────────────────────────────────────────────────────────────────────────────
# CARREGAMENTO E ESTADOS
# ────────────────────────────────────────────────────────────────────────────

@loading
Cenário: Skeleton aparece durante carregamento
Dado que acabei de acessar a página
E o fetch do lead ainda não retornou
Então vejo placeholders no header, no pipeline e nas abas

@erro @404
Cenário: Lead inexistente exibe mensagem
Dado que acesso "/leads/inexistente"
Então vejo "Lead não encontrado"
E vejo o botão "Voltar"

# ────────────────────────────────────────────────────────────────────────────
# PIPELINE VISUAL (7 ESTÁGIOS)
# ────────────────────────────────────────────────────────────────────────────

@pipeline @estagios
Cenário: Pipeline mostra 7 estágios sequenciais
Então vejo os estágios na ordem:
  | estagio              |
  | Novo                 |
  | Em Atendimento       |
  | Qualificado          |
  | Visita Agendada      |
  | Em Negociação        |
  | Proposta Enviada     |
  | Convertido           |

@pipeline @avancar @admin @gestor @corretor @operacoes
Cenário: Clicar em estágio avança o lead
Dado que tenho permissão "leads:write"
E o lead está em "Em Atendimento"
Quando clico em "Qualificado" no pipeline
Então `updateLeadStatus(id, "Qualificado")` é chamado
E o badge do estágio atual muda no header
E uma entrada de "Status atualizado" aparece na timeline

# ────────────────────────────────────────────────────────────────────────────
# ABA "INFORMAÇÕES" — DADOS COMUNS
# ────────────────────────────────────────────────────────────────────────────

@info @dados-comuns
Cenário: Aba "Informações" mostra dados principais editáveis
Dado que estou na aba "Informações"
Então vejo os campos comuns a todos os perfis:
  | campo                | tipo                                | valor_padrao    |
  | Corretor Responsável | dropdown com busca                  |                 |
  | E-mail Principal     | input email                         |                 |
  | Telefone/WhatsApp    | input formatado (BR)                |                 |
  | Fonte/Origem         | select (Site, Indicação, Redes, ...)|                 |
E vejo os botões "WhatsApp" e "Ligar" (UI not-functional)

@info @editar @admin @gestor @corretor @operacoes @marketing
Cenário: Botão "Editar" alterna para modo de edição
Dado que tenho permissão "leads:write"
Quando clico em "Editar"
Então os inputs ficam habilitados
E os botões "Salvar" e "Cancelar" aparecem

@info @salvar @sucesso
Cenário: Salvar alterações atualiza lead
Dado que estou em modo edição
E alterei email e telefone
Quando clico em "Salvar"
Então `POST /leads/:id` é chamado
E vejo o toast "Lead atualizado!"
E o modo edição é desativado

@info @salvar @erro
Cenário: Falha ao salvar mostra toast de erro
Dado que `POST /leads/:id` falha
Então vejo o toast "Erro ao salvar alterações."
E o modo edição permanece com dados preservados

@info @cancelar
Cenário: Cancelar reverte alterações
Dado que estou em modo edição com mudanças pendentes
Quando clico em "Cancelar"
Então os valores voltam ao estado original
E o modo edição é desativado

# ────────────────────────────────────────────────────────────────────────────
# PERFIS CONTEXTUAIS (DADOS POR ROLE)
# ────────────────────────────────────────────────────────────────────────────

@perfil @captacao @owner
Cenário: Perfil "Captação" mostra dados de proprietário
Dado que `lead.role = "owner"` (captação)
Então vejo o badge "Imóvel para Captação" (cor status-warning)
E vejo os campos específicos:
  | campo                                  | tipo                          |
  | Imóvel Vinculado                       | link externo /imoveis/:id     |
  | Valor Pretendido pelo Proprietário     | input currency BR             |
  | Disponibilidade                        | checkboxes (Venda/Locação)    |
  | Quartos / Banheiros / Vagas / Área m²  | inputs numéricos              |
  | Localização do Imóvel                  | input text                    |
  | Papel                                  | badge read-only "Proprietário"|
  | Lead do Proprietário Vinculado         | link condicional              |
  | Observações da Captação                | textarea                      |

@perfil @compra-venda @buyer
Cenário: Perfil "Compra-Venda" mostra preferências de comprador
Dado que `lead.role = "buyer"`
Então vejo o badge "Perfil do Comprador" (cor status-ok)
E vejo os campos:
  | campo                            | tipo                                  |
  | Localização Preferida            | input text                            |
  | Tipo de Imóvel Desejado          | select (Apartamento/Casa/Terreno/Com.)|
  | Faixa de Preço (min/max)         | inputs currency BR                    |
  | Quartos / Banheiros / Vagas      | inputs numéricos                      |
  | Área Mínima                      | input numérico                        |
  | Observações do Comprador         | textarea                              |
  | Imóveis Vinculados/Visitados     | lista de preview cards clicáveis      |

@perfil @locacao @tenant
Cenário: Perfil "Locação" mostra orçamento mensal
Dado que `lead.role = "tenant"`
Então vejo o badge "Perfil do Inquilino" (cor status-info)
E vejo os campos:
  | campo                            | tipo                              |
  | Região/Bairro Preferido          | input text                        |
  | Tipo de Imóvel                   | select (Apartamento/Casa/Comercial)|
  | Orçamento Mensal (min/max)       | inputs currency BR (exibe "/mês") |
  | Quartos / Banheiros / Vagas      | inputs numéricos                  |
  | Observações do Inquilino         | textarea                          |
  | Imóveis Vinculados/Visitados     | lista (exibe valor "/mês")        |

# ────────────────────────────────────────────────────────────────────────────
# TIMELINE / ATIVIDADES (SIDEBAR)
# ────────────────────────────────────────────────────────────────────────────

@timeline @listar
Cenário: Timeline lista histórico em ordem reversa
Dado que estou na aba "Informações"
Então vejo o histórico de eventos com badge tipo:
  | tipo     | cor               |
  | Nota     | primary           |
  | Status   | warning           |
  | Sistema  | muted             |
E cada evento mostra data formatada em pt-BR (ex.: "15/03/2026, 14:35")

@timeline @nota @admin @gestor @corretor @operacoes
Cenário: Adicionar nota interna
Dado que tenho permissão "leads:write"
Quando registro uma nota
Então vejo o toast "Nota adicionada!"
E a nota aparece no topo da timeline com badge "Nota"

@timeline @status @auto
Cenário: Mudança de status gera entrada automática
Dado que avancei o estágio do lead
Então uma entrada com badge "Status" aparece com texto "Status atualizado [anterior] → [novo]"

# ────────────────────────────────────────────────────────────────────────────
# AÇÕES PRINCIPAIS DO HEADER
# ────────────────────────────────────────────────────────────────────────────

@acao @novo-negocio @admin @gestor @corretor @operacoes
Cenário: "Novo Negócio" abre EsteiraDealModal (não-captação)
Dado que `lead.role !== "owner"` (não é captação)
Quando clico em "Novo Negócio"
Então o `EsteiraDealModal` abre com dados do lead pré-preenchidos
Quando concluo a criação
Então vejo o toast "Negócio criado com sucesso!"

@acao @novo-negocio @captacao
Cenário: "Novo Negócio" em captação abre CaptacaoWizard
Dado que `lead.role === "owner"` (captação)
Quando clico em "Novo Negócio"
Então o `CaptacaoWizard` abre integrando fluxo de owner + property

@acao @perfil-360
Cenário: "Perfil 360°" abre ClientContextDrawer
Dado que `isClient = true` e tenho permissão "customers:read"
Quando clico em "Perfil 360°"
Então o `ClientContextDrawer` abre com visão consolidada do cliente

@acao @convidar-portal @admin @gestor @operacoes
Cenário: Enviar convite para Portal Cliente
Dado que o lead já é cliente
Quando clico em "Convidar para Portal"
Então `POST /leads/:id/invite` é chamado
E vejo o toast "Convite enviado com sucesso para o portal do cliente!"

@acao @marcar-cliente @admin @gestor @operacoes
Cenário: Marcar lead como cliente
Dado que `isClient = false`
Quando abro o popover MoreVertical e clico em "Marcar como cliente"
Então o lead é convertido em cliente
E o badge de cliente aparece no header

# ────────────────────────────────────────────────────────────────────────────
# OUTRAS ABAS
# ────────────────────────────────────────────────────────────────────────────

@aba @negocios
Cenário: Aba "Negócios" lista deals vinculados ao lead
Dado que estou na aba "Negócios"
Então vejo cada deal com estágio, valor e link para "/esteira/deals/:id"

@aba @agenda
Cenário: Aba "Agenda" mostra próximos eventos do lead
Dado que estou na aba "Agenda"
Então vejo eventos vinculados (visitas, reuniões, ligações) ordenados por data

@aba @contratos
Cenário: Aba "Contratos" lista contratos do lead
Dado que o lead é cliente com contratos
Então vejo cada contrato com status e link para "/contratos/:id"

@aba @locacoes
Cenário: Aba "Locações" mostra contratos de aluguel ativos
Dado que o lead é locatário ativo
Então vejo cada locação com link para "/locacao/:id"

@aba @cobrancas
Cenário: Aba "Cobranças" lista cobranças vinculadas
Dado que o lead tem cobranças
Então vejo cada uma com status, vencimento e valor

@aba @manutencao
Cenário: Aba "Manutenção" lista tickets de manutenção
Dado que o lead abriu tickets
Então vejo cada ticket com status, tipo e link

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor vê detalhe em modo leitura
Dado que sou auditor
Então o botão "Editar" fica oculto
E não vejo botões "Novo Negócio", "Convidar para Portal" nem "Marcar como cliente"

@permissoes @financeiro @cliente @parceiro
Cenário: Perfis sem "leads:read" são redirecionados
Dado que sou financeiro, cliente ou parceiro
Quando acesso "/leads/:id"
Então sou redirecionado para "/access-denied"

# ────────────────────────────────────────────────────────────────────────────
# EXCLUSÃO E DUPLICIDADE
# ────────────────────────────────────────────────────────────────────────────

@excluir @admin @gestor @operacoes
Cenário: Excluir lead pede confirmação e move para lixeira
Dado que tenho permissão "leads:delete"
Quando clico em excluir
Então um diálogo de confirmação aparece
E ao confirmar o lead é movido para lixeira

@duplicidade @merge @admin @gestor @operacoes
Cenário: Mesclar lead duplicado consolida dados e atividades
Dado que detectei um lead duplicado (mesmo email/telefone)
Quando aciono "Mesclar"
Então os dois leads viram um só, preservando timeline combinada

# ────────────────────────────────────────────────────────────────────────────
# ERROS
# ────────────────────────────────────────────────────────────────────────────

@erro @rede
Cenário: Falha de rede ao salvar mostra retry preservando dados
Dado que estou editando o lead
E `POST /leads/:id` falha por rede
Então vejo o toast de erro
E os dados continuam preenchidos no formulário
