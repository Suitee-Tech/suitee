# lang: pt-BR

Funcionalidade: Cadastrar um novo usuário - Passo 2 (Identificação e Perfil)
Como um usuário em processo de cadastro
Quero informar meu nome, sobrenome e cargo
Para que o sistema saiba como me identificar na plataforma

Contexto: Acessar o Passo 2 do cadastro
Dado que acesso a página "https://app.suitee.com.br/login"
E clico na tab "Cadastre-se"
E preencho o Passo 1 com email e telefone válidos disponíveis
E clico no botão "Continuar"
Então vejo o indicador de progresso "Passo 2 de 4"
E vejo o título "Identificação e Perfil"
E vejo o subtítulo "Como devemos chamar você na plataforma?"
E vejo o input de nome com label "NOME"
E vejo o input de sobrenome com label "SOBRENOME"
E vejo o select de cargo com label "CARGO / FUNÇÃO"
E vejo o botão "Continuar"
E vejo o botão para voltar ao passo anterior

@input @validar @nome_valido
Cenário: Validar o campo de nome
Dado que preencho o campo de nome com "João"
Então o campo de nome é validado com sucesso

@input @validar @nome_invalido
Cenário: Validar o campo de nome com menos de 2 caracteres
Dado que preencho o campo de nome com "J"
Então o campo de nome não é validado
E vejo a mensagem de erro "Nome deve ter pelo menos 2 caracteres"

@input @validar @nome_vazio
Cenário: Validar o campo de nome vazio
Dado que preencho o campo de nome sem digitar nada
Então o campo de nome não é validado
E vejo a mensagem de erro "Nome deve ter pelo menos 2 caracteres"

@input @validar @sobrenome_valido
Cenário: Validar o campo de sobrenome
Dado que preencho o campo de sobrenome com "Silva"
Então o campo de sobrenome é validado com sucesso

@input @validar @sobrenome_invalido
Cenário: Validar o campo de sobrenome com menos de 2 caracteres
Dado que preencho o campo de sobrenome com "S"
Então o campo de sobrenome não é validado
E vejo a mensagem de erro "Sobrenome deve ter pelo menos 2 caracteres"

@input @validar @sobrenome_vazio
Cenário: Validar o campo de sobrenome vazio
Dado que preencho o campo de sobrenome sem digitar nada
Então o campo de sobrenome não é validado
E vejo a mensagem de erro "Sobrenome deve ter pelo menos 2 caracteres"

@input @opcoes @cargo_opcoes
Cenário: Listar as opções de cargo disponíveis
Então vejo as opções de cargo:
  | Administrador da Imobiliária |
  | Gerente de Vendas / Locação  |
  | Corretor / Captador          |
  | Secretário / Administrativo  |

@input @valor-padrao @cargo_default
Cenário: Cargo padrão pré-selecionado
Então o campo de cargo está pré-selecionado com "Corretor / Captador"

@input @validar @cargo_selecionavel
Cenário: Selecionar um cargo diferente
Dado que seleciono o cargo "Gerente de Vendas / Locação"
Então o campo de cargo está com o valor "Gerente de Vendas / Locação"

@habilitar-botao @continuar
Cenário: Habilitar o botão Continuar
Dado que preencho todos os campos com informações válidas
Então o botão Continuar é habilitado

@desabilitar-botao @continuar
Cenário: Desabilitar o botão Continuar quando nome inválido
Dado que preencho o campo de nome com "J"
E preencho o campo de sobrenome com "Silva"
Então o botão Continuar não é habilitado

@desabilitar-botao @continuar
Cenário: Desabilitar o botão Continuar quando sobrenome inválido
Dado que preencho o campo de nome com "João"
E preencho o campo de sobrenome com "S"
Então o botão Continuar não é habilitado

@navegacao @voltar
Cenário: Voltar para o Passo 1 preserva os dados informados
Dado que clico no botão para voltar ao passo anterior
Então retorno para o Passo 1
E o campo de email mantém o valor informado anteriormente
E o campo de telefone mantém o valor informado anteriormente

@navegacao @avancar
Cenário: Avançar para o Passo 3
Dado que preencho todos os campos com informações válidas
E clico no botão "Continuar"
Então avanço para o Passo 3
