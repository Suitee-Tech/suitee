# lang: pt-BR

Funcionalidade: Jornada E2E — Portal Proprietário (Owner-side)
Como proprietário de imóvel administrado pela imobiliária
Quero acompanhar minhas locações, receber repasses e ter informe fiscal anual
Para validar a experiência do lado proprietário no Portal

Contexto: Personagens
Dado que "Fábio Souza" é proprietário cadastrado em "Imobiliária Lar Bom"
E tem 2 imóveis administrados: Apto Vila Olímpia (alugado para Gabriela) e Casa Pinheiros (vago)
E acessa o Portal com `my_role = "owner"` ou `"both"`

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO PRINCIPAL — PROPRIETÁRIO ACOMPANHA OPERAÇÃO E RECEBE REPASSE
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-proprietario @portal @financeiro @fiscal
@cliente
Cenário: Proprietário consulta locações, recebe repasse e baixa informe IR

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 1: Login no Portal via OTP
  # ──────────────────────────────────────────────────────────────────────
  Dado que Fábio acessa "/portal/login"
  E seleciona método "WhatsApp" + número cadastrado
  Quando clica em "Enviar Código"
  Então vejo o toast "Código enviado via WhatsApp para (11) 9XXXX-XXXX"
  E digita o código de 8 dígitos
  E `verifyOtp()` retorna sucesso
  Então sou redirecionado para "/portal"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 2: Dashboard do proprietário
  # ──────────────────────────────────────────────────────────────────────
  Quando Fábio visualiza o dashboard
  Então vejo a saudação personalizada
  E vejo `DealSwitcher` (se aplicável) com os imóveis dele
  E vejo widgets contextuais ao papel de proprietário

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 3: Acessar "Meus Imóveis" (visão owner)
  # ──────────────────────────────────────────────────────────────────────
  Quando Fábio acessa "/portal/imoveis"
  Então `portalService.getMyRentals()` retorna apenas rentals onde `my_role` em (owner, both)
  E vejo o título "Meus Imóveis"
  E vejo card para "Imóvel #{property_id.substring(0,8)}":
    | campo                | valor                              |
    | ícone                | Building2 em círculo                |
    | título               | "Imóvel #abc123"                    |
    | data início          | "Locação ativa desde 15/01/2026"    |
    | status badge         | "Locado" (status-ok-soft)            |
    | aluguel mensal       | "Aluguel mensal: R$ 3.500"           |

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 4: Detalhe da locação como proprietário
  # ──────────────────────────────────────────────────────────────────────
  Quando Fábio clica no card do Apto Vila Olímpia
  Então sou levado para "/portal/locacao/{id}"
  E vejo o subtítulo "Você é o proprietário"
  E vejo o `RentalSummaryCard` com 4 campos (Aluguel, Início, Fim previsto, Imóvel)
  E vejo os cartões de navegação:
    | cartao                                 | navega                          |
    | Cobranças (Wallet)                     | /portal/finance?rental_id=     |
    | Manutenção (Wrench)                    | /portal/chamados?rental_id=    |
    | Negócio (Building2)                    | /portal/deals/{deal_id}        |

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 5: Acompanhar pagamentos do inquilino
  # ──────────────────────────────────────────────────────────────────────
  Quando Fábio clica em "Cobranças"
  E é levado para "/portal/finance?rental_id=..."
  Então vejo a tabela de cobranças do imóvel
  E posso filtrar por "Em aberto" / "Pagos" / "Todos"
  E vejo o status de cada parcela (paga, pendente, atrasada)

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 6: Receber repasse mensal
  # ──────────────────────────────────────────────────────────────────────
  Dado que a parcela de Maio foi paga por Gabriela
  E Eliane criou e processou repasse a Fábio
  Quando o repasse é processado
  Então Fábio recebe transferência bancária
  E `transferService.downloadReceipt(id)` está disponível em "/portal/finance"
  E vejo notificação "Repasse processado" em "/portal/notificacoes"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 7: Notificação push de repasse
  # ──────────────────────────────────────────────────────────────────────
  Quando o repasse é processado
  Então Fábio recebe email + notificação in-app
  E vejo na "/portal/notificacoes":
    | campo    | valor                                        |
    | title    | Repasse processado                            |
    | content  | Repasse R$ 3.150 do Apto Vila Olímpia (Mai)   |
    | badge    | "Financeiro" ou tipo apropriado               |

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 8: Abrir chamado para imóvel vago
  # ──────────────────────────────────────────────────────────────────────
  Dado que a Casa Pinheiros está vaga há 2 meses
  Quando Fábio acessa "/portal/chamados" e abre chamado tipo "Suporte"
  E preenche subject = "Quanto tempo para alugar Casa Pinheiros?"
  Então o ticket é criado
  E Bruno (gestor) é notificado para responder

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 9: Mensagens com a imobiliária
  # ──────────────────────────────────────────────────────────────────────
  Quando Fábio acessa "/portal/mensagens"
  Então vejo canais vinculados a cada imóvel
  Quando envia "Quando vão fazer a vistoria periódica do Apto?"
  Então Diego recebe e responde via "/mensagens" admin

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 10: Informe de rendimentos anual (IRPF)
  # ──────────────────────────────────────────────────────────────────────
  Dado que o ano fiscal terminou (Dezembro)
  E Eliane gerou informes em "/fiscal" via "Gerar Informes"
  Então `POST /fiscal/informes/generate` produz um informe para Fábio
  E vejo o toast "Informes de rendimentos gerados!"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 11: Fábio acessa informe no Portal
  # ──────────────────────────────────────────────────────────────────────
  Quando Fábio acessa "/portal/menu"
  E na seção "FINANCEIRO" vê o item "Declaração para IR"
  E clica
  Então o informe anual de rendimentos é exibido com:
    | bloco                          |
    | Total recebido em rendimentos  |
    | IRRF retido                    |
    | Detalhamento por imóvel        |
    | Botão "Baixar PDF"             |

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 12: Notificação de aviso de saída
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela solicita encerramento antecipado (jornada 04)
  Então Fábio recebe notificação "Inquilino solicitou encerramento"
  E pode acompanhar o processo de vistoria de saída + distrato

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 13: Atualizar dados bancários no perfil
  # ──────────────────────────────────────────────────────────────────────
  Quando Fábio precisa atualizar conta bancária para receber repasses
  E acessa "/portal/perfil" e edita os dados
  Então o admin (Eliane) recebe notificação para validar
  E após validação, novos repasses vão para a conta atualizada

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — PROPRIETÁRIO DE 5+ IMÓVEIS (PARCEIRO INVESTIDOR)
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-proprietario @variacao @parceiro-investidor
Cenário: Variante — proprietário com múltiplos imóveis tem visão portfolio
  Dado que Fábio é parceiro com 5 imóveis administrados
  Quando acessa "/portal/imoveis"
  Então vejo todos os 5 imóveis listados
  E posso filtrar por status (Ativos, Encerrados, Rescindidos)
  E o relatório consolidado em "/portal/finance" mostra:
    | metrica                      |
    | Receita total mensal         |
    | Repasse líquido recebido     |
    | Inadimplência da carteira    |
    | Vacância (imóveis vagos)     |

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — PROPRIETÁRIO E LOCATÁRIO (DUAL ROLE)
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-proprietario @variacao @dual-role
Cenário: Variante — usuário com `my_role = "both"` em imóveis diferentes
  Dado que Helena alugou um apartamento (locatária) e ao mesmo tempo é proprietária de outro (administrado pela mesma imobiliária)
  Quando Helena acessa "/portal/imoveis"
  Então vejo seções separadas em "/portal/locacao":
    | secao              | criterio                        |
    | Como inquilino     | my_role em (tenant, both)        |
    | Como proprietário  | my_role em (owner, both)         |
  E os fluxos não se misturam (assinaturas, repasses)
