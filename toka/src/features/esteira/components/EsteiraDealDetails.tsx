import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { getMediaUrl } from "../../../shared/media";
import { motion, AnimatePresence } from "motion/react";
import { Building, Copy, DollarSign, FileCheck, Loader2, PenTool, ShieldCheck, SlidersHorizontal, UploadCloud, UserPlus, Settings2, ExternalLink, Award, CalendarDays } from "lucide-react";
import { clsx } from "clsx";
import type { EsteiraDeal } from "../../../shared/deals/types";
import { useDealChecklistsContext } from "../../../shared/context/DealChecklistsContext";
import { useAuth } from "../../../shared/context/AuthContext";
import { usePermissionsContext } from "../../../shared/context/PermissionsContext";
import { useAgentsContext } from "../../../shared/context/AgentsContext";
import { useLeadsContext } from "../../../shared/context/LeadsContext";
import { usePropertiesContext } from "../../../shared/context/PropertiesContext";
import { ExpandableSidePanel } from "../../../shared/components/ExpandableSidePanel";
import { LeadAppointmentPanel } from "../../../shared/components/calendar/LeadAppointmentPanel";
import type { DealDTO } from "../../../shared/services/deal.service";
import { shareDealRevision } from "../../../shared/deals/revisions";
import { summarizeDealAnalysisBadge } from "../../../shared/documents/analysisPolicy";
import { useAnalysisPolicy } from "../../../shared/hooks/useAnalysisPolicy";
import { flags } from "../../../shared/config/flags";
import { getActiveCompanyId } from "../../../shared/utils/tenant";
import { PartiesPanel } from "./PartiesPanel";
import { toast } from "sonner";
import { getImgproxyUrl } from "../../../shared/imgproxy";
import { ProposalTab } from "./esteira/ProposalTab";
import { DocumentationTab } from "./esteira/DocumentationTab";
import { AnalysisTab } from "./esteira/AnalysisTab";
import { ConditionsTab } from "./esteira/ConditionsTab";
import { ContractTab } from "./esteira/ContractTab";
import { FinanceiroTab } from "./esteira/FinanceiroTab";
import { DealStageProgress, computeDealCommissionBreakdown } from "./esteira/DealStageProgress";
import { useDealGuarantee } from "../../../shared/hooks/useDealGuarantee";
import { useSaleBillingPlanDraft } from "./esteira/usePreContractPlan";
import type { CondicoesStepId, EsteiraTabId, NavigateEsteiraTab } from "./esteira/tabs";
import { ProposalSettingsDrawer } from "./esteira/ProposalSettingsDrawer";
import { CounterpartyLancamentosLink } from "../../../shared/components/lancamentos/CounterpartyLancamentosLink";
import { DealPanelSkeleton, PanelError } from "./esteira/PanelPrimitives";
import { dealQueryKey, fetchDeal } from "../../../shared/deals/queries";
import { contractsKeys, fetchContractsByDeal } from "../../../shared/contracts/queries";
import { selectPrimaryEsteiraContract } from "../../../shared/contracts/contractSelection";
import { getStageMeta } from "../../../shared/deals/dealStages";
import { shortIdentifier } from "../../../shared/documents/references";
import { LAYER } from "../../../shared/ui/layers";

interface EsteiraDealDetailsProps {
  contract: EsteiraDeal;
  onClose: () => void;
}

