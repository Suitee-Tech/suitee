# lang: pt-BR

Funcionalidade: Aceitar Convite
Como um convidado para participar de uma imobiliária
Quero aceitar o convite recebido por email
Para acessar a plataforma com a função definida

Contexto: Acessar a página de aceite
Dado que recebi por email um link de convite
E acesso "https://app.suitee.com.br/invite?token={token}"
Então o layout é dividido em dois lados (desktop): formulário à esquerda + área visual à direita
E em mobile, vejo apenas o formulário

# ────────────────────────────────────────────────────────────────────────────
# CARREGAMENTO E VALIDAÇÃO DO CONVITE
# ────────────────────────────────────────────────────────────────────────────

@carregar @loading
Cenário: Spinner aparece durante validação
Dado que `loading = true`
Então vejo um spinner circular (`border-4 border-primary`)
E vejo a mensagem "Carregando convite..."

@carregar @sem-token
Cenário: URL sem `?token=` exibe erro específico
Dado que acesso "/invite" sem token
Então `pageError = "O token do convite não foi fornecido ou é inválido."`
E vejo o ícone AlertCircle em fundo `bg-destructive/10`
E vejo o título "Ops!"
E vejo o botão "Voltar para o Login"

@carregar @token-invalido
Cenário: Token inválido ou expirado
Dado que `getInvitation(token)` rejeita
Então `pageError = "O link do convite é inválido ou já expirou."`
E vejo a mesma tela de erro

@carregar @sucesso
Cenário: Token válido carrega dados do convite
Dado que `getInvitation(token)` retorna dados
Então `invite` é populado com `email`, `role`, `is_registered`, etc.
E o formulário renderiza conforme `is_registered`

# ────────────────────────────────────────────────────────────────────────────
# FORM PARA USUÁRIO NÃO REGISTRADO (CRIAR CONTA)
# ────────────────────────────────────────────────────────────────────────────

@form @novo @cabecalho
Cenário: Cabeçalho quando `is_registered = false`
Dado que o usuário NÃO está registrado
Então vejo o logo Suitee (topo esquerdo)
E vejo o título "Você foi convidado!"
E vejo o subtítulo "Crie sua conta para acessar como {invite.role} (capitalized)."

@form @novo @campos
Cenário: Campos do formulário (criar conta)
Então vejo:
  | campo                | tipo      | obrigatorio | observacao                              |
  | E-mail (Convite)     | disabled  | sim         | value=invite.email, ícone Mail          |
  | Nome                 | text      | sim         | placeholder "Ex: João", ícone User      |
  | Sobrenome            | text      | sim         | placeholder "Ex: Silva"                  |
  | Crie uma Senha       | password  | sim         | placeholder "Mínimo de 8 caracteres", Lock |

@form @novo @botao
Cenário: Botão "Criar conta e Acessar"
Então vejo o botão "Criar conta e Acessar" com ChevronRight
E quando `accepting = true`, o texto muda para "Processando..."

# ────────────────────────────────────────────────────────────────────────────
# FORM PARA USUÁRIO JÁ REGISTRADO (LOGIN)
# ────────────────────────────────────────────────────────────────────────────

@form @existente @cabecalho
Cenário: Cabeçalho quando `is_registered = true`
Dado que o usuário já está registrado
Então vejo o título "Você foi convidado!"
E vejo o subtítulo "Aceite o convite para acessar a empresa como {invite.role} (capitalized)."

@form @existente @campos
Cenário: Campos do formulário (login)
Então vejo:
  | campo                | tipo      | observacao                                      |
  | E-mail               | disabled  | value=invite.email, ícone Mail                   |
  | Sua Senha            | password  | placeholder "Sua senha atual", ícone Lock        |

@form @existente @helper
Cenário: Texto de ajuda explica o fluxo
Então vejo o helper text: "Como você já possui uma conta, insira sua senha para confirmar sua identidade e ingressar na empresa."

@form @existente @botao
Cenário: Botão "Aceitar Convite e Acessar"
Então vejo o botão "Aceitar Convite e Acessar" com ChevronRight
E quando `accepting = true`, vejo "Processando..."

