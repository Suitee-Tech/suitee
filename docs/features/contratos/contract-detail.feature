# lang: pt-BR

Funcionalidade: Detalhe do Contrato
Como um usuário responsável por contratos
Quero acompanhar, editar e processar a assinatura de um contrato
Para conduzir o ciclo de vida do documento até a vigência

Contexto: Acessar o detalhe de um contrato
Dado que estou autenticado com permissão "contracts:read"
E acesso "https://app.suitee.com.br/contratos/{id}"
Então vejo o título "Contrato {display_id || id.substring(0,8)}"
E vejo o badge de status do contrato
E vejo o texto "Criado em {data}"
E vejo as seguintes abas:
  | aba         |
  | Geral       |
  | Locação     |
  | Financeiro  |
  | Documentos  |

# ────────────────────────────────────────────────────────────────────────────
# HEADER E STATUS
# ────────────────────────────────────────────────────────────────────────────

@header @status
Esquema do Cenário: Badge de status reflete o ContractStatus atual
Dado que o contrato está em status "<status>"
Então o badge mostra "<label>" com cor "<cor>"
E o conjunto de botões do header é "<botoes>"
Exemplos:
  | status              | label                  | cor                                 | botoes                                              |
  | DRAFT               | Rascunho               | bg-yellow-50 / text-yellow-700      | Exportar PDF, Enviar para Assinatura                 |
  | PENDING_SIGNATURE   | Aguardando Assinatura  | bg-yellow-50 / text-yellow-700      | Exportar PDF + badge "Aguardando assinaturas"        |
  | SIGNED              | Assinado               | bg-green-50 / text-green-700        | Exportar PDF, Reajustar, Aditivo, Encerrar           |
  | ACTIVE              | Vigente                | bg-green-50 / text-green-700        | Exportar PDF, Reajustar, Aditivo, Encerrar           |
  | EXPIRED             | Expirado               | bg-muted / text-foreground          | Exportar PDF                                         |
  | TERMINATED          | Encerrado              | bg-muted / text-foreground          | Exportar PDF + badge "Encerrado"                     |

@header @aditivo
Cenário: Contrato aditivo exibe badge e link para o original
Dado que o contrato possui `amends_contract_id` preenchido
Então vejo o badge "Aditivo" ao lado do título
E vejo o link "Ver contrato original" navegável para o contrato pai

@header @quick-stats
Cenário: Quick Stats no header mostram dados do deal
Dado que o contrato está vinculado a um deal
E o modo focus está desabilitado
Então vejo os quick stats:
  | campo               | conteudo                                |
  | Valor do Negócio    | deal.value formatado em BRL             |
  | Comissão            | "deal.commission_pct%"                  |
  | Cliente Principal   | nome do signatário com role=CLIENT      |
  | Deal ID             | deal_id.substring(0, 8)                 |

@header @focus-mode
Cenário: Modo focus oculta quick stats
Dado que o modo focus está ativo
Então a seção de quick stats é ocultada para reduzir distração

# ────────────────────────────────────────────────────────────────────────────
# CARREGAMENTO E ERROS
# ────────────────────────────────────────────────────────────────────────────

@detalhe @loading
Cenário: Skeleton aparece enquanto contrato é carregado
Dado que acessei "/contratos/{id}"
E o fetch do contrato ainda não retornou
Então vejo placeholders nas seções até o carregamento concluir

@detalhe @erro @404
Cenário: Contrato inexistente exibe EmptyState
Dado que acesso "/contratos/inexistente"
Quando o backend retorna 404
Então vejo a tela "Contrato não encontrado" (EmptyState)
E vejo o botão "Voltar"

@detalhe @erro @servidor
Cenário: Falha ao carregar contrato mostra toast
Dado que `contractService.get(id)` falha por erro 5xx
Então vejo o toast "Erro ao carregar contrato"

# ────────────────────────────────────────────────────────────────────────────
# ABA "GERAL"
# ────────────────────────────────────────────────────────────────────────────

