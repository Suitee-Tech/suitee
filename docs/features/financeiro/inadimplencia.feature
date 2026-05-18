# lang: pt-BR

Funcionalidade: Inadimplência
Como gestor financeiro ou operações
Quero registrar cobranças, negociar acordos, acionar garantias e iniciar processos judiciais
Para reduzir a inadimplência e recuperar valores

Contexto: Acessar a página de inadimplência
Dado que estou autenticado com permissão "charges:read"
E acesso "https://app.suitee.com.br/inadimplencia"
Então vejo o título "Gestão de Inadimplência"
E vejo o subtítulo "Gerencie cobranças, garantias e processos judiciais de forma eficiente"
E vejo o botão "Processar Inadimplência" no header

# ────────────────────────────────────────────────────────────────────────────
# KPIs DO TOPO
# ────────────────────────────────────────────────────────────────────────────

@kpis
Cenário: 4 KPIs principais aparecem no topo
Dado que a página foi carregada
Então vejo os KPIs:
  | kpi                  | fonte                                            |
  | Total em Atraso      | soma dos valores em atraso                       |
  | Em Cobrança          | count de collections com status ACTIVE           |
  | Garantias Acionadas  | count com status GUARANTEE_ACTIVATED             |
  | Processos Judiciais  | count com status LEGAL_ACTION ou JUDICIAL        |

# ────────────────────────────────────────────────────────────────────────────
# ABAS
# ────────────────────────────────────────────────────────────────────────────

@abas
Cenário: 4 abas principais agrupam os fluxos
Dado que estou na página
Então vejo as abas:
  | aba          |
  | Inadimplentes|
  | Cobrança     |
  | Garantias    |
  | Judicial     |

# ────────────────────────────────────────────────────────────────────────────
# TABELA DE INADIMPLENTES
# ────────────────────────────────────────────────────────────────────────────

@tabela @listar
Cenário: Tabela desktop com colunas detalhadas
Dado que estou na aba "Inadimplentes"
Então vejo a tabela com:
  | coluna           |
  | Contrato         |
  | Inquilino        |
  | Imóvel           |
  | Valor em Atraso  |
  | Dias Atraso      |
  | Status           |
  | Ações            |

@tabela @mobile
Cenário: Em mobile, cada inadimplente vira card
Dado que estou em viewport pequeno
Então os dados aparecem em cards verticais com as mesmas informações

@tabela @status
Esquema do Cenário: Mapeamento entre status interno e label
Dado que uma collection tem status "<status_raw>"
Então o badge mostra "<label>" com cor "<cor>"
Exemplos:
  | status_raw           | label              | cor                       |
  | ACTIVE               | Em Cobrança        | bg-primary-100/800        |
  | NEGOTIATED           | Negociado          | bg-muted                  |
  | GUARANTEE_ACTIVATED  | Garantia Acionada  | bg-status-warning-soft    |
  | LEGAL_ACTION         | Judicial           | bg-status-critical-soft   |
  | JUDICIAL             | Judicial           | bg-status-critical-soft   |
  | RESOLVED             | Resolvido          | bg-status-ok-soft         |

@busca
Cenário: Buscar inadimplente por inquilino, contrato ou imóvel
Dado que estou na aba "Inadimplentes"
Quando digito no campo "Buscar por inquilino, contrato ou imóvel..."
Então a tabela filtra por `inquilino.toLowerCase().includes(termo)`, `id` ou `imovel`

# ────────────────────────────────────────────────────────────────────────────
# MODAL 1: PROCEDIMENTO DE COBRANÇA
# ────────────────────────────────────────────────────────────────────────────

@cobranca @abrir @admin @financeiro @operacoes
Cenário: Abrir modal "Procedimento de Cobrança"
Dado que tenho permissão "charges:write"
Quando clico em "Registrar Cobrança" em uma linha
Então o modal slide-over abre com seleção de tipo:
  | tipo                      |
  | Ligação Telefônica        |
  | WhatsApp                  |
  | E-mail                    |
  | Notificação Extrajudicial |

@cobranca @campos
Cenário: Modal de cobrança pede campos obrigatórios
Dado que o modal está aberto
Então vejo os campos:
  | campo                | tipo    | obrigatorio |
  | Data do Contato      | date    | sim         |
  | Pessoa Contatada     | text    | sim         |
  | Resposta/Retorno     | text    | sim         |
  | Próxima Ação         | text    | não         |
  | Data Próxima Ação    | date    | não         |

