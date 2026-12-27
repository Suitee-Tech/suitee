import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Loader2, PenTool, WalletCards } from "lucide-react";
import { clsx } from "clsx";
import type { DealDTO } from "../../../../shared/services/deal.service";
import type { Contract } from "../../../../shared/contracts/types";
import { propertyService, type PropertyDTO } from "../../../../shared/services/property.service";
import { unwrapApiData } from "../../../../shared/services/api";
import { useOptionalAuth } from "../../../../shared/context/AuthContext";
import { useAuthUser } from "../../../../shared/context/AuthUserContext";
import { usePermissionsContext } from "../../../../shared/context/PermissionsContext";
import { useDealGuarantee } from "../../../../shared/hooks/useDealGuarantee";
import { formatGuaranteeStatusLabel } from "../../../../shared/components/contracts/ContractGuaranteeCard";
import { BillingPlanWizard } from "../../../../shared/components/BillingPlanWizard";
import { Button } from "../../../../shared/ui/button";
import { GuaranteeSelectorCard } from "./GuaranteeSelectorCard";
import { CommissionSplitCard } from "./CommissionSplitCard";
import { FinancialPlanRestricted, PreContractFinancialSetup } from "./PreContractFinancialSetup";
import { useRentalPreContractPlan, useSaleBillingPlanDraft } from "./usePreContractPlan";
import type { CondicoesStepId, NavigateEsteiraTab } from "./tabs";

type StepBadgeTone = "ok" | "warning" | "critical" | "info" | "muted";

interface ConditionsStepMeta {
  id: CondicoesStepId;
  label: string;
  badge: string;
  tone: StepBadgeTone;
  complete: boolean;
}

const STEP_BADGE_CLASS: Record<StepBadgeTone, string> = {
  ok: "border-status-ok/25 bg-status-ok-soft text-status-ok",
  warning: "border-status-warning/30 bg-status-warning-soft text-status-warning",
  critical: "border-status-critical/30 bg-status-critical-soft text-status-critical",
  info: "border-primary/25 bg-primary/10 text-primary",
  muted: "border-border bg-muted text-muted-foreground",
};

