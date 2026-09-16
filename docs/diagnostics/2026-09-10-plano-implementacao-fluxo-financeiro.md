# Plano de implementação — fluxo financeiro

Data: 10/09/2026. Base avaliada: `docs/diagnostics/2026-09-10-inventario-fluxo-financeiro.md` (12 achados).
Escopo de verificação: leitura direta do código em `toca-financial` (Go) e `toka` (React/TS). Nenhum arquivo funcional alterado nesta etapa.
Branch: `develop`. Último commit considerado: `02d60fe2` (reconciliação inclui charges e transfers).

---

## Parte 1 — Avaliação do diagnóstico

### Veredito geral

O diagnóstico é **tecnicamente sólido e majoritariamente correto**. Os 12 achados se sustentam no código. A conclusão executiva — de que o núcleo financeiro tem implementação real e que as lacunas são de acompanhamento manual, exposição de diagnóstico interno e uniformidade de interação — está confirmada.

Três ressalvas ao valor do documento como base de execução:

1. **Imprecisão de localização.** Nove das citações `arquivo:linha` estão deslocadas ou apontam para o construto errado. Não invalidam o achado, mas impedem uso direto como roteiro.
2. **Causa raiz subestimada em dois achados.** FIN-09 não é divergência de política de interface: existe uma configuração de tenant que **não governa nada** e o backend é inconsistente entre endpoints. FIN-11 tem um segundo defeito, vivo, que o diagnóstico não viu e que **já descarta o último dia** em um endpoint — exatamente o sintoma que o documento declara resolvido na seção 5.
3. **Blast radius subestimado em FIN-05, FIN-08 e FIN-10.** O diagnóstico descreve casos isolados; a verificação encontrou classes de defeito reincidentes (12 pontos de confirmação monetária, 3 cópias da mesma mensagem de erro, 314 atributos `title` nativos em 88 arquivos).

### Matriz de verificação por achado

| Achado | Veredito | Correção necessária |
|---|---|---|
| FIN-01 NFS-e não implementada | **Confirmado, com nuance forte** | O botão existe mas **é inerte** — dispara apenas `toast.info("Redirecionando para emissão de NFS-e...")`, sem navegação. `listNfse`/`issueNfse` são **código morto** no cliente. O card exibe badge **"Disponível"**. O backend expõe `POST /api/v1/fiscal/nfse`. |
| FIN-02 DIMOB ignora erro | **Parcialmente confirmado** | `GenerateDimob` persiste `READY` com totais zerados (`:160`, `:180`+`:185`). `GetDimobStatus` **nunca grava** — devolve 200 com total zerado, não `READY` persistido. `:146` (`Status = GENERATING`) é código morto. `GenerateInformes` **não** tem o mesmo defeito. |
| FIN-03 Reconciliação sem consumidor | **Confirmado** | Rota é `router.go:412`; caminho completo `GET /api/v1/reports/financial/reconciliation`; permissão `finance:read`. Envelope é `{"data": …}`, **não** o `response.Success` padrão. |
| FIN-04 Saque real não implementado | **Confirmado, com nuance** | Não há I/O bancário. Mas aprovar/liquidar **movimentam o razão** (equity → withdrawal_payable → cash). Com `journalService == nil` o fluxo degrada em silêncio, **sem gate de saldo**. `Settle` aceita comprovante vazio. |
| FIN-05 Repasse oculta centavos | **Confirmado, linha errada** | Chamada real em `ProcessRepasseModal.tsx:128` (não `:132`). |
| FIN-06 Fechamento sem guarda | **Confirmado** | `ProcessRepasseModal.tsx:115` descarta o argumento `next`. |
| FIN-07 Drawers artesanais | **Confirmado, linha errada** | `TransactionDetailSlideover.tsx` overlay em `:50` (não `:44`). |
| FIN-08 Erro atribuído ao armazenamento | **Confirmado** | Estágio mal atribuído é a **mutação financeira**. |
| FIN-09 Política de comprovante difere | **Confirmado — causa raiz é outra** | Ver achado novo **N-01**. |
| FIN-10 `title` nativo | **Confirmado** | Três linhas exatas. |
| FIN-11 Dia UTC | **Parcialmente confirmado** | `:185` é o *default* de `from`, não o parse. Ver achado novo **N-02**. |
| FIN-12 `collectPages` sem snapshot | **Confirmado** | Ver achado novo **N-03**. |

### Achados novos, não catalogados no diagnóstico

**N-01 · P1 · `payout_proof_required` é uma configuração que não governa nada.**
`DefaultPayoutProofReqd = true` (`tenant_financial_settings/settings.go:32`). O comentário do serviço afirma: *"o guard payout_proof_required fica na borda HTTP"* (`commission_service.go:432`). Na prática:
- `payout_order_service.go` **não lê o setting** (zero ocorrências de `settings`/`ProofRequired` no arquivo). A obrigatoriedade é hardcoded na entidade: `if proofURL == "" { return ErrProofRequired }` (`payout_order/payout_order.go:376`). O setting **não pode desligar** o requisito.
- `POST /commissions/{id}/pay` **não tem guard nenhum** (`commission_handler.go:346-370` chama `ShouldBindJSON` ignorando o erro, sem `binding:"required"`).
- `POST /transactions/{id}/settle` também não tem guard (`transaction_handler.go:292`, `omitempty`).
- O frontend **nunca consulta** `payout_proof_required` fora da própria tela de configurações.

