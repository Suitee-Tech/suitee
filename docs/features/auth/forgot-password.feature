# lang: pt-BR

Funcionalidade: Recuperar Senha
Como um usuário que esqueceu a senha
Quero solicitar um link de redefinição
Para voltar a acessar minha conta

Contexto: Acessar o formulário de recuperação de senha
Dado que acesso a página "https://app.suitee.com.br/login"
E clico em "Esqueci minha senha"
Então vejo o título "Recuperar Senha"
E vejo o subtítulo "Informe seu e-mail e enviaremos um link para redefinir sua senha."
E vejo o input de e-mail com label "E-MAIL DA CONTA"
E vejo o botão "Enviar Link de Recuperação"
E vejo o botão "Voltar para o Login"

@input @validar @email_valido
Cenário: Email válido é aceito
Dado que preencho o campo de e-mail com "ana@example.com"
Então o campo de e-mail é validado com sucesso

@input @validar @email_invalido
Cenário: Email inválido mostra mensagem ao perder foco
Dado que preencho o campo de e-mail com "ana.example.com"
Então vejo a mensagem de erro "E-mail inválido"

@input @validar @email_vazio
Cenário: Email vazio mostra mensagem ao perder foco
Dado que deixo o campo de e-mail vazio e clico fora
Então vejo a mensagem de erro "E-mail inválido"

@habilitar-botao @enviar
Cenário: Habilitar Enviar com e-mail válido
Dado que preencho o e-mail com "ana@example.com"
Então o botão "Enviar Link de Recuperação" é habilitado

@desabilitar-botao @enviar
Cenário: Desabilitar Enviar com e-mail vazio
Então o botão "Enviar Link de Recuperação" não é habilitado

@desabilitar-botao @enviar
Cenário: Desabilitar Enviar com e-mail inválido
Dado que preencho o e-mail com "ana.example.com"
Então o botão "Enviar Link de Recuperação" não é habilitado

@submit @sucesso
Cenário: Envio com sucesso mostra confirmação
Dado que preencho o e-mail com "ana@example.com"
E o backend retorna sucesso
E clico em "Enviar Link de Recuperação"
Então vejo o ícone de confirmação
E vejo o título "E-mail enviado!"
E vejo o e-mail informado destacado na mensagem
E vejo o botão "Voltar para o Login"

@submit @loading
Cenário: Botão exibe spinner durante a requisição
Dado que preencho o e-mail com "ana@example.com"
E clico em "Enviar Link de Recuperação"
E o backend está respondendo
Então o botão fica desabilitado
E o spinner é exibido no botão

@submit @erro @servidor
Cenário: Falha 500 do servidor
Dado que preencho o e-mail com "ana@example.com"
E clico em "Enviar Link de Recuperação"
E o backend retorna 500
Então vejo a mensagem "Não conseguimos enviar o e-mail agora. Tente novamente em alguns instantes."

@submit @erro @rede
Cenário: Falha de rede
Dado que preencho o e-mail com "ana@example.com"
E clico em "Enviar Link de Recuperação"
E a requisição falha por erro de rede
Então vejo a mensagem "Sem conexão com o servidor. Verifique sua internet e tente novamente."

@navegacao @voltar
Cenário: Voltar para o Login
Dado que clico no botão "Voltar para o Login"
Então retorno para o formulário de login
E vejo o título "Bem-vindo de volta!"
