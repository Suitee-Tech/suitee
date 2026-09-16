# Diagnóstico de inventário do fluxo financeiro

Data: 10/09/2026. Escopo: checkout local de `/Users/macbookair/toca`.

## Conclusão executiva

O núcleo financeiro possui implementação e conexões relevantes: geração de cobranças, recebimento manual, alocação econômica, comissões, repasses, contas administradas, ordens de pagamento, razão e relatórios. Não seria correto classificá-lo como um conjunto de telas sem backend. As lacunas atuais devem ser avaliadas no acompanhamento manual, na exposição de diagnósticos internos e na uniformidade das interações de confirmação e detalhe. A ausência de movimentação bancária por gateway é uma delimitação do escopo atual, não um defeito de integração a corrigir nesta etapa.

O inventário mantém **12 itens de diagnóstico**, distinguindo achados de código, delimitações de produto e riscos ou evoluções que exigem validação adicional. As prioridades propostas são de engenharia/produto, não uma certificação contábil ou fiscal.

A revisão de 09/09 está parcialmente superada: o checkout atual já trata o último dia do período em UTC, percorre páginas, vincula respostas à seleção, invalida extratos antigos e apresenta erros persistentes em áreas anteriormente afetadas.

## Escopo de produto confirmado pelo usuário

Neste momento, **não há gateway de pagamento**. O sistema funciona como **acompanhamento financeiro por ações manuais com comprovante**: o pagamento ou recebimento ocorre externamente, e o operador registra sua confirmação e evidência no sistema.

- Saque real, transferência bancária e demais movimentações efetivas de dinheiro pelo sistema são **não implementados** e dependem de integração futura. Não devem ser apresentados como ações disponíveis nem como lacunas obrigatórias da entrega manual atual.
- “Pago”, “recebido”, “processado” ou equivalente deve significar **registrado/confirmado manualmente pelo operador**, com comprovante, sem sugerir confirmação automática do banco.
- Provisionamento, aprovação, reserva e ordem interna são etapas de acompanhamento; não executam movimentação bancária.
- A interface deve usar ações como “Registrar pagamento externo” e “Confirmar recebimento manual”, explicando a necessidade do comprovante. Se houver controles que prometam movimentação real, devem permanecer indisponíveis e identificados como integração futura.
- Completude nesta fase significa consistência dos registros, comprovantes, permissões, histórico e reflexos internos. Homologação de gateway não é critério de aceite da fase manual.

## Método e limites

- Graphify consultado com `charge transfer commission reconciliation Finance`; retornou 510 nós. O comando global não estava no PATH; foi usado `.venv/bin/graphify`. O índice wiki não está presente. O grafo foi usado apenas como orientação; as conclusões abaixo vêm do código.
- Leitura dirigida de páginas, componentes, serviços, composição de dependências e rotas do `toca-financial`, além de comparação com a revisão anterior.
- Buscas por consumidores em `toka/src`, excluindo testes para os achados de conexão ausente. Ausência nessa busca significa ausência no frontend inspecionado, não inexistência de consumidores externos.
- Nenhuma alteração de código funcional ou de registros financeiros. Não houve consulta ao banco, aplicação de migrações ou execução em navegador nesta rodada.
- Testes focados executados e discriminados ao final. Não houve execução integral das jornadas, homologação bancária ou fiscal, nem auditoria de produção.
- Arquivos em `app/`, `apps/` e `shared/` não foram contados automaticamente como funcionalidades duplicadas: a análise priorizou as implementações e seus consumidores.

Legenda: **confirmado** = evidência estática direta; **lacuna de integração** = capacidade existente sem consumidor encontrado no escopo; **risco** = cenário plausível ainda sem reprodução; **evolução** = funcionalidade adicional, não defeito comprovado. P1 = alta; P2 = média; P3 = melhoria.

## 1. Inventário por etapa

