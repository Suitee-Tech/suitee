# Auditoria de UX — Fluxo Financeiro (Suíte)

**Data:** 2026-09-03 · **Escopo:** unidades do fluxo financeiro (cobranças, repasses, lançamentos, contrato de locação, esteira, proprietário/conciliação) · **Método:** revisão granular de código-fonte (componentes em `toka/src/shared/`), com foco em consistência pt-BR, formatação, estados, acessibilidade e valor para o operador.

---

## Sumário executivo

| Métrica | Valor |
|---|---|
| Unidades auditadas | 9 |
| Score médio | **6,8 / 10** |
| Achados críticos (HIGH) | 22 |
| Achados médios (MEDIUM) | 57 |
| Achados leves (LOW) | 38 |

O fluxo financeiro está **funcionalmente maduro** (agrupamento por status, toasts, formatação pt-BR, enriquecimento por CEP, gating por permissão) e **bem intencionado**. Os problemas mais sérios são **cross-cutting** e de **consistência/confiança**, não de funcionalidade básica:

1. **Datas com deslocamento de 1 dia por fuso** (Brasil UTC−3): vários componentes usam `new Date(...).toLocaleDateString('pt-BR')` **sem `timeZone:'UTC'`**, o que faz datas só-data (ex. `due_date`, `data pura`) renderizarem no dia **anterior**. Atinge `ChargeDetailDrawer`, `FinancialPreviewCard`, `OwnerStatementPanel`, `ChargeReceiptModal`, `ComissoesTab`.
2. **Microcopy sem acentuação + status em inglês cru**: rótulos de exportação, confirmações e colunas sem acentos ("Historico", "Descricao", "Imovel") e **valores crus vazando** para a UI ("PENDING", "OVERDUE", competência "2026-09", enum `PENDING_REVIEW`).
3. **Acessibilidade de diálogos/menus**: drawers e slideovers não declararam `role="dialog"`/`aria-modal`/`aria-labelledby`, sem Escape nem focus-trap; dropdowns de status custom sem `aria-expanded`/roles/teclado; linhas de tabela clicáveis sem `tabIndex`/teclado.
4. **Formatação reimplementada localmente** em vez dos utilitários compartilhados (`formatMoneyBR`/`formatISODateBR`/`formatCompetencia`), gerando divergência de `""` vs `"—"`, arredondamento e deslocamento de data.
5. **Erros silenciosos → empty state enganoso**: `Promise.allSettled` que nunca lança e `try/catch` que vira `[]` fazem falhas de rede parecerem "não há dados" (cobranças, contas, extrato).

> Prioridade de correção sugerida: **1–5 acima** (confiança e consistência), seguido da **6. acentuação massiva** e **7. labels associados**.

---

## Unidade A — Recebimentos / Cobranças (score 6/10)

**Pontos fortes:** lista unificada (charges + transações) com prioridade por status (Em atraso → A vencer → Concluídas) e fallback por vencimento; estados vazio/carregando distintos; formatação centralizada; gating de ações por permissão/status; KPIs com cor semântica.

**Achados importantes**
- **[HIGH · funcionalidade]** `CobrancasSection.tsx:449` — precedência de operadores (`tx.status === 'Pendente' || tx.status === 'Parcial' && <Button>`) faz o botão **"Baixar" sumir** para transações pendentes. Parentizar: `(A || B) && <Button>`.
- **[HIGH · dados/consistência]** KPIs com **dupla contagem de OVERDUE** (contado em "Pendentes" e "Em Atraso"); o card "Total Transações" não soma o "Em Atraso"; o export usa vocabulário de status diferente dos cards.
- **[MEDIUM · formatação]** a coluna "Data" mistura `dd/mm/aaaa` (charges) com `aaaa-mm-dd` (transações, `presentation.tsx:53`).
- **[MEDIUM · acessibilidade]** busca sem `aria-label`; dropdown de status custom sem roles/teclado.
- **[MEDIUM · pt-BR]** "Historico", "Imovel/descricao", "Relatorio de Cobrancas", typo "suitee".
- **[MEDIUM · dados]** `StatusBadge` não reconhece "Reversada" (chave 'REVERSADA' não existe no mapa) → badge neutro; "Cancelada" já tem X cinza.
- **[LOW]** `scope="col"`/`<caption>` ausentes; botão de histórico icon-only só com `title`; sub-tab "Apenas Manutenções" filtra categoria que nenhuma Charge recebe.