@aba @geral @conteudo
Cenário: Conteúdo do contrato aparece em pre formatado
Dado que abri a aba "Geral"
Então vejo o card "Conteúdo do Contrato"
E o conteúdo aparece em `<pre>` com background muted, borda, fonte monospace
E em modo somente leitura (texto não editável diretamente)

@aba @geral @signatarios
Cenário: Lista de signatários aparece com role, nome e auth methods
Dado que abri a aba "Geral"
Então vejo o card "Partes Envolvidas (Signatários)"
E cada signatário mostra:
  | campo         |
  | role (maiúsculo) |
  | nome          |
  | email         |
  | métodos de autenticação (lista separada por vírgula) |
  | status: "✓ Assinado em {data}" | "✗ Recusou" | "⏳ Aguardando/Visualizou" |

@aba @geral @envelope-clicksign
Cenário: Painel azul aparece quando envelope Clicksign existe
Dado que o contrato tem envelope Clicksign criado
Então vejo o painel azul com "Clicksign · {environment}"
E vejo "Status do envelope: {status}"
E vejo o link "Baixar PDF assinado" (se `envelope.signed_document_url` ou `contract.signed_document_url`)

@aba @geral @timeline
Cenário: Timeline lateral mostra histórico do contrato
Dado que abri a aba "Geral"
Então vejo o card sticky "Histórico do Contrato"
E vejo "Contrato Criado" como primeira entrada
E para cada signatário com `signed_at` vejo "Assinado por {nome}" + timestamp

# ────────────────────────────────────────────────────────────────────────────
# AÇÃO: ENVIAR PARA ASSINATURA (CLICKSIGN)
# ────────────────────────────────────────────────────────────────────────────

@assinatura @enviar @admin @gestor @operacoes
Cenário: Botão "Enviar para Assinatura" aparece apenas em DRAFT
Dado que o contrato está em status "DRAFT"
E tenho permissão "contracts:write"
Então vejo o botão "Enviar para Assinatura" (bg-primary-600, ícone PenTool)
Quando clico no botão
Então o `SendForSignatureModal` abre

@assinatura @modal @auth-methods
Esquema do Cenário: Modal aceita diferentes métodos de autenticação por signatário
Dado que o `SendForSignatureModal` está aberto
Quando seleciono o método "<metodo>" para um signatário
Então campos adicionais aparecem conforme exigência
Exemplos:
  | metodo            | campos_adicionais                |
  | email             | nenhum                           |
  | whatsapp          | phone (warning se vazio)         |
  | sms               | phone (warning se vazio)         |
  | selfie            | nenhum                           |
  | selfie+document   | CPF + birthday (obrigatórios)    |
  | icp_brasil        | CPF + birthday (obrigatórios)    |

@assinatura @modal @signing-groups
Cenário: Grupos de assinatura controlam ordem dos signatários
Dado que o modal está aberto
Quando defino `signing_group = 0` para signatários paralelos
Ou `signing_group = 1..5` para sequência
Então o backend respeita a ordem ao processar

@assinatura @modal @anexos
Cenário: Modal permite anexar até 10 documentos
Dado que o modal está aberto
Quando faço upload de anexos
Então até 10 arquivos são aceitos
E acima disso vejo mensagem de limite

@assinatura @enviar @sucesso
Cenário: Envio para assinatura muda status para PENDING_SIGNATURE
Dado que submeto o modal com signatários válidos
Quando o backend cria o envelope Clicksign
Então o status do contrato muda para "PENDING_SIGNATURE"
E o polling de envelope é iniciado

@assinatura @enviar @validacao
Cenário: Submeter sem CPF quando exigido bloqueia envio
Dado que selecionei "icp_brasil" sem informar CPF
Quando submeto o modal
Então vejo erro de validação inline no campo CPF
E nenhuma requisição é feita

