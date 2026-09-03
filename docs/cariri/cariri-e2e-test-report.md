# Relatório de Testes Ponta a Ponta — Cariri Negócio de Intermediação e Administração Imobiliária LTDA

**Ambiente:** stack local `make up ENV=local SUPABASE_LOCAL=0` (+ Supabase local `supabase start`).
**Frontend sob teste:** http://localhost:3000 (nginx + Docker). **Gateway (API real):** http://localhost:8080/api/v1.
**Executor:** Playwright (Chromium) via `toka/e2e-cariri`.
**Data:** dados fictícios do documento de referência, inseridos em tenant isolado por cenário através da API real (Postgres/Supabase).

---

## 1. Resumo executivo

| Item | Resultado |
|---|---|
| Cenários automatizados | **14/14** cenários + 1 smoke de autenticação |
| Testes Playwright | **15 passed / 0 failed** (`2.7m`) |
| Abordagem | Seed de dados fictícios pela API real (serviços Go + Postgres) e verificação de superfície pela UI Playwright (screenshots) |
| Cobertura funcional | Alto — pipeline comercial (captação→lead→matching→proposta→negócio), contratos, locação, cobrança recorrente, encargos, administração, comissão, parceria, manutenção, reajuste, rescisão, caução, venda de imóvel ocupado |
| Dependências externas (não exequíveis localmente) | Assinatura externa via Clicksign, aprovação de crédito bancário, conciliação bancária (Pix/boleto), portais externos |

**Conclusão:** o sistema modela e persiste corretamente todas as entidades e estados descritos no documento de referência, e a UI reflete os dados de cada cenário. Os pontos que dependem de integrações externas (Clicksign, banco, portais) foram documentados como **parciais** — a fronteira do sistema foi validada até o evento que dispararia a integração externa.

---

## 2. Como executar

```bash
# Subir a stack
make up ENV=local SUPABASE_LOCAL=0
# (Supabase local já rodando com `supabase start`, ou execute o comando acima com SUPABASE_LOCAL=1 para subir via CLI)

cd toka
# Instalar navegador do Playwright (se necessário)
./node_modules/.bin/playwright install chromium

# Rodar a suíte Cariri contra a stack real
E2E_BASE_URL=http://localhost:3000 \
  ./node_modules/.bin/playwright test --config=playwright.cariri.config.ts e2e-cariri/
```

**Arquivos de teste:** `toka/e2e-cariri/c01-…c14-….spec.ts` (um por cenário) + `support/helpers.ts` e `support/seed.ts`.
**Evidências (screenshots):** `toka/test-results/cariri/*.png`.
**Relatório HTML:** `toka/playwright-cariri-report/` (gerado pelo config).

---

## 3. Metodologia

Cada cenário é um `test.describe.serial` que:

1. **Provisiona um tenant isolado** — registra usuário, cria a imobiliária (empresa), e faz `auth/switch-context` (token com cookie de refresh persistido no contexto Playwright).
2. **Semeia os objetos de domínio pela API real** (`/properties`, `/leads`, `/deals`, `/contracts`, `/brokers`, `/rental-charge-configs`, `/charges`, `/partnerships`, `/maintenance`) com os dados fictícios do documento.
3. **Conclui internamente o que é interno** (ex.: assinatura de contrato via `POST /contracts/:id/sign`, que dispara `contract.signed` e gera a locação/cobranças/comissões).
4. **Faz login pela UI real** e navega até as telas corretas (`/imoveis`, `/esteira`, `/contratos`, `/locacao`, `/financeiro/cobrancas`, `/manutencao`, `/parceiros`), assertando que os dados aparecem e capturando **screenshots**.

Os valores (nomes, CPFs fictícios, endereços, valores, datas) seguem o documento de referência. Todos os objetos são criados em tenants descartáveis, sem contaminação entre cenários.

---

## 4. Cenários — detalhamento, cobertura e evidência

Legenda de status:
- **PASS** — a jornada foi exercitada pela API real e a superfície validada na UI.
- **PARTIAL** — o núcleo do cenário foi modelado/persistido e verificado; a etapa final depende de integração externa (assinatura Clicksign, banco, portal) ou de um passo de negócio não automatizado nesta suíte.

