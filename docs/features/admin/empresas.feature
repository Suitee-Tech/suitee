# lang: pt-BR

Funcionalidade: Empresas (Workspaces)
Como usuário vinculado a uma ou mais imobiliárias
Quero gerenciar minhas empresas e alternar entre workspaces
Para operar com o contexto correto (membros, dados, permissões)

Contexto: Acessar a página de empresas
Dado que estou autenticado
E acesso "https://app.suitee.com.br/empresas"
Então vejo o título "Empresas"
E vejo o subtítulo "Gerencie suas imobiliárias e alterne entre workspaces."
E vejo o botão "+ Nova Empresa" no header

# ────────────────────────────────────────────────────────────────────────────
# WORKSPACE ATIVO (BANNER DESTACADO)
# ────────────────────────────────────────────────────────────────────────────

@workspace @ativo
Cenário: Banner destacado mostra empresa atualmente selecionada
Dado que estou logado em uma empresa
Então vejo um banner com ícone Shield no topo
E o banner exibe nome, CNPJ e localização da empresa ativa

@workspace @atual
Cenário: Card da empresa ativa tem indicador específico
Dado que existe a empresa ativa
Então o card mostra checkmark verde "Workspace Atual"
E NÃO mostra o botão "Acessar"

# ────────────────────────────────────────────────────────────────────────────
# LISTAGEM EM CARDS (NÃO É TABELA)
# ────────────────────────────────────────────────────────────────────────────

@listagem @cards
Cenário: Empresas aparecem em grid de cards com animação
Dado que estou vinculado a 3 empresas
Então vejo um grid de cards
E cada card aparece com animação Framer Motion

@listagem @card @conteudo
Cenário: Card mostra dados consolidados da empresa
Dado que vejo um card
Então observo:
  | bloco        | conteudo                                                 |
  | Logo         | `/icon.png` (grayscale se inativa)                       |
  | Nome         | Nome Fantasia, bold                                      |
  | Razão Social | subtítulo cinza (se disponível)                          |
  | CNPJ         | "CNPJ: {formatted}"                                      |
  | Email        | ícone Mail + email                                       |
  | Localização  | ícone Globe + Cidade/Estado                              |
  | Status       | badge "Dono" ou "Membro"                                 |

@listagem @badge-papel
Esquema do Cenário: Badge indica papel do usuário na empresa
Dado que sou "<papel>" na empresa
Então o badge mostra "<label>"
Exemplos:
  | papel       | label     |
  | owner       | Dono      |
  | member      | Membro    |

@listagem @vazio
Cenário: Empty state quando não há empresas
Dado que `companies` está vazio
Então vejo o ícone Building2
E vejo o título "Nenhuma empresa cadastrada"
E vejo a mensagem "Crie sua primeira imobiliária para começar a usar o sistema."
E vejo o botão "+ Cadastrar Empresa"

@listagem @add-card
Cenário: Card "Cadastrar Nova Empresa" sempre aparece
Dado que existem empresas listadas
Então vejo um card adicional com:
  | elemento                              |
  | border dashed                         |
  | ícone Plus                            |
  | label "Cadastrar Nova Empresa"        |
E hover aplica `border-primary/40`, `text-primary`, `bg-primary/5`

# ────────────────────────────────────────────────────────────────────────────
# TROCAR DE EMPRESA
# ────────────────────────────────────────────────────────────────────────────

@trocar @sucesso
Cenário: Trocar para outra empresa
Dado que estou em uma empresa A e clico em "Acessar" da empresa B
Quando `selectCompany(B.id)` é chamado
Então o estado `current_company_id` muda para B
E `refreshUserData()` é chamado
E vejo o toast "Empresa alterada com sucesso!"

@trocar @loading
Cenário: Botão exibe spinner durante a troca
Dado que cliquei em "Acessar"
E `isSwitching = true`
Então o botão mostra spinner em vez de "Acessar"

@trocar @erro
Cenário: Falha ao trocar de empresa
Dado que `selectCompany()` falha
Então vejo o toast "Erro ao trocar de empresa."

# ────────────────────────────────────────────────────────────────────────────
# MODAL "NOVA EMPRESA" — 3 PASSOS
# ────────────────────────────────────────────────────────────────────────────

@modal @abrir
Cenário: Abrir modal de cadastro
Quando clico em "+ Nova Empresa"
Então o modal abre no passo 1
E vejo a progress bar dos 3 passos

@modal @passo1 @dados
Cenário: Passo 1 — Dados da empresa
Então vejo os campos:
  | campo           | mascara          | obrigatorio |
  | Nome Fantasia   | nenhuma          | sim         |
  | Razão Social    | nenhuma          | sim         |
  | CNPJ            | formatCnpj       | sim         |
  | Telefone        | formatPhoneBR    | sim         |
  | Email           | nenhuma          | sim         |