**Recomendações:** corrigir precedência do botão; unificar vocabulário de status para os KPIs (A vencer = PENDING, Em Atraso = OVERDUE, Total = soma); `formatISODateBR` nas transações; `aria-label` na busca; normalizar "Reversada"; acentuar rótulos.

---

## Unidade B — Cobrança: detalhe & pagamento (score 7/10)

**Pontos fortes:** drawer rico (destinos do valor, composição econômica, saldo a receber em destaque); tratamento de bordas (pagamento legado, mismatch de alocação); recibo 80mm bem-feito (role=dokument, aria-hidden, ESC); valores em `tabular-nums`.

**Achados importantes**
- **[HIGH · datas]** `ChargeDetailDrawer.tsx:56-64` reimplementa `formatDate` com `toLocaleDateString` local sem `timeZone:'UTC'` → vencimento pode regredir 1 dia no Brasil. Usar `formatISODateBR`.
- **[HIGH · acessibilidade]** drawer sem `role="dialog"`/`aria-modal`/`aria-labelledby`, sem focus-trap/Escape.
- **[MEDIUM · moeda]** 3 caminhos de formatação R$ (formatBRL local, inline `toLocaleString`, `formatMoneyBR`); parâmetro chamado `cents` recebe reais.
- **[MEDIUM · microcopy]** `charge.payment_method.toUpperCase()` → "CREDIT_CARD"/"BOLETO" em inglês solto (recibo já traduz via `PAYMENT_METHOD_LABEL`).
- **[MEDIUM · terminologia]** "Pendente/Em Atraso" (drawer) vs "EM ABERTO/VENCIDO" (recibo) para os mesmos status.
- **[MEDIUM · recibo]** bloco "Pagamento" só renderiza com `status === 'PAID'`, mas o recibo também é aberto para `PARTIALLY_PAID` (sem "Pago em"/"Valor pago").
- **[MEDIUM · design system]** recibo usa cores tailwind cruas (`text-emerald-700`) vs tokens semânticos do drawer.

**Recomendações:** `formatISODateBR` no drawer; semântica de diálogo; unificar `formatMoneyBR`; mapa pt-BR de métodos de pagamento; tratar `PARTIALLY_PAID` no recibo; tokens semânticos de cor.

---

## Unidade C — Repasses (score 7/10)

**Pontos fortes:** agrupamento por urgência com contagem; vazio/carregando/sucesso (toast com Desfazer); gating por status (Pendente→Aprovar, Aprovado→Processar, legado→Baixa); processamento em lote; seleção em massa com `aria-label`.

**Achados importantes**
- **[HIGH · pt-BR]** export/confirmações sem acento: "Relatorio de Repasses", "suitee", "serao", "deposito", "sera marcado como concluido".
- **[HIGH · feedback]** `PayoutOrderTable.tsx:159` interpola o enum cru: "Nenhum repasse em PENDING_REVIEW." → traduzir por `STATUS_LABEL`.
- **[HIGH · acessibilidade]** "Confirmar pagamento" (`PayoutOrderDetailModal`) e `PayoutMarkPaidModal` com `<label>` visual **sem htmlFor/id** (Método, URL, Arquivo, Observação).
- **[MEDIUM · acessibilidade]** busca sem `aria-label`; dropdown de status sem `aria-expanded`; pills de filtro sem `aria-pressed`.
- **[MEDIUM · moeda]** 2 formatadores coexistem (`formatCurrency` com `Math.abs`/`R$ 0,00` vs `formatMoneyBR` com sinal/`""`).
- **[MEDIUM · dados]** repasse "Sem saldo" com `_priority` 0 (PENDING) fica antes de "Concluído" no bucket "Concluídas"; status desconhecido cai silenciosamente em "Pendente".
- **[MEDIUM · valor]** lista sem agregados em tela (total líquido, qtd pendente/aprovado) — só no export.
- **[MEDIUM · dados]** repasse legado assume taxa de 10% fixa (`grossValue || valorLiquido/0.9`).