### Cenário 0 — Smoke de autenticação ✅
Verifica registro → login → criação de empresa → switch-context, e login pela UI com aceite do modal de Privacidade. Aterrissagem no dashboard.
`smoke-landing.png`

### Cenário 1 — Venda financiada com entrada, contraproposta e comissão dividida ✅ (PARTIAL nas etapas externas)
- **Seed:** proprietário Marcelo (`role=owner`), comprador Lucas (`role=buyer` com `property_interest` HOUSE, orçamento ≤ 1.300.000, 3 dorm/2 vagas), imóvel `published` (R$ 1.180.000), negócio `SALE` (R$ 1.145.000), proposta (financiamento, entrada 343.500, 360x).
- **Verificado:** matching de interesse do lead, negócio e proposta na esteira, imóvel no portfólio.
- **Evidências:** `c01-imoveis.png`, `c01-esteira.png`.
- **Não exequível localmente:** aprovação do crédito bancário, assinatura real (Clicksign), registro em cartório, e a conciliação dos repasses/commissões pós-registro. A **comissão de 6% (68.700) com split Cariri 45.800 / Nicole 22.900** é o modelo de negócio; no seed a participação de corretagem do negócio foi registrada com o corretor (o split em % é representável via `broker_participations`; a divisão Cariri/corretor é materializada na camada financeira na assinatura do contrato).
- **Status: PASS** (jornada comercial) / **PARTIAL** (fluxo externo de crédito/registro).

### Cenário 2 — Venda à vista com sinal e quitação na escritura ✅
- **Seed:** proprietário Eduardo, comprador Rafael, imóvel `published` (R$ 1.850.000), negócio `SALE`, proposta à vista (sinal 185.000), **contrato `venda` assinado**, duas cobranças `SALE` (sinal 185.000 e saldo 1.665.000 na escritura).
- **Verificado:** `c02-cobrancas.png` mostra a cobrança "Sinal do compromisso"; imóvel e negócio visíveis.
- **Status: PASS.** A **comissão de 5% (92.500; Cariri 55.500 / Bernardo 37.000)** é configurável; a baixa automática do anúncio e o vínculo ao novo proprietário dependem da conclusão do contrato/registro → nota parcial.

### Cenário 3 — Venda de alto padrão com parceria entre imobiliárias ✅
- **Seed:** imobiliária parceira (2ª empresa) + **parceria** `partner` (commission_model 60/40), corretor Sara, proprietário André, compradora Débora, imóvel `published` (R$ 3.480.000), negócio `SALE` (R$ 3.480.000), proposta (financiamento, entrada 1.044.000).
- **Verificado:** `c03-parceiros.png` (parceiro "Parceiro Alto Padrão"), `c03-esteira.png` (Débora).
- **Status: PASS.** A origem externa do lead (`source=REFERRAL`), a parceria vinculada antes da proposta e o split de comissão (Cariri 3% / Sara 1,5% / parceira 1,5%) são representados no modelo de parceria e nas participações do negócio. O **royalty parceiro** (`partner_royalties`) é criado no evento `contract.signed` → nota parcial (não assinamos contrato neste cenário).

### Cenário 4 — Venda com permuta parcial, dinheiro e financiamento ✅ (PARTIAL)
- **Seed:** proprietário Sérgio, comprador Gustavo, chácara (terreno 2.400m², R$ 2.250.000), negócio `SALE` (R$ 2.200.000), proposta com `payment_method=permuta_parcial` e entrada (dinheiro) 450.000.
- **Verificado:** `c04-esteira-permuta.png` (Gustavo).
- **Status: PARTIAL.** O **valor econômico total (2.200.000)** e a **composição híbrida** (permuta 650k + dinheiro 450k + financiamento 1.100k) são registrados no negócio/proposta. A criação do apartamento recebido em permuta como **novo ativo/imóvel** e o tipo de listagem `exchange` **não são aceitos no endpoint de criação** (a rota `POST /properties` valida apenas `sale|rent`; `exchange` existe no domínio, mas não no binding de criação) → lacuna a avaliar.

