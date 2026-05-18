# lang: pt-BR

Funcionalidade: Relatórios
Como gestor, financeiro, operações, marketing ou auditor
Quero gerar relatórios analíticos com filtros, drill-down e exportação
Para tomar decisões orientadas por dados e prestar contas

Contexto: Acessar a página de relatórios
Dado que estou autenticado com permissão "reports:read"
E acesso "https://app.suitee.com.br/relatorios"
Então vejo as 5 abas principais:
  | aba                  |
  | Visão Geral          |
  | Vendas & Locações    |
  | Leads & Funil        |
  | Financeiro           |
  | Desempenho           |

# ────────────────────────────────────────────────────────────────────────────
# CONTROLES DO HEADER
# ────────────────────────────────────────────────────────────────────────────

@header @periodo
Esquema do Cenário: Seletor de período controla a janela analisada
Quando clico no botão "<label>"
Então o filtro de período passa para "<periodo>"
E os KPIs e gráficos recalculam com a nova janela
Exemplos:
  | label       | periodo |
  | 7 dias      | 7d      |
  | 30 dias     | 30d     |
  | 90 dias     | 90d     |
  | 12 meses    | 12m     |
  | Ano atual   | ytd     |

@header @comparacao
Cenário: Toggle "Comparar com período anterior" sobrepõe duas séries
Dado que ativo "Comparar com período anterior"
Então os gráficos exibem a série atual + série anterior para contraste
E os KPIs mostram variação % em badge ao lado

@header @exportar @admin @gestor @financeiro @operacoes @marketing @auditor
Cenário: Botão "Exportar" abre ExportReportModal
Dado que tenho permissão "reports:export"
Quando clico em "Exportar"
Então `setExportConfig()` é chamado
E o `ExportReportModal` abre com escolha de formato (PDF, Excel, CSV) e período

# ────────────────────────────────────────────────────────────────────────────
# FILTROS AVANÇADOS (ReportFilters)
# ────────────────────────────────────────────────────────────────────────────

@filtros @abrir
Cenário: Abrir filtros avançados expande painel
Dado que clico em "Filtros Avançados"
Então vejo:
  | filtro             | tipo      | valores                                              |
  | propertyTypes      | multi     | apartamento, casa, terreno, comercial                |
  | agentIds           | multi     | lista de corretores                                  |
  | dateFrom           | date      |                                                      |
  | dateTo             | date      |                                                      |

@filtros @aplicar
Cenário: Aplicar filtros recalcula KPIs e gráficos
Dado que apliquei filtro `propertyTypes = ["apartamento"]` + agente "X"
Quando confirmo
Então `hasActiveFilters(filters)` é true
E todos os KPIs e charts da aba ativa filtram pelos critérios

@filtros @reset
Cenário: "Limpar filtros" remove seleções
Dado que tenho filtros ativos
Quando clico em "Limpar filtros"
Então todos os filtros voltam ao padrão (sem filtro)

# ────────────────────────────────────────────────────────────────────────────
# ABA "VISÃO GERAL"
# ────────────────────────────────────────────────────────────────────────────

@overview @kpis
Cenário: Aba Visão Geral exibe KPIs consolidados
Dado que estou na aba "Visão Geral"
Então vejo cards com:
  | kpi                | fonte                                |
  | Total de Imóveis   | totalProperties                       |
  | Valor de Portfólio | portfolioValue (BRL)                  |
  | Preço Médio        | avgPropertyPrice                      |
  | Contratos Ativos   | activeContracts                       |
  | Total de Leads     | totalLeads                            |
  | Leads Convertidos  | convertedLeads + conversionRate %     |
  | Receita Total      | totalRevenue (paga + pendente)        |
  | Receita Atrasada   | overdueRevenue                        |

@overview @distribuicoes
Cenário: Distribuições aparecem em gráficos
Dado que estou na "Visão Geral"
Então vejo gráficos:
  | grafico                         | dados                                  |
  | propertiesByStatus              | distribuição por status (pie/bar)      |
  | propertiesByType                | distribuição por tipo                  |
  | leadsByStatus                   | distribuição por status (pipe funnel)  |

# ────────────────────────────────────────────────────────────────────────────
# ABA "VENDAS & LOCAÇÕES"
# ────────────────────────────────────────────────────────────────────────────

@sales @kpis
Cenário: Aba mostra desempenho de vendas e locações
Dado que estou na aba "Vendas & Locações"
Então vejo:
  | kpi              | descricao                             |
  | Valor de Vendas  | totalSalesValue                       |
  | Valor de Aluguéis| totalRentalValue                      |
  | Comissões        | totalCommissions                      |

@sales @charts
Cenário: Charts comparam vendas vs locações
Então vejo:
  | grafico                          | tipo       |
  | Distribuição por tipo            | PieChart   |
  | Tendência mensal                 | LineChart  |
  | Comparativo vendas vs aluguéis   | BarChart   |

# ────────────────────────────────────────────────────────────────────────────
# ABA "LEADS & FUNIL"
# ────────────────────────────────────────────────────────────────────────────

@leads @kpis
Cenário: Aba "Leads & Funil" mostra conversões
Dado que estou na aba "Leads & Funil"
Então vejo:
  | kpi                  | fonte                       |
  | Total de leads       | totalLeads                  |
  | Qualificados         | leadsByStatus["qualified"]  |
  | Convertidos          | convertedLeads              |
  | Perdidos             | lostLeads                   |
  | Taxa de conversão    | conversionRate %            |

