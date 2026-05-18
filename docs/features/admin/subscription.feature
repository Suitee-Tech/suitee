# lang: pt-BR

Funcionalidade: Assinatura e Consumo (SaaS)
Como admin da imobiliária
Quero gerenciar o plano, acompanhar uso e visualizar faturas
Para garantir continuidade do serviço e ajustar capacidade

Contexto: Acessar a página de assinatura
Dado que estou autenticado como admin
E acesso "https://app.suitee.com.br/assinatura"
Então vejo o título "Assinatura e Consumo"
E vejo o subtítulo "Gerencie seu plano atual, acompanhe o uso dos recursos e visualize faturas."
E vejo o badge "Plano Atual: {name}" com ícone Crown

# ────────────────────────────────────────────────────────────────────────────
# CARD DE CONSUMO (PLANO ATUAL)
# ────────────────────────────────────────────────────────────────────────────

@consumo @cards
Cenário: 3 métricas com progress bar
Dado que estou na página
Então vejo o card "Consumo do Mês" com métricas:
  | metrica              | fonte                     |
  | Leads Ativos         | `leads.length`             |
  | Imóveis Cadastrados  | `properties.length`        |
  | Usuários Ativos      | `agents.length`            |
E cada métrica mostra "{current} / {limit}" (ou "Ilimitado")

@consumo @progress
Cenário: Progress bar animada
Dado que tenho 200 leads e limite 1000
Então o progress bar mostra 20% preenchido
E a animação ocorre ao carregar

@consumo @alerta-90
Cenário: Alerta vermelho aparece próximo do limite
Dado que estou em 920/1000 leads
Então vejo um alerta vermelho com ícone AlertCircle
E vejo o texto "Você está próximo do limite do seu plano."

@consumo @renovacao
Cenário: Próxima renovação
Dado que o ciclo é mensal
Então vejo "Renova em 1 de Julho"

# ────────────────────────────────────────────────────────────────────────────
# CARD DE PRÓXIMA FATURA
# ────────────────────────────────────────────────────────────────────────────

@fatura @proxima
Cenário: Card escuro com próxima fatura
Dado que estou na página
Então vejo o card "Próxima Fatura" com:
  | bloco           | conteudo                            |
  | Ícone           | CreditCard                          |
  | Preço           | formatado em BRL sem decimais       |
  | Vencimento      | "Vencimento: 01/07/2023"            |
  | Método salvo    | "Cartão Final 4092", "Mastercard"   |
  | Botão           | "Alterar Método de Pagamento"       |

@fatura @alterar-metodo
Cenário: Alterar método de pagamento
Quando clico em "Alterar Método de Pagamento"
Então um modal abre permitindo cadastrar/atualizar cartão, Pix ou boleto

# ────────────────────────────────────────────────────────────────────────────
# CHART DE EVOLUÇÃO
# ────────────────────────────────────────────────────────────────────────────

@evolucao @chart
Cenário: AreaChart mostra evolução de consumo
Dado que estou na página
Então vejo o gráfico "Evolução de Consumo"
E ele tem 2 séries: "Leads" e "Imóveis"
E os pontos são plotados por mês

# ────────────────────────────────────────────────────────────────────────────
# PLANOS DISPONÍVEIS
# ────────────────────────────────────────────────────────────────────────────

@planos @grid
Cenário: 3 cards de plano lado a lado
Dado que estou na seção "Planos Disponíveis"
Então vejo o subtítulo "Faça o upgrade para expandir os limites da sua operação."
E vejo cards para 3 planos:
  | plano       |
  | Starter     |
  | Pro         |
  | Enterprise  |

@planos @detalhes
Esquema do Cenário: Cada plano tem dados específicos
Dado que vejo o card do plano "<plano>"
Então observo:
  | campo                    |
  | Nome                     |
  | Subtítulo                |
  | Descrição                |
  | Preço + "/mês" ou "Sob consulta" |
  | Lista de features (checkmark verde) |
  | Limites texto            |
  | Comissão Locação e Compra/Venda |
  | CTA                      |
  | Texto "14 dias grátis, sem cartão" |
Exemplos:
  | plano       |
  | Starter     |
  | Pro         |
  | Enterprise  |

@planos @pro-popular
Cenário: Plano Pro tem badge "Mais Popular"
Dado que `Pro.recommended = true`
Então vejo um badge "Mais Popular" no topo central do card
E o badge usa `bg-primary-600` + `text-white`

@planos @atual
Cenário: Plano atual exibe CTA específico
Dado que o card do Pro corresponde ao meu plano atual
Então vejo o botão "Seu plano atual" (disabled)

@planos @starter @cta
Cenário: Starter mostra CTA de trial
Dado que vejo o card do Starter
Então vejo o botão "Começar teste grátis"

@planos @enterprise @cta
Cenário: Enterprise não tem preço fixo
Dado que vejo o card do Enterprise
Então vejo "Sob consulta" no lugar do preço
E o botão é "Falar com especialista"