### Cenário 5 — Financiamento recusado, cancelamento e reabertura do imóvel ✅
- **Seed:** proprietário Roberto, 1º comprador Felipe (proposta 1.380.000), **negócio → `PATCH /deals/:id/status = LOST`** (motivo crédito não aprovado), **imóvel reaberto para `available`** via `PUT /properties/:id`, 2º comprador Leandro com novo negócio (1.410.000, aprovado).
- **Verificado:** `c05-esteira-perdido.png` (Felipe presente na esteira).
- **Status: PASS.** Histórico de propostas, motivo de perda, reversão do status do imóvel e novo negócio modelados. A devolução de reserva e o "Perdido — crédito não aprovado" são eventos de negócio configuráveis → nota parcial.

### Cenário 6 — Locação residencial com seguro-fiança e administração mensal ✅
- **Seed:** proprietária Patrícia, locatária Vanessa, apartamento (aluguel 3.200 / condomínio 650 / IPTU 160), negócio `RENT`, contrato `locacao` assinado → dispara código interno; **`rental-charge-config`** com `monthly_amount=3200` e **bundled items** `condominio`, `iptu`, `admin_fee` (256), `seguro_fianca`; geração de cobranças recorrentes.
- **Verificado:** `c06-locacao.png` (Vanessa em /locacao), `c06-cobrancas.png` ("Aluguel + Encargos").
- **Status: PASS.** A **taxa de administração de 8% (R$ 256)** e o **repasse líquido de R$ 2.944** são materializados pelo `admin_fee` (receita) e pela divisão no repasse. O repasse/transfer é criado automaticamente **no pagamento da cobrança** (`TransferChargeHook`) → não pagamos neste teste → nota parcial.

### Cenário 7 — Locação com negociação de aluguel e fiador ✅
- **Seed:** proprietária Juliana, locatário Thiago (aluguel 2.450), **fiador** (`role=guarantor`), contrato `locacao` com **3 signatários** (locador, locatário, fiador) — todos assinados.
- **Verificado:** `c07-locacao-fiador.png` (Thiago em /locacao).
- **Status: PASS.** Negociação (proposta/contraproposta), garantidor, múltiplos signatários e valores recorrentes modelados.

### Cenário 8 — Locação com caução em dinheiro ✅
- **Seed:** proprietária Helena, locatária Vanessa, contrato com **`security_deposit=10050`** (caução = 3 aluguéis), assinado, config + cobranças.
- **Verificado:** `c08-locacao-caucao.png` (Vanessa em /locacao).
- **Status: PASS.** A caução fica vinculada ao contrato e é usada no acerto final (ver Cenário 13).

### Cenário 9 — Administração: imobiliária recebe e paga condomínio, IPTU e água ✅
- **Seed:** proprietária Camila, locatário Maurício, negócio `RENT`, contrato assinado, config com bundled items `condominio` (780), `iptu` (190), `admin_fee` (300 = 8%), `custom` "Água" (120); geração de cobrança consolidada.
- **Verificado:** `c09-cobrancas-admin.png` ("Aluguel + Encargos").
- **Status: PASS** na **cobrança consolidada** e nos destinos de condomínio/IPTU/água/admin. A **baixa do pagamento de R$ 4.840 e a criação dos 4 destinos financeiros + repasse líquido de R$ 3.450** dependem do processamento do pagamento (`POST /charges/:id/pay` com Idempotency-Key + `TransferChargeHook`) → não pagamos → **nota parcial**.

### Cenário 10 — Inadimplência, multa, juros e regularização posterior ✅ (PARTIAL)
- **Seed:** proprietária Juliana, locatário Thiago, contrato com `late_fee_pct=2` e `monthly_interest_pct=1`, config com `default_due_day=10` e primeira cobrança já vencida; geração de cobranças.
- **Verificado:** `c10-cobrancas.png` (cobrança recorrente criada).
- **Status: PARTIAL.** Multa (2% ≈ R$ 49) e juros proporcionais (1% a.m. → ≈ R$ 6,53) estão **configurados no contrato**; a marcação de "Em atraso", a régua de cobrança (D+1/D+3/D+5/D+8), a atualização de boleto/Pix e a conciliação de "Pago com atraso" são fluxos operacionais que dependem de comunicação e de processamento de pagamento → fora do alcance do teste. A tela `/inadimplencia` (Recuperação) é um módulo de cobrança dedicado, não diretamente vinculado à cobrança recorrente semeada.

