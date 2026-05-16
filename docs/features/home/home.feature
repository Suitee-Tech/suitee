# lang: pt-BR

Funcionalidade: Home (Dashboard) do CRM
Como um usuário autenticado com imobiliária e empresa selecionada
Quero ver um resumo do dia com agenda, leads e negociações
Para tomar decisões rápidas no início do meu trabalho

Contexto: Acessar a home autenticado
Dado que estou autenticado com a empresa "MCI Imóveis" selecionada
E acesso a página "https://app.suitee.com.br/"
Então vejo a saudação "Olá, {meu primeiro nome}"
E vejo o nome da empresa "MCI Imóveis"
E vejo a data de hoje no cabeçalho
E vejo o botão "Atender Novo Lead"

@header @kpis
Cenário: Cabeçalho exibe 4 KPIs (resumo do dia)
Então vejo o KPI "Leads Ativos"
E vejo o KPI "Visitas Hoje"
E vejo o KPI "Propostas Pendentes"
E vejo o KPI "Comissões (Est.)"

@agenda @empty
Cenário: Agenda do Dia vazia exibe estado vazio
Dado que não tenho compromissos hoje
Então vejo o card "Agenda do Dia"
E vejo o título "Sua agenda está livre"
E vejo a mensagem "Você não tem compromissos para hoje. Aproveite para organizar suas próximas atividades."
E vejo o botão "Agendar Compromisso"

@leads @empty
Cenário: Leads Recentes vazio exibe estado vazio
Dado que não tenho leads cadastrados
Então vejo o card "Leads Recentes"
E vejo o título "Sem leads recentes"
E vejo o botão "Adicionar Novo Lead"

@metas
Cenário: Metas do Mês com KPIs zerados
Dado que não tenho vendas no mês nem conversões
Então vejo o card "Metas do Mês"
E vejo "VGV Vendido" com valor "R$ 0"
E vejo "Taxa de Conversão" com valor "0%"

@negociacoes @empty
Cenário: Negociações Ativas vazio exibe estado vazio
Dado que não tenho negociações em andamento
Então vejo o card "Negociações Ativas"
E vejo o título "Nenhuma negociação ativa"
E vejo o botão "Acessar Esteira Digital"

@navegacao @atender_lead
Cenário: Atender Novo Lead navega para /leads
Dado que clico no botão "Atender Novo Lead"
Então sou redirecionado para "/leads"

@navegacao @agenda
Cenário: Agendar Compromisso navega para /agenda
Dado que clico no botão "Agendar Compromisso" (no card vazio da agenda)
Então sou redirecionado para "/agenda"

@navegacao @ver_todas
Cenário: Ver todas (agenda) navega para /agenda
Dado que clico no botão "Ver todas" do card "Agenda do Dia"
Então sou redirecionado para "/agenda"

@navegacao @adicionar_tarefa
Cenário: Adicionar Tarefa navega para /agenda
Dado que clico no botão "+ Adicionar Tarefa"
Então sou redirecionado para "/agenda"

@navegacao @ver_leads
Cenário: Ver todos os leads ativos navega para /leads
Dado que clico no botão "Ver todos os leads ativos"
Então sou redirecionado para "/leads"

@navegacao @adicionar_lead
Cenário: Adicionar Novo Lead navega para /leads
Dado que clico no botão "Adicionar Novo Lead"
Então sou redirecionado para "/leads"

@navegacao @esteira
Cenário: Ir para Esteira Digital navega para /esteira
Dado que clico no botão "Ir para Esteira Digital"
Então sou redirecionado para "/esteira"

@redirect @sem_empresa
Cenário: Usuário sem empresa é redirecionado para /onboarding
Dado que estou autenticado sem nenhuma empresa
E acesso a página "/"
Então sou redirecionado para "/onboarding"