@modal @passo2 @endereco
Cenário: Passo 2 — Endereço
Então vejo os campos:
  | campo        | mascara    | obrigatorio |
  | CEP          | formatCep  | sim         |
  | Rua          | nenhuma    | sim         |
  | Número       | nenhuma    | sim         |
  | Complemento  | nenhuma    | não         |
  | Bairro       | nenhuma    | sim         |
  | Cidade       | nenhuma    | sim         |
  | Estado       | dropdown (27 UFs) | sim  |

@modal @passo3 @tamanho
Cenário: Passo 3 — Tamanho da equipe
Então vejo radio buttons com 4 opções:
  | opcao    |
  | 1-10     |
  | 11-50    |
  | 51-200   |
  | 200+     |

# ────────────────────────────────────────────────────────────────────────────
# VALIDAÇÕES ZOD
# ────────────────────────────────────────────────────────────────────────────

@validacao
Esquema do Cenário: Validações Zod por campo
Dado que deixo o campo "<campo>" inválido
Quando tento avançar/submeter
Então vejo a mensagem "<mensagem>"
Exemplos:
  | campo           | mensagem                                      |
  | Nome Fantasia   | Nome da empresa é obrigatório                  |
  | Razão Social    | Razão social é obrigatória                     |
  | CNPJ incompleto | CNPJ deve estar completo                       |
  | Email inválido  | E-mail inválido                                |
  | Telefone curto  | Telefone deve estar completo                   |
  | CEP curto       | CEP deve estar completo                        |

# ────────────────────────────────────────────────────────────────────────────
# SUBMISSÃO
# ────────────────────────────────────────────────────────────────────────────

@submit @sucesso
Cenário: Criar empresa válida
Dado que preenchi todos os passos sem erros
Quando clico em "Criar Empresa"
Então `createCompany()` é chamado
E vejo o toast "Empresa criada com sucesso!"
E o modal fecha
E a empresa aparece na listagem

@submit @duplicado
Cenário: CNPJ ou email já cadastrado
Dado que o backend retorna erro de duplicidade
Então vejo o toast "Já existe uma empresa cadastrada com esse CNPJ ou e-mail."
E o modal permanece aberto

@submit @erro-generico
Cenário: Falha genérica do servidor
Dado que `createCompany()` falha por outro motivo
Então vejo o toast "Falha ao criar empresa."

# ────────────────────────────────────────────────────────────────────────────
# CONVITES (DELEGADOS PARA /CONFIGURACOES)
# ────────────────────────────────────────────────────────────────────────────

@convite @info
Cenário: Convites de membros ficam em /configuracoes
Dado que quero convidar um membro
Então sou orientado a usar a aba "Empresa & Equipe" em "/configuracoes"
E não há fluxo de convite direto em "/empresas"

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @geral
Cenário: Qualquer usuário autenticado vê apenas suas empresas
Dado que estou autenticado
Então vejo somente empresas onde sou owner ou member
E NÃO vejo empresas de outros usuários

@permissoes @cliente
Cenário: Cliente é redirecionado para o portal
Dado que sou cliente autenticado
Quando acesso "/empresas"
Então sou redirecionado para "/portal"

@permissoes @parceiro
Cenário: Parceiro vê suas empresas vinculadas
Dado que sou parceiro com vínculo em mais de uma empresa
Então vejo as empresas onde sou parceiro

# ────────────────────────────────────────────────────────────────────────────
# MULTI-TENANT (TROCA POR MENU)
# ────────────────────────────────────────────────────────────────────────────

@multi-tenant @menu
Cenário: Trocar empresa pelo menu do perfil
Dado que estou em uma rota qualquer (ex.: "/leads")
Quando troco de empresa pelo menu de perfil
Então sou redirecionado para esta página ou "/" da nova empresa
E o contexto local é limpo/recarregado

@multi-tenant @last
Cenário: Última empresa selecionada é restaurada
Dado que tenho `last_company_id` salvo
Quando faço login novamente
Então a empresa restaurada vira a ativa automaticamente

# ────────────────────────────────────────────────────────────────────────────
# ESTADOS
# ────────────────────────────────────────────────────────────────────────────

@loading
Cenário: Loading do modal
Dado que cliquei em "Criar Empresa"
E `isLoading = true`
Então o botão mostra spinner e os campos ficam desabilitados

@erro @rede
Cenário: Falha de rede preserva os dados do modal
Dado que estou no passo 3 e a rede caiu
Quando a requisição falha
Então os dados preenchidos continuam
E posso tentar novamente