Resultado: um controle de interface documentado como "exigir comprovante ao marcar ordem de pagamento como paga" não altera o backend, e os três caminhos de baixa manual divergem. Isto é a causa raiz real do FIN-09 e é mais grave que a formulação original.

**N-02 · P1 · `Summary` descarta o último dia do período (regressão viva do defeito de 09/09).**
`FinancialReportHandler.Summary` (`financial_report_handler.go:62-71`) chama `parseReportDate` **diretamente**, sem passar por `parseReportRange`. Portanto não aplica a regra de dia inclusivo (`:198-199`). `GET /reports/financial/summary?to=2026-09-09` filtra `due_date <= 2026-09-09T00:00:00Z`, enquanto DRE e CashFlow incluem o dia inteiro. O frontend envia datas `YYYY-MM-DD` via `toISOString().slice(0,10)` (`FinanceDashboard.tsx:24,26,53`) — o mesmo intervalo visível significa coisas diferentes por endpoint. Não há teste cobrindo `Summary` nem `parseReportDate`.

**N-03 · P2 · `collectPages` trunca em silêncio quando o servidor omite total e limit.**
`collectPages.ts:36` usa `page.meta?.limit ?? limit` (o 100 do cliente). Se o servidor limitar a 50 e não reportar `meta.limit`, a primeira página retorna 50 < 100 e a função **retorna 50 registros como se fossem completos**, sem erro. Os guardas de total e de ID duplicado não disparam. O teste existente cobre apenas o caso seguro (servidor reporta `meta: { total, limit: 50 }`).

**N-04 · P2 · Identificadores e motivo de cancelamento exibidos com zero casas decimais.**
`MarkPaidModal.tsx:87` ("Valor desta baixa") e `:88-94` (as 7 linhas de destinação econômica: imobiliária, corretor, proprietário, parceiro, tributo, outros) usam `formatCurrencyBRL0`. É a **divisão econômica do dinheiro sendo confirmado**, exibida arredondada. `:87` formata a prop `defaultAmount`, não o campo `paid_amount` editável — se o operador corrigir o valor, a tela mostra dois números diferentes.

**N-05 · P3 · `formatCurrencyBRL0` exagera valores abaixo de R$ 1 e tem semântica de nulo inconsistente.**
`formatCurrencyBRL0(0.99)` → `"R$ 1"`. `formatMoneyBR` retorna `""` para nulo, enquanto `formatCurrencyBRL` retorna `"R$ 0,00"`. `formatMoneyBR0` (`format.ts:39`) é código morto.

**N-06 · P3 · Lógica de comprovante duplicada em 4 arquivos.**
`isLikelyURL` tem 4 cópias (`ProcessRepasseModal.tsx:24`, `MarkPaidCommissionModal.tsx:26`, `MarkPaidModal.tsx:39`, `SettleLancamentoModal.tsx:26`), duas delas com comentário divergente. A mensagem de indisponibilidade de armazenamento tem 3 cópias (`ProcessRepasseModal.tsx:104`, `MarkPaidCommissionModal.tsx:93`, `MarkPaidModal.tsx:135`). `MAX_PROOF_SIZE_BYTES`, o toast de 20 MB e o bloco de input de arquivo são byte-idênticos entre os modais. `proofService.upload` é chamado por 7 componentes.

**N-07 · P3 · Evidência já enviada é órfã ao fechar o modal.**
`uploadedProof` é preservado entre tentativas (comparação por identidade de `File`), mas perdido no desmonte. Fechar o modal descarta a referência e o arquivo permanece armazenado, **sem chamada de limpeza em lugar nenhum**.

**N-08 · P3 · Erro triplicado e fechamento intencional ignorado.**
`FinanceContext.processTransfer` já emite toast (`:863`) e relança (`:864`); o modal adiciona alerta inline e um segundo toast. Em `LancamentosInbox.tsx:396-405`, 404/409 são absorvidos e `closeDrawer()` (`:399`) limpa apenas `drawerOpen`/`selectedLancamento` (`:244-247`), **não** `processingTransfer` — o modal permanece montado apesar da intenção de fechar.

### Correções de localização para uso como roteiro

