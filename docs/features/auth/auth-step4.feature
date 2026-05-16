# lang: pt-BR

Funcionalidade: Cadastrar um novo usuário - Passo 4 (Revisão e Confirmação)
Como um usuário em processo de cadastro
Quero revisar os dados informados antes de criar minha conta
Para confirmar que tudo está correto e finalizar o cadastro

Contexto: Acessar o Passo 4 do cadastro
Dado que acesso a página "https://app.suitee.com.br/login"
E clico na tab "Cadastre-se"
E preencho o Passo 1 com email "joao@example.com" e telefone "11999998888"
E clico no botão "Continuar"
E preencho o Passo 2 com nome "João", sobrenome "Silva" e cargo "Administrador"
E clico no botão "Continuar"
E preencho o Passo 3 com senha "SenhaForte1!" e confirme a senha "SenhaForte1!"
E clico no botão "Continuar"
Então vejo o indicador de progresso "Passo 4 de 4"
E vejo o título "Revise seus dados"
E vejo o subtítulo "Tudo certo? Confirme para criar sua conta."
E vejo o card de revisão com avatar, nome e cargo
E vejo as linhas de E-mail e Telefone
E vejo o aviso sobre Termos de Serviço e Políticas de Privacidade
E vejo o botão "Criar minha conta"
E vejo o botão para voltar ao passo anterior

@revisao @avatar
Cenário: Avatar mostra inicial do primeiro nome
Então vejo o avatar exibindo a letra "J"

@revisao @dados
Cenário: Card de revisão exibe nome completo
Então vejo "João Silva" no card de revisão

@revisao @dados
Cenário: Card de revisão exibe cargo
Então vejo o cargo "Administrador" no card de revisão

@revisao @dados
Cenário: Card de revisão exibe o e-mail informado
Então vejo "joao@example.com" no card de revisão

@revisao @dados
Cenário: Card de revisão exibe telefone formatado com máscara
Então vejo "(11) 99999-8888" no card de revisão

@revisao @termos
Cenário: Aviso de termos visível
Então vejo a mensagem com os termos de serviço e políticas de privacidade

@submit @sucesso
Cenário: Criar conta com sucesso redireciona para o onboarding
Dado que clico em "Criar minha conta"
E o backend retorna sucesso na criação da conta
Então sou redirecionado para "/onboarding"

@submit @loading
Cenário: Botão exibe spinner enquanto a requisição está em andamento
Dado que clico em "Criar minha conta"
E o backend está respondendo
Então o botão "Criar minha conta" fica desabilitado
E o spinner é exibido no botão

@submit @erro @email_taken
Cenário: Email já existente ao submeter
Dado que clico em "Criar minha conta"
E o backend retorna 400 com "Falha no cadastro. Verifique os dados informados ou tente fazer login."
Então vejo a mensagem "Falha no cadastro. Verifique os dados informados ou tente fazer login."

@submit @erro @servidor
Cenário: Falha 500 do servidor
Dado que clico em "Criar minha conta"
E o backend retorna 500
Então vejo a mensagem "Não conseguimos criar sua conta no momento. Tente novamente em alguns instantes."

@submit @erro @servidor
Cenário: Falha 503 do servidor
Dado que clico em "Criar minha conta"
E o backend retorna 503
Então vejo a mensagem "Não conseguimos criar sua conta no momento. Tente novamente em alguns instantes."

@submit @erro @rede
Cenário: Falha de rede
Dado que clico em "Criar minha conta"
E a requisição falha por erro de rede
Então vejo a mensagem "Sem conexão com o servidor. Verifique sua internet e tente novamente."

@navegacao @voltar
Cenário: Voltar para o Passo 3 preserva os dados de senha
Dado que clico no botão para voltar ao passo anterior
Então retorno para o Passo 3
E o campo de senha mantém o valor informado anteriormente
E o campo de confirme a senha mantém o valor informado anteriormente
