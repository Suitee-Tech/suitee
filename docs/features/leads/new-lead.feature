# lang: pt-BR

Funcionalidade: Cadastro de Novo Lead (CRM)
Como um corretor ou administrador autenticado
Quero cadastrar um novo lead nos fluxos de Captação, Compra/Venda ou Locação
Para alimentar o funil de vendas

Contexto: Abrir o painel "Novo Lead"
Dado que estou autenticado na empresa selecionada
E acesso a "/leads"
E clico no botão "Novo Lead"
Então vejo o painel lateral "Novo Lead"
E vejo o subtítulo "Selecione o tipo de lead ou preencha os dados"
E vejo as opções de cadastro "Criar do zero" e "Aproveitar existente"
E vejo os três cards de tipo de lead:
  | Captação de imóvel | Proprietário que quer cadastrar um imóvel para venda ou locação |
  | Compra e venda     | Cliente interessado em comprar um imóvel                          |
  | Locação            | Cliente interessado em alugar um imóvel                           |

# ────────────────────────────────────────────────────────────────────────────
# FLUXO 1: CAPTAÇÃO (proprietário cadastra imóvel)
# ────────────────────────────────────────────────────────────────────────────

@captacao @selecao
Cenário: Selecionar Captação renderiza o formulário com aviso ao proprietário
Dado que clico no card "Captação de imóvel"
Então vejo a seleção atual com "Captação de imóvel" no topo do formulário
E vejo o aviso "Este lead é um proprietário que deseja cadastrar um imóvel. Preencha os dados do proprietário abaixo."
E vejo o label "Nome do proprietário *"
E vejo o label "Imóvel para captação"

@captacao @submit @sucesso
Cenário: Submeter Captação válido cria lead com role=owner
Dado que estou no fluxo de Captação
E preencho "Nome do proprietário" com "Maria da Silva"
E preencho "E-mail" com "maria@example.com"
E preencho "Telefone / WhatsApp" com "11987654321"
E o backend POST /leads aceita o payload
Quando clico em "Criar Lead"
Então o payload enviado tem role "owner"
E vejo o toast "Lead "Maria da Silva" criado com sucesso!"
E o painel "Novo Lead" fecha
E "Maria da Silva" aparece na lista de leads

# ────────────────────────────────────────────────────────────────────────────
# FLUXO 2: COMPRA E VENDA
# ────────────────────────────────────────────────────────────────────────────

@compra_venda @selecao
Cenário: Selecionar Compra e venda renderiza o formulário padrão
Dado que clico no card "Compra e venda"
Então vejo "Compra e venda" como tipo selecionado
E vejo o label "Nome completo *"
E vejo o label "Imóvel de interesse"
E vejo o label "Orçamento (R$)"
E NÃO vejo o aviso de proprietário

@compra_venda @submit @sucesso
Cenário: Submeter Compra/Venda válido cria lead com role=buyer
Dado que estou no fluxo de Compra/Venda
E preencho os campos obrigatórios com dados válidos
E o backend POST /leads aceita o payload
Quando clico em "Criar Lead"
Então o payload enviado tem role "buyer"
E vejo o toast de sucesso

@compra_venda @corretor @manual
Cenário: Atribuir corretor manualmente ao novo lead
Dado que estou no fluxo de Compra/Venda
E seleciono o corretor "Alice Corretora" na lista de "Corretor Responsável"
E preencho os campos obrigatórios
Quando clico em "Criar Lead"
Então o payload enviado tem assigned_broker_id correspondente a "Alice Corretora"

@compra_venda @corretor @roleta
Cenário: Deixar atribuição automática (roleta)
Dado que estou no fluxo de Compra/Venda
E o select de corretor está em "Distribuir automaticamente (Roleta)"
E preencho os campos obrigatórios
Quando clico em "Criar Lead"
Então o payload enviado NÃO contém assigned_broker_id (ou é undefined)