@cobranca @whatsapp @template
Cenário: WhatsApp gera template pronto para copiar
Dado que escolhi tipo "WhatsApp"
Então vejo o template "Olá {inquilino}, identificamos uma pendência no valor de {valor}..."
E posso copiar para o clipboard
E vejo o aviso "Acesse a aba de Mensagens para enviar a cobrança ao cliente."

@cobranca @submit @sucesso
Cenário: Registrar ação de cobrança com sucesso
Dado que preenchi todos os campos obrigatórios
Quando clico em "Registrar"
Então `POST /collections/:id/actions` é chamado via `addCollectionAction()`
E vejo o toast "Ação registrada com sucesso!"

@cobranca @validacao
Cenário: Submeter sem descrição bloqueia envio
Dado que deixei "Resposta/Retorno" vazio
Quando clico em "Registrar"
Então vejo o erro "Preencha a descrição da ação."

# ────────────────────────────────────────────────────────────────────────────
# MODAL 2: NEGOCIAÇÃO DE DÍVIDA
# ────────────────────────────────────────────────────────────────────────────

@negociacao @abrir @admin @financeiro
Cenário: Abrir modal de negociação
Dado que clico em "Negociar"
Então o modal abre exibindo:
  | bloco               | conteudo                                              |
  | Valor Original      | read-only (valor da dívida em aberto)                 |
  | Desconto            | calculado em tempo real (original - negociado)        |
  | Valor Negociado     | input editável; campo obrigatório                     |

@negociacao @campos
Cenário: Campos do formulário de negociação
Então vejo:
  | campo                | tipo    | obrigatorio |
  | Valor Negociado      | money   | sim         |
  | Número de Parcelas   | number  | sim         |
  | Primeiro Vencimento  | date    | sim         |
  | Plano de Pagamento   | text    | não         |
  | Observações          | text    | não         |

@negociacao @sucesso
Cenário: Registrar negociação muda status para NEGOTIATED
Dado que preenchi valor negociado e parcelas
Quando clico em "Registrar Negociação"
Então `updateCollection()` é chamado com `status: "NEGOTIATED"`, `negotiated_amount` e `notes`
E vejo o toast "Negociação registrada com sucesso!"

@negociacao @validacao
Cenário: Submeter sem valor negociado mostra erro
Dado que deixei "Valor Negociado" vazio
Quando submeto
Então vejo o erro "Informe o valor negociado."

# ────────────────────────────────────────────────────────────────────────────
# MODAL 3: ACIONAMENTO DE GARANTIA
# ────────────────────────────────────────────────────────────────────────────

@garantia @abrir @admin @financeiro
Cenário: Abrir modal de garantia
Dado que clico em "Acionar Garantia"
Então o modal abre com seleção de tipo:
  | tipo                      |
  | Depósito Caução           |
  | Fiador                    |
  | Seguro Fiança             |
  | Título de Capitalização   |

@garantia @campos
Cenário: Campos do formulário de garantia
Então vejo:
  | campo                | tipo    | obrigatorio |
  | Valor a Acionar      | money   | sim         |
  | Data do Acionamento  | date    | sim         |
  | Motivo               | text    | sim         |
  | Observações          | text    | não         |

@garantia @sucesso
Cenário: Acionar garantia muda status
Dado que preenchi campos obrigatórios
Quando clico em "Acionar Garantia"
Então o status passa para "GUARANTEE_ACTIVATED"
E vejo o toast "Garantia acionada com sucesso!"

@garantia @erro
Cenário: Falha no acionamento mostra erro
Dado que `updateCollection` falha
Então vejo o toast "Erro ao acionar garantia."

# ────────────────────────────────────────────────────────────────────────────
# MODAL 4: PROCESSO JUDICIAL
# ────────────────────────────────────────────────────────────────────────────

@judicial @abrir @admin @financeiro
Cenário: Abrir modal de ação judicial
Dado que clico em "Iniciar Judicial"
Então o modal abre com seleção de tipo:
  | tipo                              |
  | Ação de Despejo                   |
  | Ação de Cobrança                  |
  | Execução de Título Extrajudicial  |