| Referência no diagnóstico | Referência correta |
|---|---|
| `ProcessRepasseModal.tsx:132` (FIN-05) | `ProcessRepasseModal.tsx:128` |
| `TransactionDetailSlideover.tsx:44` (FIN-07) | overlay em `TransactionDetailSlideover.tsx:50` |
| `router.go:411` (FIN-03) | `router.go:412`; caminho `/api/v1/reports/financial/reconciliation` |
| `financial_report_handler.go:185` (FIN-11) | `:185` é o default de `from`; o comentário UTC está em `:196-197` |
| `withdrawal_service.go:19` (FIN-04) | confirmado (início do bloco de doc) |
| `toka/src/shared/components/ui/sheet.tsx` (primitivas) | **não existe**; os caminhos reais são `toka/src/shared/ui/sheet.tsx` e `toka/src/shared/ui/dialog.tsx` (Radix `@radix-ui/react-dialog`) |

### Confirmações úteis do diagnóstico

- FIN-01: a orientação de bloquear NFS-e é correta e **mais simples** do que o documento supõe — o botão já é inerte; falta remover a promessa ("Disponível", "Ir para Emissão") e o código morto.
- FIN-02: o stub de teste `fiscalRepoStub.CountChargesByYear` retorna `0, 0, nil` fixo (`fiscal_service_test.go:108-110`), portanto **nenhum teste pode capturar** o caminho de erro hoje.
- FIN-03: as verificações são **fail-closed** — qualquer erro aborta o relatório inteiro, nunca parcial (`reconciliation_postgres.go:56-63`). Isso é uma garantia a preservar.
- FIN-04: `payout_order_handler.go:155` é o **único** endpoint com `binding:"required"` no comprovante. É o padrão a replicar.
- FIN-07: as primitivas Radix já fornecem `role="dialog"`, `aria-modal`, `aria-labelledby`, portal, focus trap, Escape e retorno de foco. A migração é menor do que parece.
- FIN-10: o tooltip compartilhado já existe (`toka/src/shared/ui/tooltip.tsx`) e tem **zero consumidores** na área financeira. Atenção: `<Tooltip>` em `CashflowChart.tsx:63`, `Reports.tsx` e `RentalDetailView.tsx:384` é do **recharts**, não a primitiva.
- FIN-12: `GET /reports/financial/summary` já existe no backend e o cliente `financialReport.service.ts` **não tem** o método `summary()` — é o caminho natural para reduzir a dependência de `collectPages`.

---

## Parte 2 — Plano de implementação

### Princípios de execução

1. **Contrato antes de interface.** Os achados P1 são de semântica (o que é "pago", o que é "emitido"). Nenhum ajuste visual deve preceder a definição de backend correspondente.
2. **Uma fonte de verdade por regra.** Comprovante obrigatório, formatação monetária e validação de URL devem ter um único ponto canônico, no backend quando a regra é de negócio.
3. **Não introduzir falso rigor.** O sistema registra operações externas; nenhuma mensagem pode sugerir confirmação bancária automática.
4. **Preservar as garantias existentes.** Fail-closed da reconciliação, detecção de drift do `collectPages` e rollback por CAS do repasse não devem ser enfraquecidos por conveniência.
5. **Toda correção com teste que falha antes.** Os achados atuais não têm cobertura (FIN-02, FIN-05, FIN-06 e o caminho de mutação de FIN-08 não têm teste).

### Decisões que exigiam aval de produto

| # | Decisão | Recomendação técnica | Situação |
|---|---|---|---|
| D1 | O comprovante é sempre obrigatório na baixa manual, ou governado por `payout_proof_required`? | **Governado pelo setting**, com default `true`, aplicado nos três caminhos de baixa manual. Mantém a configuração existente útil e respeita o princípio de uma fonte de verdade. | **Implementado.** O setting passou a governar os quatro caminhos e o rótulo na tela foi atualizado para descrever o que ele realmente controla. |
| D2 | O período financeiro representa dia civil UTC ou fuso da empresa? | **Fuso da empresa**, com `America/Sao_Paulo` como default, aplicado no backend. UTC hoje impede o operador de conciliar o próprio dia. | **Implementado** como deslocamento fixo (−03) configurável por `FINANCIAL_TZ_OFFSET_MINUTES`. Fuso com horário de verão exigiria `LoadLocation` + tzdata embarcada — fica como evolução. |
| D3 | `GET /reconciliation` mantém envelope fora do padrão? | **Migrar para `response.Success`** para consistência, aceitando quebra de contrato (endpoint sem consumidor — quebra é segura hoje). | **Não implementado.** O frontend consome o envelope atual (`{"data": …}`); migrar agora só teria valor de consistência, sem consumidor legado a proteger. |
| D4 | Os três drawers migram para Radix? | **Sim**, mas um por vez, começando por `CommissionDetailDrawer` (sem teste, menor risco), validando empilhamento modal-sobre-drawer a cada passo. | **Implementado** para os três. O empilhamento modal-sobre-drawer continua sem prova em navegador real. |

### Estado da execução

Todas as fases foram implementadas em `develop`, com um commit por conjunto de achados:

| Fase | Situação |
|---|---|
| 1 — Veracidade (FIN-01, FIN-02) | Completa |
| 2 — Baixa manual (FIN-05/06/08/09, N-01/04/06/07/08) | Completa |
| 3 — Interação e diagnóstico (FIN-03, FIN-07, FIN-10) | Completa |
| 4 — Calendário e escala (FIN-11/N-02, FIN-12/N-03) | Completa, exceto a migração de telas para `summary()` |
| 5 — Fechamento de jornada | Não executada: exige banco real e navegador, fora do alcance desta sessão |