# ────────────────────────────────────────────────────────────────────────────
# FLUXO 3: LOCAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@locacao @selecao
Cenário: Selecionar Locação altera o label do orçamento
Dado que clico no card "Locação"
Então vejo "Locação" como tipo selecionado
E vejo o label "Orçamento mensal (R$)"

@locacao @submit @sucesso
Cenário: Submeter Locação válido cria lead com role=tenant
Dado que estou no fluxo de Locação
E preencho os campos obrigatórios com dados válidos
E o backend POST /leads aceita o payload
Quando clico em "Criar Lead"
Então o payload enviado tem role "tenant"

# ────────────────────────────────────────────────────────────────────────────
# VALIDAÇÕES COMPARTILHADAS
# ────────────────────────────────────────────────────────────────────────────

@validar @nome
Cenário: Nome com menos de 2 caracteres bloqueia o submit
Dado que estou em qualquer fluxo de lead
E preencho "Nome" com "A"
Quando tento submeter
Então vejo a mensagem de erro "Nome deve ter pelo menos 2 caracteres"

@validar @email
Cenário: Email inválido bloqueia o submit
Dado que estou em qualquer fluxo de lead
E preencho "E-mail" com "x.exemplo.com"
Quando tento submeter
Então vejo a mensagem de erro "E-mail inválido"

@validar @telefone
Cenário: Telefone com menos de 10 dígitos bloqueia o submit
Dado que estou em qualquer fluxo de lead
E preencho "Telefone / WhatsApp" com "1199"
Quando tento submeter
Então vejo a mensagem de erro "Telefone deve ter DDD + número (10 ou 11 dígitos)"

# ────────────────────────────────────────────────────────────────────────────
# CONFIABILIDADE / ERROS
# ────────────────────────────────────────────────────────────────────────────

@erro @400 @backend_msg
Cenário: Backend 400 com mensagem específica é exibido no toast
Dado que estou no fluxo de Compra/Venda com dados válidos
E o backend retorna 400 com mensagem "Email já cadastrado na imobiliária"
Quando clico em "Criar Lead"
Então vejo o toast "Criar lead: Email já cadastrado na imobiliária"
E o painel "Novo Lead" permanece aberto

@erro @409 @duplicado
Cenário: Backend 409 (lead duplicado) é exibido como erro
Dado que estou no fluxo de Locação com dados válidos
E o backend retorna 409 com mensagem "Lead duplicado"
Quando clico em "Criar Lead"
Então vejo o toast "Criar lead: Lead duplicado"
E o painel permanece aberto

@erro @500 @servidor
Cenário: Backend 500 mostra mensagem genérica
Dado que estou no fluxo de Captação com dados válidos
E o backend retorna 500
Quando clico em "Criar Lead"
Então vejo um toast de erro com o contexto "Criar lead"

@erro @rede
Cenário: Falha de rede mostra mensagem amigável
Dado que estou no fluxo de Compra/Venda com dados válidos
E a requisição falha por erro de rede
Quando clico em "Criar Lead"
Então vejo um toast de erro com o contexto "Criar lead"
E o painel permanece aberto

# ────────────────────────────────────────────────────────────────────────────
# NAVEGAÇÃO INTERNA DO PAINEL
# ────────────────────────────────────────────────────────────────────────────

@navegacao @voltar
Cenário: Voltar à seleção de tipo a partir do formulário
Dado que estou no fluxo de Captação
Quando clico em "Voltar"
Então retorno à seleção dos três cards de tipo de lead

@navegacao @trocar_tipo
Cenário: Trocar tipo via popover sem perder os dados preenchidos
Dado que estou no fluxo de Compra/Venda com nome e email preenchidos
Quando abro o popover de tipo e seleciono "Locação"
Então o label "Orçamento mensal (R$)" aparece
E os dados de nome e email permanecem preenchidos

@navegacao @cancelar
Cenário: Cancelar fecha o painel sem submeter
Dado que estou no fluxo de Captação com dados parciais
Quando clico em "Cancelar"
Então o painel "Novo Lead" fecha
E nenhuma requisição POST /leads é disparada
