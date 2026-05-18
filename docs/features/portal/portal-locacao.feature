# lang: pt-BR

Funcionalidade: Locação no Portal Cliente
Como locatário ou proprietário cliente
Quero consultar minhas locações ativas e suas informações
Para acompanhar valores, datas, cobranças e abrir chamados

Contexto: Acessar locações no portal
Dado que estou autenticado no Portal Cliente
E acesso "/portal/locacao" (lista) ou "/portal/locacao/{id}" (detalhe)
E meus dados são filtrados via JWT (`account_id` do cliente)

# ════════════════════════════════════════════════════════════════════════════
# PARTE 1 — LISTA (/portal/locacao via PortalRentals.tsx)
# ════════════════════════════════════════════════════════════════════════════

@lista @header
Cenário: Header da listagem mostra navegação e título
Dado que acesso "/portal/locacao"
Então vejo o header sticky com botão "Voltar" (ArrowLeft)
E vejo o título "Minhas Locações"

@lista @loading
Cenário: Spinner aparece durante o carregamento
Dado que acabei de acessar "/portal/locacao"
E `portalService.getMyRentals()` ainda não retornou
Então vejo o spinner com texto "Carregando…"

@lista @erro
Cenário: Falha ao carregar exibe componente `PortalError`
Dado que `getMyRentals()` falha
Então vejo o componente `PortalError` com mensagem clara

@lista @separacao @cliente
Cenário: Locações são separadas por papel do usuário
Dado que tenho locações com `my_role` variado
Então vejo seções distintas:
  | secao              | criterio_my_role           |
  | Como inquilino     | `my_role` em ("tenant", "both") |
  | Como proprietário  | `my_role` em ("owner", "both")  |

@lista @vazio
Cenário: Cliente sem locações exibe empty state
Dado que `getMyRentals()` retorna array vazio
Então vejo card com ícone Home
E vejo o título "Sem locações"
E vejo o texto "Você ainda não tem locações vinculadas"

@lista @card
Cenário: Cada locação aparece como card clicável
Dado que tenho uma locação na seção "Como inquilino"
Então vejo um card com:
  | elemento                     |
  | título "Locação #<id_curto>" |
  | badge de status              |
  | aluguel mensal em BRL        |
  | data de início (pt-BR)       |
E o card é um `Link` para "/portal/locacao/{id}"
E ao hover vejo `border-primary-300` e `shadow-md`

@lista @status
Esquema do Cenário: Badge de status reflete estado da locação
Dado que minha locação está em status "<status>"
Então o badge mostra "<label>" com cor "<cor>"
Exemplos:
  | status     | label       | cor                       |
  | ACTIVE     | Ativa       | bg-status-ok-soft         |
  | ENDED      | Encerrada   | bg-muted                  |
  | RESCINDED  | Rescindida  | bg-status-critical-soft   |

# ════════════════════════════════════════════════════════════════════════════
# PARTE 2 — DETALHE (/portal/locacao/:id via PortalRentalDetails.tsx)
# ════════════════════════════════════════════════════════════════════════════

@detalhe @carregar
Cenário: Detalhe é carregado buscando a locação na lista do cliente
Dado que acesso "/portal/locacao/{id}"
Quando a página chama `getMyRentals()` e filtra pelo `id`
Então vejo os dados da locação correspondente

@detalhe @loading
Cenário: Spinner aparece durante o carregamento
Dado que `getMyRentals()` ainda não retornou
Então vejo o spinner com texto "Carregando…"

@detalhe @404
Cenário: Locação não vinculada exibe mensagem específica
Dado que acesso "/portal/locacao/inexistente"
Quando o filtro local não encontra a locação
Então vejo "Esta locação não está vinculada à sua conta."

@detalhe @erro-rede
Cenário: Falha de rede exibe `PortalError`
Dado que `getMyRentals()` falha por erro de rede
Então vejo o componente `PortalError`

@detalhe @header
Esquema do Cenário: Header mostra título e subtitulo conforme papel
Dado que minha locação tem `my_role = "<papel>"`
Então vejo o título "Locação #<id_curto>"
E o subtítulo é "<subtitulo>"
Exemplos:
  | papel   | subtitulo                          |
  | tenant  | Você é o inquilino                 |
  | owner   | Você é o proprietário              |
  | both    | Inquilino e proprietário           |

# ────────────────────────────────────────────────────────────────────────────
# RENTAL SUMMARY CARD (4 campos)
# ────────────────────────────────────────────────────────────────────────────