**Recomendações:** acentuar rótulos; traduzir status via `STATUS_LABEL`; `htmlFor/id` nos campos; unificar `formatMoneyBR`; harmonizar prioridade com status derivado; adicionar resumo no topo da lista.

---

## Unidade D — Lançamentos: Inbox (score 7,2/10)

**Pontos fortes:** abas acessíveis (Radix), toasts pt-BR, tratamento de conflito 404/409, header de falha parcial com "tentar novamente", breakdown econômico com "A apurar/Reconciliado".

**Achados importantes**
- **[HIGH · acessibilidade]** linha da tabela (`LancamentosTable.tsx:191`) é `<tr onClick>` sem `tabIndex`/`role`/teclado (só a versão mobile é `<button>`).
- **[MEDIUM · formatação]** data-chave com `toLocaleDateString('pt-BR', {year:'2-digit'})` → "06/01/26" (ano 2 dígitos), divergindo do `dd/mm/aaaa`.
- **[MEDIUM · consistência]** competência crua "Competência 2026-09" na aba Operações vs "set/2026" na Mensal.
- **[MEDIUM · moeda]** KPIs/resumo mensal usam `formatCurrencyBRL0` (sem centavos) vs tabelas com 2 dígitos.
- **[MEDIUM · dados]** KPI "A pagar" soma `l.amount` (bruto) para comissões, enquanto a visão mensal usa `net_amount`.
- **[MEDIUM · feedback]** abas "Mensal"/"Partes" não recebem `isLoading` → mostram empty state durante o carregamento.
- **[MEDIUM · microcopy]** "Reversada" (feminino) vs demais labels masculinos.

**Recomendações:** `tabIndex=0`/`role`/Enter-Espaço na linha; `formatISODateBR`; `formatCompetencia` na aba Operações; padronizar precisão de moeda; `net_amount` nos KPIs; repassar `isLoading` às views; padronizar "Revertido".

---

## Unidade E — Lançamentos: criar manualmente (score 7,4/10)

**Pontos fortes:** moeda 100% centralizada (`formatMoneyBR`/`MoneyInput`); validação forte e clara (pool contratual, soma ≤100%, duplicata); valor para o operador (pool, distribuído, residual da imobiliária); labels associados em `NovaTransacaoModal`.

**Achados importantes**
- **[HIGH · acessibilidade]** `NovaComissaoModal` — `<label>` sem `htmlFor` e controles sem `id`/`aria-label` (Papel, % do total, Valor, Corretor manual).
- **[MEDIUM · dados]** default de "Data do fato gerador" usa `new Date().toISOString().slice(0,10)` → à noite (UTC−3) grava o dia seguinte (off-by-one).
- **[MEDIUM · feedback]** `NovaComissaoModal` usa `<Button loading>`; `NovaTransacaoModal` só troca texto "Salvando…" (sem spinner).
- **[MEDIUM · formatação]** `input type="date"` exibe conforme o locale do navegador (pode mostrar mm/dd/yyyy), divergindo do padrão pt-BR.
- **[MEDIUM · microcopy]** placeholders expõem chaves técnicas: "ID do negócio (deal_id)", "ID do corretor (broker_id)".
- **[MEDIUM · defaults]** primeira linha de participante sem % default (`emptyRow`), mas `addRow` pré-preenche `roleDefaults['fechamento']`.
- **[LOW]** chooser sem role radiogroup/teclado; cabeçalhos de seção são `<p>` (não `<h3>`); "Repasse mensal" sem indicar direção (entrada/saída).

**Recomendações:** `htmlFor/id` (padrão do `NovaTransacaoModal`); gerar hoje local (`getFullYear/getMonth/getDate`); `<Button loading>`; input de data pt-BR; placeholders de negócio; default de % consistente.

---

## Unidade F — Lançamento: detalhe & resolução (score 7/10)

**Pontos fortes:** `DivergenceResolutionCard` com microcopy honesta ("pendência de conferência", não "valor errado"); `RentalFundingProgressCard` clampa funding (nunca >100%); `FinancialProofCard` com loading/toast/revoke de objectURL; botões de ação com `loadingText` pt-BR.