| Etapa | Implementação/conexão encontrada | Limite ou próximo ponto de prova |
|---|---|---|
| Configuração financeira | Configurações da empresa, regras de comissão, catálogo de contas e preview | Catálogo de contas é somente leitura; não equivale a editor contábil por empresa |
| Negócio/contrato → financeiro | Consumidores de eventos e serviços de ciclo de contrato | Entrega, repetição e recuperação do broker exigem prova operacional |
| Venda parcelada | `sale_billing_plan_service.go`, materialização e testes de recorrência/concorrência | Executar jornada com banco para provar persistência e repetição |
| Locação recorrente | Configuração, geração, reajuste e intermediação em serviços próprios | Provar ciclo mensal, término e reajuste com calendário real |
| Cobranças/recebimentos | `charge_service.go`, API e telas de recebimentos/baixa | Registro manual não comprova entrada no banco |
| Composição econômica | `economic_allocation_service.go`, journal e apresentação consolidada | Provar centavos e reversões em amostras reais de venda e locação |
| Repasse ao proprietário | Hook exige cobrança totalmente paga; API e modal de processamento | Processamento registra pagamento externo; modal tem inconsistências descritas abaixo |
| Comissões | Serviço, regras, detalhes, confirmação e complemento de comprovante | Política de comprovantes difere da do repasse |
| Contas administradas | `managed_bill_service.go`, rotas e `ManagedBillsPanel.tsx` com reconciliação/reversão | Evidência bancária permanece externa; integração PostgreSQL não executada nesta rodada |
| Ordens/royalties | Orquestração, rotas e consultas de payouts; royalties entram nas consultas de operações | Não confundir provisionamento de ordem com transferência bancária |
| Saque real da imobiliária | Não implementado no escopo atual; existem estruturas internas de acompanhamento | Não expor como movimentação real; gateway é evolução futura |
| Conferência operacional | Página usa charges, transfers e transactions com erros explícitos | Não consome o relatório técnico de integridade do backend |
| DRE/caixa/extrato | Serviços, telas, exportação e proteção contra respostas antigas | Convenção UTC versus dia local ainda merece decisão explícita |
| Fiscal | DIMOB e informes possuem serviços e rotas; NFS-e tem estrutura interna, mas é considerada não implementada | Bloquear NFS-e na interface e exibir “Em breve”; agregações DIMOB ignoram erros |
| Portal | Handlers de cobranças, locações, repasses e informes presentes | Paridade funcional e atualização entre admin/portal não foram executadas nesta auditoria |

Fontes de composição: [rotas e dependências](/Users/macbookair/toca/toca-financial/internal/handlers/router.go:26), [eventos](/Users/macbookair/toca/toca-financial/cmd/toca-financial/main.go:224), [gate de repasse](/Users/macbookair/toca/toca-financial/internal/services/transfer_charge_hook.go:51), [fontes de operações](/Users/macbookair/toca/toka/src/shared/queries/lancamentos.ts:49).

## 2. Achados priorizados

### FIN-01 · P1 · NFS-e não implementada — bloquear na interface e exibir “Em breve”

**Classificação de produto:** considerar a funcionalidade de NFS-e **não implementada**, conforme orientação do usuário. A estrutura interna existente não caracteriza uma emissão funcional: `IssueNfse` instancia o documento, define `NfseStatusIssued` e salva no repositório sem chamar um emissor externo; o construtor atribui um número derivado de UUID.

**Impacto:** disponibilizar a ação pode levar o usuário a interpretar um registro interno como nota efetivamente emitida.

**Ação recomendada:** bloquear os controles de emissão de NFS-e na interface e apresentar a indicação **“Em breve”**. Caso a área continue acessível por navegação ou link direto, mostrar um estado informativo de funcionalidade ainda indisponível, sem formulário acionável ou chamada à API de emissão. Não apresentar sucesso de emissão nem oferecer o registro interno como nota autorizada.

**Aceite:** os pontos de entrada de NFS-e exibem “Em breve”; nenhuma interação da interface dispara emissão; o acesso direto à área mantém o bloqueio. A liberação futura depende da implementação e validação da integração com o emissor. Este diagnóstico recomenda o bloqueio; não o implementa.

Evidências: [serviço](/Users/macbookair/toca/toca-financial/internal/services/fiscal_service.go:205), [número local](/Users/macbookair/toca/toca-financial/internal/domain/fiscal/fiscal.go:37).

### FIN-02 · P1 · DIMOB ignora falha de agregação — confirmado

`GetDimobStatus` e `GenerateDimob` descartam os erros de `CountChargesByYear` para locação e venda. A geração segue usando os valores retornados, inclusive podendo gravar status pronto sem que as consultas tenham sido bem-sucedidas.

