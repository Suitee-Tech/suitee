# lang: pt-BR

Funcionalidade: Perfil, Menu e Financeiro Pessoal no Portal
Como cliente ou parceiro do Portal
Quero gerenciar dados pessoais, navegar pelo menu e consultar minhas finanças
Para manter cadastro atualizado e acessar boletos, recibos e atalhos

Contexto: Acessar áreas pessoais do portal
Dado que estou autenticado no Portal
E acesso "/portal/perfil", "/portal/menu" ou "/portal/finance"

# ════════════════════════════════════════════════════════════════════════════
# PARTE 1 — /portal/perfil (PortalProfile.tsx)
# ════════════════════════════════════════════════════════════════════════════

@perfil @header
Cenário: Header com título "Dados pessoais"
Dado que acesso "/portal/perfil"
Então vejo o título "Dados pessoais"
E vejo o botão "Editar dados"

# ────────────────────────────────────────────────────────────────────────────
# MODO VIEW
# ────────────────────────────────────────────────────────────────────────────

@perfil @view @cards
Cenário: Modo view exibe cards com dados consolidados
Dado que NÃO estou em modo edição
Então vejo cards com ícones e labels:
  | card                 | dado                          | icone   |
  | Nome completo        | firstname + lastname          | User    |
  | E-mail               | email                         | Mail    |
  | Telefone             | phone (formatPhoneBR)         | Phone   |
  | Perfil               | role (capitalized)            | Shield  |
  | Endereço             | street + número + bairro + cidade + estado + zip_code | MapPin |
  | Notificações ativas  | pills (Email/SMS/Push)        | Bell    |

@perfil @view @notificacoes
Esquema do Cenário: Pills de notificação aparecem conforme preferências
Dado que tenho a preferência "<canal>" ativada
Então vejo a pill "<label>" no card "Notificações ativas"
Exemplos:
  | canal  | label  |
  | email  | E-mail |
  | sms    | SMS    |
  | push   | Push   |

# ────────────────────────────────────────────────────────────────────────────
# MODO EDIT
# ────────────────────────────────────────────────────────────────────────────

@perfil @edit @abrir
Cenário: Clicar em "Editar dados" alterna para modo edição
Quando clico em "Editar dados"
Então `setIsEditing(true)` é chamado
E vejo o formulário com 2 colunas

@perfil @edit @campos
Cenário: Campos editáveis no formulário
Então vejo:
  | campo         | tipo         | validacao                                    |
  | firstname     | text         | min 2 chars + sem dígitos                    |
  | lastname      | text         | min 2 chars + sem dígitos                    |
  | phone         | text         | telefone BR formatting                       |
  | address.street| text         | opcional                                     |
  | address.number| text         | opcional                                     |
  | complement    | text         | opcional                                     |
  | district      | text         | opcional                                     |
  | city          | text         | opcional                                     |
  | state         | text (UF)    | opcional                                     |
  | zip_code      | text         | opcional                                     |
  | notifications | checkboxes   | email/sms/push                               |

@perfil @edit @labels
Cenário: Labels exatas dos campos
Então vejo os labels:
  | label                          |
  | Nome                           |
  | Sobrenome                      |
  | Telefone                       |
  | Endereço                       |
  | Rua / Número / Complemento     |
  | Bairro / Cidade / UF / CEP     |
  | Notificações                   |
  | Receber por E-mail             |
  | Receber por SMS                |
  | Receber Notificações Push      |

@perfil @validacao @nome-curto
Cenário: Nome com menos de 2 caracteres é rejeitado
Dado que digito "A" em "Nome"
Quando saio do campo
Então vejo o erro "Mínimo 2 caracteres"

@perfil @validacao @nome-numeros
Cenário: Nome com dígitos é rejeitado (personNameRule)
Dado que digito "Maria123"
Então vejo o erro "Não pode conter números"

@perfil @salvar @sucesso
Cenário: Salvar com dados válidos
Dado que preenchi os campos sem erros
Quando clico em "Salvar"
Então `PATCH /auth/me` é chamado
E `refreshUserData()` é chamado
E vejo o toast "Perfil atualizado!"
E volto ao modo view

@perfil @salvar @erro
Cenário: Falha ao salvar mostra toast
Dado que a requisição falha
Então vejo o toast "Não foi possível atualizar o perfil."
E permaneço em modo edição com os dados preservados

@perfil @cancelar
Cenário: Cancelar reverte ao modo view
Quando clico em "Cancelar"
Então o formulário fecha e os dados originais são restaurados

# ════════════════════════════════════════════════════════════════════════════
# PARTE 2 — /portal/menu (PortalMenu.tsx)
# ════════════════════════════════════════════════════════════════════════════

@menu @header
Cenário: Header de perfil com avatar e role
Dado que acesso "/portal/menu"
Então vejo o avatar com `initials` (primeiras 2 letras maiúsculas)
E vejo o nome + role do usuário

@menu @secoes
Cenário: 4 seções de menu
Então vejo os títulos uppercase:
  | secao        |
  | MINHA CONTA  |
  | MEU IMÓVEL   |
  | FINANCEIRO   |
  | SUPORTE      |

@menu @itens @minha-conta
Cenário: Itens da seção "MINHA CONTA"
Então vejo:
  | item                     | habilitado | navega_para           |
  | Dados pessoais           | sim        | /portal/perfil        |
  | Preferências de busca    | sim        | (rota dedicada)       |
  | Notificações             | sim        | /portal/notificacoes  |
  | Segurança e senha        | NÃO (badge "Em breve") |          |