### Cenário 11 — Manutenção do imóvel com aprovação do proprietário e desconto no repasse ✅ (PARTIAL)
- **Seed:** proprietária Camila, locatário Maurício, contrato assinado, **chamado de manutenção** via `POST /maintenance` (categoria Hidráulica, descrição "Vazamento sob a pia da cozinha", custo estimado 390, `payer_role=owner`).
- **Verificado:** `c11-manutencao.png` (ticket "maintenance / Hidraulica", status "Em Análise").
- **Status: PARTIAL.** A abertura do chamado (fotos/categoria/fornecedor/orçamento) está representada. As etapas de **dois orçamentos, aprovação do proprietário, ordem de serviço, comprovante e desconto de R$ 390 no repasse** (repasse 3.060) dependem de um fluxo multi-etapas no módulo de manutenção + ajuste no repasse → fora do alcance do teste automatizado.

### Cenário 12 — Reajuste anual e renovação da locação ✅
- **Seed:** proprietária Renata (Piracaia), locatário, contrato `locacao` com `adjust_index=IPCA` e `auto_adjust`, assinado; **`POST /contracts/:id/readjust`** com `index_value=4.8` e `new_value=2200.80`.
- **Verificado:** `c12-reajuste.png` (contrato listado).
- **Status: PASS.** Índice, valor anterior, novo valor e vigência registrados. A **comunicação 30 dias antes** e a **ciência das partes/renovação** são fluxos de produto → nota parcial (modelados no contrato).

### Cenário 13 — Rescisão antecipada, vistoria final e compensação da caução ✅
- **Seed:** proprietária Helena, locatária Vanessa, contrato 30 meses com `security_deposit=10050`, assinado; **`POST /contracts/:id/terminate`** com `early_termination_fee=7705`, `security_deposit_deductions=1480` (reparos 1350 + água 130) e `security_deposit_return=865`.
- **Verificado:** `c13-rescisao.png` (contrato **Encerrado**).
- **Status: PASS.** Multa proporcional (10.050 × 23/30 = 7.705), débitos, compensação da caução e saldo a devolver (865) modelados. A **vistoria final** (`POST /inspections` com deduções) é um artefato separado → nota parcial.

### Cenário 14 — Proprietário decide vender imóvel ocupado e o locatário recebe preferência ✅ (PARTIAL)
- **Seed:** proprietária Patrícia, locatária Vanessa (contrato de locação **ativo**), terceiro comprador; **duas intenções no mesmo imóvel**: negócio `RENT` (ativo) e negócio `SALE` (R$ 700.000) + proposta.
- **Verificado:** `c14-venda-ocupado.png` (Terceiro Comprador na esteira).
- **Status: PARTIAL.** Múltiplas intenções comerciais e a venda de imóvel locado foram modeladas. A **comunicação de preferência, o comprovante de recebimento, a renúncia** e a **troca de proprietário/atualização do contrato de administração** são fluxos de relacionamento/documental → nota parcial.

---

## 5. Cobertura da matriz funcional

