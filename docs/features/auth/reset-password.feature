# lang: pt-BR

Funcionalidade: Redefinir Senha
Como um usuário que solicitou recuperação de senha
Quero definir uma nova senha usando o link recebido por email
Para voltar a acessar minha conta na plataforma

Contexto: Acessar a página de redefinição
Dado que recebi por email um link de recuperação
E acesso "https://app.suitee.com.br/reset-password?token={token}" ou via hash de recovery session do Supabase
Então o layout usa `bg-background` com `min-h-screen`

# ────────────────────────────────────────────────────────────────────────────
# VERIFICAÇÃO DE TOKEN
# ────────────────────────────────────────────────────────────────────────────

@verificar @loading
Cenário: Tela inicial exibe verificação
Dado que `verifying = true`
Então vejo um spinner circular (`border-4 border-primary-600`)
E vejo a mensagem "Verificando link de recuperação..."

@verificar @token-recovery
Cenário: Recovery session via hash do Supabase também é aceita
Dado que acesso sem `?token=` mas com hash do Supabase
Quando `getRecoverySessionFromUrl()` retorna `{ accessToken, refreshToken }`
Então `validToken = true`
E posso prosseguir com o formulário

@verificar @backend
Cenário: A troca de senha é mediada pelo backend (sem Supabase no navegador)
Dado que o formulário é enviado com o par access/refresh do hash
Quando `resetPasswordWithRecoverySession(accessToken, refreshToken, novaSenha)` executa
Então a aplicação chama `POST /auth/reset-password` com `{ access_token, refresh_token, new_password }`
E o backend valida o par no provedor, grava a senha pela API admin e revoga as sessões antigas
E o navegador não envia nenhuma chamada ao Supabase (não há supabase-js no bundle)

@verificar @token-invalido
Cenário: Token inválido ou expirado exibe tela de erro
Dado que `validToken = false`
E `success = false`
Então vejo o ícone XCircle em fundo `bg-status-critical-soft`
E vejo o título "Link Inválido ou Expirado"
E vejo a mensagem "Este link de recuperação de senha não é mais válido. Por favor, solicite um novo link."
E vejo o botão "Voltar para o Login"

@verificar @invalido @navegacao
Cenário: Botão "Voltar para o Login" redireciona
Dado que estou na tela de token inválido
Quando clico em "Voltar para o Login"
Então `navigate('/login')` é chamado

# ────────────────────────────────────────────────────────────────────────────
# FORMULÁRIO DE NOVA SENHA
# ────────────────────────────────────────────────────────────────────────────

@form @cabecalho
Cenário: Cabeçalho do form
Dado que o token é válido e `success = false`
Então vejo o logo Suitee (hidden em mobile)
E vejo o ícone Lock em fundo `bg-primary-50`
E vejo o título "Criar nova senha"
E vejo o subtítulo "Sua nova senha deve ser diferente das senhas usadas anteriormente."

@form @campos
Cenário: Campos "Nova Senha" e "Confirmar Nova Senha"
Então vejo dois inputs `type=password` com ícone Lock:
  | campo                 | placeholder                  |
  | Nova Senha            | Mínimo de 8 caracteres       |
  | Confirmar Nova Senha  | Repita a nova senha          |
E os labels são em uppercase

@form @validacao @divergencia
Cenário: Senhas divergentes bloqueiam submit
Dado que digitei senhas diferentes nos dois campos
Quando clico em "Salvar nova senha"
Então vejo a mensagem "As senhas não coincidem"
E o erro aparece em div com `bg-status-critical-soft` + border `status-critical/30` + ícone AlertCircle

@form @botao
Cenário: Botão "Salvar nova senha" com ChevronRight
Então vejo o botão primário "Salvar nova senha" com ícone ChevronRight

@form @loading
Cenário: Botão exibe "Salvando..." durante a requisição
Dado que cliquei em "Salvar nova senha"
E a requisição está em andamento
Então o botão fica em estado "Salvando..."

# ────────────────────────────────────────────────────────────────────────────
# SUBMISSÃO
# ────────────────────────────────────────────────────────────────────────────

@submit @token
Cenário: Submeter com `token` na URL chama resetPassword
Dado que `token` está presente
Quando submeto com senhas válidas
Então `resetPassword(token, password)` é chamado

@submit @recovery-session
Cenário: Submeter com recovery session chama outro endpoint
Dado que `recoverySession = { accessToken, refreshToken }` está presente
Quando submeto
Então `resetPasswordWithRecoverySession(accessToken, refreshToken, password)` é chamado

@submit @sucesso
Cenário: Sucesso muda para tela de confirmação
Dado que a API retorna sucesso
Então `success = true`
E vejo o ícone CheckCircle2 em fundo `bg-status-ok-soft`
E vejo o título "Senha redefinida!"
E vejo a mensagem "Sua senha foi alterada com sucesso. Você já pode acessar sua conta com a nova senha."
E vejo o botão "Fazer Login"

@submit @sucesso @navegacao
Cenário: Botão "Fazer Login" navega para login
Dado que estou na tela de sucesso
Quando clico em "Fazer Login"
Então `navigate('/login')` é chamado

@submit @erro @rede
Cenário: Falha de rede mostra mensagem do err
Dado que a chamada falha por rede
Então o erro é exibido em div crítica com `err.message`

@submit @erro @servidor
Cenário: Falha do servidor exibe mensagem específica
Dado que o backend retorna mensagem em `response.data.message`
Então vejo essa mensagem na div de erro

@submit @erro @generico
Cenário: Sem mensagem específica usa fallback genérico
Dado que o erro não tem `response.data.message` nem `err.message`
Então vejo a mensagem "Falha ao redefinir a senha"

# ────────────────────────────────────────────────────────────────────────────
# SEGURANÇA E AUDITORIA
# ────────────────────────────────────────────────────────────────────────────

@audit @historico
Cenário: Reset bem-sucedido é registrado na audit trail
Dado que redefini a senha com sucesso
Quando admin abre "/audit-trail" e filtra
Então vejo entry com `entityType="user"` + `action="password_reset"`

@seguranca @sessoes
Cenário: Reset invalida sessões ativas em outros dispositivos
Dado que tenho sessões ativas em outros dispositivos
Quando completo o reset
Então as sessões anteriores são invalidadas

@seguranca @reuso-token
Cenário: Reusar o mesmo token após sucesso retorna erro
Dado que já usei um token para redefinir senha
Quando acesso o link novamente
Então `validToken = false`
E vejo a tela "Link Inválido ou Expirado"

# ────────────────────────────────────────────────────────────────────────────
# ACESSIBILIDADE
# ────────────────────────────────────────────────────────────────────────────

@a11y @teclado
Cenário: Form é navegável via teclado
Dado que navego com Tab
Então o foco passa: Nova Senha → Confirmar Nova Senha → Salvar nova senha

@a11y @leitor-tela
Cenário: Erros são anunciados ao leitor de tela
Dado que uso leitor de tela
Quando uma mensagem de erro aparece
Então ela é anunciada via `aria-live`
