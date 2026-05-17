# lang: pt-BR

Funcionalidade: Gestão de Leads (CRM)
Como um usuário autenticado com permissões de CRM
Quero ver, filtrar e adicionar leads
Para acompanhar o funil de vendas

Contexto: Acessar a página de Leads
Dado que estou autenticado com a empresa selecionada
E acesso a página "https://app.suitee.com.br/leads"
Então vejo o título "Gestão de Leads"
E vejo o subtítulo "Acompanhe e mova seus contatos pelo funil de vendas."

@header @toggle
Cenário: Toggle de visualização Lista / Quadro
Então vejo o toggle "Lista" / "Quadro"
E o modo "Lista" está pré-selecionado por padrão

@header @acoes
Cenário: Ações principais visíveis no header
Então vejo o botão "Novo Lead"
E vejo o botão "Iniciar Captação"

@filtros @header
Cenário: Filtros padrão visíveis
Então vejo o input de busca com placeholder "Buscar por nome, email, telefone ou imóvel..."
E vejo o select "Todos os Status"
E vejo o select "Tipo de Lead"
E vejo o select "Leads e Clientes"

@filtros @status_options
Cenário: Lista de status disponíveis no filtro
Dado que abro o select "Todos os Status"
Então vejo as opções:
  | Todos os Status   |
  | Novo              |
  | Em Atendimento    |
  | Qualificado       |
  | Visita Agendada   |
  | Em Negociação     |
  | Proposta Enviada  |
  | Convertido        |
  | Perdido           |

@filtros @tipo_options
Cenário: Lista de tipos de lead disponíveis no filtro
Dado que abro o select "Tipo de Lead"
Então vejo as opções:
  | Tipo de Lead    |
  | Captação        |
  | Compra e Venda  |
  | Locação         |

@filtros @cliente_options
Cenário: Lista de tipos cliente/lead disponíveis
Dado que abro o select "Leads e Clientes"
Então vejo as opções:
  | Leads e Clientes |
  | Leads            |
  | Clientes         |

@empty @sem_leads
Cenário: Base vazia exibe estado vazio com CTA
Dado que não tenho leads cadastrados
Então vejo o título "Sua base de leads está vazia"
E vejo a mensagem "Comece a construir sua carteira de clientes adicionando seu primeiro lead para acompanhar no funil de vendas."
E vejo o botão "Adicionar Novo Lead"

@empty @filtros_vazios
Cenário: Filtros sem resultado exibem estado vazio com botão Limpar Filtros
Dado que tenho leads cadastrados
E aplico um filtro de busca que não retorna resultados
Então vejo o título "Nenhum lead encontrado"
E vejo a mensagem "Não encontramos nenhum lead com os filtros aplicados. Tente ajustar seus termos de busca."
E vejo o botão "Limpar Filtros"

@filtros @limpar
Cenário: Limpar filtros reseta todos os campos
Dado que tenho um termo de busca preenchido e filtros aplicados
E clico no botão "Limpar Filtros"
Então o campo de busca fica vazio
E o filtro de status volta para "Todos os Status"
E o filtro de tipo volta para "Tipo de Lead"
E o filtro de cliente volta para "Leads e Clientes"

@toggle @lista_para_quadro
Cenário: Alternar de Lista para Quadro
Dado que tenho leads cadastrados
E o modo "Lista" está ativo
Quando clico em "Quadro"
Então o modo "Quadro" fica ativo
E vejo a visualização em colunas (kanban)

@toggle @quadro_para_lista
Cenário: Alternar de Quadro para Lista
Dado que estou no modo "Quadro"
Quando clico em "Lista"
Então o modo "Lista" fica ativo

@quadro @colunas
Cenário: Visualização Quadro exibe colunas com status
Dado que tenho leads em diferentes status
E estou no modo "Quadro"
Então vejo as colunas:
  | Novo Lead         |
  | Em Atendimento    |
  | Qualificado       |
  | Visita Agendada   |
  | Em Negociação     |
  | Proposta Enviada  |
  | Convertido        |
  | Perdido           |

@novo_lead @abrir
Cenário: Clicar em "Novo Lead" abre o painel
Dado que clico no botão "Novo Lead" no header
Então vejo o painel lateral "Novo Lead"
E vejo a mensagem "Selecione o tipo de lead ou preencha os dados"

@novo_lead @empty_state
Cenário: Clicar em "Adicionar Novo Lead" no empty state também abre o painel
Dado que minha base de leads está vazia
E clico no botão "Adicionar Novo Lead"
Então vejo o painel lateral "Novo Lead"