export function EsteiraDealDetails({ contract, onClose }: EsteiraDealDetailsProps) {
  const [activeTab, setActiveTab] = useState<EsteiraTabId>('proposta');
  const [condicoesStep, setCondicoesStep] = useState<CondicoesStepId | undefined>(undefined);
  const [condicoesStepKey, setCondicoesStepKey] = useState(0);
  const navigateTab: NavigateEsteiraTab = (tab, subStep) => {
    setActiveTab(tab);
    if (tab === "condicoes" && subStep) {
      setCondicoesStep(subStep);
      setCondicoesStepKey((k) => k + 1);
    }
  };
  const [showSettings, setShowSettings] = useState(false);
  const [visitaOpen, setVisitaOpen] = useState(false);
  const { dealChecklists, updateChecklistFromDeal } = useDealChecklistsContext();
  const { properties } = usePropertiesContext();
  const { leads } = useLeadsContext();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();
  const canReadContracts = !permissionsLoading && can("contracts:read");
  const canViewCommissionSummary =
    !permissionsLoading && (can("finance:read") || can("commissions:write"));
  const canSeeFinancialPlan =
    !permissionsLoading && (can("finance:read") || can("charges:write"));
  const { agents } = useAgentsContext();
  const tenantId = getActiveCompanyId(user);

  const reportGeneratedBy = useMemo(() => {
    const full = [user?.firstname, user?.lastname].filter(Boolean).join(" ").trim();
    return user?.fullname?.trim() || full || user?.email || undefined;
  }, [user]);

  const reportUsersById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const agent of agents) {
      if (agent.id && agent.name) {
        map[agent.id] = agent.name;
      }
    }
    if (user?.id && reportGeneratedBy) {
      map[user.id] = reportGeneratedBy;
    }
    return map;
  }, [agents, reportGeneratedBy, user?.id]);

  // Mock IDs (created locally via the new-deal wizard before a backend ID is
  // assigned) start with "NEG-" and shouldn't trigger a fetch — the deal does
  // not exist server-side yet.
  const isPersistedDeal = !!contract.id && !contract.id.startsWith('NEG-');

  const dealQuery = useQuery<DealDTO>({
    queryKey: dealQueryKey(contract.id, tenantId),
    queryFn: () => fetchDeal(contract.id),
    structuralSharing: shareDealRevision,
    enabled: Boolean(isPersistedDeal && tenantId),
  });
  // Mutations and refetches update the same query observed by every tab.
  const dealDetails = dealQuery.data ?? null;
  const loading = dealQuery.isFetching;
  const fetchError = dealQuery.isError ? (dealQuery.error as Error) : null;

  // Keep the checklist store (Documentos tab labels/badges) in sync with the
  // authoritative deal whenever it loads or is refetched after a mutation —
  // the store is local state that is otherwise updated only by checklist
  // mutations, leaving initial loads and cross-mutation changes stale.
  useEffect(() => {
    if (dealDetails) updateChecklistFromDeal(dealDetails.id, dealDetails);
  }, [dealDetails, updateChecklistFromDeal]);

  // Surface a one-shot toast on transitions from success → error so the user
  // notices stale data, without spamming on every retry attempt.
  const lastErrorRef = useRef<unknown>(null);
  useEffect(() => {
    if (!isPersistedDeal) return;
    if (dealQuery.isError && dealQuery.error !== lastErrorRef.current) {
      lastErrorRef.current = dealQuery.error;
      toast.error("Não foi possível carregar os detalhes completos.");
    }
    if (!dealQuery.isError) {
      lastErrorRef.current = null;
    }
  }, [dealQuery.error, dealQuery.isError, isPersistedDeal]);

  // Fetch the contract alongside the deal so the "Assinatura" tab badge can
  // reflect the source-of-truth signature state (contract.status === SIGNED)
  // even when the deal.signers projection lags behind Clicksign webhooks.
  const contractsQuery = useQuery({
    queryKey: contractsKeys.byDeal(contract.id, tenantId),
    queryFn: () => fetchContractsByDeal(contract.id),
    enabled: Boolean(isPersistedDeal && tenantId && canReadContracts),
  });
  const latestContract = useMemo(
    () => selectPrimaryEsteiraContract(contractsQuery.data ?? []),
    [contractsQuery.data],
  );

  const refreshDetails = async () => {
    if (!contract.id) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: dealQueryKey(contract.id, tenantId) }),
      ...(canReadContracts
        ? [queryClient.invalidateQueries({ queryKey: contractsKeys.byDeal(contract.id, tenantId) })]
        : []),
    ]);
  };

  const fetchDetails = refreshDetails;

  const formatCurrency = (val: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(val);
  const isMultiParty = !!(flags.multiPartyUI && dealDetails?.parties && dealDetails.parties.length > 0);
  const dealId = dealDetails?.id ?? "";
  const checklist = dealId ? (dealChecklists[dealId] ?? []) : [];
  const pendingDocs = checklist.filter((i) => (i.status === "pending" || i.status === "rejected") && !i.solicited).length;
  const uploadedDocs = checklist.filter((i) => i.status === "uploaded").length;
  const rejectedDocs = checklist.filter((i) => i.status === "rejected").length;
  const analysisPolicy = useAnalysisPolicy();
  const analysisSummary = dealDetails
    ? summarizeDealAnalysisBadge(dealDetails, analysisPolicy)
    : { requiredTotal: 0, requiredSatisfied: 0, waivedCount: 0, hasRejected: false };
  const analysisBadge =
    analysisSummary.requiredTotal > 0
      ? `${analysisSummary.requiredSatisfied}/${analysisSummary.requiredTotal}`
      : dealDetails?.due_diligence?.status === "APPROVED"
        ? "OK"
        : null;
  const hasAnalysisWarn =
    analysisSummary.hasRejected ||
    (dealDetails?.status === "ANALYSIS" &&
      analysisSummary.requiredTotal > 0 &&
      analysisSummary.requiredSatisfied < analysisSummary.requiredTotal);
  const allSigners = dealDetails?.signers ?? [];
  const requiredSigners = allSigners.filter((s) => s.is_required ?? true);
  // When the contract itself reports SIGNED we trust that over the deal.signers
  // projection (which can lag behind Clicksign webhooks). This keeps the tab
  // badge accurate the moment the contract finishes signing, regardless of
  // whether the per-signer projection has caught up.
  const contractFullySigned = (latestContract?.status ?? "").toUpperCase() === "SIGNED";
  const isSignerSignedEffective = (s: { status?: string }) =>
    contractFullySigned || (s.status ?? "").toUpperCase() === "SIGNED";
  const signedRequiredCount = contractFullySigned
    ? requiredSigners.length
    : requiredSigners.filter(isSignerSignedEffective).length;
  const signedCount = contractFullySigned
    ? allSigners.length
    : allSigners.filter(isSignerSignedEffective).length;
  const signersCount = allSigners.length;
  const requiredSignersCount = requiredSigners.length;
  const proposalsCount = (dealDetails?.proposals ?? []).length;
  const partiesCount = (dealDetails?.parties ?? []).filter((p) => (p.name || p.email) && (p.name ?? "").toLowerCase() !== "unknown").length;

  const customerRole = dealDetails?.type === "RENT" ? "tenant" : "buyer";
  const primaryCustomer =
    dealDetails?.parties?.find((p) => p.role === customerRole && p.is_primary) ??
    dealDetails?.parties?.find((p) => p.role === customerRole);
  const primaryOwner = dealDetails?.parties?.find((p) => p.role === "owner" && p.is_primary);
  const visitLeadId = primaryCustomer?.lead_id || dealDetails?.lead_id || contract.clientId || "";
  const visitClientName = primaryCustomer?.name || contract.client || "";
  const visitPropertyId = dealDetails?.property_id || contract.propertyId || "";
  const visitAgentId = dealDetails?.broker_id || contract.brokerId || "";
  const visitSubtitle = [contract.property, visitClientName].filter(Boolean).join(" • ") || undefined;
  const hasPrimaryGap = isMultiParty && (!primaryCustomer || !primaryOwner);
  const hasPendingDocs = pendingDocs > 0 || uploadedDocs > 0 || rejectedDocs > 0;
  const hasPendingSigners = requiredSignersCount > 0 && signedRequiredCount < requiredSignersCount;
  const liveStage = dealDetails?.status ? getStageMeta(dealDetails.status).label : contract.stage;
  const proposalAccepted = (dealDetails?.proposals ?? []).some((p) => p.status === "ACCEPTED");
  const allSignersSignedEffective =
    contractFullySigned ||
    (signersCount > 0 &&
      (requiredSignersCount > 0 ? signedRequiredCount >= requiredSignersCount : signedCount >= signersCount));
  const commissionSummary = canViewCommissionSummary && dealDetails
    ? computeDealCommissionBreakdown({
        dealValue: dealDetails.value ?? contract.value,
        commissionPct: dealDetails.commission,
        participations: dealDetails.broker_participations,
      })
    : null;
  const isRentalDeal = dealDetails?.type === "RENT";
  const guaranteeQuery = useDealGuarantee(dealDetails?.id, Boolean(isPersistedDeal && isRentalDeal));
  const activeGuarantee = guaranteeQuery.data?.active ?? null;
  const { billingDraft } = useSaleBillingPlanDraft(
    dealDetails,
    tenantId ?? "no-tenant",
    Boolean(isPersistedDeal && canSeeFinancialPlan && !latestContract),
  );
  const dealParticipations = dealDetails?.broker_participations ?? [];
  const splitSum = dealParticipations.reduce((sum, p) => sum + (p.percentage ?? 0), 0);
  const commissionSplitInvalid = dealParticipations.length > 0 && Math.abs(splitSum - 100) >= 0.02;
  const guaranteeReady = Boolean(
    activeGuarantee &&
      (activeGuarantee.workflow_status === "GARANTIA_ATIVA" || activeGuarantee.workflow_status === "APROVADA"),
  );
  const saleDraftReady = Boolean(
    billingDraft && billingDraft.total_amount_cents === Math.round((dealDetails?.value || 0) * 100),
  );
  const condicoesWarn =
    commissionSplitInvalid ||
    (isRentalDeal && !guaranteeReady) ||
    (dealDetails?.type === "SALE" && canSeeFinancialPlan && !latestContract && !saleDraftReady);
  const condicoesBadge =
    !condicoesWarn &&
    (latestContract || (isRentalDeal ? guaranteeReady : !canSeeFinancialPlan || saleDraftReady))
      ? "OK"
      : null;

  return (
    <>
    <ExpandableSidePanel
      open={true}
      onClose={onClose}
      defaultSize="4xl"
      expandedSize="full"
      renderHeader={({ expandButton, closeButton }) => (
        <div className="flex-none px-4 py-3.5 sm:px-6 sm:py-4 border-b border-border bg-card">
          {/* No celular esta linha agrupa título + controles. Sem `flex-wrap`
              + `min-w-0` no bloco de informação, o título (nome + UUID + tipo)
              não encolhe e empurrava os controles para fora da tela — o botão
              de FECHAR ficava em x=455 numa viewport de 390px, sem forma de
              sair do painel. */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-4">
              {contract.avatarUrl ? (
                <img
                  src={getImgproxyUrl(getMediaUrl(contract.avatarUrl), { width: 48, height: 48 })}
                  alt={contract.client}
                  className="w-12 h-12 rounded-full object-cover border-2 border-white shadow-sm shrink-0"
                />
              ) : (
                <div className="w-12 h-12 shrink-0 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center font-bold border-2 border-white shadow-sm">
                  {contract.client?.charAt(0).toUpperCase() || 'C'}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Phase 4.2 — name links to lead detail when clientId is
                      available; falls back to plain text. ExternalLink icon
                      only on hover to keep the visual quiet. */}
                  {contract.clientId ? (
                    <Link
                      to={`/leads/${contract.clientId}`}
                      className="text-xl font-bold text-foreground hover:text-primary transition-colors group inline-flex items-center gap-1.5"
                      title="Ver perfil do cliente"
                    >
                      {contract.client}
                      <ExternalLink className="w-3.5 h-3.5 opacity-0 group-hover:opacity-60 transition-opacity" />
                    </Link>
                  ) : (
                    <h2 className="text-xl font-bold text-foreground">{contract.client}</h2>
                  )}
                  <button
                    type="button"
                    title={contract.id}
                    aria-label={`Copiar ID do negócio ${contract.id}`}
                    onClick={() => {
                      navigator.clipboard
                        ?.writeText(contract.id)
                        .then(() => toast.success("ID do negócio copiado."))
                        .catch(() => toast.error("Não foi possível copiar o ID."));
                    }}
                    className="inline-flex items-center gap-1 max-w-[10rem] align-middle text-caption font-mono font-medium text-muted-foreground hover:text-foreground bg-muted px-2 py-0.5 rounded border border-border transition-colors group"
                  >
                    <span className="truncate">{dealDetails?.display_id || `#${shortIdentifier(contract.id)}`}</span>
                    <Copy className="w-3 h-3 shrink-0 opacity-50 group-hover:opacity-100" aria-hidden="true" />
                  </button>
                  <span className={clsx(
                    "text-micro font-bold px-2 py-0.5 rounded",
                    contract.type === 'Venda'
                      ? "bg-status-ok-soft text-status-ok"
                      : "bg-status-info-soft text-status-info"
                  )}>
                    {contract.type}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground mt-0.5 flex items-center gap-2 flex-wrap">
                  <Building className="w-3.5 h-3.5" />
                  {contract.propertyId ? (
                    <Link
                      to={`/imoveis/${contract.propertyId}`}
                      className="hover:text-primary transition-colors underline-offset-2 hover:underline"
                      title="Ver detalhes do imóvel"
                    >
                      {contract.property}
                    </Link>
                  ) : (
                    <span>{contract.property}</span>
                  )}
                  <span>•</span>
                  <span className="font-bold text-foreground">{formatCurrency(contract.value)}</span>
                  {/* Captador pill — only renders when the deal has a captador
                      participation. Uses the dealDetails state populated by
                      the existing DealService.getById call. */}
                  {dealDetails?.broker_participations?.find(p => p.role === 'captador')?.broker_id && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-caption font-semibold border border-primary/20">
                      <Award className="w-3 h-3" />
                      Captador
                    </span>
                  )}
                  {/* Atalho para a Inbox de Lançamentos filtrada pelo cliente */}
                  {/* deste deal. Usa o nome do cliente como search por não    */}
                  {/* ter party_id direto exposto no Contract aqui — o termo   */}
                  {/* bate contra counterparty.label de charges/commissions.    */}
                  {contract.client && (
                    <CounterpartyLancamentosLink
                      counterpartyKind="tenant"
                      searchTerm={contract.client}
                      label="Lançamentos"
                    />
                  )}
                </p>
              </div>
            </div>
            <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-2 sm:w-auto">
              {loading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
              {dealDetails && (
                <button
                  type="button"
                  onClick={() => setShowSettings(true)}
                  className="p-2 rounded-lg border border-border bg-card hover:bg-muted transition-colors flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
                  title="Parâmetros da proposta digital"
                >
                  <Settings2 className="w-4 h-4" />
                  <span className="hidden sm:inline">Parâmetros</span>
                </button>
              )}
              {dealDetails && (
                  <button
                    type="button"
                    onClick={() => setVisitaOpen(true)}
                    className="p-2 rounded-lg border border-border bg-card hover:bg-muted transition-colors flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
                    title="Agendar uma visita para o cliente"
                  >
                    <CalendarDays className="w-4 h-4" />
                    <span className="hidden sm:inline">Agendar visita</span>
                  </button>
                )}
              {expandButton}
              {closeButton}
            </div>
          </div>

          {/* Stepper horizontal em largura total no desktop + resumo compacto no mobile */}
          <DealStageProgress
            variant="stepper"
            stage={liveStage}
            allSignersSigned={allSignersSignedEffective}
            proposalAccepted={proposalAccepted}
            onSelectTab={(tab) => navigateTab(tab)}
            onSelectCommission={() => navigateTab("condicoes", "comissao")}
            commissionSummary={commissionSummary}
            formatCurrency={formatCurrency}
            className="mt-3 w-full"
          />

          {/* Navigation Tabs */}
          {/* Abas rolam horizontalmente no celular e no drawer lateral: fade à direita sinaliza itens além da dobra. */}
          <div className="relative mt-3">
            <div className="flex gap-1 overflow-x-auto rounded-xl bg-muted/50 p-1 pr-6 scrollbar-none">
              {[
                { id: 'proposta', label: 'Propostas', icon: FileCheck, badge: proposalsCount, warn: false, badgeTitle: undefined },
                ...(flags.multiPartyUI ? [{ id: 'partes', label: 'Partes', icon: UserPlus, badge: partiesCount, warn: hasPrimaryGap, badgeTitle: undefined }] : []),
                {
                  id: 'documentacao',
                  label: 'Documentos',
                  icon: UploadCloud,
                  badge: uploadedDocs > 0 ? uploadedDocs : checklist.length,
                  warn: hasPendingDocs,
                  badgeTitle: uploadedDocs > 0 ? `${uploadedDocs} aguardando revisão` : undefined,
                },
                { id: 'analise', label: 'Análise', icon: ShieldCheck, badge: analysisBadge, warn: hasAnalysisWarn, badgeTitle: undefined },
                { id: 'condicoes', label: 'Condições', icon: SlidersHorizontal, badge: condicoesBadge, warn: condicoesWarn, badgeTitle: undefined },
                { id: 'contrato', label: 'Assinatura', icon: PenTool, badge: signersCount ? `${signedRequiredCount}/${requiredSignersCount || signersCount}` : null, warn: hasPendingSigners, badgeTitle: undefined },
                // Financeiro — antes do CONVERTED mostra prévia
                // (FinancialPreviewCard projeta charges/commissions/transfers
                // sem persistir). Após CONVERTED, lista charges reais e
                // permite marcar pagas inline, fechando o ciclo downstream.
                { id: 'financeiro', label: 'Financeiro', icon: DollarSign, badge: dealDetails?.status === 'CONVERTED' ? null : 'Prévia', warn: false, badgeTitle: undefined }
              ].map(tab => (
                <button
                  key={tab.id}
                  aria-label={tab.label}
                  title={tab.badgeTitle}
                  onClick={() => navigateTab(tab.id as EsteiraTabId)}
                  className={clsx(
                    "shrink-0 sm:flex-1 whitespace-nowrap flex items-center justify-center gap-1 px-2 py-2 text-xs font-medium rounded-lg transition-all",
                    activeTab === tab.id
                      ? "bg-card text-primary-600 shadow-sm border border-border"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  )}
                >
                  <tab.icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{tab.label}</span>
                  {tab.badge ? (
                    <span
                      title={tab.badgeTitle}
                      className={clsx(
                        "shrink-0 text-micro font-bold px-1.5 py-0.5 rounded-full border",
                        activeTab === tab.id
                          ? "bg-muted text-foreground border-border"
                          : "bg-card text-muted-foreground border-border"
                      )}
                    >
                      {tab.badge}
                    </span>
                  ) : null}
                  {tab.warn ? <span className="w-2 h-2 rounded-full bg-status-warning shrink-0" /> : null}
                </button>
              ))}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-1 right-1 w-6 rounded-r-lg bg-gradient-to-l from-muted/95 to-transparent"
            />
          </div>
        </div>
      )}
    >
      {/* Content Area */}
      <div className="flex-1 overflow-y-auto bg-muted p-6">
        {loading && !dealDetails ? (
          <DealPanelSkeleton />
        ) : fetchError && !dealDetails ? (
          <PanelError
            title="Não foi possível carregar o negócio"
            description="Verifique sua conexão e tente novamente. Se o problema persistir, entre em contato com o suporte."
            onRetry={fetchDetails}
          />
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className="h-full"
            >
              {activeTab === 'proposta' && <ProposalTab contract={contract} dealDetails={dealDetails} onRefresh={refreshDetails} onGoToTab={navigateTab} />}
              {activeTab === 'partes' && dealDetails && <PartiesPanel deal={dealDetails} onRefresh={refreshDetails} />}
              {activeTab === 'documentacao' && <DocumentationTab dealDetails={dealDetails} latestContract={latestContract} onGoToTab={navigateTab} />}
              {activeTab === 'analise' && (
                <AnalysisTab
                  dealDetails={dealDetails}
                  dealMeta={{ property: contract.property, client: contract.client }}
                  generatedBy={reportGeneratedBy}
                  usersById={reportUsersById}
                  onGoToTab={navigateTab}
                  onOpenParameters={() => setShowSettings(true)}
                />
              )}
              {activeTab === 'condicoes' && (
                <ConditionsTab
                  dealDetails={dealDetails}
                  latestContract={latestContract}
                  initialStep={condicoesStep}
                  initialStepRequestKey={condicoesStepKey}
                  onRefresh={refreshDetails}
                  onGoToTab={navigateTab}
                />
              )}
              {activeTab === 'contrato' && <ContractTab dealDetails={dealDetails} onRefresh={refreshDetails} onGoToTab={navigateTab} />}
              {activeTab === 'financeiro' && (
                <FinanceiroTab
                  dealDetails={dealDetails}
                  onRefresh={refreshDetails}
                  onGoToContract={() => navigateTab('contrato')}
                />
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </div>
    </ExpandableSidePanel>
    {dealDetails && (
      <ProposalSettingsDrawer
        open={showSettings}
        onClose={() => setShowSettings(false)}
        deal={dealDetails}
      />
    )}
    {dealDetails && (
      <LeadAppointmentPanel
        open={visitaOpen}
        zIndex={LAYER.panelAction}
        headerTitle="Agendar visita"
        subtitle={visitSubtitle}
        lead={{
          id: visitLeadId,
          name: visitClientName,
          propertyId: visitPropertyId || null,
        }}
        contractId={dealDetails.id}
        deal={dealDetails}
        agentId={visitAgentId}
        properties={properties}
        leads={leads}
        onClose={() => setVisitaOpen(false)}
        onSaved={() => {
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: dealQueryKey(dealDetails.id, tenantId) }),
            queryClient.invalidateQueries({ queryKey: ["appointments", tenantId ?? "no-tenant"] }),
          ]);
        }}
      />
    )}
    </>
  );
}
