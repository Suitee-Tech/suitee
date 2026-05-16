# lang: pt-BR

Funcionalidade: Onboarding - Cadastro da Imobiliária
Como um usuário recém-cadastrado sem imobiliária
Quero criar minha imobiliária na plataforma
Para começar a operar no suitee

Contexto: Acessar o onboarding
Dado que estou autenticado na plataforma sem imobiliária
E acesso a página "https://app.suitee.com.br/onboarding"
Então vejo o logo do suitee no topo da tela
E vejo o botão "Sair" no canto superior direito
E vejo o indicador de progresso com 3 passos
E vejo o Passo 1 ativo

@header @sair
Cenário: Sair encerra a sessão e leva para o login
Dado que clico no botão "Sair"
Então minha sessão é encerrada no servidor
E sou redirecionado para "/login"
E não permaneço preso na tela de onboarding

@passo1 @header
Cenário: Passo 1 exibe título, subtítulo e campos
Então vejo o título "Bem-vindo(a) ao suitee!"
E vejo o subtítulo "Para começarmos, qual o nome da sua imobiliária?"
E vejo o input "Nome Fantasia"
E vejo o input "Razão Social"
E vejo o input "CNPJ"
E vejo o input "Telefone Comercial"
E vejo o botão "Próximo Passo"

@passo1 @validar @nome_fantasia
Cenário: Nome Fantasia com menos de 2 caracteres
Dado que preencho o campo "Nome Fantasia" com "L"
Então vejo a mensagem de erro "Nome da empresa é obrigatório"

@passo1 @validar @razao_social
Cenário: Razão Social com menos de 2 caracteres
Dado que preencho o campo "Razão Social" com "L"
Então vejo a mensagem de erro "Razão social é obrigatória"

@passo1 @validar @cnpj_incompleto
Cenário: CNPJ incompleto
Dado que preencho o campo "CNPJ" com "12.345"
Então vejo a mensagem de erro "CNPJ deve estar completo"

@passo1 @mask @cnpj
Cenário: CNPJ aplica máscara 00.000.000/0000-00
Dado que preencho o campo "CNPJ" com "12345678000190"
Então o campo "CNPJ" mostra "12.345.678/0001-90"

@passo1 @validar @telefone_incompleto
Cenário: Telefone Comercial incompleto
Dado que preencho o campo "Telefone Comercial" com "1199"
Então vejo a mensagem de erro "Telefone deve estar completo"

@passo1 @mask @telefone
Cenário: Telefone Comercial aplica máscara
Dado que preencho o campo "Telefone Comercial" com "11999998888"
Então o campo "Telefone Comercial" mostra "(11) 99999-8888"

@passo1 @habilitar-botao
Cenário: Habilitar Próximo Passo com todos os campos válidos
Dado que preencho "Nome Fantasia" com "Lumière Imóveis"
E preencho "Razão Social" com "Lumière Negócios Imobiliários Ltda"
E preencho "CNPJ" com "12345678000190"
E preencho "Telefone Comercial" com "11999998888"
Então o botão "Próximo Passo" é habilitado

@passo1 @desabilitar-botao
Cenário: Desabilitar Próximo Passo com campos vazios
Então o botão "Próximo Passo" não é habilitado

@passo2 @header
Cenário: Avançar para o Passo 2 e ver campos de endereço
Dado que preencho o Passo 1 com dados válidos
E clico no botão "Próximo Passo"
Então vejo o título "Endereço Comercial"
E vejo o subtítulo "Onde fica a matriz da sua operação?"
E vejo o input "CEP"
E vejo o input "Rua / Logradouro"
E vejo o input "Número"
E vejo o input "Complemento"
E vejo o input "Bairro"
E vejo o input "Cidade"
E vejo o select "Estado"

@passo2 @mask @cep
Cenário: CEP aplica máscara 00000-000
Dado que estou no Passo 2
E preencho o campo "CEP" com "01310100"
Então o campo "CEP" mostra "01310-100"

@passo2 @validar @cep_incompleto
Cenário: CEP incompleto
Dado que estou no Passo 2
E preencho o campo "CEP" com "01310"
Então vejo a mensagem de erro "CEP deve estar completo"

@passo2 @validar @rua_vazia
Cenário: Rua / Logradouro vazia
Dado que estou no Passo 2
E foco e perco o foco do campo "Rua / Logradouro" sem digitar nada
Então vejo a mensagem de erro "Rua é obrigatória"

@passo2 @validar @numero_vazio
Cenário: Número vazio
Dado que estou no Passo 2
E foco e perco o foco do campo "Número" sem digitar nada
Então vejo a mensagem de erro "Número é obrigatório"

@passo2 @validar @bairro_vazio
Cenário: Bairro vazio
Dado que estou no Passo 2
E foco e perco o foco do campo "Bairro" sem digitar nada
Então vejo a mensagem de erro "Bairro é obrigatório"

