# lang: pt-BR

Funcionalidade: Seleção de Empresa (Workspace)
Como um usuário vinculado a múltiplas imobiliárias
Quero escolher qual empresa acessar nesta sessão
Para operar com o contexto correto (membros, dados, permissões)

Contexto: Chegar à tela de seleção de empresa
Dado que autentiquei com sucesso
E minha conta está vinculada a múltiplas empresas
Então sou redirecionado para "https://app.suitee.com.br/company-selection"

# ────────────────────────────────────────────────────────────────────────────
# ESTRUTURA E TOP BAR
# ────────────────────────────────────────────────────────────────────────────

@layout @top-bar
Cenário: Top bar com logo e botão "Sair da conta"
Dado que estou na tela
Então vejo a top bar com:
  | elemento           | propriedade                                            |
  | Background         | `bg-card` + border-bottom `border-border`              |
  | Logo Suitee        | h-6, object-contain                                    |
  | Botão "Sair da conta" | ícone LogOut + texto, hover → text-status-critical |

@logout
Cenário: Botão "Sair da conta" desloga e volta para login
Quando clico em "Sair da conta"
Então `logout()` (do `AuthContext`) é chamado
E sou redirecionado para "/login"

# ────────────────────────────────────────────────────────────────────────────
# CONTEÚDO CENTRAL
# ────────────────────────────────────────────────────────────────────────────

@layout @central
Cenário: Conteúdo central tem animação de entrada
Dado que a página carrega
Então `motion.div` aplica `initial={{ opacity: 0, y: 20 }}, animate={{ opacity: 1, y: 0 }}`
E o `max-width` é `2xl`

@cabecalho
Cenário: Título e subtítulo
Então vejo o ícone `/icon.png` em circle (w-16 h-16, opacity-80)
E vejo o título "Selecione seu Workspace"
E vejo o subtítulo "Sua conta está vinculada a múltiplos ambientes. Escolha qual imobiliária deseja acessar agora."

# ────────────────────────────────────────────────────────────────────────────
# GRID DE EMPRESAS
# ────────────────────────────────────────────────────────────────────────────

@empresas @cards
Cenário: Cada empresa renderiza como botão (motion.button)
Dado que existem N empresas em `companies`
Então cada empresa aparece como motion.button com:
  | propriedade                                                  |
  | initial={{ opacity: 0, x: -20 }}                              |
  | animate={{ opacity: 1, x: 0 }}                                |
  | transition={{ delay: index * 0.1 }} (staggered)              |
  | classes: `bg-card p-5 rounded-2xl border border-border`      |
  | hover: `border-primary-400` + `shadow-md`                     |

@empresas @conteudo
Cenário: Card de empresa exibe avatar + dados + arrow
Então cada card tem:
  | bloco                                                            |
  | Avatar (w-16 h-16, rounded-xl, `bg-muted`) com primeira letra do nome (uppercase) ou "C" |
  | Nome (text-lg, font-bold, truncate, hover → `text-primary-600`) |
  | Badge profile (uppercase, `bg-primary-50 text-primary-700`)     |
  | Email (xs, `text-muted-foreground`)                              |
  | Ícone ArrowRight (em círculo, w-10 h-10) à direita              |

@empresas @badge-profile
Esquema do Cenário: Badge mostra papel do usuário
Dado que sou "<profile>" na empresa
Então vejo o badge "<label_uppercase>"
Exemplos:
  | profile      | label_uppercase |
  | Membro       | MEMBRO          |
  | Administrador| ADMINISTRADOR   |

@empresas @hover-arrow
Cenário: Hover na empresa anima o ícone ArrowRight
Dado que pairo o mouse sobre um card
Então o ícone ArrowRight ganha `translate-x-0.5`
E o círculo ganha `bg-primary-50` + cor `text-primary-600`

# ────────────────────────────────────────────────────────────────────────────
# SELECIONAR EMPRESA
# ────────────────────────────────────────────────────────────────────────────

@selecionar @sucesso
Cenário: Clicar em empresa muda contexto e redireciona
Quando clico em um card de empresa
Então `handleSelectCompany(company.id)` é chamado
E `selectCompany(id)` (do `AuthContext`) é invocado
E `navigate("/")` redireciona para o dashboard
E o contexto local da empresa é atualizado

@selecionar @erro
Cenário: Falha ao selecionar empresa registra erro
Dado que `selectCompany()` falha
Então `console.error("Erro ao selecionar empresa:", error)` é chamado
E o usuário permanece na tela de seleção
E nenhum redirecionamento ocorre

