import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  History,
  Info,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { useOptionalAuth } from "../../../../shared/context/AuthContext";
import { usePermissionsContext } from "../../../../shared/context/PermissionsContext";
import { useDealGuarantee, dealGuaranteeQueryKey } from "../../../../shared/hooks/useDealGuarantee";
import {
  guaranteeService,
  type DealGuarantee,
  type GuaranteeBillingChannel,
  type GuaranteeCommissionKind,
  type GuaranteeSubtype,
  type GuaranteeType,
  type GuaranteeWorkflowStatus,
} from "../../../../shared/services/guarantee.service";
import {
  GUARANTEE_CATALOG,
  getGuaranteeCatalogItem,
  simulateGuaranteePricing,
} from "../../../../shared/lib/guaranteePricing";
import { formatGuaranteeStatusLabel } from "../../../../shared/components/contracts/ContractGuaranteeCard";
import { Button } from "../../../../shared/ui/button";
import { formatCurrencyBRL } from "../../../../shared/utils/format";
import { notifyApiError } from "../../../../shared/services/errorToast";
import {
  ALLOWED_WORKFLOW_TRANSITIONS,
  buildGuaranteeDetailsPayload,
  fromCents,
  toCents,
} from "./guarantee/guaranteeFormState";
import { GuaranteePriceLayers } from "./guarantee/GuaranteePriceLayers";
import { GuaranteeComparatorGrid } from "./guarantee/GuaranteeComparatorGrid";
import { GuaranteeModalityFields } from "./guarantee/GuaranteeModalityFields";
import { GuaranteeWorkflowPanel } from "./guarantee/GuaranteeWorkflowPanel";

interface GuaranteeSelectorCardProps {
  dealId: string;
  baseRentReais: number;
  condominiumReais?: number;
  iptuMonthlyReais?: number;
  defaultIncomeMultiple?: number;
  verifiedIncomeReais?: number;
  onSaved?: (active: DealGuarantee | null) => void;
  onGoToDocumentation?: () => void;
}