Sobre a Fase 5 e o que ela exigiria: as jornadas de venda parcelada, locação recorrente, cadeia econômica e paridade portal/admin dependem de banco real e de execução em navegador. Nada nelas foi omitido por decisão de escopo — são simplesmente inexecutáveis neste ambiente, e é por isso que o objetivo fica marcado como concluído no que era implementável, com esta lacuna registrada em vez de convertida em "feito".

Ressalvas de verificação, para não confundir implementação com homologação:

- Toda correção tem teste que **falha no código anterior**, exceto onde o artefato é novo (seção de reconciliação, wrapper de tooltip), e nesses casos os testes travam o contrato em vez de reproduzir um defeito.
- **Nenhuma verificação em navegador, teclado real, mobile ou banco real foi executada.** A acessibilidade dos drawers foi provada por asserção de papel de diálogo e Escape em jsdom, não por navegação real com teclado; os testes de foco são indiretos porque o jsdom não reproduz o gerenciamento de foco do Radix.
- O `collectPages` agora recusa publicar quando o servidor não informa total nem limite de página. Como `response.Paginated` sempre envia ambos, isso é seguro, mas transforma um servidor que passe a omiti-los em erro de carregamento visível, não em total silenciosamente incompleto.
- A migração das telas de total para `GET /reports/financial/summary` não foi feita: as telas que somam no cliente (`ComissoesTab`, `Payouts`) também renderizam as listas que somam, então a agregação no servidor não reduziria a leitura. O método `summary()` está disponível para quando houver uma tela que precise apenas de totais.

---

### Fase 1 — Correção de veracidade (P1, independente de decisão)

Objetivo: remover promessas falsas e impedir publicação de dados incorretos. É a fase de menor risco e maior ganho.

#### T1.1 · NFS-e: bloquear e comunicar "Em breve" (FIN-01)

Contexto verificado: o botão é inerte; o badge diz "Disponível"; o endpoint `POST /api/v1/fiscal/nfse` existe e permanece acessível.

- Substituir o badge "Disponível" por "Em breve" em `toka/src/shared/pages/FiscalReports.tsx` (bloco do card "Nota Fiscal de Serviço").
- Substituir o botão "Ir para Emissão" (que hoje só emite `toast.info`) por um estado não acionável, com explicação de que a emissão depende de integração com o emissor municipal.
- Remover o código morto `listNfse`/`issueNfse` de `toka/src/shared/services/fiscal.service.ts`, ou marcá-lo explicitamente como não utilizado. Recomendado **remover** para que uma futura reativação exija decisão consciente.
- Manter o bloco de histórico (`NFSE` em `REPORT_TAG_COLORS`, `FiscalReports.tsx:62,68`), que é registro interno legítimo e não promete emissão.
- **Backend:** manter o endpoint no router, mas impedir que ele produza um registro que possa ser lido como nota autorizada. Ajuste mínimo: renomear o status retornado para deixar explícito que é registro interno, e documentar no handler (`fiscal_handler.go:248`) que não há emissor externo. Não é necessário remover a rota.

**Aceite:** nenhum controle de NFS-e é acionável; nenhum texto afirma disponibilidade ou redirecionamento; o acesso direto a `/fiscal` mantém o bloqueio; nenhuma chamada de emissão parte da interface.

**Testes:** teste de componente afirmando que o ponto de entrada de NFS-e não dispara `issueNfse` e exibe "Em breve"; verificação de que `listNfse`/`issueNfse` não têm consumidor (pode ser um teste de sanidade ou revisão de lint).

#### T1.2 · DIMOB: propagar falha de agregação (FIN-02)

- Em `toca-financial/internal/services/fiscal_service.go`, tratar os erros descartados em `:121-122` (`GetDimobStatus`) e `:138-139` (`GenerateDimob`).
- Em `GetDimobStatus`: retornar o erro em vez de devolver totais zerados silenciosamente.
- Em `GenerateDimob`: interromper a geração antes de persistir; **nunca** gravar `READY` com agregação falha.
- Remover a atribuição morta `existing.Status = fiscal.DimobStatusGenerating` (`:146`), que é sobrescrita em `:160` e faz o estado `GENERATING` nunca ser observável. Alternativa: se `GENERATING` deve ser observável, persistir antes das agregações — decisão a tomar na tarefa, mas não deixar código que sugere um estado inexistente.
- Ajustar `fiscalRepoStub.CountChargesByYear` (`fiscal_service_test.go:108-110`) para permitir erro injetado — **sem isso o defeito continua inalcançável por teste**.

**Aceite:** erro em qualquer das duas agregações impede a geração; o status resultante nunca é `READY`; nenhum total parcial é persistido nem devolvido como sucesso.