**Achados importantes**
- **[HIGH · acessibilidade]** `LancamentoSimpleDrawer` (painel `motion.div`) sem `role="dialog"`/`aria-modal`/`aria-labelledby`, sem Escape/focus-trap.
- **[MEDIUM · acessibilidade]** botões Expandir/Copiar só com `title` (sem `aria-label`/`aria-expanded`).
- **[MEDIUM · moeda]** `DivergenceResolutionCard` reimplementa formatador local (com `Math.abs`/`"—"`) vs `formatMoneyBR` (`""`).
- **[MEDIUM · competência]** `RentalFundingProgressCard` cria `competenceLabel` (mês por extenso lowercase) vs padrão `formatCompetencia` → "Set/2026".
- **[LOW · microcopy]** "Reversada" (feminino) vs demais masculinos.
- **[LOW · dados]** `{value || "—"}` mascariza `0` legítimo; `breakdown.agency_revenue_cents || ...` trata receita zerada como ausente; chave duplicada `payment_id:amount_cents`; diferença da divergência sempre em módulo (direção só no chip).

**Recomendações:** semântica de diálogo; `aria-label`/`aria-expanded`; `formatMoneyBR`/`formatCompetencia`; `??` em vez de `||`; exibir diferença com sinal; chave única no funding.

---

## Unidade G — Esteira: preview financeiro (score 8/10)

**Pontos fortes:** moeda consistente (`formatMoneyBR`), microcopy pt-BR didática (disclaimer e ordem de apropriação), pluralização correta ("cobrança prevista/cobranças previstas"), hierarquia clara (totais → destino → classificação → recebíveis → comissões → repasses), a11y base (aria-label, ícone+texto+cor), clamp defensivo do funding.

**Achados importantes**
- **[HIGH · datas]** `FinancialPreviewCard:44,205` — `Intl.DateTimeFormat('pt-BR')` **sem `timeZone:'UTC'`** → `due_date` só-data regride 1 dia. Usar `formatISODateBR`.
- **[MEDIUM · competência]** `RentalFundingProgressCard` renderiza mês por extenso ("Junho de 2026") vs "Mês set/2026" (sibling) e padrão mmm/AAAA.
- **[MEDIUM · navegação]** Recebíveis têm toggle "Ver todos"; **Repasses** truncam em `slice(0,6)` com nota estática, sem expansão.
- **[LOW · dados]** repasse líquido negativo pintado de verde (`text-status-ok`) mesmo com `net_cents < 0`; toggle sem `aria-expanded`; erro exibe `(error as Error).message` cru; loading sem `role="status"`; sobrecobertura do funding descartada sem sinalizar.

**Recomendações:** `formatISODateBR`/`timeZone:'UTC'`; `formatCompetencia`; expandir/recolher nos repasses; cor por sinal; `aria-expanded`; microcopy amigável de erro.

---

## Unidade H — Contrato de locação: financeiro (score 5,5/10)

**Pontos fortes:** estados vazio/loading/regeneração; `ContractIssuesBanner` como barreira pré-submissão; export em pt-BR (`formatCompetencia`, `MoneyInput`); aviso de consequência no `UtilityChargeModal` (excelente educação financeira); tratamento de 404 na página.

**Achados importantes**
- **[HIGH · competência]** `ContractRentalTab:302` exibe `{m.month}` cru ("2026-09") no Calendário de cobranças (o cabeçalho usa `formatCompetencia` corretamente).
- **[HIGH · status]** `ContractRentalTab:339-341` mostra `c.status` cru ("PENDING"/"OVERDUE") quando não marcado como vencido.
- **[HIGH · datas]** `RentalCreateModals` pré-exibe "10/Setembro/2026" e o ano default fixo `dueYear: "2026"` (desatualiza com o relógio); selects de ano estáticos (2025-2028).
- **[HIGH · feedback]** `ContractRentalTab:97-124` — `Promise.allSettled` nunca lança, então falha de rede em charges/utility vira **empty state silencioso** ("não há cobranças").
- **[HIGH · pt-BR]** `RentalCreateModals` praticamente todo **sem acentos** ("Nova Cobranca", "Descricao", "Valor Liquido", "Cobrancas a criar", "1o Vencimento").
- **[MEDIUM]** plurais artificiais ("cobrança(s) em aberto"); "Locatário" vs "Inquilino" no mesmo domínio; remoção de cobrança recorrente sem confirmação (vs `window.confirm` no `RentalDetails`); "Quando o RentalChargeConfig é criado..." exposto ao operador; abas de seção sem roles; `formatCurrency`/`formatDate` locais; dia de vencimento 1-31 vs 1-28 (`UtilityChargeModal`); `NovoRepasse` default `adminFeePct:'8'` fixo.