export function GuaranteeSelectorCard({
  dealId,
  baseRentReais,
  condominiumReais = 0,
  iptuMonthlyReais = 0,
  defaultIncomeMultiple,
  verifiedIncomeReais = 0,
  onSaved,
  onGoToDocumentation,
}: GuaranteeSelectorCardProps) {
  const tenantId = useOptionalAuth()?.user?.current_company_id;
  const queryClient = useQueryClient();
  const { can } = usePermissionsContext();
  const canWrite = can("deals:write");
  const canApprove = can("deals:approve") || can("settings:manage_rent_analysis");

  const { data: view, isLoading, isError, refetch } = useDealGuarantee(dealId, Boolean(dealId));
  const active = view?.active ?? null;
  const history = (view?.history ?? []).filter((item) => !item.is_active);
  const policyMultiple = defaultIncomeMultiple ?? view?.policy?.default_income_multiple ?? 3.0;
  const acceptedTypes = useMemo(() => {
    const allowed = view?.accepted_options;
    if (allowed === undefined) return GUARANTEE_CATALOG;
    if (allowed.length === 0) return [];
    const set = new Set(allowed);
    return GUARANTEE_CATALOG.filter((item) => set.has(item.type));
  }, [view?.accepted_options]);
  const noAcceptedOverlap = view?.accepted_options !== undefined && acceptedTypes.length === 0;

  const [selectedType, setSelectedType] = useState<GuaranteeType>("SEGURO_FIANCA");
  const [subtype, setSubtype] = useState<GuaranteeSubtype>("DINHEIRO");
  const [billingChannel, setBillingChannel] = useState<GuaranteeBillingChannel>("BOLETO");
  const [chargeMonthly, setChargeMonthly] = useState(true);
  const [providerName, setProviderName] = useState("");
  const [policyOrRef, setPolicyOrRef] = useState("");
  const [totalAmount, setTotalAmount] = useState<number | undefined>(undefined);
  const [installments, setInstallments] = useState<number>(12);
  const [installmentAmount, setInstallmentAmount] = useState<number | undefined>(undefined);
  const [validFrom, setValidFrom] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [condominium, setCondominium] = useState<number | undefined>(condominiumReais > 0 ? condominiumReais : undefined);
  const [iptuMonthly, setIptuMonthly] = useState<number | undefined>(iptuMonthlyReais > 0 ? iptuMonthlyReais : undefined);
  const [fireInsurance, setFireInsurance] = useState<number | undefined>(undefined);
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [notaryOffice, setNotaryOffice] = useState("");
  const [savingsAccountSummary, setSavingsAccountSummary] = useState("");
  const [commissionKind, setCommissionKind] = useState<GuaranteeCommissionKind>("NONE");
  const [commissionAmount, setCommissionAmount] = useState<number | undefined>(undefined);

  const [showPackageInputs, setShowPackageInputs] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showWorkflow, setShowWorkflow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [nextStatus, setNextStatus] = useState<GuaranteeWorkflowStatus>("EM_ANALISE_RISCO");
  const [statusNote, setStatusNote] = useState("");
  const [bureauDoc, setBureauDoc] = useState("");
  const [initializedForDeal, setInitializedForDeal] = useState<string>("");
  const condoTouchedRef = useRef(false);
  const iptuTouchedRef = useRef(false);

  useEffect(() => {
    const key = `${dealId}:${active?.id ?? "none"}:${active?.version ?? 0}`;
    if (!view || initializedForDeal === key) return;
    setInitializedForDeal(key);
    condoTouchedRef.current = false;
    iptuTouchedRef.current = false;
    if (active) {
      setSelectedType(active.type);
      setSubtype(active.subtype ?? "DINHEIRO");
      setBillingChannel(active.billing_channel ?? "NONE");
      setChargeMonthly(active.charge_monthly);
      setProviderName(typeof active.details?.provider_name === "string" ? active.details.provider_name : "");
      setPolicyOrRef(active.policy_or_ref ?? "");
      setTotalAmount(fromCents(active.total_amount_cents));
      setInstallments(active.installments > 0 ? active.installments : 12);
      setInstallmentAmount(fromCents(active.installment_cents));
      setValidFrom(active.valid_from?.slice(0, 10) ?? "");
      setValidUntil(active.valid_until?.slice(0, 10) ?? "");
      setCondominium(fromCents(active.condominium_cents) ?? (condominiumReais > 0 ? condominiumReais : undefined));
      setIptuMonthly(fromCents(active.iptu_monthly_cents) ?? (iptuMonthlyReais > 0 ? iptuMonthlyReais : undefined));
      setFireInsurance(fromCents(active.fire_insurance_cents));
      setRegistrationNumber(typeof active.details?.registration_number === "string" ? active.details.registration_number : "");
      setNotaryOffice(typeof active.details?.notary_office === "string" ? active.details.notary_office : "");
      setSavingsAccountSummary(typeof active.details?.savings_account_summary === "string" ? active.details.savings_account_summary : "");
      setCommissionKind(active.commission_kind ?? "NONE");
      setCommissionAmount(fromCents(active.commission_cents));
    } else {
      const defaultMeta =
        acceptedTypes.find((item) => item.type === "SEGURO_FIANCA") ??
        acceptedTypes[0] ??
        getGuaranteeCatalogItem("SEGURO_FIANCA");
      setSelectedType(defaultMeta?.type ?? "SEGURO_FIANCA");
      setSubtype("DINHEIRO");
      setBillingChannel(defaultMeta?.supportsMonthlyInstallment ? defaultMeta.defaultBillingChannel : "NONE");
      setChargeMonthly(Boolean(defaultMeta?.supportsMonthlyInstallment && defaultMeta.defaultBillingChannel === "BOLETO"));
      setProviderName("");
      setPolicyOrRef("");
      setTotalAmount(undefined);
      setInstallments(12);
      setInstallmentAmount(undefined);
      setValidFrom("");
      setValidUntil("");
      setCondominium(condominiumReais > 0 ? condominiumReais : undefined);
      setIptuMonthly(iptuMonthlyReais > 0 ? iptuMonthlyReais : undefined);
      setFireInsurance(undefined);
      setRegistrationNumber("");
      setNotaryOffice("");
      setSavingsAccountSummary("");
      setCommissionKind("NONE");
      setCommissionAmount(undefined);
      setShowWorkflow(false);
      setShowHistory(false);
      setStatusNote("");
      setBureauDoc("");
    }
  }, [acceptedTypes, active, condominiumReais, dealId, initializedForDeal, iptuMonthlyReais, view]);

  // O imóvel carrega de forma assíncrona no ContractTab; se a garantia inicializar
  // antes dele, hidrata condomínio e IPTU assim que os valores chegarem (sem
  // sobrescrever edição manual do operador nem valores já persistidos na garantia).
  useEffect(() => {
    if (!view) return;
    if (!active?.condominium_cents && !condoTouchedRef.current && condominiumReais > 0) {
      setCondominium((prev) => (prev && prev > 0 ? prev : condominiumReais));
    }
    if (!active?.iptu_monthly_cents && !iptuTouchedRef.current && iptuMonthlyReais > 0) {
      setIptuMonthly((prev) => (prev && prev > 0 ? prev : iptuMonthlyReais));
    }
  }, [active?.condominium_cents, active?.iptu_monthly_cents, condominiumReais, iptuMonthlyReais, view]);

  const baseRentCents = toCents(baseRentReais);
  const condoCents = toCents(condominium);
  const iptuCents = toCents(iptuMonthly);
  const fireCents = toCents(fireInsurance);
  const selectedCatalog = getGuaranteeCatalogItem(selectedType);

  const simulation = useMemo(
    () =>
      simulateGuaranteePricing({
        type: selectedType,
        subtype: selectedType === "CAUCAO" ? subtype : undefined,
        baseRentCents,
        condominiumCents: condoCents,
        iptuMonthlyCents: iptuCents,
        fireInsuranceCents: fireCents,
        totalAmountCents: toCents(totalAmount),
        installmentCents: toCents(installmentAmount),
        installments,
        billingChannel: selectedCatalog?.supportsMonthlyInstallment ? billingChannel : "NONE",
        chargeMonthly: selectedCatalog?.supportsMonthlyInstallment && billingChannel === "BOLETO" ? chargeMonthly : false,
        incomeMultiple: policyMultiple,
      }),
    [
      baseRentCents,
      billingChannel,
      chargeMonthly,
      condoCents,
      fireCents,
      installmentAmount,
      installments,
      iptuCents,
      policyMultiple,
      selectedCatalog?.supportsMonthlyInstallment,
      selectedType,
      subtype,
      totalAmount,
    ],
  );

  const isSwitchingType = Boolean(
    active &&
      (active.type !== selectedType ||
        (selectedType === "CAUCAO" && (active.subtype ?? "DINHEIRO") !== subtype)),
  );
  const depositCapPct =
    simulation.depositCapCents > 0 && toCents(totalAmount) > 0
      ? Math.min(100, Math.round((toCents(totalAmount) / simulation.depositCapCents) * 100))
      : 0;

  const validNextStatuses = active ? ALLOWED_WORKFLOW_TRANSITIONS[active.workflow_status] ?? [] : [];
  const canActivateNow = Boolean(active && validNextStatuses.includes("GARANTIA_ATIVA"));
  const canSubmitProviderNow = Boolean(
    active &&
      active.workflow_status !== "GARANTIA_ATIVA" &&
      active.workflow_status !== "GARANTIA_DESCOBERTA" &&
      active.workflow_status !== "RECUSADA",
  );

  const comparatorSimulations = useMemo(
    () =>
      acceptedTypes.map((option) => {
        const isSelected = selectedType === option.type;
        const sim = simulateGuaranteePricing({
          type: option.type,
          subtype: option.type === "CAUCAO" ? subtype : undefined,
          baseRentCents,
          condominiumCents: condoCents,
          iptuMonthlyCents: iptuCents,
          fireInsuranceCents: fireCents,
          totalAmountCents: isSelected ? toCents(totalAmount) : undefined,
          installmentCents: isSelected ? toCents(installmentAmount) : undefined,
          installments: isSelected ? installments : undefined,
          billingChannel: isSelected && option.supportsMonthlyInstallment ? billingChannel : undefined,
          chargeMonthly:
            isSelected && option.supportsMonthlyInstallment && billingChannel === "BOLETO" ? chargeMonthly : undefined,
          incomeMultiple: policyMultiple,
        });
        return { option, sim, isSelected };
      }),
    [
      acceptedTypes,
      baseRentCents,
      billingChannel,
      chargeMonthly,
      condoCents,
      fireCents,
      installmentAmount,
      installments,
      iptuCents,
      policyMultiple,
      selectedType,
      subtype,
      totalAmount,
    ],
  );

  const handlePickType = (type: GuaranteeType) => {
    const changing = type !== selectedType;
    setSelectedType(type);
    const meta = getGuaranteeCatalogItem(type);
    if (!meta) return;
    if (changing) {
      setTotalAmount(undefined);
      setInstallmentAmount(undefined);
      setPolicyOrRef("");
      setProviderName("");
      setValidFrom("");
      setValidUntil("");
      setInstallments(12);
    }
    if (meta.supportsMonthlyInstallment) {
      setBillingChannel(meta.defaultBillingChannel);
      setChargeMonthly(meta.defaultBillingChannel === "BOLETO");
    } else {
      setBillingChannel("NONE");
      setChargeMonthly(false);
    }
    if (type !== "CAUCAO") {
      setRegistrationNumber("");
      setNotaryOffice("");
      setSavingsAccountSummary("");
    }
    if (!meta.commissionEligible) {
      setCommissionKind("NONE");
      setCommissionAmount(undefined);
    }
  };

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: dealGuaranteeQueryKey(dealId, tenantId) });
  };

  const handleSave = async () => {
    if (!canWrite || saving) return;
    if (simulation.exceedsDepositCap) {
      toast.error(`Caução em dinheiro não pode ultrapassar 3× o aluguel puro (${formatCurrencyBRL(simulation.depositCapCents / 100)}).`);
      return;
    }
    setSaving(true);
    try {
      const details = buildGuaranteeDetailsPayload({
        selectedType,
        subtype,
        providerName,
        registrationNumber,
        notaryOffice,
        savingsAccountSummary,
      });
      const resolvedBilling: GuaranteeBillingChannel = selectedCatalog?.supportsMonthlyInstallment ? billingChannel : "NONE";
      const updated = await guaranteeService.selectForDeal(dealId, {
        type: selectedType,
        subtype: selectedType === "CAUCAO" ? subtype : undefined,
        payout_mode: selectedCatalog?.defaultPayout,
        policy_or_ref: policyOrRef.trim() || undefined,
        total_amount_cents: toCents(totalAmount),
        installments: selectedCatalog?.supportsMonthlyInstallment ? installments : 0,
        installment_cents: selectedCatalog?.supportsMonthlyInstallment ? toCents(installmentAmount) : 0,
        billing_channel: resolvedBilling,
        charge_monthly: selectedCatalog?.supportsMonthlyInstallment && resolvedBilling === "BOLETO" ? chargeMonthly : false,
        valid_from: validFrom || undefined,
        valid_until: validUntil || undefined,
        condominium_cents: condoCents,
        iptu_monthly_cents: iptuCents,
        fire_insurance_cents: fireCents,
        verified_income_cents: toCents(verifiedIncomeReais),
        income_multiple: policyMultiple,
        commission_kind: selectedCatalog?.commissionEligible ? commissionKind : "NONE",
        commission_cents: selectedCatalog?.commissionEligible && commissionKind !== "NONE" ? toCents(commissionAmount) : 0,
        details,
        inactivated_reason: isSwitchingType ? `replaced_by_${selectedType}` : undefined,
        expected_version: active && !isSwitchingType ? active.version : undefined,
      });
      queryClient.setQueryData(dealGuaranteeQueryKey(dealId, tenantId), updated);
      setInitializedForDeal(`${dealId}:${updated.active?.id ?? "none"}:${updated.active?.version ?? 0}`);
      toast.success(
        isSwitchingType
          ? "Registro alterado. A modalidade anterior foi mantida no histórico (cobertura ainda não efetivada)."
          : "Registro/simulação salvo. A cobertura só passa a valer após aprovação, assinatura e efetivação.",
      );
      onSaved?.(updated.active);
    } catch (err) {
      notifyApiError(err, { context: "Salvar garantia locatícia" });
    } finally {
      setSaving(false);
    }
  };

  const handleTransition = async () => {
    if (!active || workflowBusy) return;
    setWorkflowBusy(true);
    try {
      await guaranteeService.transition(dealId, {
        status: nextStatus,
        restriction_note: nextStatus === "APROVADA_COM_RESSALVA" ? statusNote.trim() : undefined,
        rejection_internal: nextStatus === "RECUSADA" ? statusNote.trim() : undefined,
        expected_version: active.version,
      });
      invalidate();
      setStatusNote("");
      toast.success(`Status atualizado para ${formatGuaranteeStatusLabel(nextStatus)}.`);
    } catch (err) {
      notifyApiError(err, { context: "Atualizar status da garantia" });
    } finally {
      setWorkflowBusy(false);
    }
  };

  const handleSubmitProvider = async () => {
    if (!active || workflowBusy) return;
    setWorkflowBusy(true);
    try {
      await guaranteeService.submitToProvider(dealId);
      invalidate();
      toast.success("Solicitação registrada para análise (adaptador manual na Fase 1).");
    } catch (err) {
      notifyApiError(err, { context: "Enviar para análise" });
    } finally {
      setWorkflowBusy(false);
    }
  };

  const handleBureauCheck = async () => {
    if (!active || workflowBusy) return;
    setWorkflowBusy(true);
    try {
      await guaranteeService.runBureauCheck(dealId, {
        document: bureauDoc.trim() || undefined,
      });
      invalidate();
      setBureauDoc("");
      toast.success("Consulta de bureau registrada (uso interno — oculta no portal).");
    } catch (err) {
      notifyApiError(err, { context: "Registrar consulta de bureau" });
    } finally {
      setWorkflowBusy(false);
    }
  };

  const handleActivate = async () => {
    if (!active || workflowBusy) return;
    setWorkflowBusy(true);
    try {
      await guaranteeService.activate(dealId, {
        policy_or_ref: policyOrRef.trim() || undefined,
        valid_from: validFrom || undefined,
        valid_until: validUntil || undefined,
        expected_version: active.version,
      });
      invalidate();
      toast.success("Garantia ativada com sucesso.");
    } catch (err) {
      notifyApiError(err, { context: "Ativar garantia" });
    } finally {
      setWorkflowBusy(false);
    }
  };

  if (isLoading) {
    return (
      <div className="mb-5 flex items-center gap-2 rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Carregando garantia locatícia…
      </div>
    );
  }

  if (isError) {
    return (
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-critical/30 bg-status-critical-soft p-4 text-sm text-status-critical">
        <span className="flex items-center gap-2">
          <AlertCircle className="size-4 shrink-0" />
          Não foi possível carregar a garantia locatícia deste negócio.
        </span>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  return (
    <section
      aria-label="Garantia Locatícia e Simulador de Pacote"
      className="@container mb-5 rounded-2xl border border-border bg-card shadow-sm overflow-hidden"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-muted/30 px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="size-5 text-primary shrink-0" aria-hidden="true" />
            <h3 className="text-base font-bold text-foreground">Garantia Locatícia</h3>
            <span className="rounded-full border border-border bg-card px-2 py-0.5 text-micro font-bold uppercase tracking-wider text-muted-foreground">
              {!active
                ? "Art. 37 · Não registrada"
                : active.workflow_status === "GARANTIA_ATIVA"
                  ? "Art. 37 · 1 coberta (ativa)"
                  : "Art. 37 · 1 em registro"}
            </span>
            {active && (
              <span
                className={clsx(
                  "rounded-full border px-2.5 py-0.5 text-micro font-bold uppercase tracking-wider",
                  active.workflow_status === "GARANTIA_ATIVA" || active.workflow_status === "APROVADA"
                    ? "border-status-ok/25 bg-status-ok-soft text-status-ok"
                    : active.workflow_status === "RECUSADA" || active.workflow_status === "GARANTIA_DESCOBERTA"
                      ? "border-status-critical/25 bg-status-critical-soft text-status-critical"
                      : "border-status-warning/25 bg-status-warning-soft text-status-warning",
                )}
              >
                {formatGuaranteeStatusLabel(active.workflow_status)}
              </span>
            )}
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Info className="size-3.5 shrink-0" aria-hidden="true" />
            Seguro-incêndio é encargo legal separado (Art. 22, VIII) e coexiste com qualquer garantia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onGoToDocumentation && (
            <Button type="button" variant="outline" size="sm" onClick={onGoToDocumentation}>
              Ver checklist documental
            </Button>
          )}
          {history.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1.5"
              onClick={() => setShowHistory((v) => !v)}
            >
              <History className="size-3.5" />
              Histórico ({history.length})
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-5 p-5">
        {active?.workflow_status === "GARANTIA_ATIVA" ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-status-ok/30 bg-status-ok-soft px-3.5 py-2.5 text-xs text-foreground">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-status-ok" aria-hidden="true" />
            <span>
              <strong>Garantia efetivada:</strong> esta modalidade está marcada como <strong>ativa</strong> e cobrindo o contrato.
            </span>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-xl border border-status-warning/30 bg-status-warning-soft/70 px-3.5 py-2.5 text-xs text-foreground">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-warning" aria-hidden="true" />
            <span>
              <strong>Simulação e registro interno — não efetiva a garantia:</strong>{" "}
              {active
                ? `a modalidade está como "${formatGuaranteeStatusLabel(active.workflow_status)}".`
                : "nenhuma garantia foi registrada ainda."}{" "}
              O contrato <strong>não está coberto</strong> até conclusão da análise, assinatura e confirmação de pagamento/emissão (status <strong>Ativa</strong>).
            </span>
          </div>
        )}

        <GuaranteePriceLayers
          simulation={simulation}
          policyMultiple={policyMultiple}
          showPackageInputs={showPackageInputs}
          onTogglePackageInputs={() => setShowPackageInputs((v) => !v)}
          condominium={condominium}
          onChangeCondominium={(value) => {
            condoTouchedRef.current = true;
            setCondominium(value);
          }}
          iptuMonthly={iptuMonthly}
          onChangeIptuMonthly={(value) => {
            iptuTouchedRef.current = true;
            setIptuMonthly(value);
          }}
          fireInsurance={fireInsurance}
          onChangeFireInsurance={setFireInsurance}
        />

        <GuaranteeComparatorGrid
          items={comparatorSimulations}
          noAcceptedOverlap={noAcceptedOverlap}
          canWrite={canWrite}
          totalAmount={totalAmount}
          installmentAmount={installmentAmount}
          onPickType={handlePickType}
        />

        <GuaranteeModalityFields
          active={active}
          selectedType={selectedType}
          selectedCatalog={selectedCatalog}
          subtype={subtype}
          onChangeSubtype={setSubtype}
          billingChannel={billingChannel}
          onChangeBillingChannel={setBillingChannel}
          chargeMonthly={chargeMonthly}
          onChangeChargeMonthly={setChargeMonthly}
          providerName={providerName}
          onChangeProviderName={setProviderName}
          totalAmount={totalAmount}
          onChangeTotalAmount={setTotalAmount}
          installmentAmount={installmentAmount}
          onChangeInstallmentAmount={setInstallmentAmount}
          installments={installments}
          onChangeInstallments={setInstallments}
          policyOrRef={policyOrRef}
          onChangePolicyOrRef={setPolicyOrRef}
          savingsAccountSummary={savingsAccountSummary}
          onChangeSavingsAccountSummary={setSavingsAccountSummary}
          registrationNumber={registrationNumber}
          onChangeRegistrationNumber={setRegistrationNumber}
          notaryOffice={notaryOffice}
          onChangeNotaryOffice={setNotaryOffice}
          validFrom={validFrom}
          onChangeValidFrom={setValidFrom}
          validUntil={validUntil}
          onChangeValidUntil={setValidUntil}
          commissionKind={commissionKind}
          onChangeCommissionKind={setCommissionKind}
          commissionAmount={commissionAmount}
          onChangeCommissionAmount={setCommissionAmount}
          simulation={simulation}
          depositCapPct={depositCapPct}
          isSwitchingType={isSwitchingType}
          noAcceptedOverlap={noAcceptedOverlap}
          canWrite={canWrite}
          saving={saving}
          showWorkflow={showWorkflow}
          onToggleWorkflow={() => setShowWorkflow((v) => !v)}
          onSave={handleSave}
        />

        <GuaranteeWorkflowPanel
          active={active}
          history={history}
          showWorkflow={showWorkflow}
          showHistory={showHistory}
          canWrite={canWrite}
          canApprove={canApprove}
          workflowBusy={workflowBusy}
          validNextStatuses={validNextStatuses}
          canActivateNow={canActivateNow}
          canSubmitProviderNow={canSubmitProviderNow}
          nextStatus={nextStatus}
          onChangeNextStatus={setNextStatus}
          statusNote={statusNote}
          onChangeStatusNote={setStatusNote}
          bureauDoc={bureauDoc}
          onChangeBureauDoc={setBureauDoc}
          onSubmitProvider={handleSubmitProvider}
          onActivate={handleActivate}
          onTransition={handleTransition}
          onBureauCheck={handleBureauCheck}
        />
      </div>
    </section>
  );
}