**Testes (novos, devem falhar antes da correção):** agregação de locação falha → `GenerateDimob` retorna erro e nada é persistido; agregação de venda falha → idem; `GetDimobStatus` com falha → erro em vez de 200 com zero.

---

### Fase 2 — Confirmação manual: precisão, recuperação e política única

Objetivo: tornar a baixa manual confiável e consistente nos **três** caminhos (`MarkPaidModal`, `ProcessRepasseModal`, `MarkPaidCommissionModal`).

Depende de **D1**.

#### T2.1 · Centralizar a regra de comprovante (FIN-09 / N-01)

- **Backend:** criar guard único para baixa manual, lendo `PayoutProofRequired` do tenant, e aplicá-lo em:
  - `POST /api/v1/commissions/{id}/pay` (`commission_handler.go:346-370`) — hoje sem guard e com `ShouldBindJSON` ignorando erro.
  - `POST /api/v1/transfers/{id}/process` (`transfer_handler.go:354`) — hoje sem guard.
  - `POST /api/v1/transactions/{id}/settle` (`transaction_handler.go:292`) — hoje sem guard.
  - `POST /api/v1/payout-orders/{id}/mark-paid` (`payout_order_handler.go:155`) — hoje com `binding:"required"` hardcoded; migrar para o mesmo guard para que o setting passe a valer.
- Decidir o comportamento do setting na entidade `payout_order` (hoje `ErrProofRequired` incondicional em `payout_order.go:376`). Recomendação: mover a decisão para o serviço, que tem acesso ao tenant, e deixar a entidade validar apenas invariantes estruturais.
- Preservar o caminho legítimo sem comprovante: o webhook de payout que chama `MarkPaidWithProof` com `""` (documentado em `commission_service.go:430-432`) **não** é baixa manual e não deve ser bloqueado.
- Expor `PayoutProofRequired` no frontend para os três modais (ele já existe em `tenantFinancialSettings.service.ts:11` e nunca é lido fora das telas de configuração).

- **Frontend:** substituir os dois caminhos divergentes por um único componente/hook de comprovante compartilhado: `isLikelyURL` (4 cópias), `MAX_PROOF_SIZE_BYTES`, toast de 20 MB, bloco de input de arquivo e máquina de estado `uploadedProof` (N-06).

**Aceite:** nova confirmação manual sem comprovante é impedida quando o setting está ativo, nos três fluxos, **na interface e no backend**; desativar o setting permite a confirmação nos três; o webhook continua funcionando; registros legados sem evidência aparecem como pendência com caminho de complemento, sem duplicar pagamento.

**Testes:** backend — cada um dos quatro endpoints rejeita baixa sem comprovante com setting ativo e aceita com setting inativo; webhook não é afetado. Frontend — os três modais respeitam a mesma regra; teste de contrato garantindo que o guard vive no backend (o modal não é a única barreira).

#### T2.2 · Precisão monetária nas confirmações (FIN-05 / N-04 / N-05)

- Corrigir a chamada em `ProcessRepasseModal.tsx:128` (`formatCurrencyBRL0` → duas casas).
- Corrigir `MarkPaidModal.tsx:87` ("Valor desta baixa"), que além das casas formata a prop `defaultAmount` em vez do campo `paid_amount` — duas fontes de verdade na mesma tela.
- Corrigir `MarkPaidModal.tsx:88-94`: as 7 linhas de destinação econômica exibidas com zero casas.
- Corrigir os `contextLine` de confirmação de cancelamento/reversão em `LancamentosInbox.tsx:867,878,951` e o `<ConfirmDialog>` de `CommissionSplitCard.tsx:625,629`.
- Auditar os demais pontos da classe A identificados na verificação (12 no total) e **manter** zero casas apenas onde é agregado legítimo: `LancamentosKpis.tsx:91,142` e `MonthlySummaryView.tsx:70,97,105,109,118,135,137`.
- Padronizar semântica de nulo: `formatMoneyBR` devolvendo `""` contra `formatCurrencyBRL` devolvendo `"R$ 0,00"`. Recomendação: valores monetários nunca renderizam vazio em contexto financeiro.
- Remover `formatMoneyBR0` (`format.ts:39`) — código morto.

**Aceite:** toda confirmação monetária mostra duas casas; `R$ 100,49` e `R$ 100,50` são visivelmente distintos; nenhuma confirmação monetária exibe valor arredondado; comportamento verificado em viewport estreita (a largura extra de dois centavos não pode truncar).

**Testes:** asserções sobre a **string renderizada** (o teste atual usa `net_amount: 3450`, número redondo, e nunca verifica o texto exibido — foi por isso que o defeito passou); casos `100,49` / `100,50` em cada superfície corrigida.

#### T2.3 · Fechamento seguro durante envio (FIN-06)