export function ConditionsTab({
  dealDetails,
  latestContract,
  initialStep,
  initialStepRequestKey,
  onRefresh,
  onGoToTab,
}: {
  dealDetails: DealDTO | null;
  latestContract?: Contract | null;
  initialStep?: CondicoesStepId;
  /** Incrementado pelo pai a cada deep-link para permitir re-focar a mesma sub-etapa. */
  initialStepRequestKey?: number;
  onRefresh: () => void;
  onGoToTab: NavigateEsteiraTab;
}) {
  const queryClient = useQueryClient();
  const { user: me } = useAuthUser();
  const auth = useOptionalAuth();
  const tenantId = auth?.user?.current_company_id ?? me?.current_company_id ?? dealDetails?.tenant_id ?? "no-tenant";
  const { can, isLoading: isLoadingPermissions } = usePermissionsContext();
  const canSeeFinancialPlan = can("finance:read") || can("charges:write");

  const isRentalDeal = dealDetails?.type === "RENT";
  const isSaleDeal = dealDetails?.type === "SALE";
  const hasContract = Boolean(latestContract);

  const [property, setProperty] = useState<PropertyDTO | null>(null);
  const [showBillingDraftWizard, setShowBillingDraftWizard] = useState(false);

  const defaultStepForDeal = (isRent: boolean): CondicoesStepId => (isRent ? "garantia" : "comissao");
  const [activeStep, setActiveStep] = useState<CondicoesStepId>(() => {
    if (initialStep && (initialStep !== "garantia" || isRentalDeal)) return initialStep;
    return defaultStepForDeal(isRentalDeal);
  });

  useEffect(() => {
    if (!dealDetails?.id) return;
    if (initialStep && (initialStep !== "garantia" || isRentalDeal)) {
      setActiveStep(initialStep);
      return;
    }
    setActiveStep((current) => {
      if (current === "garantia" && !isRentalDeal) return "comissao";
      return current;
    });
  }, [dealDetails?.id, initialStep, initialStepRequestKey, isRentalDeal]);

  useEffect(() => {
    if (!dealDetails?.property_id || !isRentalDeal) {
      setProperty(null);
      return;
    }
    let cancelled = false;
    propertyService
      .getById?.(dealDetails.property_id)
      ?.then((data) => {
        if (!cancelled) setProperty(unwrapApiData(data));
      })
      ?.catch(() => {
        if (!cancelled) setProperty(null);
      });
    return () => {
      cancelled = true;
    };
  }, [dealDetails?.property_id, isRentalDeal]);

  const guaranteeQuery = useDealGuarantee(dealDetails?.id, isRentalDeal);
  const activeGuarantee = guaranteeQuery.data?.active ?? null;

  const { billingDraft, refreshBillingDraft } = useSaleBillingPlanDraft(
    dealDetails,
    tenantId,
    canSeeFinancialPlan,
  );
  const {
    rentalPreContractPlan,
    rentalFinancialReady,
    financialSettingsQuery,
  } = useRentalPreContractPlan({
    dealDetails,
    tenantId,
    canSeeFinancialPlan,
  });

  const proposals = dealDetails?.proposals ?? [];
  const latestProposal = proposals.length > 0 ? proposals[proposals.length - 1] : null;
  const isAmendmentContract = Boolean(latestContract?.amends_contract_id?.trim());
  const effectiveSaleDraftAmount = (isAmendmentContract ? latestContract?.value : undefined) || dealDetails?.value || 0;
  const saleDraftCurrent =
    Boolean(billingDraft) && billingDraft!.total_amount_cents === Math.round(effectiveSaleDraftAmount * 100);
  const financialReady = isSaleDeal ? saleDraftCurrent : rentalFinancialReady;

  const participations = dealDetails?.broker_participations ?? [];
  const splitSum = participations.reduce((sum, p) => sum + (p.percentage ?? 0), 0);
  const splitInvalid = participations.length > 0 && Math.abs(splitSum - 100) >= 0.02;
  const configuredPct =
    dealDetails && dealDetails.commission > 0
      ? dealDetails.commission
      : isRentalDeal
        ? (financialSettingsQuery.data?.default_commission_pct_rent ?? 100)
        : (financialSettingsQuery.data?.default_commission_pct_sale ?? 6);

  const guaranteeStepBadge: Omit<ConditionsStepMeta, "id" | "label"> = !activeGuarantee
    ? { badge: "Pendente", tone: "warning", complete: false }
    : activeGuarantee.workflow_status === "GARANTIA_ATIVA"
      ? { badge: "Ativa", tone: "ok", complete: true }
      : {
          badge: formatGuaranteeStatusLabel(activeGuarantee.workflow_status),
          tone:
            activeGuarantee.workflow_status === "APROVADA"
              ? "ok"
              : activeGuarantee.workflow_status === "RECUSADA" || activeGuarantee.workflow_status === "GARANTIA_DESCOBERTA"
                ? "critical"
                : "warning",
          complete: activeGuarantee.workflow_status === "APROVADA",
        };

  const commissionStepBadge: Omit<ConditionsStepMeta, "id" | "label"> = splitInvalid
    ? { badge: "Revisar rateio", tone: "warning", complete: false }
    : participations.length > 0 || (dealDetails?.commission ?? 0) > 0
      ? { badge: `${configuredPct}%`, tone: "ok", complete: true }
      : { badge: `Padrão ${configuredPct}%`, tone: "muted", complete: true };

  const financialStepBadge: Omit<ConditionsStepMeta, "id" | "label"> = hasContract
    ? { badge: "Aplicado", tone: "ok", complete: true }
    : isLoadingPermissions
      ? { badge: "Verificando", tone: "muted", complete: false }
      : !canSeeFinancialPlan
        ? { badge: "Restrito", tone: "muted", complete: false }
        : financialReady
          ? { badge: "Pronto", tone: "ok", complete: true }
          : { badge: "Pendente", tone: "warning", complete: false };

  const visibleSteps: ConditionsStepMeta[] = useMemo(() => {
    const list: ConditionsStepMeta[] = [];
    if (isRentalDeal) {
      list.push({ id: "garantia", label: "Garantia", ...guaranteeStepBadge });
    }
    list.push({ id: "comissao", label: "Comissão", ...commissionStepBadge });
    list.push({ id: "financeiro", label: "Plano financeiro", ...financialStepBadge });
    return list;
  }, [
    isRentalDeal,
    guaranteeStepBadge.badge,
    guaranteeStepBadge.tone,
    guaranteeStepBadge.complete,
    commissionStepBadge.badge,
    commissionStepBadge.tone,
    commissionStepBadge.complete,
    financialStepBadge.badge,
    financialStepBadge.tone,
    financialStepBadge.complete,
  ]);

  const effectiveStep: CondicoesStepId = visibleSteps.some((step) => step.id === activeStep)
    ? activeStep
    : visibleSteps[0].id;
  const activeStepIndex = visibleSteps.findIndex((step) => step.id === effectiveStep);
  const prevStep = activeStepIndex > 0 ? visibleSteps[activeStepIndex - 1] : null;
  const nextStep = activeStepIndex >= 0 && activeStepIndex < visibleSteps.length - 1
    ? visibleSteps[activeStepIndex + 1]
    : null;

  const handleStepKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const nextIdx = (idx + delta + visibleSteps.length) % visibleSteps.length;
    const nextId = visibleSteps[nextIdx].id;
    setActiveStep(nextId);
    document.getElementById(`conditions-step-tab-${nextId}`)?.focus();
  };

  if (!dealDetails) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
        Selecione um negócio para configurar garantia, comissão e plano financeiro.
      </div>
    );
  }

  const renderStepFooter = () => (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3.5">
      {prevStep ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setActiveStep(prevStep.id)}
          className="gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {prevStep.label}
        </Button>
      ) : (
        <span />
      )}
      {nextStep ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setActiveStep(nextStep.id)}
          className="gap-1.5 text-xs font-semibold"
        >
          Próxima etapa: {nextStep.label}
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Button>
      ) : (
        <Button
          type="button"
          size="sm"
          onClick={() => onGoToTab("contrato")}
          className="gap-1.5 text-xs font-semibold"
        >
          <PenTool className="size-3.5" aria-hidden="true" />
          Ir para Assinatura
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Button>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Etapas das condições"
        className={clsx(
          "grid gap-1.5 rounded-2xl border border-border bg-card p-1.5 shadow-sm",
          visibleSteps.length === 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2",
        )}
      >
        {visibleSteps.map((step, index) => {
          const selected = step.id === effectiveStep;
          return (
            <button
              key={step.id}
              id={`conditions-step-tab-${step.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`conditions-step-panel-${step.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveStep(step.id)}
              onKeyDown={(event) => handleStepKeyDown(event, index)}
              className={clsx(
                "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                selected
                  ? "border-primary/40 bg-primary/10 shadow-xs"
                  : "border-transparent bg-transparent hover:bg-muted/60",
              )}
            >
              <span
                aria-hidden="true"
                className={clsx(
                  "flex size-6 shrink-0 items-center justify-center rounded-full text-caption font-bold transition-colors",
                  step.complete && !selected
                    ? "bg-status-ok-soft text-status-ok"
                    : selected
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {step.complete && !selected ? <Check className="size-3.5" /> : index + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={clsx(
                    "block truncate text-xs font-bold leading-tight",
                    selected ? "text-primary" : "text-foreground",
                  )}
                >
                  {step.label}
                </span>
                <span
                  className={clsx(
                    "mt-1 inline-flex max-w-full items-center truncate rounded-full border px-1.5 py-px text-micro font-semibold leading-tight",
                    STEP_BADGE_CLASS[step.tone],
                  )}
                >
                  {step.badge}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {effectiveStep === "garantia" && isRentalDeal && (
        <div
          id="conditions-step-panel-garantia"
          role="tabpanel"
          aria-labelledby="conditions-step-tab-garantia"
          className="space-y-4 [&>*:first-child]:mb-0"
        >
          <GuaranteeSelectorCard
            dealId={dealDetails.id}
            baseRentReais={dealDetails.value || 0}
            condominiumReais={property?.pricing?.condominium_fee?.current_amount ?? 0}
            iptuMonthlyReais={
              property?.pricing?.property_tax?.current_amount
                ? Math.round((property.pricing.property_tax.current_amount / 12) * 100) / 100
                : 0
            }
            onGoToDocumentation={() => onGoToTab("documentacao")}
          />
          {renderStepFooter()}
        </div>
      )}

      {effectiveStep === "comissao" && (
        <div
          id="conditions-step-panel-comissao"
          role="tabpanel"
          aria-labelledby="conditions-step-tab-comissao"
          className="space-y-4"
        >
          <CommissionSplitCard
            deal={dealDetails}
            dealValue={dealDetails.value}
            locked={dealDetails.status === "CONVERTED" || dealDetails.status === "CANCELLED"}
            onUpdated={onRefresh}
          />
          {renderStepFooter()}
        </div>
      )}

      {effectiveStep === "financeiro" && (
        <div
          id="conditions-step-panel-financeiro"
          role="tabpanel"
          aria-labelledby="conditions-step-tab-financeiro"
          className="space-y-4 [&>*:first-child]:mb-0"
        >
          {hasContract ? (
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-status-ok-soft text-status-ok">
                  <CheckCircle2 className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <h4 className="font-bold text-foreground">Plano financeiro vinculado ao contrato</h4>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    A minuta já foi gerada para esta negociação. Alterações de cobrança ou recebimento acontecem na aba{" "}
                    <strong>Financeiro</strong> ou por revisão da minuta em <strong>Assinatura</strong>.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => onGoToTab("financeiro")} className="gap-1.5 text-xs font-semibold">
                      <WalletCards className="size-3.5" aria-hidden="true" />
                      Abrir Financeiro
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => onGoToTab("contrato")} className="gap-1.5 text-xs font-semibold">
                      <PenTool className="size-3.5" aria-hidden="true" />
                      Abrir Assinatura
                    </Button>
                  </div>
                </div>
              </div>
            </section>
          ) : isLoadingPermissions ? (
            <div className="flex items-center gap-2 rounded-2xl border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Verificando acesso à área financeira...
            </div>
          ) : canSeeFinancialPlan ? (
            <PreContractFinancialSetup
              deal={dealDetails}
              latestProposal={latestProposal}
              saleDraft={billingDraft}
              saleDraftCurrent={saleDraftCurrent}
              rentalPlan={isRentalDeal ? rentalPreContractPlan : undefined}
              ready={financialReady}
              onConfigureSale={() => setShowBillingDraftWizard(true)}
              onOpenFinancialPreview={() => onGoToTab("financeiro")}
              onGoToCommission={() => setActiveStep("comissao")}
            />
          ) : (
            <FinancialPlanRestricted />
          )}
          {renderStepFooter()}
        </div>
      )}

      {showBillingDraftWizard && isSaleDeal && dealDetails.id && (
        <BillingPlanWizard
          mode="draft"
          dealId={dealDetails.id}
          contractId=""
          contractType="SALE"
          defaultTotalAmount={effectiveSaleDraftAmount}
          onClose={() => setShowBillingDraftWizard(false)}
          onSaved={() => {
            refreshBillingDraft();
            void queryClient.invalidateQueries({ queryKey: ["financial-preview", tenantId] });
            setShowBillingDraftWizard(false);
          }}
        />
      )}
    </div>
  );
}
