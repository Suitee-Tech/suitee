# Financeiro — BDD

Núcleo financeiro da imobiliária: cobranças (faturas), repasses ao
proprietário, conciliação, fiscal e relatórios. Costura todo o ciclo de
valor pós-fechamento de negócios.

## Rotas cobertas

- `/financeiro` — painel financeiro com cobranças, repasses, conciliação e lançamentos.
  → [financial-overview.feature](./financial-overview.feature)
- `/inadimplencia` — gestão de cobranças vencidas.
  → [inadimplencia.feature](./inadimplencia.feature)
  → **[Diagnóstico e plano de integração com o financeiro](./inadimplencia-diagnostico-e-plano.md)**: estado real do motor, matriz bidirecional cobrança ↔ inadimplência, gaps priorizados (P0/P1/P2) e plano em 4 fases, com permissionamento e multi-tenant.
- `/fiscal` — relatórios fiscais e emissão de documentos.
  → [fiscal.feature](./fiscal.feature)
- `/relatorios` — relatórios cruzados (financeiro + CRM + portfólio).
  → [reports.feature](./reports.feature)

## Permissões relevantes

- `finance:read`, `finance:write`, `finance:export`, `finance:approve_transfer`.
- `charges:read`, `charges:write`.
- `fiscal:read`, `fiscal:generate`.
- `reports:read`, `reports:export`.
- `system:view_audit_trail` para histórico.

## Extrato do proprietário (painel + PDF + portal)

O demonstrativo mensal mostra, além da taxa de administração, a
**intermediação** (comissão do primeiro aluguel) descontada do próprio aluguel
nos primeiros meses: quanto foi descontado no período, quanto foi para
comissões de corretores e **quanto ainda será descontado** nos próximos
repasses (saldo lido do plano congelado do contrato). Sem essa linha o
proprietário via "aluguel − taxa adm" e o repasse não fechava com o líquido.
O portal do proprietário exibe a mesma linha no detalhe do repasse.

## Repasse sem saldo a repassar (R$ 0,00)

Um repasse pode nascer ou terminar em R$ 0,00: a renda foi integralmente
consumida pela taxa de administração, por deduções (imposto retido, manutenção,
consumo pago em nome do proprietário) ou por contas administradas reservadas.
Não existe pagamento a registrar, então o repasse **encerra sozinho** — a
conclusão não cria lançamento de caixa nem publica `transfer.processed` (nada
sai da conta do proprietário, não há crédito a anunciar no portal).

- Regra: líquido zerado **e** saldo disponível e reservado zerados
  (`OwnerTransfer.HasNoPayableBalance`). Reserva positiva mantém o repasse
  aberto de propósito: contas administradas ainda podem consumir ou devolver o
  valor.
- A conclusão é registrada como `PROCESSED` com o marcador persistido
  `settled_without_balance`, no histórico (`processed` com a nota do
  encerramento) e no audit (`transfer.processed`, `reason=no_payable_balance`).
- Gatilhos automáticos: criação a partir de cobrança paga ou recebimento sem
  nada a repassar; **movimento de conta administrada** (consumo da reserva,
  liberação ou estorno); e dedução que zera o líquido.
- A conclusão é **provisória**: se o saldo voltar (estorno de conta
  administrada) ou se a cobrança paga chegar com composição diferente, o
  repasse reabre (`ReopenWithoutPayableBalance`, histórico `reopened`) em vez de
  ficar `PROCESSED` sem lastro ou derrubar o recebimento.
- Baixa manual: `POST /transfers/:id/process` também conclui um repasse zerado
  — aceita `PENDING` ou `APPROVED`, **dispensa o comprovante** (não há saída de
  caixa a comprovar) e é idempotente. Na tela de Repasses/Conciliação o repasse
  aparece como "Sem saldo"/"Liquidado sem saldo", nunca como "aguardando baixa".
- Repasses que ficaram travados antes desta regra são encerrados por
  `cmd/repair-zero-transfers` (`-apply`; roda em modo leitura por padrão).

## Integrações relevantes

- **Bancos / boleto / Pix** — **não implementado (decisão FIN-E2E-35).** O
  produto assume liquidação manual: cobranças são marcadas como pagas via
  `/pay` ou reconciliação manual; repasses e saques são liquidados fora da
  plataforma (PIX/TED) com referência + comprovante registrados pelo operador.
  Não há webhook de pagamento, importação de extrato (OFX/CSV) nem matching
  automático.
- **toca-financial** (serviço Go) — outbox de eventos para cobrança e repasse.
- **Receita / NFS-e** — emissão fiscal por município.
- **Supabase Storage** — comprovantes (proofs), boletos e recibos.
  - Bucket privado: `financial-proofs`
  - Upload: `POST /api/v1/proofs` (`kind=payout|charge|commission`, máx. 20MB)
  - Resposta: URL assinada (TTL ~24h) + `filename` (object path) para persistir no registro financeiro
  - Layout do objeto: `{tenant_id}/{kind}/{yyyy-mm}/{uuid}.{ext}`
  - Degradação segura: quando `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` não estão configuradas, o endpoint responde `503` com mensagem explícita (feature flag por configuração).

## Pendências para drill-down (próxima rodada)

- Detalhar `Dado/Quando/Então` por cenário (payloads, mensagens, máscaras).
- Cenários de quitação parcial, desconto e juros calculados automaticamente.
- Cenários de fechamento contábil mensal.

## Fora de escopo (decisão FIN-E2E-35 — fluxo manual)

- Conciliação bancária automática (importação OFX/CSV, matching automático).
- Webhook PSP para confirmar pagamentos em tempo real.
- Estorno/refund automatizado; cancelamento de repasse aprovado segue manual.