**Impacto:** falha de consulta pode parecer ausência de operações ou total incompleto. Não foi observado um documento real incorreto nesta rodada.

**Ação:** propagar falha das agregações e impedir publicação como pronto; distinguir geração de metadados de validação do arquivo.

**Aceite:** erro em uma das duas consultas interrompe a geração e mantém mensagem persistente, sem substituir um resultado válido por totais incompletos.

Evidência: [agregações e geração](/Users/macbookair/toca/toca-financial/internal/services/fiscal_service.go:112).

### FIN-03 · P2 · Relatório técnico de reconciliação sem interface conectada — lacuna de integração

Há `GET /reports/financial/reconciliation` e serviço de diagnóstico dry-run para duplicatas, órfãos, alocação e cascatas. Não foi encontrado consumidor desse endpoint em `toka/src`. A tela Conferência deriva seus dados do FinanceContext e não executa esse diagnóstico.

**Impacto:** ter uma tela de conferência não torna as verificações técnicas acessíveis ao operador.

**Ação:** integrar consulta, gravidade, origem, filtro e abertura da entidade. Correção deve usar operações canônicas auditadas; o relatório não deve alterar registros automaticamente.

**Aceite:** cada inconsistência retornada aparece com contexto e destino; falha do diagnóstico não aparece como “sem pendências”.

Evidências: [rota](/Users/macbookair/toca/toca-financial/internal/handlers/router.go:411), [serviço](/Users/macbookair/toca/toca-financial/internal/services/reconciliation_service.go:9), [página](/Users/macbookair/toca/toka/src/shared/pages/ConciliacaoPage.tsx:19).

### FIN-04 · Escopo futuro · Saque real e movimentação bancária não implementados

**Classificação de produto:** não há gateway de pagamento nesta fase. A ausência de saque real e de outras movimentações bancárias executadas pelo sistema é intencional; não deve ser tratada como falta de conexão de uma funcionalidade pronta.

O backend contém rotas de `/withdrawals` e o serviço descreve liquidação manual. Essas estruturas não comprovam a capacidade de sacar ou transferir dinheiro. Não foi encontrado consumidor frontend desse recurso na busca original, mas isso não justifica criar uma jornada de saque real agora.

**Ação recomendada:** manter a interface restrita ao acompanhamento e ao registro de operações externas com comprovante. Caso existam entradas para saque ou movimentação real, mantê-las indisponíveis e indicar dependência de integração futura. Uma eventual tela de registro manual deve declarar que apenas registra uma operação realizada externamente.

**Aceite da fase atual:** nenhuma ação promete executar saque, TED, Pix ou transferência; registros manuais mantêm comprovante, autor, data e histórico. Gateway e confirmação bancária automática ficam fora da entrega atual.

Evidências: [rotas](/Users/macbookair/toca/toca-financial/internal/handlers/router.go:560), [limite manual](/Users/macbookair/toca/toca-financial/internal/services/withdrawal_service.go:19).

### FIN-05 · P2 · Confirmação de repasse oculta centavos — confirmado

`ProcessRepasseModal` mostra `net_amount` com `formatCurrencyBRL0`, que configura zero casas decimais. A confirmação de comissão usa moeda BRL com centavos.

**Exemplo:** líquido de R$ 100,49 é mostrado como R$ 100 na confirmação. O achado é de apresentação; não há evidência aqui de alteração do valor persistido.

**Ação/aceite:** todas as confirmações monetárias mostram duas casas; conferir R$ 100,49 e R$ 100,50, inclusive em viewport estreita.

Evidências: [repasse](/Users/macbookair/toca/toka/src/shared/components/ProcessRepasseModal.tsx:132), [formatador](/Users/macbookair/toca/toka/src/shared/utils/format.ts:36).

### FIN-06 · P2 · Fechamento durante processamento não segue o mesmo padrão — confirmado

O repasse usa `Dialog open onOpenChange={() => onClose()}`, sem guarda de envio. A comissão protege `onOpenChange` com `!saving`. O botão do repasse indica submissão, mas isso não protege o fechamento pelo componente de diálogo.