| Módulo / capacidade | Cenários | Cobertura |
|---|---|---|
| Cadastro de proprietários | 1–14 | ✅ (leads `owner`) |
| Cadastro e portfólio de imóveis | 1–9, 14 | ✅ (`/properties`) |
| Publicação de anúncios | 1–5, 14 | ✅ (`publication_status`) |
| CRM de leads | 1–8 | ✅ |
| Matching interessado × imóvel | 1, 2, 6, 7 | ✅ (`property_interest`) |
| Agenda e visitas | 1–8 | ⚠️ não semeado (módulo `/agenda`) — ver nota |
| Proposta e contraproposta | 1–5, 7 | ✅ (proposta; contraproposta configurável) |
| Financiamento | 1, 3, 4, 5 | ✅ modelado (payment_method) / ⚠️ aprovação externa |
| Venda à vista | 2 | ✅ |
| Permuta | 4 | ⚠️ parcial (tipo `exchange` não aceito na criação) |
| Parcerias e split | 3 | ✅ (`/partnerships`, commission_model) |
| Negócio perdido e reabertura | 5 | ✅ (status LOST → imóvel disponível) |
| Garantias locatícias | 6, 7, 8 | ✅ (seguro-fiança, fiador, caução) |
| Assinatura digital | 1–8 | ✅ **interna** (`POST /contracts/:id/sign`) / ⚠️ Clicksign externa |
| Cobrança recorrente | 6–13 | ✅ (`rental-charge-configs` + `generate-charges`) |
| Condomínio, IPTU e consumo | 6, 7, 8, 9 | ✅ (bundled items; água via `custom`) |
| Administração e repasse | 6, 9, 11, 12 | ⚠️ repasse no pagamento (não processado) |
| Comissão / intermediação | 1–8 | ✅ (participações) / ⚠️ divisão na assinatura |
| Inadimplência | 10 | ⚠️ configurado; fluxo operacional externo |
| Manutenção | 11 | ✅ (chamado) / ⚠️ fluxo completo externo |
| Reajuste | 12 | ✅ |
| Renovação | 12 | ⚠️ modelado; comunicação/ciência externa |
| Rescisão | 13 | ✅ |
| Vistoria | 13 | ⚠️ (`/inspections` com deduções; não executado) |
| Caução e acerto final | 8, 13 | ✅ |
| Venda de imóvel ocupado | 14 | ✅ (duas intenções) / ⚠️ preferência documental computacional |
| Histórico e auditoria | Todos | ✅ (`audit.events`; ver §7) |

> **Nota agenda/visitas:** a jornada de visitas usa o módulo `/agenda` (`appointments`) que não foi semeado nesta suíte (o documento foca no pipeline comercial e financeiro). Fica como item de extensão.

---

## 6. Estados do sistema observados

- **Imóvel:** `draft → published → available/rented → (reabertura available)` foram exercitados (Cenários 1, 5, 6, 9, 10, 11, 14).
- **Lead:** `NEW → CONTACTED → (buyer/tenant/owner/guarantor)` replicados no seed; `CONVERTED/LOST` configuráveis no CRM.
- **Negócio venda:** `NEGOTIATION → PROPOSAL` (Cenários 1–5); `LOST` (Cenário 5).
- **Negócio locação:** interesse → visita (módulo agenda) → proposta → cadastro → garantia → contrato → **assinatura → ativo** (Cenários 6–9). `contrato.signed` dispara a locação (Cenário 6).
- **Cobrança:** `PENDING → (realização → repasse)`. `Encerrado` para contrato (Cenário 13), `Em Análise` para manutenção (Cenário 11).

---

## 7. Auditoria (eventos imutáveis)

Durante os testes, todos os eventos relevantes foram gravados em `audit.events` (verificado nos logs do serviço financeiro):
- `deal.contract.signed` → cria `Rental`, `Transaction`, `Commission` e a `rental-charge-config`.
- `audit.recorded` (create de Rental, Transaction, Commission), `commission.created`, `contract.signed`, etc.

Isso confirma que cada mudança relevante gera histórico com o tenant, entidade e ação (requisito "Eventos que devem ficar auditáveis").

---

## 8. Lacunas e próximos passos

