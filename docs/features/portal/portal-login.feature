# lang: pt-BR

Funcionalidade: Login do Portal Cliente (OTP)
Como cliente final ou parceiro da imobiliária
Quero acessar a área restrita do Portal usando um código enviado por e-mail ou WhatsApp
Para acompanhar meus contratos, imóveis e chamados sem senha

Contexto: Acessar a tela de login do portal
Dado que acesso "https://app.suitee.com.br/portal/login"
Então vejo a identidade visual da Suitee
E vejo o seletor de método de entrega com as opções "E-mail" e "WhatsApp"
E "E-mail" está selecionado por padrão
E vejo o campo "Seu e-mail cadastrado" com placeholder "Ex: carlos@email.com"
E vejo o botão "Enviar Código"
E vejo o aviso "Apenas clientes convidados pela imobiliária recebem acesso..."

# ────────────────────────────────────────────────────────────────────────────
# ETAPA 1 — IDENTIFICAÇÃO (PEDIR CÓDIGO)
# ────────────────────────────────────────────────────────────────────────────

@identificacao @metodo
Esquema do Cenário: Alternar entre métodos de envio do código
Dado que estou na etapa de identificação
Quando seleciono o método "<metodo>"
Então o campo de entrada exibe label "<label>" e placeholder "<placeholder>"
Exemplos:
  | metodo   | label                       | placeholder              |
  | E-mail   | Seu e-mail cadastrado       | Ex: carlos@email.com     |
  | WhatsApp | Seu telefone cadastrado     | Ex: (11) 98765-4321      |

@identificacao @validacao
Cenário: Submeter campo vazio bloqueia envio e mostra erro
Dado que o campo de identificação está vazio
Quando clico em "Enviar Código"
Então vejo o erro "Informe seu e-mail ou telefone."
E nenhuma requisição é feita

@identificacao @enter
Cenário: Pressionar Enter dispara envio automaticamente
Dado que preenchi um identificador válido
Quando pressiono Enter no campo
Então o envio do código é disparado (mesmo comportamento do botão)

@identificacao @loading
Cenário: Botão exibe estado "Enviando..." durante a requisição
Dado que cliquei em "Enviar Código"
E a requisição POST /auth/otp/request ainda não retornou
Então o texto do botão muda para "Enviando..."
E o botão fica desabilitado

@identificacao @sucesso @cliente @parceiro
Esquema do Cenário: Envio bem-sucedido avança para etapa de verificação
Dado que preenchi "<contato>" com método "<metodo>"
Quando clico em "Enviar Código"
E a resposta da API confirma envio
Então vejo um toast de sucesso "Código enviado via <canal> para <contato>"
E avanço para a etapa de verificação OTP
Exemplos:
  | metodo   | contato            | canal     |
  | E-mail   | carlos@email.com   | e-mail    |
  | WhatsApp | (11) 98765-4321    | WhatsApp  |

@identificacao @erro @api
Cenário: API retorna erro específico durante solicitação do código
Dado que preenchi um identificador válido
Quando POST /auth/otp/request retorna mensagem de erro
Então vejo o erro retornado pela API (`error.response?.data?.message` ou `.error`)
E permaneço na etapa de identificação

@identificacao @erro @generico
Cenário: API falha sem mensagem específica
Dado que preenchi um identificador válido
Quando a requisição falha sem mensagem
Então vejo a mensagem genérica "Erro ao solicitar o código"

@identificacao @erro @nao-cadastrado
Cenário: Identificador não vinculado a nenhuma conta
Dado que digito um e-mail que não foi convidado pela imobiliária
Quando solicito o código
Então a API retorna mensagem específica de identidade não localizada
E o aviso "Apenas clientes convidados pela imobiliária..." permanece visível

# ────────────────────────────────────────────────────────────────────────────
# ETAPA 2 — VERIFICAÇÃO DO CÓDIGO (OTP)
# ────────────────────────────────────────────────────────────────────────────

@otp @layout
Cenário: Tela de verificação exibe campos para código de 8 dígitos
Dado que avancei para a etapa de verificação
Então vejo o título indicando que o código foi enviado para "<contato>"
E vejo 8 slots numéricos divididos em 2 grupos de 4
E o primeiro slot tem foco automático
E os campos têm `inputMode="numeric"` e `autoComplete="one-time-code"`