- `ProcessRepasseModal.tsx:115`: aplicar o mesmo guard já usado em `MarkPaidCommissionModal.tsx:106` (`if (!next && !saving) onClose()`), e desabilitar "Cancelar" (`:188`) durante o envio.
- Eliminar o estado morto: ambos os modais são montados com `open` fixo em `true`, portanto `open={false}` é inalcançável. Documentar ou remover a prop para não sugerir controle que não existe.
- Considerar `N-07`: ao fechar com evidência já enviada, não descartar a referência em silêncio. Opções: confirmar o descarte informando que o arquivo já foi armazenado, ou reter a referência para reuso. Recomendação: confirmar o descarte com aviso explícito — é mais honesto que reter estado invisível.

**Aceite:** Escape, clique fora e X não descartam o modal durante upload ou gravação; o resultado permanece rastreável; após conclusão o fechamento volta ao normal.

**Testes:** nos três modais, simular envio em andamento e acionar Escape, clique no overlay e X; afirmar que o modal permanece montado. Cobrir também o fechamento legítimo após sucesso.

#### T2.4 · Distinguir estágio da falha (FIN-08 / N-08)

- Separar o `try` de upload do `try` da mutação em `ProcessRepasseModal.tsx:83-111` e `MarkPaidCommissionModal.tsx:70-102` (e `MarkPaidModal.tsx:125-141`, terceiro caso).
- Mensagem correta por estágio: falha de upload → armazenamento; falha de mutação → resultado incerto do processamento financeiro, com orientação de **verificar antes de repetir**.
- **Não** convidar a repetição cega: os POSTs não têm chave de idempotência (`transfer.service.ts:117-120`, `commissionService.pay`). Se a mensagem diz "tente novamente", um 5xx de mutação que já commitou vira dupla baixa. Recomendação: introduzir idempotency key nessas três mutações — é o pré-requisito para que "tente novamente" seja uma instrução segura.
- Absorver `N-08`: eliminar o toast duplicado entre `FinanceContext.processTransfer:863-864` e os modais; e corrigir `LancamentosInbox.tsx:396-405` para limpar `processingTransfer` ao fechar, em vez de deixar o modal montado.

**Aceite:** simular 500 na mutação **após** upload concluído e apresentar mensagem sobre a gravação financeira, não sobre armazenamento; a evidência já enviada permanece utilizável; repetir a operação não gera dupla baixa; erro aparece uma única vez.

**Testes:** o teste existente cobre apenas upload falhando com 503 — adicionar o caminho mutação-falha-após-upload-bem-sucedido, que hoje **não tem cobertura em lugar nenhum**.

---

### Fase 3 — Padrão de interação e diagnóstico interno

Depende de **D3** e **D4**.

#### T3.1 · Conectar o relatório de reconciliação (FIN-03)

- Adicionar `reconciliation()` a `toka/src/shared/services/financialReport.service.ts` (o cliente termina em `:121`; hoje não tem nem `summary()`).
- Tratar o envelope `{"data": …}` — **diferente** do `response.Success` dos endpoints irmãos. Se D3 for aprovado, migrar o backend para o padrão e consumir normalmente.
- Exibir no `ConciliacaoPage` uma seção distinta do ledger operacional atual, com: total por categoria, gravidade (`ERROR`/`WARN`), `entity_type`, `entity_id`, `reference` e `message`.
- **Limitações a comunicar na interface, não esconder:**
  - Toda verificação tem `LIMIT 100` e **nada no payload sinaliza truncamento** (`reconciliation_postgres.go`). A interface precisa indicar possível truncamento quando um contador atinge 100.
  - Em `duplicate`, `entity_id` é o `source_event_id` compartilhado, **não** o id da linha — não é possível deep-link para o registro específico sem segunda consulta. Ou implementar essa segunda consulta, ou não prometer navegação ao registro.
  - Categoria desconhecida não entra em nenhum bucket (`total_findings` pode exceder a soma dos contadores). Exibir o total do relatório, não uma soma calculada no cliente.
- Falha do diagnóstico **não** pode aparecer como "sem pendências": o backend é fail-closed (nunca devolve relatório parcial), então o frontend deve refletir erro explicitamente — mesmo padrão de `FinanceLoadError` já usado na página.
- O relatório é somente leitura (`DryRun: true`); nenhuma correção automática. Ações de correção, quando existirem, devem usar operações canônicas auditadas e referenciar a origem.

**Aceite:** cada inconsistência retornada aparece com contexto, gravidade e destino; falha do diagnóstico aparece como erro, não como vazio; o operador entende quando a lista pode estar truncada.

**Testes:** renderização por categoria e gravidade; estado de erro; caso de contador em 100 sinalizando truncamento; `entity_id` sem deep-link não gera link quebrado.

#### T3.2 · Migrar os drawers para primitiva compartilhada (FIN-07)

Ordem por risco crescente de cobertura de teste: `CommissionDetailDrawer` (**sem teste algum** — criar teste antes de migrar), depois `ChargeDetailDrawer`, depois `TransactionDetailSlideover`.

