# lang: pt-BR

Funcionalidade: Cadatrar um novo usuário
Como um usuário
Quero me registrar no sistema
Para que posso acessar a plataforma

Contexto: Acessar a página de cadastro
Dado que acesso a página "https://app.suitee.com.br/login"
E vejo o formulário de login e cadastro
Quando clico na tab "Cadastre-se"
Então o formário de cadastro é exibido
E vejo o indicador de progresso "Passo 1 de 4"
E vejo o título "Seus dados de contato"
E vejo o subtítulo "Vamos começar com o básico para sua conta."
E vejo o input de email com placeholder "E-mail Corporativo"
E vejo o input de telefone com placeholder "Telefone"
E vejo o input de confirmar senha com placeholder "Telefone / Celular"
E vejo o botão "Continuar"

@input @validar @email_valido
Cenário: Validar o campo de email
Dado que preencho o campo de email com "email@exemplo.com"
Então o campo de email é validado com sucesso

@input @validar @email_invalido
Cenário: Validar o campo de email com email inválido
Dado que preencho o campo de email com "email.exemplo.com"
Então o campo de email não é validado
E vejo a mensagem de erro "E-mail inválido"

@input @validar @email_vazio
Cenário: Validar o campo de email vazio
Dado que preencho o campo de email sem digitar nada
Então o campo de email não é validado
E vejo a mensagem de erro "Por favor, insira seu e-mail"

@input @validar @email_ja_existente @security
Cenário: Não revelar se o e-mail já está cadastrado no Passo 1
Dado que preencho o campo de email com "email@exemplo.com"
Então o campo de email é validado apenas pelo formato
E não vejo a mensagem "E-mail já está sendo utilizado"
E o cadastro segue para o próximo passo

@input @mask @email-masked
Cenário: Validar o campo de email com mascara
Dado que preencho o campo de email com "email@exemplo.com"
Então o campo de email é validado com sucesso


@input @validar @senha_invalida
Cenário: Validar o campo de senha inválida
Dado que preencho o campo de senha com "12345"
Então o campo de senha não é validado
E vejo a mensagem de erro "Senha inválida (mínimo 6 dígitos)"

@input @validar @confirmar_senha_valido
Cenário: Validar o campo de telefone
Dado que preencho o campo de telefone com "11999999999"
Então o campo de telefone é validado com sucesso

@input @validar @telefone_invalido
Cenário: Validar o campo de telefone com telefone inválido
Dado que preencho o campo de telefone com "11999"
Então o campo de telefone não é validado
E vejo a mensagem de erro "Telefone inválido (mínimo 10 dígitos)"

@input @validar @telefone_vazio
Cenário: Validar o campo de telefone vazio
Dado que preencho o campo de telefone sem digitar nada
Então o campo de telefone não é validado
E vejo a mensagem de erro "Por favor, insira seu telefone"

@input @validar @telefone_ja_existente @security
Cenário: Não revelar se o telefone já está cadastrado no Passo 1
Dado que preencho o campo de telefone com "11999999999"
Então o campo de telefone é validado apenas pelo formato
E não vejo a mensagem "Telefone já está sendo utilizado"
E o cadastro segue para o próximo passo

@input @mask @telefone-masked
Cenário: Validar o campo de telefone com mascara
Dado que preencho o campo de telefone com "11999999999"
Então o campo de telefone é validado com sucesso

@hailitar-botao @continuar
Cenário: Habilitar o botão Continuar
Dado que preencho todos os campos com informações válidas
Então o botão Continuar é habilitado

@desabilitar-botao @continuar
Cenário: Desabilitar o botão Continuar
Dado que preencho algum dos campos com informações inválidas
Então o botão Continuar não é habilitado