@passo2 @validar @cidade_vazia
Cenário: Cidade vazia
Dado que estou no Passo 2
E foco e perco o foco do campo "Cidade" sem digitar nada
Então vejo a mensagem de erro "Cidade é obrigatória"

@passo2 @validar @estado_vazio
Cenário: Estado vazio
Dado que estou no Passo 2
E foco e perco o foco do select "Estado" sem selecionar uma UF
Então vejo a mensagem de erro "Estado é obrigatório"

@passo2 @opcoes @estado_lista
Cenário: Lista de UFs disponíveis no select Estado
Dado que estou no Passo 2
Então vejo as opções: "SP", "RJ", "MG", "RS", "PR", "SC"
E a opção "UF" aparece como placeholder não selecionável

@passo2 @opcional @complemento
Cenário: Complemento é opcional
Dado que estou no Passo 2
E preencho todos os campos obrigatórios e deixo "Complemento" em branco
Então o botão "Próximo Passo" é habilitado

@passo2 @habilitar-botao
Cenário: Habilitar Próximo Passo com endereço completo
Dado que estou no Passo 2
E preencho todos os campos obrigatórios do endereço
Então o botão "Próximo Passo" é habilitado

@passo2 @desabilitar-botao
Cenário: Desabilitar Próximo Passo com endereço incompleto
Dado que estou no Passo 2
Então o botão "Próximo Passo" não é habilitado

@passo2 @navegacao @voltar
Cenário: Voltar para o Passo 1 preserva os dados
Dado que estou no Passo 2 vindo do Passo 1
E clico no botão para voltar ao passo anterior
Então retorno para o Passo 1
E os campos do Passo 1 mantêm os valores informados anteriormente

@passo3 @header
Cenário: Avançar para o Passo 3 e ver opções de tamanho
Dado que preencho os Passos 1 e 2 com dados válidos
E clico em "Próximo Passo"
Então vejo o título "Tamanho da Equipe"
E vejo o subtítulo "Quantas pessoas usarão o sistema?"
E vejo as opções: "1-10", "11-50", "51-200", "200+"
E a opção "1-10" está pré-selecionada
E vejo a mensagem "Pronto para decolar!"
E vejo o botão "Finalizar e Acessar CRM"

@passo3 @validar @selecionar_tamanho
Cenário: Selecionar um tamanho diferente
Dado que estou no Passo 3
E clico no botão "11-50"
Então a opção "11-50" fica selecionada

@passo3 @opcoes @todas_opcoes
Esquema do Cenário: Cada opção de tamanho pode ser selecionada
Dado que estou no Passo 3
E clico no botão "<opcao>"
Então a opção "<opcao>" fica selecionada
Exemplos:
  | opcao   |
  | 1-10    |
  | 11-50   |
  | 51-200  |
  | 200+    |

@passo3 @mensagem @pronto
Cenário: Mensagem "Pronto para decolar!" visível
Dado que estou no Passo 3
Então vejo a mensagem "Pronto para decolar!"
E vejo a descrição "Ao finalizar, criaremos seu ambiente seguro e isolado para sua equipe."

@passo3 @navegacao @voltar
Cenário: Voltar para o Passo 2 preserva o endereço
Dado que estou no Passo 3 vindo do Passo 2
E clico no botão para voltar ao passo anterior
Então retorno para o Passo 2
E os campos de endereço mantêm os valores informados anteriormente

@passo3 @submit @sucesso
Cenário: Finalizar com sucesso redireciona para a home
Dado que preencho os 3 passos com dados válidos
E o backend retorna sucesso ao criar a empresa
E clico no botão "Finalizar e Acessar CRM"
Então sou redirecionado para "/"

@passo3 @submit @loading
Cenário: Botão exibe spinner durante a requisição
Dado que clico no botão "Finalizar e Acessar CRM"
E o backend está respondendo
Então o botão fica desabilitado
E o spinner é exibido no botão

@passo3 @submit @erro @cnpj_duplicado
Cenário: CNPJ já cadastrado (409)
Dado que clico no botão "Finalizar e Acessar CRM"
E o backend retorna 409
Então vejo a mensagem "Já existe uma empresa cadastrada com esse CNPJ. Se essa empresa é sua, solicite acesso ao administrador."

@passo3 @submit @erro @servidor
Cenário: Falha 500 do servidor
Dado que clico no botão "Finalizar e Acessar CRM"
E o backend retorna 500
Então vejo a mensagem "Não conseguimos criar sua imobiliária no momento. Tente novamente em alguns instantes."

@passo3 @submit @erro @rede
Cenário: Falha de rede
Dado que clico no botão "Finalizar e Acessar CRM"
E a requisição falha por erro de rede
Então vejo a mensagem "Sem conexão com o servidor. Verifique sua internet e tente novamente."