**Impacto:** o operador pode perder o contexto enquanto upload/processamento continua; resultado incerto pode induzir nova tentativa. Duplicação no backend não foi demonstrada.

**Ação/aceite:** manter resultado rastreável durante a operação, bloquear descarte enquanto necessário e testar Escape, clique fora e X durante upload e confirmação.

Evidências: [repasse](/Users/macbookair/toca/toka/src/shared/components/ProcessRepasseModal.tsx:115), [comissão](/Users/macbookair/toca/toka/src/shared/components/MarkPaidCommissionModal.tsx:112).

### FIN-07 · P2 · Drawers artesanais sem contrato acessível equivalente — confirmado

`TransactionDetailSlideover`, `ChargeDetailDrawer` e `CommissionDetailDrawer` montam overlays com `motion.div`. Nesses componentes não foram encontrados papel de diálogo, `aria-modal`, tratamento de Escape ou gestão explícita de foco. Outros fluxos usam `Sheet`/`Dialog` sobre primitivas compartilhadas.

**Impacto:** semântica, foco, fechamento, empilhamento e retorno ao gatilho não têm a mesma garantia entre detalhes financeiros. O comportamento efetivo com teclado ainda precisa de reprodução em navegador.

**Ação/aceite:** migrar para primitiva compartilhada; foco entra no painel, Tab fica contido, Escape segue a política de estado e o fechamento devolve foco ao gatilho.

Evidências: [movimentação](/Users/macbookair/toca/toka/src/shared/pages/Finance/TransactionDetailSlideover.tsx:44), [cobrança](/Users/macbookair/toca/toka/src/shared/components/ChargeDetailDrawer.tsx:242), [comissão](/Users/macbookair/toca/toka/src/shared/components/CommissionDetailDrawer.tsx:119).

### FIN-08 · P2 · Erro de processamento é atribuído ao armazenamento — confirmado

Nos dois formulários de comprovante, upload e mutação financeira estão no mesmo `try`. Qualquer resposta HTTP 5xx, inclusive de `onProcess`/`onSave`, recebe mensagem de indisponibilidade do armazenamento.

**Impacto:** instrução de recuperação pode apontar a causa errada e obscurecer o resultado da mutação.

**Ação/aceite:** distinguir etapa de upload, gravação e consulta do resultado; simular 500 na mutação após upload concluído e apresentar mensagem correta, preservando evidência já enviada.

Evidências: [repasse](/Users/macbookair/toca/toka/src/shared/components/ProcessRepasseModal.tsx:96), [comissão](/Users/macbookair/toca/toka/src/shared/components/MarkPaidCommissionModal.tsx:93).

### FIN-09 · P2 · Política de comprovantes difere entre pagamentos — confirmado

Repasse exige arquivo ou URL antes de concluir. Comissão exige comprovante no modo `attach-proof`, mas permite confirmação normal sem ele. Existe fluxo posterior para resolver evidência ausente. Com o escopo confirmado de ações manuais com comprovante, a confirmação normal sem evidência é um ponto de desalinhamento a tratar.

**Ação:** exigir comprovante nas confirmações manuais, com a mesma regra na interface e no backend. Registros legados sem evidência devem aparecer como pendência de comprovante, com caminho de complemento, preservando seu histórico.

**Aceite:** nova confirmação manual sem comprovante é impedida; registros legados permitem complemento sem duplicar pagamento; testes cobrem comissão e repasse sem prova e o complemento posterior.

Evidências: [repasse](/Users/macbookair/toca/toka/src/shared/components/ProcessRepasseModal.tsx:70), [comissão](/Users/macbookair/toca/toka/src/shared/components/MarkPaidCommissionModal.tsx:54).

### FIN-10 · P3 · Hover e informação truncada dependem de `title` nativo — evolução

Há IDs, origem e contraparte truncados com `title`, além de botões de detalhe com esse atributo. Isso não padroniza atraso, aparência, suporte por foco ou alternativa em toque. Não significa que todas as ações estejam inacessíveis: algumas têm texto ou `aria-label`.

**Ação/aceite:** tooltip compartilhado para ajuda curta, nome acessível independente para ícones e detalhe clicável para informação essencial; nenhuma decisão financeira depende exclusivamente de hover.