@leads @funnel
Cenário: Gráfico de funil ilustra conversão por estágio
Então vejo um funnel chart com leads em cada estágio
E vejo a taxa de conversão por agente em tabela auxiliar

# ────────────────────────────────────────────────────────────────────────────
# ABA "FINANCEIRO"
# ────────────────────────────────────────────────────────────────────────────

@financeiro @kpis
Cenário: Aba Financeiro mostra receitas, despesas e repasses
Dado que estou na aba "Financeiro"
Então vejo:
  | kpi                   | fonte                  |
  | Receita Total         | totalRevenue           |
  | Despesas              | totalExpenses          |
  | Repasses Processados  | totalRepasses          |
  | Receita Paga          | paidRevenue            |
  | Receita Pendente      | pendingRevenue         |
  | Receita Atrasada      | overdueRevenue         |

@financeiro @charts
Cenário: Gráficos analisam fluxo financeiro
Então vejo:
  | grafico                | tipo       |
  | Revenue vs Expenses    | BarChart   |
  | Fluxo de Caixa         | AreaChart  |
  | Inadimplência          | breakdown  |

# ────────────────────────────────────────────────────────────────────────────
# ABA "DESEMPENHO"
# ────────────────────────────────────────────────────────────────────────────

@desempenho @agentes
Cenário: Performance comparativa por agente
Dado que estou na aba "Desempenho"
Então vejo tabela de agentes com colunas:
  | coluna                |
  | Agente                |
  | Leads atendidos       |
  | Deals fechados        |
  | Taxa de conversão     |
  | Tempo médio resposta  |

@desempenho @radar
Cenário: Radar chart compara agentes em múltiplas dimensões
Então vejo um RadarChart comparando até 5 agentes simultaneamente

@desempenho @appointments
Cenário: Métricas de agenda aparecem como complemento
Então vejo total de appointments, concluídos vs cancelados

# ────────────────────────────────────────────────────────────────────────────
# DRILL-DOWN
# ────────────────────────────────────────────────────────────────────────────

@drilldown @abrir
Cenário: Clicar em KPI abre painel de detalhe
Dado que estou em qualquer aba
Quando clico em um KPI
Então o "Drill-Down Panel" abre lateralmente
E mostra os dados que compõem aquele número

@drilldown @navegacao
Cenário: Drill-down permite navegar para a entidade
Dado que abri o drill-down de "Leads Convertidos"
Quando clico em um lead da lista
Então sou levado para "/leads/{id}"

# ────────────────────────────────────────────────────────────────────────────
# EXPORTAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@exportar @formatos
Esquema do Cenário: Formato do arquivo exportado
Quando seleciono "<formato>" no `ExportReportModal`
Então o arquivo é gerado nesse formato
Exemplos:
  | formato |
  | PDF     |
  | Excel   |
  | CSV     |

@exportar @periodo
Cenário: Período da exportação respeita filtros aplicados
Dado que tenho filtro de período "12 meses" + filtros avançados
Quando exporto
Então o arquivo contém apenas os dados desse recorte

@exportar @assincrono
Cenário: Exportação grande vai para fila assíncrona
Dado que o período exportado é grande
Quando inicio a exportação
Então a UI mostra "Processando exportação..."
E ao concluir, recebo notificação com link de download

# ────────────────────────────────────────────────────────────────────────────
# AGENDAMENTO
# ────────────────────────────────────────────────────────────────────────────

@agendar @admin @gestor
Cenário: Agendar relatório recorrente
Dado que estou na aba "Visão Geral" com filtros aplicados
Quando clico em "Agendar"
Então abre modal pedindo: frequência (diário, semanal, mensal), destinatários, formato

@agendar @cancelar
Cenário: Cancelar agendamento existente
Dado que tenho relatórios agendados
Quando clico em "Cancelar agendamento"
Então o agendamento é removido

# ────────────────────────────────────────────────────────────────────────────
# COMPARTILHAMENTO
# ────────────────────────────────────────────────────────────────────────────

@compartilhar @link
Cenário: Gerar link público temporário
Dado que tenho um relatório carregado
Quando clico em "Compartilhar"
Então gero link com expiração (24h, 7d, 30d)
E o link permite visualização sem login

@compartilhar @colega
Cenário: Compartilhar com colega via menção
Quando seleciono colega da empresa
Então ele recebe notificação in-app com link direto

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @bloqueios
Esquema do Cenário: Perfil sem permissão tem botão oculto
Dado que sou perfil "<perfil>"
Então o botão "<botao>" fica "<estado>"
Exemplos:
  | perfil     | botao           | estado            |
  | auditor    | Exportar        | visível           |
  | corretor   | (acesso à página)| redirecionado     |
  | cliente    | (acesso à página)| redirecionado     |
  | parceiro   | (acesso à página)| redirecionado     |

# ────────────────────────────────────────────────────────────────────────────
# ERROS
# ────────────────────────────────────────────────────────────────────────────

@erro @timeout
Cenário: Relatório com período grande pode dar timeout
Dado que o backend leva mais que o limite para responder
Então a UI mostra "Processando em segundo plano..." e migra para fila assíncrona

@erro @rede
Cenário: Falha de rede preserva filtros aplicados
Dado que a rede caiu no meio do carregamento
Quando reconecto
Então os filtros e período permanecem
E posso disparar nova geração
