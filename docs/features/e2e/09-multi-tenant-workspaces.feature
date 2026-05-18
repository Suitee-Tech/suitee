# lang: pt-BR

Funcionalidade: Jornada E2E — Multi-tenant (Workspaces)
Como usuário vinculado a múltiplas imobiliárias
Quero operar em uma empresa por vez com isolamento total entre tenants
Para validar o comportamento multi-tenant da plataforma

Contexto: Personagens e empresas
Dado que "Marina" é admin em duas imobiliárias:
  | empresa             | papel        |
  | Imobiliária Lar Bom | Administrador|
  | Imóveis Premium     | Gestor       |
E cada empresa tem `tenant_id` distinto no banco
E os dados (leads, imóveis, contratos, finanças) são isolados por `tenant_id`

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO PRINCIPAL — LOGIN, SELEÇÃO E TROCA DE EMPRESA
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-multi-tenant @auth @empresas @settings
@admin @gestor
Cenário: Login multi-tenant + operação isolada + troca de workspace

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 1: Login inicial
  # ──────────────────────────────────────────────────────────────────────
  Dado que Marina acessa "/login"
  Quando preenche email + senha
  E clica em "Entrar"
  Então o backend retorna sucesso
  E o `AuthContext` carrega `companies` com 2 entradas

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 2: Detecção multi-tenant → redirect para /company-selection
  # ──────────────────────────────────────────────────────────────────────
  Dado que Marina tem `companies.length > 1`
  E não há `last_company_id` salvo
  Então sou redirecionada para "/company-selection"
  E vejo a top bar com logo Suitee + botão "Sair da conta"
  E vejo o título "Selecione seu Workspace"
  E vejo o subtítulo "Sua conta está vinculada a múltiplos ambientes. Escolha qual imobiliária deseja acessar agora."

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 3: Selecionar empresa A
  # ──────────────────────────────────────────────────────────────────────
  Quando Marina vê 2 cards de empresa com animação staggered
  E cada card mostra:
    | bloco          | conteudo                              |
    | Avatar         | "L" (primeira letra de "Lar Bom")     |
    | Nome           | "Imobiliária Lar Bom"                  |
    | Badge profile  | "ADMINISTRADOR" (uppercase)            |
    | Email          | (email do usuário)                    |
    | ArrowRight     | em círculo                            |
  Quando clica no card "Imobiliária Lar Bom"
  Então `handleSelectCompany(company.id)` é chamado
  E `selectCompany(id)` muda o contexto
  E `last_company_id` é salvo no localStorage + sincronizado no servidor
  E sou redirecionada para "/" (dashboard) da empresa A

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 4: Operação isolada na empresa A
  # ──────────────────────────────────────────────────────────────────────
  Dado que estou em "Imobiliária Lar Bom"
  Quando Marina acessa "/leads"
  Então vejo apenas leads de "Lar Bom" (tenant_id = A)
  E criar um lead → `tenant_id = A`
  E `headers` enviam `current_company_id = A` em todas as requests

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 5: Permissões da empresa A (admin)
  # ──────────────────────────────────────────────────────────────────────
  Dado que Marina é "Administrador" em Lar Bom
  Então vejo todas as abas em "/configuracoes" (settings:manage_*)
  E posso acessar "/empresas", "/audit-trail", "/assinatura"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 6: Trocar para empresa B via menu de perfil
  # ──────────────────────────────────────────────────────────────────────
  Quando Marina clica no avatar e seleciona "Trocar empresa"
  Então sou levada para "/company-selection"
  Quando clica no card "Imóveis Premium"
  Então `selectCompany(B.id)` muda o contexto
  E o cache local é limpo (`queryClient.clear()`)
  E sou redirecionada para "/" da empresa B
  E `last_company_id = B` é persistido

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 7: Permissões da empresa B (gestor)
  # ──────────────────────────────────────────────────────────────────────
  Dado que Marina é "Gestor" em Imóveis Premium
  Então NÃO vejo abas exclusivas de admin:
    | aba                       | razao                              |
    | Permissões                | settings:manage_permissions admin   |
    | Notificações              | settings:manage_notifications admin |
  E vejo abas permitidas (Perfil, Empresa & Equipe, Aparência, Integrações, Geral)
  E em "/assinatura" só vejo resumo (sem CTAs admin)

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 8: Isolamento de dados confirmado
  # ──────────────────────────────────────────────────────────────────────
  Quando Marina acessa "/leads" em Imóveis Premium
  Então vejo apenas leads da empresa B
  E não vejo nenhum lead de Lar Bom
  E o backend valida `tenant_id` em cada query

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 9: Persistência de "última empresa" entre sessões
  # ──────────────────────────────────────────────────────────────────────
  Quando Marina faz logout em B
  E faz login novamente
  Então o backend retorna `last_company_id = B`
  E o app pula "/company-selection" e vai direto para "/" de B

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — CADASTRAR NOVA EMPRESA DURANTE SELEÇÃO
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-multi-tenant @variacao @nova-empresa
Cenário: Variante — cadastrar nova empresa direto da tela de seleção

  Dado que Marina está em "/company-selection"
  Quando clica em "+ Cadastrar Nova Empresa"
  Então `navigate("/onboarding")` é chamado
  E o fluxo de onboarding inicia

  # No fluxo de onboarding (Empresas.tsx modal)
  Quando Marina preenche o modal "Nova Empresa" com 3 passos:
    | passo | campos                                                  |
    | 1     | Nome Fantasia, Razão Social, CNPJ, Telefone, Email      |
    | 2     | CEP, Rua, Número, Bairro, Cidade, Estado, UF             |
    | 3     | Tamanho equipe (1-10/11-50/51-200/200+)                  |
  E submete
  Então `createCompany()` é chamado
  E vejo o toast "Empresa criada com sucesso!"
  E a nova empresa entra em `companies`

  # Marina vira admin/owner da nova empresa
  Então `companies.length` é 3
  E ao acessar "/empresas" vejo a nova empresa com badge "DONO"
  E posso convidar membros a partir de "/configuracoes" > "Empresa & Equipe"

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — TENTAR ACESSAR ENTIDADE DE OUTRO TENANT
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-multi-tenant @variacao @isolamento @seguranca
Cenário: Variante — Marina tenta acessar deal de outra empresa via URL direta
  Dado que Marina está em "Imóveis Premium" (empresa B)
  E sabe a URL "/esteira/deals/{deal_id_de_lar_bom}"
  Quando tenta acessar diretamente
  Então o backend valida `tenant_id` da request vs o do deal
  E retorna 404 (ou 403)
  E sou redirecionada para tela "Deal não encontrado"
  E nenhum dado de Lar Bom vaza para a sessão atual

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — USUÁRIO COM APENAS 1 EMPRESA
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-multi-tenant @variacao @unica-empresa
Cenário: Variante — usuário com 1 só empresa pula a seleção
  Dado que "Bruno" tem apenas 1 empresa vinculada
  Quando faz login
  Então `companies.length === 1`
  E o app não passa por "/company-selection"
  E vai direto para "/" da única empresa

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — USUÁRIO SEM EMPRESA
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-multi-tenant @variacao @sem-empresa
Cenário: Variante — usuário sem empresa é levado ao onboarding
  Dado que um novo usuário foi cadastrado sem empresa
  Quando faz login
  Então `companies` está vazio
  E sou redirecionado para "/onboarding"
  E posso criar a primeira empresa do zero

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — SAIR DE UMA EMPRESA (PERDER VÍNCULO)
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-multi-tenant @variacao @perder-vinculo @admin
Cenário: Variante — admin remove Marina da empresa A
  Dado que Ana (admin de Lar Bom) remove Marina via "/configuracoes" > "Empresa & Equipe"
  Quando Marina está logada em Lar Bom no momento da remoção
  Então a próxima request retorna 401
  E Marina é desconectada com mensagem clara
  Quando Marina faz login novamente
  Então `companies` agora contém só "Imóveis Premium"
  E ela é direcionada diretamente para B (sem company-selection)