Evidências: [linhas de lançamentos](/Users/macbookair/toca/toka/src/shared/components/lancamentos/LancamentosTable.tsx:192), [metadados da cobrança](/Users/macbookair/toca/toka/src/shared/components/ChargeDetailDrawer.tsx:394), [ação de comissão](/Users/macbookair/toca/toka/src/shared/pages/Finance/ComissoesTab.tsx:389).

### FIN-11 · P2 · Dia financeiro UTC pode divergir do dia do operador — risco

O backend agora inclui o último dia, mas declara a convenção de dia civil UTC. O dashboard também calcula presets com UTC/`toISOString`. Em São Paulo, um movimento às 22h pode pertencer ao dia seguinte em UTC.

**Ação/aceite:** decidir se o período financeiro representa UTC ou fuso da empresa e comunicar a regra; testar movimentos antes/depois da meia-noite local. Não reabrir o defeito antigo de exclusão integral do último dia: esse já foi tratado.

Evidências: [intervalo](/Users/macbookair/toca/toca-financial/internal/handlers/financial_report_handler.go:185), [presets](/Users/macbookair/toca/toka/src/shared/pages/FinanceDashboard.tsx:22).

### FIN-12 · P3 · Listagem completa resolve truncamento, mas não oferece snapshot — risco de escala

`collectPages` percorre páginas sequenciais de 100, rejeita totais variáveis e IDs repetidos. É uma proteção real. Entretanto, busca toda a carteira e não cria snapshot no servidor. Substituições simultâneas mantendo a mesma contagem ou alterações de valores entre páginas não são detectadas apenas por total/ID.

**Ação/aceite:** para grandes carteiras, oferecer filtros, agregações e paginação estável no servidor; testar inserção/exclusão concorrente com contagem constante e medir latência em volume. Não foi reproduzido total incorreto nesta rodada.

Evidência: [coletor](/Users/macbookair/toca/toka/src/shared/services/collectPages.ts:8).

## 3. Funcionalidades granulares que não devem ser presumidas como completas

| Capacidade | Diagnóstico | Critério para considerar completa |
|---|---|---|
| Liquidação bancária de repasse/saque | Não implementada; fora do escopo atual sem gateway | Na fase atual, registrar operação externa com comprovante; integração bancária é evolução futura |
| Conciliação de extrato OFX/CNAB/Open Finance | Não demonstrada na inspeção; não é pressuposto do acompanhamento manual atual | Manter Conferência identificada como operacional; importação/conciliação bancária exige escopo futuro próprio |
| NFS-e | Não implementada; bloquear na interface com “Em breve” | Manter indisponível até implementar e validar a integração com o emissor |
| Fila de integridade econômica | Backend presente; UI não encontrada | FIN-03 com vínculos e resolução rastreável |
| Saque real da empresa pela interface | Não implementado; não deve ser disponibilizado como operação real | FIN-04; acompanhamento manual com comprovante é o escopo vigente |
| Editor de plano de contas por empresa | Tela consulta catálogo; backend o descreve como read-only | Se requerido: versionamento, vigência e proteção dos lançamentos históricos |
| Resolução de legado “A apurar” | Apresentação distingue legado e exclui dos totais canônicos | Provar uma jornada assistida de vinculação/correção auditada; não tratar ocultação como resolução |
| Paridade portal/admin | Handlers presentes; E2E pendente nesta rodada | Mesmos valores, estados e evidências depois de baixa, complemento e reversão |

Fonte do catálogo: [ChartOfAccountsSection](/Users/macbookair/toca/toka/src/shared/components/finance/ChartOfAccountsSection.tsx:25) e [catálogo somente leitura](/Users/macbookair/toca/toca-financial/internal/domain/journal/chart_of_accounts.go:74). Fonte do legado: [RepassesSection](/Users/macbookair/toca/toka/src/shared/pages/Finance/RepassesSection.tsx:223).

## 4. Padrão proposto para popups, drawers e hover

