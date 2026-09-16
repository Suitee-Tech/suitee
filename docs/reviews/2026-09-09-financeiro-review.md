Review de `/financeiro` — 09/09/2026

O fechamento econômico da operação consultada é consistente, mas os relatórios por período omitem os movimentos do último dia. Há também inconsistências de paginação, filtros, estados de erro e exportação que impedem tratar todas as telas como representações equivalentes da mesma carteira.

**Escopo e evidência**

- Navegador: painel e recebimentos inspecionados na sessão local existente. Ao abrir Comissões, a aplicação permaneceu em “Carregando acessos...”, inclusive após recarregar; a inspeção visual das demais áreas ficou pendente. Essa observação não estabelece a causa do bloqueio.
- Código: rotas e componentes de Painel, Operações, Recebimentos, Comissões, Repasses, Contas, Conferência e Ordens de pagamento; serviços de consulta e agregações dos relatórios.
- Banco local: consultas em transações `READ ONLY`, limitadas à empresa e à operação identificada na tela. Nenhum registro financeiro foi alterado.
- Testes existentes: 4 arquivos / 9 testes passaram, em execução serial. Foram verificados EconomicResults, FinancialPositionCard, ConciliacaoSection e RepassesSection. Essa cobertura não reproduz os defeitos de datas, paginação, concorrência e exportação descritos abaixo.
- Revisão do estado atual do checkout, sem implementação de correções.

**1. [P1] A data final exclui os movimentos do próprio dia — confirmado na tela, no código e no banco**

No painel, a receita própria do mês era R$ 67.800,00 e as comissões distribuídas eram R$ 40.680,00; DRE e fluxo de caixa, de 01/09 a 09/09, mostravam zero. O recebimento foi registrado em `2026-09-09T15:00:00Z`; as duas comissões e o repasse também foram liquidados em 09/09.

O frontend envia `to=2026-09-09`. O parser transforma essa data em `2026-09-09T00:00:00Z`, e o repositório aplica `BETWEEN`. Uma consulta ao registro real confirmou: fora do intervalo atual, dentro de um intervalo que inclui o dia 09 inteiro. Os KPIs usam outro limite temporal e incluem os mesmos movimentos.

Correção indicada: definir a convenção de fuso e de intervalo para todos os relatórios; para uma data final civil inclusiva, consultar até o início do dia seguinte com limite exclusivo. Cobrir recebimentos, despesas, repasses e estornos nas fronteiras do período.

Fontes: [parser do intervalo](/Users/macbookair/toca/toca-financial/internal/handlers/financial_report_handler.go:192), [filtro da receita](/Users/macbookair/toca/toca-financial/internal/repositories/financial_report_postgres.go:556), [filtro do caixa](/Users/macbookair/toca/toca-financial/internal/repositories/financial_report_postgres.go:632), [período enviado](/Users/macbookair/toca/toka/src/shared/pages/FinanceDashboard.tsx:23).

**2. [P1] As telas truncam a carteira em limites diferentes sem indicar incompletude — confirmado no código**

Operações carrega somente a primeira página de até 200 registros por origem; Comissões busca 500; Ordens de pagamento busca 100. As respostas seguintes não são percorridas e os totais de paginação são descartados. A filtragem e os agrupamentos de Operações ocorrem depois desse corte. Com mais registros, pendências antigas desaparecem da busca e os totais podem divergir do painel, cujas agregações consultam a carteira no banco. A amostra atual, pequena, não reproduz esse cenário de volume.

Correção indicada: paginação explícita com filtros e totais no servidor, ou carregamento completo controlado antes de apresentar totais globais; nunca apresentar um lote parcial como carteira completa.

Fontes: [consultas de Operações](/Users/macbookair/toca/toka/src/shared/queries/lancamentos.ts:55), [consulta de Comissões](/Users/macbookair/toca/toka/src/shared/pages/Finance/ComissoesTab.tsx:119), [consulta de Ordens](/Users/macbookair/toca/toka/src/shared/components/PayoutOrderTable.tsx:52).

**3. [P2] A troca de período pode exibir uma resposta antiga sob filtros novos — confirmado no código**

`refreshPeriod` não cancela nem identifica requisições. Se a consulta de A terminar depois da consulta de B, A sobrescreve DRE e caixa, embora os controles permaneçam em B. Se B falhar, o código mantém os dados de A e retira o indicador de carregamento; o aviso é apenas um toast. A mesma implementação não valida previamente um intervalo customizado invertido.

Correção indicada: aceitar apenas a resposta da seleção vigente, vincular dados à chave do período e mostrar erro persistente ou identificação explícita dos dados anteriores.

Fonte: [refreshPeriod](/Users/macbookair/toca/toka/src/shared/pages/FinanceDashboard.tsx:82).

**4. [P2] O PDF pode ser de outro proprietário ou período em relação ao extrato exibido — confirmado no código**