# ────────────────────────────────────────────────────────────────────────────
# SUBMISSÃO
# ────────────────────────────────────────────────────────────────────────────

@submit @api
Cenário: Submeter chama acceptPublicInvitation
Quando clico em submit
Então `acceptPublicInvitation(token, { firstname, lastname, password })` é chamado

@submit @sucesso
Cenário: Sucesso salva token e redireciona
Dado que a API retorna sucesso com `access_token`
Então `setAccessToken(data.access_token)` é chamado
E `window.location.href = '/'` (full reload para hidratar contexto)

@submit @multi-tenant
Cenário: Usuário com múltiplas empresas é direcionado para seleção
Dado que aceitei convite e tenho mais de uma empresa
Quando o app recarrega
Então sou levado para "/company-selection" pelo fluxo de pós-login

# ────────────────────────────────────────────────────────────────────────────
# MAPEAMENTO DE ERROS DA API → MENSAGEM PT-BR
# ────────────────────────────────────────────────────────────────────────────

@erro @mapeamento
Esquema do Cenário: Erros específicos da API têm mensagens em PT-BR
Dado que a API retorna a mensagem em inglês "<api_message>"
Então vejo a mensagem traduzida "<pt_br_message>"
Exemplos:
  | api_message                          | pt_br_message                                                  |
  | invalid credentials                  | Credenciais inválidas. Verifique seus dados e tente novamente. |
  | password does not match              | Credenciais inválidas. Verifique seus dados e tente novamente. |
  | password and firstname are required  | A senha e o nome são obrigatórios para criar sua conta.        |
  | password is required                 | A senha é obrigatória para acessar sua conta existente.        |
  | invitation is not pending            | Este convite já foi aceito ou não está mais pendente.          |
  | invitation expired                   | Este convite já expirou.                                       |
  | invalid invitation token             | O link do convite é inválido.                                  |

@erro @generico
Cenário: Erro sem mensagem específica usa fallback
Dado que a API retorna erro sem mensagem reconhecida
Então vejo "Falha ao aceitar convite. Tente novamente mais tarde."

@erro @exibicao
Cenário: Erro aparece em div destacada
Dado que houve erro no submit
Então `formError` é exibido em div com `bg-destructive/10` + ícone AlertCircle

# ────────────────────────────────────────────────────────────────────────────
# LADO DIREITO (DESKTOP)
# ────────────────────────────────────────────────────────────────────────────

@layout @right
Cenário: Lado direito tem background decorativo e features
Dado que estou em viewport desktop
Então vejo o lado direito com:
  | elemento                                                       |
  | background gradient `from-primary-50 to-primary-100/50`         |
  | 2 blurs decorativos (`bg-primary-400/10`, `bg-primary-500/10`) |
  | Card backdrop-blur com ícone Building2                          |
  | Lista de features                                               |

@layout @features
Cenário: Lista de features destacadas
Então vejo as features:
  | feature                              |
  | Gestão inteligente de Leads          |
  | Controle completo de Imóveis         |
  | Acompanhamento Financeiro            |
  | Comunicação Integrada                |

# ────────────────────────────────────────────────────────────────────────────
# AUDITORIA
# ────────────────────────────────────────────────────────────────────────────

@audit @vinculo
Cenário: Aceite registra vínculo no audit trail
Dado que aceitei o convite
Quando admin abre `/audit-trail`
Então vejo entry com `entityType="invitation"` + `action="accepted"`
E vejo o vínculo do novo membro à empresa

@audit @membro
Cenário: Membro aparece em /empresas após aceite
Dado que aceitei o convite e o app recarregou
Então o admin vê o novo membro listado em "/configuracoes" aba "Empresa & Equipe"

# ────────────────────────────────────────────────────────────────────────────
# ACESSIBILIDADE
# ────────────────────────────────────────────────────────────────────────────

@a11y @teclado
Cenário: Formulário totalmente navegável via teclado
Dado que uso Tab
Então passo pelos campos editáveis (Nome → Sobrenome → Senha → submit)
E o campo E-mail é pulado (disabled)

@a11y @leitor-tela
Cenário: Erros são anunciados
Quando uma mensagem de erro aparece
Então ela é lida pelo screen reader