- Migrar os três overlays artesanais para `toka/src/shared/ui/sheet.tsx` ou `dialog.tsx` (Radix `@radix-ui/react-dialog`). **Atenção ao caminho:** as primitivas estão em `shared/ui/`, não em `shared/components/ui/` (esse diretório não existe).
- As primitivas já entregam `role="dialog"`, `aria-modal`, `aria-labelledby`/`aria-describedby` a partir de Title/Description, portal, focus trap, Escape, `onCloseAutoFocus` e `aria-hidden` no restante da árvore — exatamente o que falta hoje.
- **Risco específico a validar:** os drawers são usados em fluxos compostos, com modais abertos sobre eles. Radix Dialog captura foco e aplica `aria-hidden`; validar o empilhamento a cada passo (é o requisito "painéis empilhados" da seção 4 do diagnóstico).

**Aceite:** foco entra no painel; Tab fica contido; Escape segue a política de estado; ao fechar, o foco volta ao gatilho; apenas a camada ativa recebe interação; comportamento validado com modal sobre drawer.

**Testes:** para cada drawer, asserções de `role="dialog"`, `aria-modal`, Escape e retorno de foco — o repositório já usa esse estilo (`MarkPaidCommissionModal.test.tsx` usa `getByRole("alert")`). Criar `CommissionDetailDrawer.test.tsx`, que não existe.

#### T3.3 · Tooltip e informação essencial (FIN-10)

- Não é viável nem desejável migrar os 314 atributos `title` nativos em 88 arquivos. Escopo correto: **somente onde a informação é essencial a uma decisão financeira**.
- Criar um wrapper fino sobre `toka/src/shared/ui/tooltip.tsx` que forneça nome acessível e funcione por foco e ponteiro (a primitiva hoje não tem wrapper de conveniência).
- Aplicar primeiro nos pontos citados: `LancamentosTable.tsx:192,197`, `ChargeDetailDrawer.tsx:394`, `ComissoesTab.tsx:389`.
- Em `ComissoesTab.tsx:389`, o botão só-ícone usa `title="Ver detalhe"` enquanto o elemento adjacente (`:397`) usa `aria-label="Mais ações"` — padronizar com nome acessível independente de hover.
- Garantir que nenhuma decisão financeira dependa exclusivamente de hover: informação essencial deve estar disponível por clique/toque.

**Aceite:** informação essencial acessível por teclado e toque; ações de ícone com nome acessível; nenhuma decisão financeira exclusivamente em hover.

**Testes:** asserções de nome acessível nos controles citados; verificação de que o valor essencial é alcançável sem hover.

---

### Fase 4 — Calendário financeiro e escala

Depende de **D2**.

#### T4.1 · Decidir e implementar a base temporal (FIN-11 / N-02)

- **Corrigir primeiro N-02**, que é regressão viva e não depende de D2: fazer `Summary` (`financial_report_handler.go:62-71`) usar `parseReportRange`, coerente com DRE e CashFlow. Adicionar testes para `Summary` e `parseReportDate`, hoje sem cobertura.
- Substituir o teste por comprimento de string (`:198`, `len(TrimSpace(toStr)) == len("2006-01-02")`) por detecção baseada no resultado do parse — hoje funciona apenas porque RFC3339 tem no mínimo 20 caracteres.
- Conforme D2, introduzir fuso da empresa no backend (`time.LoadLocation`; hoje **não existe** nenhuma ocorrência de `time.Local`, `LoadLocation` ou `America/` em `toca-financial`). Aplicar a mesma convenção em `Summary`, DRE, CashFlow e nos presets do dashboard (`FinanceDashboard.tsx:22-26,53`, que usam `toISOString().slice(0,10)` — sempre UTC).
- Comunicar a regra na interface, como pede o diagnóstico.
- **Não reabrir** o defeito de exclusão integral do último dia em DRE/CashFlow: já tratado e coberto por `financial_report_range_test.go`.

**Aceite:** o período significa a mesma coisa em todos os endpoints; movimentos antes e depois da meia-noite local caem no dia correto; a regra está declarada na interface; o último dia do período permanece incluído em todos os endpoints.

**Testes:** estender `financial_report_range_test.go`; novo teste de coerência entre `Summary`, DRE e CashFlow para o mesmo intervalo com data-only; caso de movimento às 22h em `America/Sao_Paulo`.

#### T4.2 · Escala das listagens (FIN-12 / N-03)

- **Primeiro o defeito silencioso (N-03):** tornar o fallback de `collectPages.ts:36` fail-safe. Se o servidor não reportar `total` **nem** `meta.limit`, não é seguro assumir completude — deve lançar em vez de retornar um conjunto possivelmente truncado. Adicionar o teste do caso não coberto.
- Documentar e cobrir o ponto cego conhecido: substituição concorrente com contagem constante passa por todos os guardas e publica um snapshot bem-formado porém incorreto. Nenhuma verificação por total/ID detecta isso.
- Endereçar a causa: introduzir `summary()` em `financialReport.service.ts`, consumindo `GET /reports/financial/summary`, que **já existe e não tem consumidor no frontend**. Migrar as telas que só precisam de totais (`FinanceContext`, `LancamentosInbox` via `queries/lancamentos.ts`) para agregação no servidor, reduzindo a dependência de varredura completa da carteira.
- Para grandes carteiras: filtros, agregações e paginação estável no servidor (cursor ou ordenação estável + watermark de versão). Isso é escopo maior e pode ser fase própria se o volume atual não justificar.
- Adicionar `AbortSignal` a `collectPages`, hoje impossível de cancelar.