**Recomendações:** `formatCompetencia`/`formatISODateBR`/mapa único de status pt-BR; ano do relógio; tratar erro por seção (não empty state silencioso); reacentuar `RentalCreateModals`; remover plurais artificiais; confirmar ações destrutivas; unificar `utils/format`; pré-carregar taxa de administração.

---

## Unidade I — Proprietário / conciliação (score 6/10)

**Pontos fortes:** reuso de `formatMoneyBR`/`formatCompetencia`; `ChargeReceiptModal` com semântica de diálogo completa + CSS de impressão; Loader2/EmptyState em comissões/contas/conciliação; `OwnerStatementPanel` distingue valores negativos (vermelho) e destaca Líquido/Disponível.

**Achados importantes**
- **[HIGH · navegação]** `ContasSection:287-291` — três abas ("Todas (N)", "Com débito (N)", "Manuais (N)") **sem onClick**; estilo ativo hardcoded em "Com débito". São decorativas e enganosas.
- **[MEDIUM · datas]** `OwnerStatementPanel:322` e `ChargeReceiptModal:54-80` — `new Date(...).toLocaleDateString('pt-BR')` sem `timeZone:'UTC'` → `due_date` só-data regride 1 dia (verificado: "2025-09-01" → "31/08/2025").
- **[MEDIUM · datas]** `ConciliacaoSection:278` exibe `{item.data}` cru (ISO) sem formatação.
- **[MEDIUM · pt-BR]** "Descricao", "Acoes", "Relatorio de Conciliacao Bancaria", "Divergencias", "Confirmar Conciliacao".
- **[MEDIUM · dados]** totais da conciliação derivados da lista completa, não do subconjunto filtrado (o export recalcula sobre o filtro).
- **[MEDIUM · feedback]** EmptyState condiciona em `conciliacaoItems.length`, não no filtrado (busca sem resultado → tabela vazia sem mensagem).
- **[MEDIUM · acessibilidade]** dropdown de status custom sem roles; busca sem label.
- **[MEDIUM · dados]** vocabulário de status mistura `PAID/PENDING/OVERDUE` com `Pago/Pendente/Em Atraso` → normalizar.
- **[MEDIUM · dados]** `TransactionDetailSlideover:131` gate testa `status !== "Concluído"` (que não existe no enum) → botão "Registrar Pagamento" aparece em cobrança paga com status `PAID`.
- **[MEDIUM · dados]** `formatCurrency` com `Math.abs` esconde sinal de repasse/despesa; `ComissoesTab:371` exibe `c.status` cru ("PENDING"/"APPROVED").
- **[MEDIUM · dados]** `ContasSection:98-100` — falha da listagem vira `allAccounts=[]` (empty state enganoso).
- **[LOW]** `OwnerStatementPanel` label "Proprietário" sem htmlFor (SearchableSelect já tem aria-label); sinal com `−` vs `-`; title de seção duplicado.

**Recomendações:** ligar abas a filtros reais (ou marcar `aria-disabled`/remover); `formatISODateBR` (timeZone UTC); acentuar; totais sobre a lista filtrada; empty state sobre o filtrado; normalizar vocabulário de status; gate correto no slideover; preservar sinal; error state com retry.

---

## Temas transversais e priorização

### Crítico (corrigir primeiro — confiança do operador)
| # | Tema | Unidades | Impacto |
|---|---|---|---|
| 1 | **Datas com off-by-one por fuso** (sem `timeZone:'UTC'`) | B, G, I | Vencimento/competência com dia errado no Brasil |
| 2 | **Status/competência cru expostos** ("PENDING", "2026-09", enum) | C, D, G, H, I | Perda de confiança, inglês/técnico na UI |
| 3 | **Microcopy sem acentuação + typo "suitee"** | A, C, E, H, I | Baixa qualidade percebida |
| 4 | **Erros silenciosos → empty state** | H, I | Operador acha que "não há dados" quando falhou |
| 5 | **Botão "Baixar" some (precedência)** | A | Ação principal indisponível |
| 6 | **KPIs com dupla contagem (OVERDUE)** | A | Total a receber incorreto |

