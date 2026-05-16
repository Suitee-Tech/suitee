# lang: pt-BR

Funcionalidade: Cadastrar um novo usuário - Passo 3 (Crie sua Senha)
Como um usuário em processo de cadastro
Quero definir minha senha de acesso
Para que eu possa proteger minha conta na plataforma

Contexto: Acessar o Passo 3 do cadastro
Dado que acesso a página "https://app.suitee.com.br/login"
E clico na tab "Cadastre-se"
E preencho o Passo 1 com email e telefone válidos disponíveis
E clico no botão "Continuar"
E preencho o Passo 2 com nome, sobrenome e cargo válidos
E clico no botão "Continuar"
Então vejo o indicador de progresso "Passo 3 de 4"
E vejo o título "Crie sua Senha"
E vejo o subtítulo "Escolha uma senha forte e segura (mín. 8 caracteres)."
E vejo o input de senha com label "SENHA"
E vejo o input de confirmar senha com label "CONFIRME A SENHA"
E vejo o botão para alternar a visibilidade da senha
E vejo o botão "Continuar"
E vejo o botão para voltar ao passo anterior

@input @validar @senha_valida
Cenário: Validar senha forte
Dado que preencho o campo de senha com "SenhaForte1!"
Então o campo de senha é validado com sucesso

@input @validar @senha_curta
Cenário: Senha com menos de 8 caracteres
Dado que preencho o campo de senha com "Sf1!"
Então o campo de senha não é validado
E vejo a mensagem de erro "A senha deve ter pelo menos 8 caracteres"

@input @validar @senha_sem_maiuscula
Cenário: Senha sem letra maiúscula
Dado que preencho o campo de senha com "senhaforte1!"
Então o campo de senha não é validado
E vejo a mensagem de erro "A senha deve conter pelo menos uma letra maiúscula"

@input @validar @senha_sem_minuscula
Cenário: Senha sem letra minúscula
Dado que preencho o campo de senha com "SENHAFORTE1!"
Então o campo de senha não é validado
E vejo a mensagem de erro "A senha deve conter pelo menos uma letra minúscula"

@input @validar @senha_sem_numero
Cenário: Senha sem número
Dado que preencho o campo de senha com "SenhaForte!"
Então o campo de senha não é validado
E vejo a mensagem de erro "A senha deve conter pelo menos um número"

@input @validar @senha_sem_especial
Cenário: Senha sem caractere especial
Dado que preencho o campo de senha com "SenhaForte1"
Então o campo de senha não é validado
E vejo a mensagem de erro "A senha deve conter pelo menos um caractere especial"

@input @validar @senha_vazia
Cenário: Senha vazia
Dado que preencho o campo de senha sem digitar nada
Então o campo de senha não é validado
E vejo a mensagem de erro "A senha deve ter pelo menos 8 caracteres"

@input @validar @confirme_senha_igual
Cenário: Confirme a senha igual à senha
Dado que preencho o campo de senha com "SenhaForte1!"
E preencho o campo de confirme a senha com "SenhaForte1!"
Então o campo de confirme a senha é validado com sucesso

@input @validar @confirme_senha_diferente
Cenário: Confirme a senha diferente da senha
Dado que preencho o campo de senha com "SenhaForte1!"
E preencho o campo de confirme a senha com "Outra123!"
Então o campo de confirme a senha não é validado
E vejo a mensagem de erro "As senhas não coincidem"

@input @visibilidade @toggle_senha
Cenário: Alternar visibilidade do campo de senha
Dado que preencho o campo de senha com "SenhaForte1!"
Quando clico no botão de visibilidade da senha
Então o campo de senha é exibido em texto claro
Quando clico novamente no botão de visibilidade da senha
Então o campo de senha volta a ser exibido como senha

@habilitar-botao @continuar
Cenário: Habilitar o botão Continuar
Dado que preencho o campo de senha com "SenhaForte1!"
E preencho o campo de confirme a senha com "SenhaForte1!"
Então o botão Continuar é habilitado

@desabilitar-botao @continuar
Cenário: Desabilitar o botão Continuar quando a senha é inválida
Dado que preencho o campo de senha com "fraca"
E preencho o campo de confirme a senha com "fraca"
Então o botão Continuar não é habilitado

@desabilitar-botao @continuar
Cenário: Desabilitar o botão Continuar quando senhas não coincidem
Dado que preencho o campo de senha com "SenhaForte1!"
E preencho o campo de confirme a senha com "Outra123!"
Então o botão Continuar não é habilitado

@navegacao @voltar
Cenário: Voltar para o Passo 2 preserva os dados informados
Dado que clico no botão para voltar ao passo anterior
Então retorno para o Passo 2
E os campos de nome, sobrenome e cargo mantêm os valores informados anteriormente

@navegacao @avancar
Cenário: Avançar para o Passo 4
Dado que preencho o campo de senha com "SenhaForte1!"
E preencho o campo de confirme a senha com "SenhaForte1!"
E clico no botão "Continuar"
Então avanço para o Passo 4
