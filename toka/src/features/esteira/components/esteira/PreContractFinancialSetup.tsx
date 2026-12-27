import { useId, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  ExternalLink,
  Landmark,
  ListTree,
  Lock,
  Percent,
  ReceiptText,
  RotateCcw,
  ShieldAlert,
  WalletCards,
} from "lucide-react";
import { clsx } from "clsx";
import type { DealDTO, Proposal } from "../../../../shared/services/deal.service";
import type { SaleBillingPlanDraft } from "../../../../shared/services/saleBillingPlan.service";
import type { FirstChargeType } from "../../../../shared/rentals/types";
import { Button } from "../../../../shared/ui/button";
import { DatePicker } from "../../../../shared/ui/date-picker";
import { Input, inputClassNames } from "../../../../shared/ui/input";
import { PercentInput } from "../../../../shared/ui/percent-input";
import { formatISODateBR, formatMoneyBR } from "../../../../shared/utils/format";
import { allocationTypeLabel } from "../../../../shared/lib/finance/allocationLabels";
import {
  billingMonths,
  daysBetweenInclusive,
  DEFAULT_LEASE_TERM_MONTHS,
  firstChargeCents,
  firstMonthProRata,
  lastMonthResidual,
  MAX_LEASE_TERM_MONTHS,
  MIN_LEASE_TERM_MONTHS,
} from "../../../../shared/lib/finance/rentalProration";

export interface RentalPreContractPlan {
  startDate: string;
  /** Término efetivo do contrato — dirige o residual do último aluguel. */
  endDate: string;
  /** Término calculado a partir de (início + prazo). */
  suggestedEndDate: string;
  /** Prazo do contrato em meses (padrão 30). */
  termMonths: number;
  firstChargeType: FirstChargeType;
  firstChargeDate: string;
  defaultDueDay: number;
  adminFeePct?: number;
  defaultAdminFeePct?: number;
  adminFeeOverridden?: boolean;
  defaultCommissionPctRent?: number;
  onStartDateChange: (value: string) => void;
  onEndDateChange: (value: string) => void;
  onTermMonthsChange: (value: number) => void;
  onFirstChargeTypeChange: (value: FirstChargeType) => void;
  onFirstChargeDateChange: (value: string) => void;
  onDefaultDueDayChange: (value: number) => void;
  onAdminFeePctChange?: (value: number | undefined) => void;
  onResetAdminFeePct?: () => void;
}

interface PreContractFinancialSetupProps {
  deal: DealDTO;
  latestProposal?: Proposal | null;
  saleDraft?: SaleBillingPlanDraft | null;
  saleDraftCurrent: boolean;
  rentalPlan?: RentalPreContractPlan;
  ready: boolean;
  onConfigureSale: () => void;
  onOpenFinancialPreview: () => void;
  onGoToCommission?: () => void;
}

type AccountPreview = {
  code: string;
  label: string;
  group: string;
  description: string;
};

const SALE_ACCOUNTS: AccountPreview[] = [
  {
    code: "accounts_receivable",
    label: "Recebível do comprador",
    group: "Ativo",
    description: "Entrada, parcelas e saldo em dinheiro conforme o plano aprovado.",
  },
  {
    code: "owner_payable",
    label: "Proprietário a repassar",
    group: "Passivo de terceiros",
    description: "Valor econômico do vendedor, separado da receita da imobiliária.",
  },
  {
    code: "commission_payable",
    label: "Corretores a pagar",
    group: "Passivo de terceiros",
    description: "Obrigações calculadas pela divisão de comissão validada na operação.",
  },
  {
    code: "revenue",
    label: "Receita da imobiliária",
    group: "Resultado",
    description: "Parcela efetivamente retida após corretores, parceiros e royalties.",
  },
];