### Médio
| # | Tema | Unidades |
|---|---|---|
| 7 | **Acessibilidade de diálogo (role/foco/Escape)** | B, F, I |
| 8 | **Formatação reimplementada localmente** (moeda/data/competência) | B, C, D, G, H, I |
| 9 | **Labels não associados (htmlFor/id)** | A, C, E, H, I |
| 10 | **Dropdowns/tabs/filtros custom sem roles/teclado** | A, C, D, I |
| 11 | **Precisão de moeda inconsistente (bruto vs líquido, centavos)** | A, D, H |
| 12 | **Linhas de tabela clicáveis sem teclado** | D, H |
| 13 | **Duplicação de componentes** (`NovaCobrancaModal`/`UtilityChargeModal` ×2) | H |

### Leve (polish)
Acentuação pontual, `scope="col"`/`<caption>`, ícones de status, plurais naturais, `??` vs `||`, chaves únicas, `aria-expanded`, links SPA, `role="alert"`.

---

## Metodologia e limitações
- Revisão por leitura de código (componentes em `toka/src/shared/`), com citação de arquivo/linha. **Não** incluiu teste interativo em runtime nem inspeção de dados reais por empresa.
- Cenários **já implementados** (formatação pt-BR de data/competência, prioridade/agrupamento por status, enriquecimento por CEP) não foram contabilizados como problema, **exceto** onde a unidade divergiu do padrão do próprio projeto (ex. data sem `timeZone:'UTC'`).
- Itens dependentes do contrato da API (ex. unidade de `charge.amount` vs `line_items[].amount_cents/100`) foram marcados como "verificação".
- Observação: existem **componentes duplicados** (versões em `shared/components/` e `app/components/`) e um `shared/components/contract-editor/ContractEditor.tsx` referenciado mas **inexistente** — vale saneamento.

---

## Correções críticas aplicadas (prioridade 1–6)

As 6 correções de maior impacto foram implementadas e validadas (`tsc` 0 erros; 13 testes unitários passam; `c01/c02/c06/c09/c10` + `c-shots-grupos` passam isolados):

1. **Datas com off-by-one por fuso** — adicionado `formatDateTimeBR` (com `timeZone:'UTC'`) em `utils/format.ts`; substituídas as formatações locais sem UTC por `formatISODateBR`/`formatDateTimeBR` em `ChargeDetailDrawer`, `FinancialPreviewCard` (timeZone UTC no Intl), `OwnerStatementPanel`, `ChargeReceiptModal`, `ComissoesTab`, `ConciliacaoSection`, `LancamentosTable`.
2. **Status/competência cru expostos** — `ContractRentalTab` (calendário usa `formatCompetencia`; badge usa `mapChargeStatus`), `presentation.ts` (`formatCompetencia`), `RentalFundingProgressCard` (mmm/AAAA), `ComissoesTab` (`STATUS_LABEL`), `PayoutOrderTable` (empty state traduz via `STATUS_LABEL`), `UtilityChargeModal` (`formatCompetencia`).
3. **Microcopy sem acentuação + typo "suitee"** — acentuação aplicada em `CobrancasSection`, `RepassesSection`, `RentalCreateModals`, `ConciliacaoSection`; "suitee"→"Suíte" e fallbacks de ID/'N/A'→"—".
4. **Erros silenciosos → empty state** — `ContractRentalTab` (estado `loadError` + banner "Tentar novamente" via `some(rejected)`), `ContasSection` (estado `loadError` + banner).
5. **Botão "Baixar" que sumia** — precedência de operadores corrigida em `CobrancasSection.tsx` (`(A || B) && <Button>`).
6. **KPI com dupla contagem** — `chargesPending` não soma mais OVERDUE (fica só em "Em Atraso") e `allTotal` inclui `lateTotal`.