# ────────────────────────────────────────────────────────────────────────────
# POLLING DO ENVELOPE
# ────────────────────────────────────────────────────────────────────────────

@polling @ativo
Cenário: Polling roda a cada 15s enquanto contrato em PENDING_SIGNATURE
Dado que o contrato está em "PENDING_SIGNATURE"
Então `signatureService.getByContract(contract.id)` é chamado a cada 15000ms
E o status do envelope é atualizado na UI

@polling @encerra
Esquema do Cenário: Polling encerra quando envelope chega a estado terminal
Dado que o polling está ativo
Quando o envelope atinge estado "<estado>"
Então o `setInterval` é limpo
E `loadContract(id)` é chamado para refletir o novo status do contrato
Exemplos:
  | estado    |
  | FINISHED  |
  | REFUSED   |
  | CANCELED  |
  | EXPIRED   |

@polling @erro-rede
Cenário: Erro de rede no polling não interrompe nem mostra toast
Dado que o polling roda
Quando uma chamada falha por rede
Então o erro é apenas `console.warn`
E o polling continua na próxima iteração

@polling @erro-clicksign
Cenário: Erro 5xx do Clicksign é propagado no painel
Dado que o Clicksign retorna erro 5xx
Então `envelope.last_error` é preenchido
E o painel azul exibe a mensagem de erro

# ────────────────────────────────────────────────────────────────────────────
# ABA "LOCAÇÃO"
# ────────────────────────────────────────────────────────────────────────────

@aba @locacao
Cenário: Aba "Locação" mostra utilidades, inspeções e manutenção
Dado que o contrato é de locação
Quando abro a aba "Locação"
Então vejo o `ContractRentalTab` renderizado
E vejo cargas recorrentes (água, energia, gás, condomínio, IPTU, internet, seguro)
E vejo inspeções (entrada, rotina, saída)
E vejo manutenção (tickets vinculados)

# ────────────────────────────────────────────────────────────────────────────
# ABA "FINANCEIRO"
# ────────────────────────────────────────────────────────────────────────────

@aba @financeiro @parcelas
Cenário: Aba "Financeiro" lista parcelas/invoices do contrato
Dado que abri a aba "Financeiro"
Então `invoiceService.list(undefined, deal_id)` é chamado
E vejo a tabela com colunas: "Parcela (N/total)", "Vencimento", "Valor (BRL)", "Status", "Ação"

@aba @financeiro @status
Esquema do Cenário: Cor da linha reflete status da parcela
Dado que uma parcela está em status "<status>"
Então o badge tem cor "<cor>"
E a ação principal é "<acao>"
Exemplos:
  | status   | cor      | acao              |
  | PAID     | verde    | Ver Recibo        |
  | PENDING  | amarelo  | Gerar Boleto      |
  | OVERDUE  | vermelho | Gerar Boleto      |

@aba @financeiro @terminacao
Cenário: Contrato encerrado exibe card vermelho com detalhes
Dado que `contract.termination` está preenchido
Então vejo o card vermelho com:
  | campo                              |
  | "Contrato encerrado em {data}"     |
  | motivo (se preenchido)             |
  | multa (early_termination_fee)      |
  | caução devolvida                   |
  | descontos                          |

# ────────────────────────────────────────────────────────────────────────────
# ABA "DOCUMENTOS"
# ────────────────────────────────────────────────────────────────────────────

@aba @documentos @listar
Cenário: Listar anexos em grid de cards
Dado que abri a aba "Documentos"
Então vejo um grid (2 colunas em mobile/tablet) de cards
E cada card mostra ícone + nome + tamanho + data de upload
E hover exibe botões "Ver" e "Excluir"

@aba @documentos @adicionar @admin @gestor @operacoes
Cenário: Adicionar documento abre modal "Novo Documento"
Dado que tenho permissão "documents:write"
Quando clico em "Adicionar Documento"
Então o modal abre com campos:
  | campo              | tipo      | obrigatorio |
  | Nome do Documento  | text      | sim         |
  | Categoria          | select    | sim         |
  | Tipo de Arquivo    | select    | sim         |
  | Observações        | text      | não         |