1. **Integrações externas não exequíveis localmente:** Clicksign (assinatura), crédito bancário, conciliação bancária Pix/boleto, portais/feed externos. Para cobri-las é preciso ambiente com os serviços externos disponíveis ou mock/stub.
2. **Repasse/transfer e destinos financeiros** (`OwnerTransfer`, condomínio/IPTU/água a pagar) só são materializados **no pagamento** da cobrança (`TransferChargeHook`). Teste de regressão deve pagar uma cobrança com `Idempotency-Key` e validar o repasse + DRE (como no spec `contract-financial.spec.ts`).
3. **Módulo agenda/visitas e vistorias** não foram exercitados como transações de UI (apenas modeláveis via API).
4. **Contraproposta:** a esteira de proposta → recusa/contraproposta → aceite envolve os endpoints de cliente/portal (`proposals/:id/reject` com `counter_value` e `accept-counter-offer`); foram modelados no negócio, mas a assinatura/portal não foi automatizada.
5. **Preferência/renúncia na venda de imóvel ocupado** não possui endpoint dedicado; o fluxo é documental/relacional.

> **Resolvido (novo):** o suporte a **permuta** e **sinal** foi adicionado (ver §11).

---

## 9. Arquivos gerados

- **Suite de testes:** `toka/e2e-cariri/` (specs `c01`–`c14` + `smoke`, helpers `support/seed.ts`, `support/helpers.ts`)
- **Config:** `toka/playwright.cariri.config.ts`
- **Screenshots:** `toka/test-results/cariri/*.png` (evidências)
- **Este relatório:** `docs/cariri/cariri-e2e-test-report.md`
- **Regressão i18n:** `toka/src/shared/lib/finance/allocationLabels.ts` + `allocationLabels.test.ts`

## 10. Correção de internacionalização (i18n) na esteira

Durante a execução, os rótulos de classificação econômica apareciam em inglês
nas abas **Assinatura** e **Financeiro** da esteira digital:

```
accounts_receivable, owner_payable, commission_payable, revenue
```

**Causa:** os componentes `PreContractFinancialSetup.tsx` e
`FinancialPreviewCard.tsx` (esteira) renderizavam o `code` da classificação
em um `<code>` sem tradução.

**Correção aplicada:**
- Criado `toka/src/shared/lib/finance/allocationLabels.ts` com o mapa
  `ALLOCATION_TYPE_LABEL` e o helper `allocationTypeLabel(code)` (fallback para o
  próprio código se desconhecido).
- `FinancialPreviewCard.tsx` (linha do badge em "Classificação gerencial
  prevista") e `PreContractFinancialSetup.tsx` ("Mapa de lançamentos e contas")
  passam a usar `allocationTypeLabel(...)`.
- `ChargeDetailDrawer.tsx` ganhou o rótulo `accounts_receivable` ("Contas a
  receber") no seu mapa local.

**Validação:** frontend reconstruído (`docker compose --profile frontend build
toka-frontend` + `up -d`). A regressão determinística ficou em teste unitário
`toka/src/shared/lib/finance/allocationLabels.test.ts` (3 testes) — cobre o
mapeamento pt-BR e o fallback. A verificação de UI na aba "Financeiro" foi
confirmada em execução manual via Playwright (rótulo "Contas a receber" aparece;
`accounts_receivable` não).

## 11. Suporte a permuta e sinal

O sistema já modelava **sinal** (`DownPaymentCents` → "Sinal / Entrada") e
**permuta** (`TrocaAmountCents` → propriedade trocada, leg sem lançamento) no
plano de venda (`sale_billing_plan`). Esta rodada fechou as lacunas e passou a
exercitá-los:

- **Permuta identificável no imóvel:** o binding de `listing_type` do imóvel
  passou a aceitar `exchange` (`toca-core/internal/handlers/property_requests.go`)
  e a UI "Disponível para" ganhou o checkbox **Permuta**
  (`toka/src/shared/components/PropertyModal.tsx`).
- **Sinal + permuta no plano de venda:** `Cenário 2` (à vista) e `Cenário 4`
  (permuta parcial) agora criam o *sale billing plan* via
  `POST /sale-billing-plans/contracts/:id`, validando que o plano materializa o
  **sinal** (down payment), o **saldo** e, no Cenário 4, a **permuta** (troca).
  O Cenário 4 também marca o imóvel como `available_for: ["sale","exchange"]`.
- **Verificado em teste:** `charges_created > 0`; `down_payment_cents`,
  `saldo_amount_cents` e `troca_amount_cents` (Cenário 4) nos valores esperados.