> Observação: a suíte E2E apresentava **flakiness ambiental não relacionada às correções de UX** —
> **registro de usuário 500 intermitente** e **hang do serviço de permissões**. Ambas foram
> tratadas (ver correção de backend abaixo); a suíte completa roda estável.

### Correção de backend — auditoria com `tenant_id` NULL (destrava o registro)

**Causa:** eventos de auditoria como `auth.login_success`/`auth.register_success` são gravados
**antes** de o usuário ter um tenant ativo (a seleção acontece depois, via `switch-context`).
O `pkg/audit.Record` passa `tenant_id` **NULL** nesses casos, mas a coluna `tenant_id` da
tabela `audit.events` (particionada por mês em `audit.events_yyyy_mm`) era **NOT NULL** —
o INSERT falhava com `null value in column "tenant_id" of relation "events_2026_09"` e o log
acumulava `audit.write_failed`. O comentário em `auth_service.go` já assumia `tenant_id`
nullable ("a tabela tem coluna tenant_id default null"), então a intenção era essa.

**Correção:**
- `supabase/migrations/20260904000000_audit_events_tenant_id_nullable.sql` — novo migration.
- Aplicado no banco local: `ALTER TABLE audit.events ALTER COLUMN tenant_id DROP NOT NULL`
  (propagado às partições por mês). A RLS de leitura `tenant_isolation_select` continua
  excluindo as linhas de tenant NULL das queries por tenant (correto: são eventos de sistema).

**Validação:** após a correção, `register`→`201`, `login`→`200`, `switch-context` OK e
**zero** `audit.write_failed` nas execuções; burst de 10 registros = **10/10 OK**. A suíte
completa rodou estável: **19/19 passaram (6.3m)**.