**Aceite:** nenhuma listagem retorna conjunto possivelmente incompleto como se fosse completo; totais exibidos vêm de agregação no servidor; latência medida em volume; inserção/exclusão concorrente com contagem constante é detectada ou explicitamente documentada como limitação.

---

### Fase 5 — Fechamento de jornada (verificação, não implementação)

Objetivo: provar de ponta a ponta o que as fases anteriores tocaram, com banco real.

- **Venda parcelada:** jornada com pagamento parcial e total — materialização, persistência, repetição e concorrência (`sale_billing_plan_service.go`).
- **Locação recorrente:** ciclo mensal completo, término e reajuste com calendário real.
- **Cadeia econômica:** comissões → repasse → conta administrada → reversão; conferir centavos e reversões em amostras reais.
- **Coerência cruzada:** operação × razão × caixa × extrato × portal. A paridade portal/admin não foi executada nesta auditoria e continua pendente.
- **Critérios transversais do diagnóstico** (seção 7), que valem como asserção de fechamento: não contar duas vezes projeções do mesmo fato; não converter recursos de terceiros em receita própria; não interpretar registro manual como confirmação bancária; preservar referências, centavos e histórico.

Explicitamente **fora do escopo**, conforme delimitação de produto confirmada: gateway de pagamento, saque real, transferência bancária, conciliação OFX/CNAB/Open Finance e emissão de NFS-e. Nada nesta fase deve criá-los.

---

### Sequenciamento e dependências

```
Fase 1 (veracidade)          T1.1 NFS-e ─┐
                             T1.2 DIMOB ─┴─ sem dependências · pode começar já

Fase 2 (baixa manual)        T2.1 ◄── D1 (política de comprovante)
                             T2.2, T2.3, T2.4 — independentes entre si
                             T2.4 recomenda idempotency key antes de
                                  prometer "tente novamente" com segurança

Fase 3 (interação + diagnóstico)
                             T3.1 ◄── D3 (envelope)
                             T3.2 ◄── D4 (migração incremental dos drawers)
                             T3.3 — independente

Fase 4 (calendário + escala) T4.1: corrigir N-02 primeiro (sem D2);
                                  fuso depende de D2
                             T4.2: corrigir N-03 primeiro (sem dependência);
                                  migração para summary() depois

Fase 5 (prova de jornada)    depende de 1–4
```

Paralelizável: Fases 1, 2, 3 e 4 não compartilham arquivos entre si, exceto `MarkPaidModal.tsx` (T2.2, T2.4) e `ConciliacaoPage.tsx` (T3.1). Se houver mais de um executor, coordenar esses dois arquivos.

### Esforço relativo estimado

| Fase | Escopo | Esforço |
|---|---|---|
| 1 | Pequeno, alta certeza | Baixo |
| 2 | Médio; T2.1 é a maior tarefa do plano (4 endpoints + 3 modais + setting) | Médio-alto |
| 3 | Médio; T3.2 é incremento controlado, T3.1 é superfície nova | Médio |
| 4 | T4.1 é pequeno (N-02) ou médio (fuso); T4.2 pode crescer | Médio |
| 5 | Execução de jornadas com banco real | Alto, mas não é codificação |

### Riscos

| Risco | Mitigação |
|---|---|
| Ativar o guard de comprovante quebra operação existente | Aplicar via setting com default atual preservado; validar com registros legados antes de ativar |
| Migração dos drawers quebra empilhamento modal-sobre-drawer | Um drawer por vez; validar foco e empilhamento a cada passo; começar pelo sem cobertura |
| Mudança de fuso altera relatórios já conferidos | Não alterar DRE/CashFlow sem a decisão D2; corrigir N-02 isoladamente (é bug, não mudança de convenção) |
| "Tente novamente" causar dupla baixa | Introduzir idempotency key antes de melhorar as mensagens de erro |
| Migração para `summary()` esconder drift hoje detectado | Manter a detecção de drift onde a varredura completa continua; migrar apenas telas de total |

### Lacunas que este plano não fecha

- **Conciliação bancária** (OFX/CNAB/Open Finance) permanece fora de escopo, como o diagnóstico estabelece. A Conferência deve continuar identificada como operacional.
- **Paridade portal/admin** não foi executada e não é resolvida por este plano.
- **Editor de plano de contas por empresa** depende de decisão de produto não tomada.
- **Resolução do legado "A apurar"** exige jornada assistida auditada; ocultação nos totais não é resolução, como o diagnóstico corretamente aponta.
- Nenhuma verificação em navegador, teclado, mobile ou banco real foi executada nesta avaliação. As fases 3 e 5 exigem essa prova.