const RENT_ACCOUNTS: AccountPreview[] = [
  {
    code: "accounts_receivable",
    label: "Aluguel a receber",
    group: "Ativo",
    description: "Aluguel-base e itens cobrados do locatário em cada competência.",
  },
  {
    code: "owner_payable",
    label: "Proprietário a repassar",
    group: "Passivo de terceiros",
    description: "Saldo líquido após administração, intermediação e deduções válidas.",
  },
  {
    code: "commission_payable",
    label: "Corretagem a pagar",
    group: "Passivo de terceiros",
    description: "Intermediação financiada pelo primeiro aluguel e, se preciso, pelos seguintes.",
  },
  {
    code: "revenue",
    label: "Receita de administração",
    group: "Resultado",
    description: "Taxa da imobiliária apropriada mensalmente, sem inflar o aluguel do proprietário.",
  },
];

const isValidDate = (value: string) => Boolean(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

export function isRentalPreContractPlanReady(plan: RentalPreContractPlan): boolean {
  if (!isValidDate(plan.startDate) || !isValidDate(plan.endDate) || !isValidDate(plan.firstChargeDate)) {
    return false;
  }
  if (plan.defaultDueDay < 1 || plan.defaultDueDay > 28) return false;
  if (
    !Number.isFinite(plan.termMonths) ||
    plan.termMonths < MIN_LEASE_TERM_MONTHS ||
    plan.termMonths > MAX_LEASE_TERM_MONTHS
  ) {
    return false;
  }
  if (
    plan.adminFeePct !== undefined &&
    (!Number.isFinite(plan.adminFeePct) || plan.adminFeePct < 0 || plan.adminFeePct > 100)
  ) {
    return false;
  }
  const start = Date.parse(`${plan.startDate}T00:00:00Z`);
  const end = Date.parse(`${plan.endDate}T00:00:00Z`);
  const firstCharge = Date.parse(`${plan.firstChargeDate}T00:00:00Z`);
  return end >= start && firstCharge >= start;
}

/**
 * FinancialPlanRestricted — estado exibido na aba Assinatura para quem NÃO tem
 * acesso financeiro (ex.: corretor sem `finance:read`/`charges:write`).
 *
 * Antes, o painel "Plano financeiro antes do contrato" era renderizado para
 * qualquer perfil que enxergasse a aba: o usuário via o plano-base, a taxa de
 * administração, o mapa de contas e os botões de configuração de recebimento,
 * mesmo sem permissão — e as chamadas por trás (settings/draft) voltavam 403,
 * deixando um "Configuração pendente" que ele não tinha como resolver. O
 * feedback aqui diz o que está restrito, por que a minuta depende disso e a
 * quem pedir acesso.
 */
export function FinancialPlanRestricted() {
  return (
    <section
      aria-labelledby="financial-plan-restricted-title"
      className="mb-5 overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
    >
      <div className="flex items-start gap-3 px-5 py-4">
        <div className="rounded-xl bg-status-warning-soft p-2.5 text-status-warning" aria-hidden="true">
          <ShieldAlert className="size-5" />
        </div>
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <h4 id="financial-plan-restricted-title" className="font-bold text-foreground">
              Plano financeiro restrito
            </h4>
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">
              <Lock className="size-3" /> Área financeira
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Seu perfil não acompanha a configuração financeira desta negociação — forma de recebimento, taxa de
            administração, comissões e repasses. Esses dados ficam com o time financeiro.
          </p>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            A minuta é liberada quando o plano-base é concluído pela área financeira. Se você precisa configurá-lo,
            solicite a permissão <span className="font-medium text-foreground">Financeiro</span> (ou{" "}
            <span className="font-medium text-foreground">Cobranças</span>) a um administrador da imobiliária.
          </p>
        </div>
      </div>
    </section>
  );
}

export function PreContractFinancialSetup({
  deal,
  latestProposal,
  saleDraft,
  saleDraftCurrent,
  rentalPlan,
  ready,
  onConfigureSale,
  onOpenFinancialPreview,
  onGoToCommission,
}: PreContractFinancialSetupProps) {
  const isSale = deal.type === "SALE";
  const accounts = isSale ? SALE_ACCOUNTS : RENT_ACCOUNTS;
  const accountGroups = Array.from(new Set(accounts.map((account) => account.group))).join(" · ");
  const [accountsOpen, setAccountsOpen] = useState(false);
  const accountsPanelId = useId();
  const amount = formatMoneyBR(deal.value || 0);
  const hasAdminFee = rentalPlan?.adminFeePct !== undefined && Number.isFinite(rentalPlan.adminFeePct);
  const adminFee = hasAdminFee ? Math.min(100, Math.max(0, rentalPlan!.adminFeePct!)) : 0;
  const estimatedAdminRevenue = (deal.value || 0) * (adminFee / 100);
  const estimatedOwnerBase = Math.max(0, (deal.value || 0) - estimatedAdminRevenue);

  return (
    <section className="@container mb-5 overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div className="flex flex-col gap-3 border-b border-border bg-muted/30 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
            <WalletCards className="size-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-bold text-foreground">Plano financeiro antes do contrato</h4>
              <span
                className={clsx(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-caption font-bold uppercase tracking-wide",
                  ready
                    ? "border-status-ok/30 bg-status-ok-soft text-status-ok"
                    : "border-status-warning/30 bg-status-warning-soft text-status-warning",
                )}
              >
                {ready ? <CheckCircle2 className="size-3" /> : <AlertCircle className="size-3" />}
                {ready ? "Pronto para a minuta" : "Configuração pendente"}
              </span>
            </div>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
              Defina o recebimento que constará da operação e confira como o sistema separará ativos, receita própria
              e dinheiro de terceiros. Nenhum lançamento contábil é criado nesta etapa.
            </p>
          </div>
        </div>
        {isSale && (
          <Button variant="outline" size="sm" onClick={onOpenFinancialPreview} className="shrink-0 gap-1.5">
            <ReceiptText className="size-4" /> Ver projeção estimada
          </Button>
        )}
      </div>

      <div className="space-y-5 p-5">
        {isSale ? (
          <SalePlanSummary
            amount={amount}
            latestProposal={latestProposal}
            draft={saleDraft}
            draftCurrent={saleDraftCurrent}
            onConfigure={onConfigureSale}
          />
        ) : rentalPlan ? (
          <RentalPlanForm
            deal={deal}
            plan={rentalPlan}
            hasAdminFee={hasAdminFee}
            estimatedAdminRevenue={estimatedAdminRevenue}
            estimatedOwnerBase={estimatedOwnerBase}
            onGoToCommission={onGoToCommission}
          />
        ) : null}
      </div>

      <div className="border-t border-border bg-muted/20">
        <button
          type="button"
          aria-expanded={accountsOpen}
          aria-controls={accountsPanelId}
          onClick={() => setAccountsOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50"
        >
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground">
              <ListTree className="size-3.5" aria-hidden="true" />
            </span>
            <span className="text-sm font-bold text-foreground">Mapa de lançamentos e contas</span>
            <span className="rounded-full border border-border bg-card px-2 py-0.5 text-micro font-semibold text-muted-foreground">
              {accounts.length} contas
            </span>
            <span className="hidden truncate text-xs text-muted-foreground sm:inline">
              {accountGroups}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <span>{accountsOpen ? "Ocultar" : "Ver detalhes"}</span>
            <ChevronDown
              className={clsx("size-4 transition-transform", accountsOpen && "rotate-180")}
              aria-hidden="true"
            />
          </span>
        </button>

        {accountsOpen && (
          <div id={accountsPanelId} className="border-t border-border/70 px-5 py-4">
            <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
              Classificação gerencial automática aplicada quando o fato financeiro for materializado.
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 @[960px]:grid-cols-4">
              {accounts.map((account) => (
                <div key={account.code} className="rounded-xl border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-foreground">{account.label}</p>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-caption font-semibold text-muted-foreground">
                      {account.group}
                    </span>
                  </div>
                  <p className="mt-1 text-caption leading-relaxed text-muted-foreground">{account.description}</p>
                  <code className="mt-2 block text-caption font-semibold text-primary-700">{allocationTypeLabel(account.code)}</code>
                </div>
              ))}
            </div>
            <p className="mt-3 text-caption leading-relaxed text-muted-foreground">
              O código da conta não altera o valor contratual. Ele preserva a origem econômica para conciliação,
              auditoria e eventual reclassificação contábil posterior.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

function SalePlanSummary({
  amount,
  latestProposal,
  draft,
  draftCurrent,
  onConfigure,
}: {
  amount: string;
  latestProposal?: Proposal | null;
  draft?: SaleBillingPlanDraft | null;
  draftCurrent: boolean;
  onConfigure: () => void;
}) {
  const draftLabel = draft?.mode === "INSTALLMENTS" ? `${draft.installment_count} parcelas` : "Pagamento à vista";

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Forma de recebimento da venda</p>
          <h5 className="mt-1 text-lg font-bold text-foreground">{draft ? draftLabel : "Ainda não definida"}</h5>
          <p className="mt-1 text-xs text-muted-foreground">
            Valor negociado: <strong className="text-foreground">{amount}</strong>
            {latestProposal?.payment_method ? ` · Proposta: ${latestProposal.payment_method}` : ""}
          </p>
        </div>
        <Button onClick={onConfigure} size="sm" className="gap-1.5">
          <CreditCard className="size-4" /> {draft ? "Revisar recebimento" : "Definir recebimento"}
        </Button>
      </div>

      {!draft ? (
        <InlineNotice tone="warning" title="A proposta não substitui o plano operacional">
          Registre entrada, parcelas, saldo e eventuais bens em dação antes de gerar a minuta. Sem essa escolha, o
          financeiro não consegue materializar os recebíveis da venda na assinatura.
        </InlineNotice>
      ) : !draftCurrent ? (
        <InlineNotice tone="critical" title="Plano desatualizado">
          O valor do negócio mudou depois do último rascunho. Revise a composição para que ela volte a fechar com o
          total contratado.
        </InlineNotice>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Metric label="Total do plano" value={formatMoneyBR(draft.total_amount_cents / 100)} />
          <Metric label="Primeiro vencimento" value={formatISODateBR(draft.first_due_date.slice(0, 10))} />
          <Metric
            label="Entrada"
            value={draft.down_payment_cents > 0 ? formatMoneyBR(draft.down_payment_cents / 100) : "Sem entrada"}
          />
        </div>
      )}
    </div>
  );
}

function RentalPlanForm({
  deal,
  plan,
  hasAdminFee,
  estimatedAdminRevenue,
  estimatedOwnerBase,
  onGoToCommission,
}: {
  deal: DealDTO;
  plan: RentalPreContractPlan;
  hasAdminFee: boolean;
  estimatedAdminRevenue: number;
  estimatedOwnerBase: number;
  onGoToCommission?: () => void;
}) {
  const ready = isRentalPreContractPlanReady(plan);
  const adminFeeInvalid =
    plan.adminFeePct !== undefined &&
    (!Number.isFinite(plan.adminFeePct) || plan.adminFeePct < 0 || plan.adminFeePct > 100);
  const dealCommissionPct = deal.commission > 0 ? deal.commission : undefined;
  const effectiveCommissionPct = dealCommissionPct ?? plan.defaultCommissionPctRent ?? 100;
  const estimatedCommissionAmount = (deal.value || 0) * (effectiveCommissionPct / 100);
  const commissionFromDeal = dealCommissionPct !== undefined;
  const showAdminReset =
    Boolean(plan.adminFeeOverridden) &&
    plan.defaultAdminFeePct !== undefined &&
    Boolean(plan.onResetAdminFeePct);

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Plano-base da locação</p>
        <h5 className="mt-1 text-lg font-bold text-foreground">Calendário e primeiro aluguel</h5>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          O aluguel de {formatMoneyBR(deal.value || 0)} será a base recorrente. Itens fixos e contas variáveis poderão
          ser vinculados depois, sem misturar receita da imobiliária com o saldo do proprietário.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-x-4 gap-y-3 @[540px]:grid-cols-3 @[540px]:grid-rows-[auto_auto_auto] @[540px]:gap-y-0">
        <Field
          htmlFor="rental-start-date"
          label="Início do contrato"
          hint="Define a primeira competência e o cálculo proporcional."
        >
          <DatePicker
            id="rental-start-date"
            value={plan.startDate}
            onChange={plan.onStartDateChange}
          />
        </Field>
        <Field
          htmlFor="rental-term-months"
          label="Prazo do contrato (meses)"
          hint={`Padrão de ${DEFAULT_LEASE_TERM_MONTHS} meses. O término é calculado a partir do início.`}
        >
          <Input
            id="rental-term-months"
            type="number"
            min={MIN_LEASE_TERM_MONTHS}
            max={MAX_LEASE_TERM_MONTHS}
            inputMode="numeric"
            value={plan.termMonths}
            onChange={(event) => plan.onTermMonthsChange(Number(event.target.value))}
            className="tabular-nums"
          />
        </Field>
        <Field htmlFor="rental-end-date" label="Término do contrato" hint={endDateHint(plan)}>
          <DatePicker
            id="rental-end-date"
            value={plan.endDate}
            onChange={plan.onEndDateChange}
          />
        </Field>
      </div>

      <RentalChargeCalendarPreview plan={plan} monthlyAmount={deal.value || 0} />

      <div>
        <p className="mb-2 text-xs font-bold text-foreground">Tratamento do primeiro aluguel</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <ChoiceCard
            selected={plan.firstChargeType === "same_month_pro_rata"}
            title="Pró-rata no primeiro mês"
            description="Cobra somente os dias ocupados; intermediação insuficiente continua no mês seguinte."
            onClick={() => plan.onFirstChargeTypeChange("same_month_pro_rata")}
          />
          <ChoiceCard
            selected={plan.firstChargeType === "next_month_accumulated"}
            title="Acumular no próximo mês"
            description="Leva o proporcional para a cobrança seguinte, junto do primeiro mês integral."
            onClick={() => plan.onFirstChargeTypeChange("next_month_accumulated")}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-x-4 gap-y-3 @[540px]:grid-cols-2 @[540px]:grid-rows-[auto_auto_auto] @[540px]:gap-y-0">
        <Field
          htmlFor="rental-first-charge-date"
          label="Primeiro vencimento"
          hint="Nunca pode ser anterior ao início da locação."
        >
          <DatePicker
            id="rental-first-charge-date"
            value={plan.firstChargeDate}
            onChange={plan.onFirstChargeDateChange}
          />
        </Field>
        <Field
          htmlFor="rental-default-due-day"
          label="Dia padrão dos próximos vencimentos"
          hint="Use de 1 a 28 para existir em todos os meses."
        >
          <Input
            id="rental-default-due-day"
            type="number"
            min={1}
            max={28}
            value={plan.defaultDueDay}
            onChange={(event) => plan.onDefaultDueDayChange(Number(event.target.value))}
            className="tabular-nums"
          />
        </Field>
      </div>

      <div className="rounded-2xl border border-border bg-muted/20 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Remuneração da imobiliária e intermediação
            </p>
            <p className="mt-0.5 text-caption leading-relaxed text-muted-foreground">
              Valores pré-preenchidos com os parâmetros padrão da imobiliária; o que ficar definido aqui é congelado no contrato.
            </p>
          </div>
          <a
            href="/configuracoes/financeiro"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-caption font-semibold text-primary transition-colors hover:bg-primary/10 hover:text-primary"
          >
            Alterar padrões
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 @[540px]:grid-cols-2">
          <div className="flex flex-col justify-between rounded-xl border border-border bg-card p-3.5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <Percent className="size-3.5 text-primary" aria-hidden="true" />
                  Comissão de intermediação
                </p>
                <span
                  className={clsx(
                    "inline-flex items-center rounded-full border px-2 py-0.5 text-micro font-semibold",
                    commissionFromDeal
                      ? "border-primary/25 bg-primary/10 text-primary"
                      : "border-border bg-muted text-muted-foreground",
                  )}
                >
                  {commissionFromDeal ? "Definida no negócio" : "Padrão da imobiliária"}
                </span>
              </div>
              <p className="mt-2 text-base font-bold tabular-nums text-foreground">
                {effectiveCommissionPct.toLocaleString("pt-BR")}%{" "}
                <span className="text-sm font-semibold text-muted-foreground">
                  · {formatMoneyBR(estimatedCommissionAmount)}
                </span>
              </p>
              <p className="mt-1 text-caption leading-relaxed text-muted-foreground">
                Corretor · referência sobre o 1º aluguel cheio. Financiada pelo primeiro aluguel (e pelos seguintes se o pró-rata for insuficiente).
              </p>
            </div>
            {onGoToCommission && (
              <div className="mt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onGoToCommission}
                  className="h-8 gap-1.5 text-xs font-semibold"
                >
                  Ajustar comissão e rateio
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            )}
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-border bg-card p-3.5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="rental-admin-fee-pct" className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <Landmark className="size-3.5 text-primary" aria-hidden="true" />
                  Taxa de administração mensal
                </label>
                {plan.adminFeeOverridden ? (
                  <span className="inline-flex items-center rounded-full border border-status-warning/30 bg-status-warning-soft px-2 py-0.5 text-micro font-semibold text-status-warning">
                    Personalizada neste contrato
                  </span>
                ) : plan.defaultAdminFeePct !== undefined ? (
                  <span className="inline-flex items-center rounded-full border border-border bg-muted px-2 py-0.5 text-micro font-semibold text-muted-foreground">
                    Padrão da imobiliária
                  </span>
                ) : null}
              </div>

              <div className="relative mt-2">
                <PercentInput
                  id="rental-admin-fee-pct"
                  value={plan.adminFeePct}
                  onChange={(value) => plan.onAdminFeePctChange?.(value)}
                  readOnly={!plan.onAdminFeePctChange}
                  fractionDigits={2}
                  placeholder={plan.defaultAdminFeePct !== undefined ? plan.defaultAdminFeePct.toLocaleString("pt-BR") : "10"}
                  aria-invalid={adminFeeInvalid}
                  className={clsx(inputClassNames, "pr-8 tabular-nums")}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-muted-foreground"
                >
                  %
                </span>
              </div>

              {adminFeeInvalid ? (
                <p className="mt-1 text-caption font-semibold text-status-critical">
                  Informe um percentual entre 0% e 100%.
                </p>
              ) : (
                <p className="mt-1 text-caption leading-relaxed text-muted-foreground">
                  Imobiliária · retida mensalmente sobre o aluguel bruto
                  {hasAdminFee ? ` (${formatMoneyBR(estimatedAdminRevenue)}/mês).` : "."}
                </p>
              )}
            </div>

            {showAdminReset && (
              <div className="mt-2.5">
                <button
                  type="button"
                  onClick={plan.onResetAdminFeePct}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-caption font-semibold text-primary transition-colors hover:bg-primary/10"
                >
                  <RotateCcw className="size-3" aria-hidden="true" />
                  Usar padrão ({plan.defaultAdminFeePct!.toLocaleString("pt-BR")}%)
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Metric label="Aluguel-base mensal" value={formatMoneyBR(deal.value || 0)} icon={CalendarDays} />
        <Metric
          label={hasAdminFee ? `Receita adm. mensal (${plan.adminFeePct!.toLocaleString("pt-BR")}%)` : "Receita adm. mensal"}
          value={hasAdminFee ? formatMoneyBR(estimatedAdminRevenue) : "Conforme parâmetros"}
          icon={Landmark}
        />
        <Metric
          label="Base mensal do proprietário"
          value={hasAdminFee ? formatMoneyBR(estimatedOwnerBase) : "Apurada na liquidação"}
          icon={WalletCards}
        />
      </div>

      {!ready && (
        <InlineNotice tone="critical" title="Revise o plano-base da locação">
          A vigência deve ser válida, o prazo precisa ficar entre {MIN_LEASE_TERM_MONTHS} e {MAX_LEASE_TERM_MONTHS} meses,
          o primeiro vencimento não pode anteceder o início, o dia padrão deve ficar entre 1 e 28 e a taxa de administração
          deve ficar entre 0% e 100%.
        </InlineNotice>
      )}
    </div>
  );
}

/**
 * Dica do campo "Término": explica de onde veio a data.
 *
 * Quando o término bate com (início + prazo) é só confirmar o cálculo; quando o
 * operador escolhe outra data, a dica mostra quantos dias sobraram (ou faltaram)
 * em relação ao prazo — são esses dias que o residual do último aluguel cobra.
 */
function endDateHint(plan: RentalPreContractPlan): string {
  const computed = plan.suggestedEndDate;
  if (!plan.endDate) return computed ? `Calculado pelo prazo: ${formatISODateBR(computed)}` : "Informe a vigência final.";
  if (computed && plan.endDate === computed) {
    return `${plan.termMonths} meses a partir do início: ${formatISODateBR(computed)}`;
  }
  if (computed) {
    const diffDays = signedDaysBetween(computed, plan.endDate);
    if (diffDays > 0) {
      return `Término ${diffDays} dia(s) depois do prazo de ${plan.termMonths} meses — o último aluguel será proporcional.`;
    }
    if (diffDays < 0) {
      return `Término ${Math.abs(diffDays)} dia(s) antes do prazo de ${plan.termMonths} meses — o último aluguel será proporcional.`;
    }
  }
  return "Data escolhida manualmente; o prazo foi ajustado para os meses inteiros.";
}

function signedDaysBetween(fromISO: string, toISO: string): number {
  const forward = daysBetweenInclusive(fromISO, toISO);
  if (forward > 0) return forward - 1;
  const backward = daysBetweenInclusive(toISO, fromISO);
  return backward > 0 ? -(backward - 1) : 0;
}

/**
 * RentalChargeCalendarPreview — o que o contrato vai cobrar nas pontas.
 *
 * O backend já calcula o primeiro mês (pró-rata) e o último (residual do
 * término) na geração das cobranças; esta prévia mostra os MESMOS números antes
 * de gerar a minuta, com a base em dias, para o operador perceber o efeito de
 * mudar prazo/início/término — e conferir que o residual do fim não virou um mês
 * cheio nem sumiu.
 */
function RentalChargeCalendarPreview({ plan, monthlyAmount }: { plan: RentalPreContractPlan; monthlyAmount: number }) {
  const monthlyCents = Math.round((monthlyAmount || 0) * 100);
  const startValid = isValidDate(plan.startDate);
  const endValid = isValidDate(plan.endDate);
  if (!startValid || !endValid || monthlyCents <= 0) return null;

  const isSameMonth = plan.startDate.slice(0, 7) === plan.endDate.slice(0, 7);
  const first = firstMonthProRata(plan.startDate, monthlyCents, plan.endDate);
  const residual = isSameMonth ? first : lastMonthResidual(plan.endDate, monthlyCents);
  const firstCharge = firstChargeCents(plan.startDate, plan.endDate, monthlyCents, plan.firstChargeType);
  const months = billingMonths(plan.startDate, plan.endDate);
  const contractDays = daysBetweenInclusive(plan.startDate, plan.endDate);
  const accumulated = plan.firstChargeType === "next_month_accumulated";

  return (
    <div className="rounded-2xl border border-border bg-muted/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Calendário de cobranças do contrato</p>
        <span className="rounded-full bg-card px-2 py-0.5 text-xs font-semibold text-muted-foreground">
          {months} mês(es) de calendário · {contractDays} dia(s) de contrato
        </span>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Metric
          label={accumulated ? "1ª cobrança (pró-rata + mês seguinte)" : "1º aluguel (pró-rata)"}
          value={formatMoneyBR(fromCents(firstCharge))}
          icon={CalendarDays}
        />
        <Metric
          label="Último aluguel (residual do término)"
          value={formatMoneyBR(fromCents(residual.cents))}
          icon={ReceiptText}
        />
        <Metric
          label="Aluguel mensal cheio"
          value={formatMoneyBR(monthlyAmount || 0)}
          icon={WalletCards}
        />
      </div>

      <ul className="mt-3 space-y-1 text-xs leading-relaxed text-muted-foreground">
        <li>
          Pró-rata: <strong className="text-foreground">{first.days} de {first.daysInMonth} dia(s)</strong> do mês inicial
          {accumulated ? " — somado ao mês seguinte, que também entra proporcional se o contrato terminar dentro dele." : "."}
        </li>
        <li>
          Residual: <strong className="text-foreground">{residual.days} de {residual.daysInMonth} dia(s)</strong> do mês final
          {residual.days === residual.daysInMonth ? " (mês cheio — o término cai no último dia)." : isSameMonth ? " (contrato dentro de um único mês)." : "."}
        </li>
        <li>
          O cálculo usa os dias reais de cada mês (28 a 31) — o mesmo critério que o financeiro aplica ao gerar as
          cobranças na assinatura.
        </li>
      </ul>
    </div>
  );
}

function fromCents(cents: number): number {
  return (cents || 0) / 100;
}

function Field({
  htmlFor,
  label,
  hint,
  children,
}: {
  htmlFor?: string;
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  if (htmlFor) {
    return (
      <div className="min-w-0 @[540px]:row-span-3 @[540px]:grid @[540px]:grid-rows-subgrid @[540px]:gap-y-0">
        <label htmlFor={htmlFor} className="mb-1.5 block self-end text-xs font-bold leading-4 text-foreground">
          {label}
        </label>
        <div className="min-w-0">{children}</div>
        <span className="mt-1 block min-h-8 text-caption leading-4 text-muted-foreground">{hint}</span>
      </div>
    );
  }
  return (
    <label className="block min-w-0 @[540px]:row-span-3 @[540px]:grid @[540px]:grid-rows-subgrid @[540px]:gap-y-0">
      <span className="mb-1.5 block self-end text-xs font-bold leading-4 text-foreground">{label}</span>
      <span className="block min-w-0">{children}</span>
      <span className="mt-1 block min-h-8 text-caption leading-4 text-muted-foreground">{hint}</span>
    </label>
  );
}

function ChoiceCard({
  selected,
  title,
  description,
  onClick,
}: {
  selected: boolean;
  title: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={clsx(
        "rounded-xl border p-3 text-left transition-colors",
        selected ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-muted/40",
      )}
    >
      <span className="flex items-center gap-2 text-xs font-bold text-foreground">
        <span className={clsx("size-3 rounded-full border-2", selected ? "border-primary bg-primary" : "border-muted-foreground/50")} />
        {title}
      </span>
      <span className="mt-1.5 block text-caption leading-4 text-muted-foreground">{description}</span>
    </button>
  );
}

function Metric({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon?: typeof CalendarDays;
}) {
  return (
    <div className="rounded-xl border border-border bg-muted/25 p-3">
      <p className="flex items-center gap-1.5 text-caption font-bold uppercase tracking-wide text-muted-foreground">
        {Icon && <Icon className="size-3" />}
        {label}
      </p>
      <p className="mt-1 text-sm font-bold tabular-nums text-foreground">{value}</p>
    </div>
  );
}

function InlineNotice({
  tone,
  title,
  children,
}: {
  tone: "warning" | "critical";
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={clsx(
        "flex items-start gap-3 rounded-xl border p-3",
        tone === "warning"
          ? "border-status-warning/30 bg-status-warning-soft text-status-warning"
          : "border-status-critical/30 bg-status-critical-soft text-status-critical",
      )}
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      <div>
        <p className="text-xs font-bold">{title}</p>
        <p className="mt-1 text-caption leading-relaxed">{children}</p>
      </div>
    </div>
  );
}
