# lang: pt-BR

Funcionalidade: Acesso Negado
Como usuário autenticado que tenta acessar recurso fora do escopo permitido
Quero entender por que o acesso foi negado e como prosseguir
Para retomar meu fluxo sem ficar perdido

Contexto: Ser redirecionado para a tela de acesso negado
Dado que estou autenticado
E tento acessar uma rota protegida por `<RequirePermission>` sem a permissão necessária
Então sou redirecionado para "https://app.suitee.com.br/access-denied"

# ────────────────────────────────────────────────────────────────────────────
# CONTEÚDO DA TELA
# ────────────────────────────────────────────────────────────────────────────

@layout
Cenário: Layout centralizado full-height
Dado que estou em "/access-denied"
Então vejo a tela com `min-h-[60vh]`
E o conteúdo está em flex column centered

@conteudo @icone
Cenário: Ícone vermelho destacado
Então vejo o ícone ShieldAlert com classes:
  | propriedade |
  | w-16        |
  | h-16        |
  | text-destructive (vermelho) |

@conteudo @titulo
Cenário: Título principal
Então vejo o `<h1>` com:
  | propriedade        |
  | texto: "Acesso Negado" |
  | bold                |
  | tracking-tight      |

@conteudo @mensagem
Cenário: Mensagem explicativa única
Então vejo a mensagem exata:
  """
  Você não tem permissão para visualizar esta página. Se você acredita que isso é um erro, entre em contato com o administrador da sua conta.
  """

# ────────────────────────────────────────────────────────────────────────────
# AÇÃO DISPONÍVEL
# ────────────────────────────────────────────────────────────────────────────

@acao @voltar
Cenário: Botão "Voltar" como única ação direta
Dado que estou na tela
Então vejo um único botão "Voltar"
E o botão tem variante `outline`
Quando clico em "Voltar"
Então `navigate(-1)` é chamado e volto à página anterior

@acao @sem-multi-tenant
Cenário: Versão atual NÃO inclui troca de empresa nem logout
Então não vejo botões adicionais como "Trocar empresa" ou "Sair"
E não vejo link para "/portal/login"

# ────────────────────────────────────────────────────────────────────────────
# CONTEXTO DE INVOCAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@invocacao @require-permission
Cenário: Tela é renderizada via wrapper RequirePermission
Dado que uma rota usa `<RequirePermission permission="X">`
Quando não tenho a permissão "X"
Então o wrapper redireciona para "/access-denied"

@invocacao @direta
Cenário: Acesso direto à URL também é permitido
Dado que digito "/access-denied" na barra de endereço
Então a tela é renderizada normalmente

# ────────────────────────────────────────────────────────────────────────────
# COMPORTAMENTO POR PERFIL
# ────────────────────────────────────────────────────────────────────────────

@perfis @cliente
Cenário: Cliente autenticado no admin é redirecionado para o portal antes
Dado que sou cliente autenticado
Quando tento acessar qualquer rota admin
Então a interceptação acontece em `ProtectedRoute` antes do `RequirePermission`
E sou redirecionado para "/portal/login" — não chego ao "/access-denied"

@perfis @parceiro
Cenário: Parceiro chega aqui ao tentar área administrativa restrita
Dado que sou parceiro com permissões limitadas
Quando tento acessar "/empresas"
Então sou redirecionado para "/access-denied"

@perfis @auditor
Cenário: Auditor pode cair aqui em rotas com permissão de escrita
Dado que sou auditor (read-only)
Quando tento acessar rota com permissão de escrita
Então caio em "/access-denied"

@perfis @demais
Esquema do Cenário: Mensagem é genérica para os demais perfis
Dado que sou perfil "<perfil>"
Então vejo a mesma mensagem "Você não tem permissão para visualizar esta página..."
Exemplos:
  | perfil      |
  | corretor    |
  | gestor      |
  | operacoes   |
  | financeiro  |
  | marketing   |

# ────────────────────────────────────────────────────────────────────────────
# AUDITORIA
# ────────────────────────────────────────────────────────────────────────────

@audit @futuro
Cenário: Acesso negado é registrado na audit trail (futuro)
Dado que houver instrumentação no `RequirePermission`
Quando bati em "/access-denied"
Então uma entry tipo "access_denied" pode ser registrada com rota tentada + motivo

# ────────────────────────────────────────────────────────────────────────────
# ACESSIBILIDADE
# ────────────────────────────────────────────────────────────────────────────

@a11y @foco
Cenário: Foco inicial vai para o título h1
Dado que carrego a tela
Então o foco do navegador vai para o `<h1>` "Acesso Negado" (primeiro elemento focável)

@a11y @teclado
Cenário: Botão "Voltar" é alcançável e ativável via teclado
Dado que navego com Tab
Quando o foco chega no botão "Voltar"
Então posso pressionar Enter para ativar

@a11y @leitor-tela
Cenário: Ícone ShieldAlert tem semântica adequada
Dado que uso leitor de tela
Então a tela é anunciada com o título "Acesso Negado"
E o ícone semântico (ShieldAlert) reforça a mensagem de restrição

# ────────────────────────────────────────────────────────────────────────────
# RESPONSIVIDADE
# ────────────────────────────────────────────────────────────────────────────

@responsivo @mobile
Cenário: Layout adapta para mobile
Dado que estou em viewport pequeno
Então o ícone, título, mensagem e botão continuam centralizados
E o botão tem tamanho confortável para toque