# ────────────────────────────────────────────────────────────────────────────
# SEPARADOR "OU"
# ────────────────────────────────────────────────────────────────────────────

@separador
Cenário: Separador "Ou" entre lista e botão de cadastrar
Dado que a lista de empresas existe
Então vejo uma linha horizontal (border-top `border-border`)
E vejo o texto "Ou" centralizado em `bg-muted`
E o texto é uppercase, bold, `tracking-wider`, text-[10px]

# ────────────────────────────────────────────────────────────────────────────
# BOTÃO "CADASTRAR NOVA EMPRESA"
# ────────────────────────────────────────────────────────────────────────────

@cadastrar
Cenário: Botão "Cadastrar Nova Empresa" navega para onboarding
Dado que clico no botão
Então `navigate("/onboarding")` é chamado

@cadastrar @estilo
Cenário: Botão tem visual destacado de "add"
Então vejo o botão com:
  | propriedade                                                |
  | border-2 border-dashed `border-border`                     |
  | rounded-2xl, py-4                                          |
  | text `text-muted-foreground`, font-bold                    |
  | hover: `bg-muted` + `border-primary-300` + `text-primary-600` |
  | ícone Plus + texto "Cadastrar Nova Empresa"                |

# ────────────────────────────────────────────────────────────────────────────
# REDIRECIONAMENTOS AUTOMÁTICOS
# ────────────────────────────────────────────────────────────────────────────

@redirect @unico-workspace
Cenário: Usuário com 1 empresa pula a seleção e vai direto para "/"
Dado que `companies.length === 1`
Quando faço login
Então sou redirecionado direto para "/" (sem passar por /company-selection)

@redirect @sem-empresa
Cenário: Usuário sem empresas é direcionado para onboarding
Dado que `companies` está vazio
Então sou direcionado para "/onboarding"

@redirect @cliente
Cenário: Cliente é redirecionado para o portal
Dado que sou cliente autenticado
Então NÃO vejo "/company-selection"
E sou redirecionado para "/portal/login"

@redirect @ultima-empresa
Cenário: Última empresa selecionada é restaurada no próximo login
Dado que tenho `last_company_id` salvo em localStorage
Quando faço login
Então a empresa anterior vira ativa automaticamente
E "/company-selection" é pulada

# ────────────────────────────────────────────────────────────────────────────
# MULTI-TENANT (TROCA DURANTE A SESSÃO)
# ────────────────────────────────────────────────────────────────────────────

@trocar-empresa
Cenário: Trocar empresa pelo menu retorna à seleção
Dado que estou em qualquer rota da empresa A
Quando troco de empresa pelo menu do perfil
Então sou levado para "/company-selection"
E ao clicar na empresa B, `selectCompany(B.id)` muda o contexto
E sou redirecionado para "/" da empresa B

@trocar-empresa @sincronizar
Cenário: Troca atualiza last_company_id no servidor
Dado que troquei para a empresa B
Então `last_company_id` é persistido no servidor
E em outro dispositivo a empresa B será a padrão

# ────────────────────────────────────────────────────────────────────────────
# AUDITORIA
# ────────────────────────────────────────────────────────────────────────────

@audit @troca
Cenário: Cada troca de empresa gera entry na audit trail
Dado que troquei de empresa
Quando admin abre `/audit-trail`
Então vejo entry com `entityType="company"` + `action="switch"` + `company_id`

# ────────────────────────────────────────────────────────────────────────────
# ESTADOS
# ────────────────────────────────────────────────────────────────────────────

@loading
Cenário: Carregar dados de empresas
Dado que `useAuth()` ainda está buscando `companies`
Então a tela mostra placeholder até o array chegar

@vazio
Cenário: Sem empresas (caso limite)
Dado que `companies = []`
Então vejo apenas o botão "Cadastrar Nova Empresa" (sem lista)
E o usuário é orientado a criar a primeira

# ────────────────────────────────────────────────────────────────────────────
# ACESSIBILIDADE
# ────────────────────────────────────────────────────────────────────────────

@a11y @teclado
Cenário: Cards são alcançáveis e ativáveis via Tab + Enter
Dado que navego com Tab
Então cada card de empresa recebe foco
E Enter ativa o `handleSelectCompany`

@a11y @leitor-tela
Cenário: Leitor de tela anuncia nome + papel
Dado que uso leitor de tela
Quando o foco entra em um card
Então o leitor anuncia o nome da empresa, o papel (badge profile) e o email