@menu @itens @meu-imovel
Cenário: Itens da seção "MEU IMÓVEL"
Então vejo:
  | item                       | habilitado | navega_para            |
  | Dados do contrato          | sim        | (deal vinculado)        |
  | Histórico de pagamentos    | sim        | /portal/finance         |
  | Manutenção (com badge X)   | sim        | /portal/chamados        |
  | Reajuste e renovação       | NÃO (Em breve) |                     |

@menu @badge @count
Cenário: Badge de manutenção mostra contagem de tickets abertos
Dado que existem 3 tickets de manutenção abertos
Então o item "Manutenção" mostra o badge "3"
E o valor combina `openTicketsCount + openMaintenanceCount`

@menu @itens @financeiro
Cenário: Itens da seção "FINANCEIRO"
Então vejo:
  | item                     | habilitado | navega_para        |
  | Boletos e 2ª via         | sim        | /portal/finance    |
  | Extrato de pagamentos    | NÃO        |                    |
  | Declaração para IR       | NÃO        |                    |

@menu @itens @suporte
Cenário: Itens da seção "SUPORTE"
Então vejo:
  | item                       | habilitado | navega_para        |
  | Chat com a IA Suitee       | sim        | /portal/mensagens  |
  | Falar com o corretor       | sim        | /portal/suporte    |
  | Central de ajuda           | sim        | (rota dedicada)    |
  | Avaliar o app              | NÃO        |                    |

@menu @desabilitado
Cenário: Itens "Em breve" são exibidos cinza
Dado que um item está marcado como disabled
Então ele aparece com badge "Em breve"
E o clique não navega

@menu @footer
Cenário: Footer com versão e logout
Dado que rolo até o fim do menu
Então vejo o texto "Suitee v1.0.0"
E vejo o botão "Sair da conta" (texto vermelho)
Quando clico em "Sair da conta"
Então `logout()` é chamado e sou levado para "/portal/login"

# ════════════════════════════════════════════════════════════════════════════
# PARTE 3 — /portal/finance (PortalFinance.tsx)
# ════════════════════════════════════════════════════════════════════════════

@finance @header
Cenário: Header sticky com botão de voltar
Dado que acesso "/portal/finance"
Então vejo o botão back (navigate -1)
E vejo o `DealSwitcher` se aplicável

@finance @proximo-vencimento @card
Cenário: Card destacado de próximo vencimento
Dado que existem cobranças pendentes
Então vejo o card escuro (`bg-[#1f232b]`) com:
  | elemento         | conteudo                                  |
  | título           | Próximo vencimento                         |
  | amount           | valor 36px bold em BRL                     |
  | due_date         | "Vence em {daysLeft} dias — {date}"       |
  | botão Pagar via PIX |                                          |
  | botão Ver boleto |                                          |

@finance @vazio
Cenário: Sem cobranças exibe mensagem amigável
Dado que não há cobranças pendentes
Então vejo "Você não tem cobranças pendentes."

@finance @filtros
Esquema do Cenário: Filter pills filtram cobranças
Quando clico em "<filtro>"
Então a lista mostra cobranças com "<criterio>"
Exemplos:
  | filtro    | criterio                                 |
  | Em aberto | status in (PENDING, OVERDUE)             |
  | Pagos     | status in (PAID, PARTIALLY_PAID)         |
  | Todos     | sem filtro                               |

@finance @bill @item
Cenário: Card de cobrança mostra dados
Dado que vejo uma cobrança na lista
Então observo:
  | campo       | conteudo                       |
  | description | descrição                      |
  | due_date    | DD/MM/YYYY                     |
  | amount      | valor formatado BRL            |
  | status      | badge "Em aberto" ou "Pago"     |
  | label       | "Vencimento:"                  |

@finance @bill @status
Esquema do Cenário: Badge reflete status da cobrança
Dado que a cobrança tem status "<status_raw>"
Então vejo "<label>" com cor "<cor>"
Exemplos:
  | status_raw       | label      | cor                       |
  | PENDING          | Em aberto  | bg-status-warning-soft    |
  | OVERDUE          | Em aberto  | bg-status-critical-soft   |
  | PAID             | Pago       | bg-status-ok-soft         |
  | PARTIALLY_PAID   | Pago       | bg-status-ok-soft         |

@finance @bill @acoes
Cenário: Ações por cobrança chamam `openPayment`
Então vejo botões:
  | botao   |
  | 2ª via  |
  | Pagar   |
  | PIX     |
Quando clico em qualquer um
Então `openPayment(payment_url)` é chamado
E uma nova aba abre para a URL de pagamento

@finance @vazio @sem-filtro-resultado
Esquema do Cenário: Empty states no filtro
Dado que o filtro retorna vazio
Então vejo:
Exemplos:
  | titulo          | subtitulo                                              |
  | Nenhuma cobrança| Nenhuma cobrança encontrada para este filtro.          |

@finance @erro
Cenário: Falha exibe PortalError
Dado que `getCharges()` falha
Então vejo o `PortalError` com título "Não foi possível carregar"
E vejo um botão de retry

# ════════════════════════════════════════════════════════════════════════════
# PERMISSÕES E SEGURANÇA TRANSVERSAIS
# ════════════════════════════════════════════════════════════════════════════

@permissoes @perfil
Cenário: PATCH /auth/me só edita o próprio user
Dado que sou cliente autenticado
Então o backend impede edição do perfil de outro user
E mudanças de email/telefone podem exigir confirmação por código (futuro)

@permissoes @cobrancas @escopo
Cenário: Cobranças filtradas por meu account_id
Dado que sou cliente
Então `getCharges()` retorna apenas cobranças vinculadas a mim

@permissoes @logout
Cenário: Logout invalida sessão Portal
Quando clico em "Sair da conta"
Então o token Portal é revogado
E sou levado para "/portal/login"