| Elemento | Padrão de aceite |
|---|---|
| Detalhes extensos | Sheet compartilhado; cabeçalho com entidade, contraparte, estado e valor exato |
| Confirmação curta | Dialog compartilhado; consequência e ação inequívocas |
| Ação destrutiva/reversão | Confirmação com motivo, contexto econômico e referência à origem |
| Envio | Uma política comum de fechamento, botão em processamento e resultado recuperável |
| Comprovante | Mesmo seletor/validação; arquivo preservado; política de obrigatoriedade explícita |
| Erro | Mensagem persistente junto à etapa; toast apenas como complemento |
| Sucesso | Separar mutação concluída de falha posterior de atualização da tela |
| Valor/data | Duas casas em confirmações; datas localizadas e base temporal declarada |
| Hover | Tooltip por foco e ponteiro; informação essencial disponível por clique/toque |
| Teclado | Nome acessível, foco inicial, contenção, Escape e retorno ao gatilho |
| Painéis empilhados | Só a camada ativa recebe foco/interação; comportamento testado com modal sobre drawer |

Essa tabela é uma proposta de padronização. Os casos ainda não executados não devem ser confundidos com defeitos reproduzidos.

## 5. Achados anteriores já tratados no checkout

| Problema registrado em 09/09 | Evidência atual |
|---|---|
| Último dia inteiro excluído | Parser avança até o fim do dia UTC; FIN-11 trata uma questão diferente |
| Primeira página apresentada como carteira inteira | `financialLists`/`collectPages` e consumidores de Operações/Comissões usam paginação completa |
| Resposta antiga sobre filtro novo | `useFinancialRead` associa estado à chave e invalida efeito anterior |
| PDF de seleção diferente da prévia | `OwnerStatementPanel` vincula resultado à seleção, limpa estado e guarda download |
| Falha de Conferência apresentada como vazio | Página trata erros e carregamento das três fontes |
| Busca de comissão sem nome/cards globais | Busca inclui `brokerName`; cards agregam `filtered` |

Isso descreve correções presentes no código, não comprova implantação em produção. A revisão anterior permanece como registro histórico e não foi alterada.

## 6. Validação executada

- **Frontend: 5 arquivos, 18 testes aprovados**, em execução serial: `collectPages`, `useFinancialRead`, `OwnerStatementPanel`, `ProcessRepasseModal` e `MarkPaidCommissionModal`.
- Comando: `./node_modules/.bin/vitest run src/shared/services/collectPages.test.ts src/shared/hooks/useFinancialRead.test.tsx src/shared/components/finance/OwnerStatementPanel.test.tsx src/shared/components/ProcessRepasseModal.test.tsx src/shared/components/MarkPaidCommissionModal.test.tsx --maxWorkers=1 --fileParallelism=false`, a partir de `toka`.
- **Backend: execução focada de handlers aprovada**: `env GOCACHE=/private/tmp/toca-gocache go test ./internal/handlers -run 'Test.*(Report|Range)' -count=1`, a partir de `toca-financial`.
- Esses testes não cobrem todos os achados. Não foi acrescentado teste novo nem corrigido código neste diagnóstico.
- Permanecem sem prova nesta rodada: navegador/teclado/mobile, banco real, migrações, concorrência multiusuário, volume e paridade portal/admin. Provedor bancário/fiscal permanece não implementado/fora do escopo atual, e não constitui pendência de validação da entrega manual.

## 7. Ordem sugerida de execução

1. **Indisponibilidade de NFS-e e confiabilidade fiscal:** bloquear NFS-e na interface com “Em breve” (FIN-01) e tratar erros de agregação da DIMOB (FIN-02).
2. **Precisão e recuperação nas confirmações:** FIN-05, FIN-06, FIN-08 e alinhamento das exigências de comprovante em FIN-09.
3. **Padrão de interação:** FIN-07 e FIN-10, com prova por teclado, toque e sobreposição de painéis.
4. **Conectar o diagnóstico interno:** FIN-03, com permissões e destinos canônicos. FIN-04 permanece como escopo futuro; não implementar saque real nesta fase.
5. **Calendário e escala:** decisão FIN-11 e medição FIN-12.
6. **Fechamento de jornada:** venda parcelada e locação com pagamento parcial/total, comissões, repasse, conta administrada, reversão e comparação de operação, razão, caixa, extrato e portal.

Critério transversal: não contar duas vezes projeções do mesmo fato; não converter recursos de terceiros em receita própria; não interpretar registro manual como confirmação bancária; preservar referências, centavos e histórico nas correções.