# ────────────────────────────────────────────────────────────────────────────
# TOGGLE MENSAL / ANUAL
# ────────────────────────────────────────────────────────────────────────────

@cycle @toggle
Cenário: Alternar entre mensal e anual
Dado que estou na seção de planos
Quando alterno o toggle para "Anual"
Então `billingCycle = "anual"`
E os preços recebem 20% de desconto

@cycle @anual @info
Cenário: Anual mostra informação adicional
Dado que `billingCycle = "anual"`
Então vejo o texto "Cobrado anualmente (-20%)" abaixo do preço (text-green-600, xs)

# ────────────────────────────────────────────────────────────────────────────
# HISTÓRICO DE FATURAS
# ────────────────────────────────────────────────────────────────────────────

@historico @tabela
Cenário: Tabela de faturas com 5 colunas
Dado que estou na seção "Histórico de Faturas"
Então vejo o link "Ver todas" no canto direito
E vejo a tabela com colunas:
  | coluna   |
  | Fatura   |
  | Data     |
  | Valor    |
  | Status   |
  | Ação     |

@historico @status @pago
Cenário: Faturas pagas têm badge verde
Dado que uma fatura está paga
Então o badge mostra "Pago" com `bg-green-50` + `text-green-700` + dot `bg-green-500`

@historico @download
Cenário: Baixar NF por fatura
Quando clico em "Download PDF" na linha
Então a NF é baixada

@historico @falha
Cenário: Cobrança falha exibe motivo
Dado que uma fatura está em "Falha"
Então o badge tem cor `bg-status-critical-soft`
E vejo um botão "Tentar novamente"

# ────────────────────────────────────────────────────────────────────────────
# UPGRADE / DOWNGRADE
# ────────────────────────────────────────────────────────────────────────────

@upgrade @selecionar
Cenário: Selecionar plano superior calcula proporção
Dado que estou no plano Starter
Quando clico em "Atualizar" no Pro
Então a UI calcula a diferença proporcional do mês corrente

@upgrade @confirmar
Cenário: Confirmar upgrade ativa novos recursos imediatamente
Dado que confirmei o upgrade
Então `currentPlan` muda e recursos extras ficam disponíveis

@downgrade @alerta
Cenário: Downgrade alerta sobre recursos perdidos
Dado que tento mudar do Pro para Starter
Então vejo um alerta com lista de funcionalidades que perderei

@downgrade @bloqueio
Cenário: Downgrade bloqueado se uso > limite
Dado que tenho 800 leads e Starter aceita até 200
Então o botão "Atualizar para Starter" fica desabilitado
E vejo "Reduza seu uso antes de fazer downgrade"

# ────────────────────────────────────────────────────────────────────────────
# CANCELAMENTO E REATIVAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@cancelar @abrir
Cenário: Iniciar cancelamento abre fluxo com motivo
Dado que tenho plano ativo
Quando clico em "Cancelar Assinatura"
Então abre modal pedindo motivo e feedback

@cancelar @ate-fim-ciclo
Cenário: Cancelamento mantém acesso até fim do ciclo
Dado que cancelei no dia 10 do mês
Então meu acesso permanece até o último dia do ciclo pago

@reativar
Cenário: Reativar assinatura cancelada
Dado que minha assinatura está cancelada e o ciclo ainda não venceu
Quando clico em "Reativar"
Então o plano volta a estar ativo

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @admin-only
Cenário: Página exige perfil admin
Dado que sou admin da empresa
Então tenho acesso completo (CTAs, downgrades, cancelamentos)

@permissoes @outros-perfis
Esquema do Cenário: Outros perfis veem apenas resumo
Dado que sou perfil "<perfil>"
Então vejo o resumo do plano atual mas NÃO vejo botões de upgrade/cancelar
Exemplos:
  | perfil      |
  | gestor      |
  | corretor    |
  | operacoes   |
  | financeiro  |
  | marketing   |
  | auditor     |
  | parceiro    |
  | cliente     |

# ────────────────────────────────────────────────────────────────────────────
# CONSTANTES (PLANS array)
# ────────────────────────────────────────────────────────────────────────────

@constantes @planos
Cenário: 3 planos definidos no array PLANS
Então a estrutura é:
  | plano       | preco      | limites_users | limites_leads | limites_properties |
  | Starter     | R$ 497/mês | 5              | 200            | 500                |
  | Pro         | R$ 2.297/mês | 20            | 1000           | 3000               |
  | Enterprise  | Sob consulta| Infinity      | Infinity       | Infinity           |

# ────────────────────────────────────────────────────────────────────────────
# ERROS
# ────────────────────────────────────────────────────────────────────────────

@erro @pagamento
Cenário: Erro no provedor mostra link de suporte
Dado que o provedor retorna erro de cartão
Então vejo mensagem específica com link "Falar com suporte"

@erro @rede
Cenário: Falha de rede ao alterar plano preserva seleção
Dado que a requisição falha
Então o modal mantém o plano selecionado e posso retry