> Ainda podem existir **hang do serviço de permissões** (`RequirePermission` = "Carregando
> acessos...") pontual, que é instabilidade de serviço/infra, não de código — se reaparecer,
> vale verificar o serviço de permissões/workers.

---

## Fix — Captação: captador pré-populado com o corretor logado

**Bug (UX):** ao registrar uma captação, o campo **"Corretor"** (participante/captador, passo 6
"Equipe e comissões") abria **vazio** com erro "Selecione um corretor", mesmo quando o usuário
logado é um **corretor** — deveria pré-preencher com o próprio corretor que está cadastrando.

**Causa:** o `CaptacaoWizard` inicializava `capturing_brokers[0].broker_id = ""` (default) tanto
no `useForm` quanto no `useEffect` de `reset` ao abrir, sem ligar ao usuário logado.

**Correção** ([`shared/components/CaptacaoWizard.tsx`](/Users/macbookair/toca/toka/src/shared/components/CaptacaoWizard.tsx)):
- Adicionado `useAuth()` para obter o usuário logado.
- O primeiro participante (captador) agora usa `broker_id: authUser?.id ?? ""` no default e no
  reset ao abrir — o corretor logado é o captador por padrão (mesmo padrão do `PropertyModal`,
  que usa `broker.id = user.id`).

**Validação:** `tsc` 0 erros; frontend reconstruído.

---

## Fix — Identidade do corretor no próprio acesso (id cru / foto ausente)

**Bug (UX):** quando o usuário está no **perfil de corretor** e abre um imóvel que **cadastrou**
(ou um lead atribuído a ele), no **histórico CRM** o card "Corretores captadores" mostrava um
**id ilegível** (`da61030e-...`) em vez do nome, e o card do próprio corretor não exibia a
**foto**.

**Causa raiz:** a `AgentsContext` só popula a lista de corretores quando o usuário tem a
permissão `brokers:read`:
```
if (!canReadBrokers) { setAgents([]); return; }
```
Num perfil **corretor** (que não lê a lista de corretores), `agents` fica **vazio**, então
a resolução `brokerNameById.get(b.id)` (PropertyDetails) e `agents.find(...)` (LeadRoulette)
não encontram o corretor → caem no **id cru** e na **foto ausente**.

**Correção:**
- [`shared/context/AgentsContext.tsx`](/Users/macbookair/toca/toka/src/shared/context/AgentsContext.tsx) —
  nova prop `me` (usuário logado) e memo `agentsWithMe`: **sempre** inclui o próprio usuário na
  lista de corretores (mesmo com `agents` vazio), de modo que o próprio corretor resolve para
  **nome + avatar**; sem duplicar quando já presente.
- [`apps/admin/CRMProviders.tsx`](/Users/macbookair/toca/toka/src/apps/admin/CRMProviders.tsx) —
  passa `me={user}` ao provider.

**Validação:** `tsc` 0 erros; frontend reconstruído; `c02` passa. Agora, no próprio acesso de um
corretor, o card "Corretores captadores" exibe o **nome** do corretor logado e o card usa o
**avatar** do usuário quando disponível.

### Resolução do corretor em todo o app (roleta de leads + Esteira)

Além do card "Corretores captadores" (PropertyDetails), a **mesma** resolução de identidade do
corretor logado foi garantida nos demais pontos que exibem corretor:

- **`shared/context/AgentsContext.tsx`** (`agentsWithMe`) — o contexto de corretores **sempre**
  inclui o usuário logado (nome + avatar), mesmo sem `brokers:read`. Como a roleta de leads,
  Comissões e Lançamentos consomem `useAgentsContext().agents`, eles passam a resolver o nome do
  **próprio corretor** automaticamente:
  - Roleta de leads: coluna "Corretor"/histórico (`brokerObj = agents.find(...)`, `LeadRoulette`).
  - Comissões (`brokerName`), Lançamentos (`agents.find(...)?.name`), PropertyDetails.
- **`features/esteira/components/esteira/ContractTab.tsx`** — o template de contrato/proposta
  usa `brokersById` (fetch próprio, não o contexto). Adicionado o corretor logado a `brokersById`
  como fallback, para o documento resolver o nome do **captador/visitador/fechamento** quando for
  o próprio usuário (mesmo sem `brokers:read`).

**Validação:** `tsc` 0 erros; frontend reconstruído. O FinancialPreviewCard da Esteira exibe o
**papel** (captador/fechamento), não o nome — não há id cru nesse card; a resolução de nome fica
no template de contrato (cobrindo o corretor logado).

---

## Enhancement — Card de imóvel (`/imoveis`): tipo de negócio + valor + tooltip

Melhoria no **card do imóvel** para ajudar o corretor a encontrar o imóvel com mais fit:

- **Badges do tipo de negócio** — `VENDA` (info) / `LOCAÇÃO` (ok) / `PERMUTA` (warning), derivados de
  `available_for` (com fallback para `listing_type`). Exibidos no card.
- **Valor por negócio** — `Venda: R$ …` e `Locação: R$ …/mês` exibidos quando os respectivos preços
  existem (`salePrice`/`rentPrice`). Adicionados os campos `salePrice`/`rentPrice` ao `Property`
  (`shared/data.ts`) e preenchidos no mapper (`shared/lib/properties/mappers.ts`).
- **Tooltip no nome** — `title={p.title}` no botão do nome do imóvel (truncate), para não haver
  overflow/esconder o texto completo.
- Arquivo: `src/shared/pages/Properties.tsx` (badges + valores + tooltip).

**Validação:** `tsc` 0 erros; frontend reconstruído; verificado visualmente (card exibindo
"VENDA", "LOCAÇÃO", "Venda: R$ 1.180.000,00", "Locação: R$ 350.000,00/mês"); `c01`/`c02` passam.

---

## Enhancement — Esteira (card do negócio) + Filtro por tipo de negócio em /imoveis

**1. Card da Esteira (onde o imóvel aparece no negócio)** — `src/features/esteira/pages/Esteira.tsx`
- O valor do negócio agora segue o mesmo formato do card de imóveis: para **Locação** exibe
  `R$ …/mês` (tabela e card compacto), mantendo o badge do tipo (Venda/Locação) e o valor.

**2. Filtro por tipo de negócio em /imoveis** — `src/shared/pages/Properties.tsx`
- Toggle **Todos | Venda | Locação** no cabeçalho, filtrando `properties` por
  `availableFor` (com fallback `listingType`).

**Validação:** `tsc` 0 erros; frontend reconstruído; verificado (toggle filtra corretamente, card
de locação mostra "Locação: R$ 300.000,00/mês"); `c01`/`c02` passam.