Após gerar o extrato de A, alterar proprietário, mês ou ano não invalida o resultado na tela. “Baixar PDF” usa os valores atuais dos campos, em vez dos parâmetros que geraram o extrato apresentado. Assim, a prévia de A pode acompanhar um download de B, sem uma nova geração. O saldo atual também permanece em estado separado e pode conservar o saldo anterior se sua nova consulta falhar.

Correção indicada: guardar os parâmetros do extrato gerado e usá-los na exportação, ou invalidar resultado e download quando os campos mudarem; limpar/vincular o saldo ao proprietário consultado.

Fonte: [geração e download](/Users/macbookair/toca/toka/src/shared/components/finance/OwnerStatementPanel.tsx:103).

**5. [P2] Falhas de carregamento podem parecer ausência de contas ou repasses — confirmado no código**

Contas converte cada falha de `utilityAccountService.list` em `[]` e limpa `loadError` depois de combinar os resultados. Uma falha parcial omite contratos; uma falha total aparenta uma carteira vazia. Recebimentos também ignora falhas de invoices. Repasses e Conferência não consomem os erros de suas fontes no FinanceContext: o toast temporário não deixa indicação persistente de que a tabela está incompleta ou desatualizada.

Correção indicada: distinguir vazio confirmado, carregamento, falha total, falha parcial e dados anteriores; expor tentativa de recarregamento e impedir que totais incompletos pareçam conclusivos.

Fontes: [Contas](/Users/macbookair/toca/toka/src/shared/pages/Finance/ContasSection.tsx:94), [Recebimentos](/Users/macbookair/toca/toka/src/shared/pages/CobrancasPage.tsx:61), [Repasses](/Users/macbookair/toca/toka/src/shared/pages/RepassesPage.tsx:27), [Conferência](/Users/macbookair/toca/toka/src/shared/pages/ConciliacaoPage.tsx:19).

**6. [P2] Busca e totais de Comissões não acompanham o contexto apresentado — confirmado no código**

A busca sugere “corretor”, mas compara somente IDs, papel e identificadores do negócio/contrato; o nome resolvido e exibido do corretor não entra no texto pesquisável. Além disso, os cards calculam os valores sobre `items`, enquanto a tabela usa `filtered`. Selecionar um corretor ou intervalo reduz as linhas, mas deixa os cards globais sem indicar essa diferença de escopo. O intervalo usa criação da comissão, não sua data de pagamento.

Correção indicada: incluir nomes resolvidos na pesquisa, aplicar o mesmo universo aos cards ou rotulá-los como globais, e explicitar a base temporal dos filtros.

Fonte: [filtros e KPIs](/Users/macbookair/toca/toka/src/shared/pages/Finance/ComissoesTab.tsx:159).

**Ajustes de interface observados ou identificados no código**

- A navegação lateral chama as áreas de “Lançamentos” e “Conciliação”; a navegação interna usa “Operações” e “Conferência”. Unificar os nomes para reduzir a impressão de áreas distintas.
- O painel repete os destinos no menu lateral, na navegação horizontal e em sete cards grandes antes dos indicadores. Na captura desktop, os primeiros valores ficam na borda inferior da área visível. Priorizar os números e compactar os atalhos.
- “Contratos ativos” consulta apenas `financial.rentals` ativos. A amostra mostrou zero e o banco confirmou ausência de rentals; o rótulo deveria explicitar “Locações ativas” para evitar interpretação como total de contratos de venda e locação.
- A categoria `SALE` aparece literalmente em Recebimentos. A coluna genérica “Data” mostra o vencimento (14/09), embora o recebimento tenha ocorrido em 09/09. Localizar a categoria e distinguir “Vencimento” de “Recebido em”.
- “Período custom”, datas ISO na DRE e percentual `0.0%` não seguem a mesma apresentação brasileira dos valores monetários.
- A descrição de Ordens de pagamento fala em cobertura pelos aluguéis apesar de incluir comissões, repasses e royalties; a descrição de Contas fala em débito automático. Conferir esses textos contra os limites reais de registro e liquidação manual já explicitados no painel.

**Fechamento da amostra**

| Componente | Valor confirmado |
|---|---:|
| Recebimento bruto | R$ 1.130.000,00 |
| Repasse processado | R$ 1.062.200,00 |
| Receita própria indicada no painel | R$ 67.800,00 |
| Comissões pagas: R$ 13.560,00 + R$ 27.120,00 | R$ 40.680,00 |
| Recebimento menos repasse e comissões | R$ 27.120,00 |
| Caixa contábil indicado no painel | R$ 27.120,00 |

O saldo derivado desses movimentos coincide com o painel. Isso valida o fechamento da amostra, não equivale a conciliação bancária nem a validação de toda a carteira. O defeito principal confirmado está no recorte temporal dos relatórios, e não em uma duplicação de valores dessa operação.

Prioridade recomendada de implementação: corrigir o intervalo temporal; garantir completude das consultas; vincular resultados e exportações aos filtros; tornar falhas visíveis; uniformizar pesquisa e apresentação. A validação visual integral permanece pendente pela interrupção de carregamento de acessos descrita no escopo.