@otp @validacao @incompleto
Cenário: Submeter código incompleto bloqueia verificação
Dado que digitei menos de 6 dígitos
Quando clico em "Verificar"
Então o botão "Verificar" permanece desabilitado
E vejo a mensagem "Informe o código completo."

@otp @auto-submit
Cenário: Preencher 8 dígitos dispara verificação automaticamente
Dado que digitei 7 dígitos no código
Quando digito o 8º dígito
Então a verificação é disparada automaticamente sem clicar em "Verificar"
E o spinner aparece no botão

@otp @sucesso @cliente
Cenário: Código válido autentica e redireciona para o portal
Dado que preenchi um código OTP válido de 8 dígitos
Quando POST /auth/otp/verify retorna sucesso
Então o token de acesso do portal é salvo (PortalAuthContext + cookies HTTP-only)
E vejo o toast "Identidade verificada com sucesso!"
E sou redirecionado para "/portal" (ou para `location.state?.from?.pathname` se existir)

@otp @erro @invalido
Cenário: Código inválido ou expirado mostra mensagem
Dado que preenchi um código incorreto ou expirado
Quando o backend rejeita o código
Então vejo a mensagem inline "Código inválido ou expirado."
E um toast de erro com o mesmo texto

@otp @reenviar @cooldown
Cenário: Reenviar código fica em cooldown de 30 segundos
Dado que estou na etapa de verificação
Então o botão "Reenviar código" começa desabilitado
E mostra contador "Reenviar código em 30s"
Quando o cooldown termina
Então "Reenviar código" fica habilitado novamente

@otp @reenviar @sucesso
Cenário: Reenviar código dispara nova solicitação
Dado que o cooldown terminou
Quando clico em "Reenviar código"
Então uma nova requisição POST /auth/otp/request é feita
E o cooldown de 30s reinicia

@otp @voltar
Cenário: Botão "Voltar" retorna à etapa de identificação
Dado que estou na etapa de verificação
Quando clico em "Voltar"
Então volto para a tela de identificação com o método anteriormente selecionado

# ────────────────────────────────────────────────────────────────────────────
# REDIRECIONAMENTOS E ISOLAMENTO DE CONTEXTO
# ────────────────────────────────────────────────────────────────────────────

@auth-isolada @admin
Cenário: Sessão admin existente não autentica automaticamente no portal
Dado que estou autenticado na área admin
Quando acesso "/portal/login"
Então a tela de login do portal é exibida normalmente
E nenhum redirecionamento automático ocorre

@auth-isolada @logado
Cenário: Usuário já autenticado no portal é redirecionado para "/portal"
Dado que tenho sessão ativa em PortalAuthContext
Quando acesso "/portal/login"
Então sou redirecionado para "/portal" via useEffect que observa `isAuthenticated`

@redirect @from
Cenário: Tentativa anterior de rota protegida é restaurada após login
Dado que tentei acessar "/portal/locacao/123" sem sessão
E fui redirecionado para "/portal/login" com `state.from.pathname = "/portal/locacao/123"`
Quando completo o login com sucesso
Então sou redirecionado para "/portal/locacao/123"

# ────────────────────────────────────────────────────────────────────────────
# UX E IDENTIDADE VISUAL
# ────────────────────────────────────────────────────────────────────────────

@ui @mobile-first
Cenário: Layout é mobile-first com card centralizado
Dado que acesso "/portal/login"
Então o background usa gradient `from-slate-100 via-white to-primary-50`
E o card tem largura máxima `max-w-md` e padding adequado para mobile
E o cabeçalho do card usa cor `primary-600`

@ui @branding
Cenário: Logo da imobiliária aparece no topo do card (white-label quando configurado)
Dado que a empresa possui logo personalizado
Quando carrego a tela de login
Então o logo da empresa é exibido em vez do logo Suitee genérico

# ────────────────────────────────────────────────────────────────────────────
# ACESSIBILIDADE
# ────────────────────────────────────────────────────────────────────────────

@a11y @teclado
Cenário: Todos os controles são alcançáveis via teclado
Dado que navego usando Tab
Então o foco passa por: seletor de método → campo de identificação → "Enviar Código"
E na etapa OTP: campos 1 ao 8 → "Verificar" → "Reenviar código" → "Voltar"

@a11y @leitor-tela
Cenário: Mensagens de erro são anunciadas ao leitor de tela
Dado que uso leitor de tela
Quando uma mensagem de erro aparece
Então ela é anunciada via `aria-live`