@judicial @campos
Cenário: Campos do processo judicial
Então vejo:
  | campo                 | tipo    | obrigatorio |
  | Número do Processo    | text    | não         |
  | Data de Ajuizamento   | date    | sim         |
  | Vara/Comarca          | text    | sim         |
  | Advogado              | text    | sim         |
  | Contato Advogado      | text    | não         |
  | Valor da Causa        | money   | não         |
  | Data Audiência        | date    | não         |
  | Observações           | text    | não         |

@judicial @sucesso
Cenário: Iniciar processo judicial muda status para LEGAL_ACTION
Dado que preenchi campos obrigatórios
Quando clico em "Registrar Ação Judicial"
Então o status passa para "LEGAL_ACTION" com `notes: "Processo judicial iniciado"`
E vejo o toast "Ação judicial registrada!"

@judicial @erro
Cenário: Falha ao registrar processo mostra erro
Dado que a operação falha
Então vejo o toast "Erro ao registrar ação judicial."

# ────────────────────────────────────────────────────────────────────────────
# MODAL 5: RESCISÃO DE CONTRATO
# ────────────────────────────────────────────────────────────────────────────

@rescisao @abrir @admin @gestor @financeiro
Cenário: Abrir modal de rescisão
Dado que clico em "Iniciar Rescisão"
Então o modal abre com:
  | bloco                | conteudo                                       |
  | Resumo Encerramento  | cobranças a liquidar, futuras a cancelar, etc. |
  | Cobranças Listadas   | read-only (status Pendente, Vencida)           |

@rescisao @tipos
Esquema do Cenário: Tipo de rescisão determina contexto
Quando seleciono o tipo "<tipo>"
Então o modal ajusta os campos visíveis
Exemplos:
  | tipo                |
  | Quebra de Contrato  |
  | Fim de Contrato     |
  | Acordo Mútuo        |

@rescisao @campos
Cenário: Campos da rescisão
Então vejo:
  | campo                  | tipo      | obrigatorio |
  | Data Rescisão          | date      | sim         |
  | Notificação            | text      | não         |
  | Motivo                 | text      | sim         |
  | Saldo Devedor          | money     | não         |
  | Devolução Caução       | money     | não         |
  | Estado Imóvel          | text      | não         |
  | Chaves Devolvidas      | checkbox  | não         |
  | Gerar cobrança saldo   | checkbox  | não         |

@rescisao @sucesso
Cenário: Iniciar processo de rescisão
Dado que preenchi todos os campos obrigatórios
Quando clico em "Iniciar Rescisão"
Então o status passa para "LEGAL_ACTION" com `notes: "Processo de rescisão iniciado"`
E vejo o toast "Processo de rescisão iniciado!"

@rescisao @erro
Cenário: Falha na rescisão mostra erro
Dado que a operação falha
Então vejo o toast "Erro ao iniciar rescisão."

# ────────────────────────────────────────────────────────────────────────────
# AUDITORIA
# ────────────────────────────────────────────────────────────────────────────

@audit @historico
Cenário: Histórico de cobrança fica disponível na audit trail
Dado que registrei ações de cobrança em uma collection
Quando abro o painel de histórico
Então vejo cada evento (ação, negociação, acionamento, processo) com autor e timestamp

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @bloqueios
Esquema do Cenário: Perfis sem permissão veem apenas leitura
Dado que sou perfil "<perfil>"
Então o botão "<botao>" fica "<estado>"
Exemplos:
  | perfil    | botao                 | estado            |
  | auditor   | Registrar Cobrança    | oculto            |
  | auditor   | Iniciar Rescisão      | oculto            |
  | corretor  | (acesso à página)     | redirecionado     |
  | marketing | (acesso à página)     | redirecionado     |
  | cliente   | (acesso à página)     | redirecionado     |
  | parceiro  | (acesso à página)     | redirecionado     |

# ────────────────────────────────────────────────────────────────────────────
# ERROS
# ────────────────────────────────────────────────────────────────────────────

@erro @rede
Cenário: Falha de rede ao salvar ação preserva dados
Dado que estou preenchendo um modal de cobrança
Quando o POST falha por rede
Então o modal mantém os dados
E posso tentar novamente sem perder o trabalho
