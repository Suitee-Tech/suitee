# lang: pt-BR

Funcionalidade: Login
Como um usuário cadastrado
Quero acessar minha conta com e-mail e senha
Para usar a plataforma

Contexto: Acessar o formulário de login
Dado que acesso a página "https://app.suitee.com.br/login"
Então a tab "Entrar" está ativa
E vejo o título "Bem-vindo de volta!"
E vejo o subtítulo "Insira suas credenciais para acessar sua conta."
E vejo o input de e-mail com label "E-MAIL CORPORATIVO"
E vejo o input de senha com label "SENHA"
E vejo o link "Esqueci minha senha"
E vejo o botão "Entrar"
E vejo o aviso "Recebeu um convite?"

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

@input @visibilidade @toggle_senha
Cenário: Alternar visibilidade do campo de senha
Dado que preencho o campo de senha com "minhasenha"
Quando clico no botão de visibilidade da senha
Então o campo de senha é exibido em texto claro
Quando clico novamente no botão de visibilidade da senha
Então o campo de senha volta a ser exibido como senha

@habilitar-botao @entrar
Cenário: Habilitar Entrar com e-mail e senha preenchidos corretamente
Dado que preencho o e-mail com "ana@example.com"
E preencho a senha com "minhasenha"
Então o botão "Entrar" é habilitado

@desabilitar-botao @entrar
Cenário: Desabilitar Entrar com campos vazios
Então o botão "Entrar" não é habilitado

@desabilitar-botao @entrar
Cenário: Desabilitar Entrar com email inválido
Dado que preencho o e-mail com "ana.example.com"
E preencho a senha com "minhasenha"
Então o botão "Entrar" não é habilitado

@submit @sucesso
Cenário: Login com sucesso redireciona para a home
Dado que preencho credenciais válidas
E o backend retorna sucesso na autenticação
E clico em "Entrar"
Então sou redirecionado para "/"

@submit @loading
Cenário: Botão exibe spinner durante a requisição
Dado que clico em "Entrar"
E o backend está respondendo
Então o botão "Entrar" fica desabilitado
E o spinner é exibido no botão

@submit @erro @credenciais
Cenário: Credenciais inválidas (401)
Dado que clico em "Entrar"
E o backend retorna 401
Então vejo a mensagem "E-mail ou senha incorretos."

@submit @erro @servidor
Cenário: Falha 500 do servidor
Dado que clico em "Entrar"
E o backend retorna 500
Então vejo a mensagem "Não conseguimos te autenticar no momento. Tente novamente em alguns instantes."

@submit @erro @rede
Cenário: Falha de rede
Dado que clico em "Entrar"
E a requisição falha por erro de rede
Então vejo a mensagem "Sem conexão com o servidor. Verifique sua internet e tente novamente."

@navegacao @esqueci_senha
Cenário: Esqueci minha senha abre o formulário de recuperação
Dado que clico em "Esqueci minha senha"
Então vejo o título "Recuperar Senha"

@navegacao @cadastrar
Cenário: Cadastre-se abre o wizard de cadastro
Dado que clico na tab "Cadastre-se"
Então vejo o título "Seus dados de contato"