@detalhe @summary
Cenário: RentalSummaryCard exibe 4 campos principais
Dado que estou no detalhe
Então vejo um card com badge de status + grid 2x2:
  | campo         | conteudo                                              |
  | Aluguel       | `monthly_value_cents / 100` em BRL                     |
  | Início        | `start_date.toLocaleDateString("pt-BR")`               |
  | Fim previsto  | `end_date.toLocaleDateString("pt-BR")`                 |
  | Imóvel        | `#<property_id.substring(0,8)>`                        |

# ────────────────────────────────────────────────────────────────────────────
# CARTÕES DE NAVEGAÇÃO (LINKS PARA OUTRAS ÁREAS DO PORTAL)
# ────────────────────────────────────────────────────────────────────────────

@detalhe @navegacao @cobrancas
Cenário: Cartão "Cobranças" leva ao financeiro do portal
Dado que estou no detalhe da locação
Então vejo um cartão com ícone Wallet
E o texto "Ver boletos, vencimentos e pagamentos"
Quando clico no cartão
Então sou levado a "/portal/finance?rental_id={id}"

@detalhe @navegacao @manutencao
Cenário: Cartão "Manutenção" leva à abertura de chamados
Dado que estou no detalhe da locação
Então vejo um cartão com ícone Wrench
E o texto "Solicitações e tickets do imóvel"
Quando clico no cartão
Então sou levado a "/portal/chamados?rental_id={id}"

@detalhe @navegacao @negocio
Cenário: Cartão "Negócio" aparece apenas se houver deal_id
Dado que `rental.deal_id` é "DEAL-XYZ"
Então vejo um cartão com ícone Building2
E o texto "Detalhes da negociação que originou esta locação"
Quando clico no cartão
Então sou levado a "/portal/deals/DEAL-XYZ"

@detalhe @navegacao @sem-deal
Cenário: Sem deal vinculado, cartão "Negócio" é omitido
Dado que `rental.deal_id` é null
Então o cartão "Negócio" não é renderizado

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES E ISOLAMENTO
# ────────────────────────────────────────────────────────────────────────────

@permissoes @escopo
Cenário: Cliente vê apenas suas próprias locações
Dado que estou autenticado como cliente com `account_id = "abc"`
E existe rental "xyz" vinculada a outro `account_id`
Quando acesso "/portal/locacao/xyz"
Então o backend não retorna a locação no payload
E vejo "Esta locação não está vinculada à sua conta."

@permissoes @parceiro
Cenário: Parceiro vê locações onde está vinculado como stakeholder
Dado que sou parceiro
Quando acesso "/portal/locacao"
Então vejo apenas locações onde meu `account_id` está presente

@permissoes @admin
Cenário: Admin autenticado no Portal não tem acesso
Dado que sou admin tentando acessar via Portal (sem ser cliente/parceiro)
Quando o JWT não corresponde a um cliente
Então sou redirecionado para "/portal/login"

# ────────────────────────────────────────────────────────────────────────────
# NAVEGAÇÃO INTERNA
# ────────────────────────────────────────────────────────────────────────────

@navegacao @voltar
Cenário: Botão "Voltar" do header retorna à página anterior
Dado que estou em "/portal/locacao/{id}"
Quando clico em "Voltar"
Então sou levado para "/portal/locacao" (lista)

@navegacao @deep-link
Cenário: Acesso direto via link funciona após login
Dado que recebi o link "/portal/locacao/123" por email
E não estou autenticado
Quando clico no link
Então sou redirecionado para "/portal/login" com `state.from = "/portal/locacao/123"`
E ao logar com sucesso, retorno para o detalhe

# ────────────────────────────────────────────────────────────────────────────
# REAL-TIME E FUTURO
# ────────────────────────────────────────────────────────────────────────────

@futuro @websocket
Cenário: Portal de locação não usa WebSocket atualmente
Dado que estou no detalhe
Então a página NÃO subscreve eventos WebSocket
E atualizações dependem de refresh manual ou re-navegação

# ────────────────────────────────────────────────────────────────────────────
# ACESSIBILIDADE E RESPONSIVO
# ────────────────────────────────────────────────────────────────────────────

@responsivo @mobile
Cenário: Layout é mobile-first
Dado que acesso "/portal/locacao" em viewport pequeno
Então a lista é renderizada em coluna única
E os cards têm padding adequado para toque

@a11y @teclado
Cenário: Cards são alcançáveis e ativáveis via teclado
Dado que navego com Tab
Então cada card de locação recebe foco
E Enter ativa o Link