@aba @documentos @categoria
Esquema do Cenário: Categoria do documento ajusta CATEGORY_LABEL no card
Dado que adiciono documento com categoria "<categoria>"
Então o badge do card mostra a label correspondente "<label>"
Exemplos:
  | categoria  | label       |
  | contrato   | Contrato    |
  | vistoria   | Vistoria    |
  | financeiro | Financeiro  |
  | juridico   | Jurídico    |
  | outros     | Outros      |

@aba @documentos @excluir
Cenário: Excluir documento remove da lista
Dado que tenho permissão "documents:delete" (admin/gestor/operacoes)
Quando clico em "Excluir" em um documento
Então `documentService.delete(docId)` é chamado
E o card desaparece da lista

@aba @documentos @erro
Cenário: Falha ao adicionar documento mostra toast
Dado que tentei adicionar um documento
Quando a operação falha
Então vejo o toast "Erro ao adicionar documento."

# ────────────────────────────────────────────────────────────────────────────
# AÇÕES DE CICLO DE VIDA
# ────────────────────────────────────────────────────────────────────────────

@lifecycle @reajustar @admin @gestor @operacoes
Cenário: Reajustar contrato cria registro de reajuste
Dado que o contrato está em SIGNED ou ACTIVE
Quando clico em "Reajustar"
Então `ReadjustContractModal` abre
E informo:
  | campo                |
  | new_value            |
  | index_name           |
  | index_value (%)      |
  | effective_from       |
  | next_adjustment      |
  | note (opcional)      |
Quando submeto
Então `contractService.readjust(id, data)` é chamado

@lifecycle @aditivo @admin @gestor @operacoes
Cenário: Criar aditivo gera contrato DRAFT vinculado
Dado que o contrato está em SIGNED ou ACTIVE
E NÃO é aditivo (`!contract.amends_contract_id`)
Quando clico em "Aditivo"
Então `AmendContractModal` abre
Quando submeto
Então um novo contrato é criado em status "DRAFT"
E `amends_contract_id` referencia o original
E o aditivo herda campos do original

@lifecycle @aditivo @assinatura
Cenário: Aditivo assinado expira o contrato original
Dado que o aditivo é enviado e todas as partes assinam
Quando o webhook de assinatura chega
Então o contrato original muda para status "EXPIRED"
E o aditivo passa para "SIGNED"

@lifecycle @encerrar @admin @gestor @operacoes
Cenário: Encerrar contrato com motivo, multa e caução
Dado que o contrato está em SIGNED ou ACTIVE
Quando clico em "Encerrar"
Então `TerminateContractModal` abre com campos:
  | campo            |
  | reason           |
  | fee              |
  | depositReturn    |
  | deductions       |
  | requireExit (checkbox) |
Quando submeto
Então `contractService.terminate(id, data)` é chamado
E o status passa para "TERMINATED"

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @contracts-read @auditor
Cenário: Auditor vê todo o contrato em modo leitura
Dado que sou auditor (apenas "contracts:read" + "system:view_audit_trail")
Então não vejo botões de "Enviar para Assinatura", "Reajustar", "Aditivo" nem "Encerrar"
E todos os campos ficam em modo leitura

@permissoes @cliente
Cenário: Cliente acessa contrato apenas via Portal
Dado que sou cliente autenticado
Quando tento acessar "/contratos/{id}"
Então sou redirecionado para "/portal/login" ou para "/portal/locacao/{id}" conforme contexto

# ────────────────────────────────────────────────────────────────────────────
# AUDITORIA
# ────────────────────────────────────────────────────────────────────────────

@audit @historico @auditor
Cenário: Histórico de alterações disponível na timeline
Dado que abri a aba "Geral"
Então vejo a timeline com criação e assinaturas
E auditor pode abrir o AuditTrailPanel completo
