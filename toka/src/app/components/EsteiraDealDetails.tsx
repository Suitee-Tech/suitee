import { useState, useEffect } from "react";
import { Link } from "react-router";
import { getMediaUrl } from "../lib/media";
import { motion, AnimatePresence } from "motion/react";
import { Building, FileCheck, Loader2, PenTool, ShieldCheck, UploadCloud, UserPlus, Settings2, ExternalLink, Award } from "lucide-react";
import { clsx } from "clsx";
import { EsteiraDeal, useCRM } from "../context/CRMContext";
import { ExpandableSidePanel } from "./ExpandableSidePanel";
import { dealService, DealDTO } from "../services/deal.service";
import { contractService } from "../services/contract.service";
import { Contract } from "../types";
import { flags } from "../config/flags";
import { PartiesPanel } from "./PartiesPanel";
import { unwrapApiData } from "../services/api";
import { toast } from "sonner";
import { getImgproxyUrl } from "../services/imgproxy";
import { ProposalTab } from "./esteira/ProposalTab";
import { DocumentationTab } from "./esteira/DocumentationTab";
import { AnalysisTab } from "./esteira/AnalysisTab";
import { ContractTab } from "./esteira/ContractTab";
import { ProposalSettingsDrawer } from "./esteira/ProposalSettingsDrawer";
import { DealPanelSkeleton, PanelError } from "./esteira/PanelPrimitives";

interface EsteiraDealDetailsProps {
  contract: EsteiraDeal;
  onClose: () => void;
}

type TabType = 'proposta' | 'partes' | 'documentacao' | 'analise' | 'contrato';

export function EsteiraDealDetails({ contract, onClose }: EsteiraDealDetailsProps) {
  const [activeTab, setActiveTab] = useState<TabType>('proposta');
  const [dealDetails, setDealDetails] = useState<DealDTO | null>(null);
  const [latestContract, setLatestContract] = useState<Contract | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<Error | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const { dealChecklists } = useCRM();

  const fetchDetails = async () => {
    // Skip fetching for mock IDs if they don't look like MongoDB ObjectIDs (24 hex chars)
    // or just try and fail gracefully.
    if (!contract.id) return;

    setLoading(true);
    setFetchError(null);
    try {
      const response = await dealService.getById(contract.id);
      const data = unwrapApiData<DealDTO>(response);
      setDealDetails(data);
    } catch (error) {
      console.error("Erro ao buscar detalhes do negócio:", error);
      const err = error instanceof Error ? error : new Error("Falha ao carregar detalhes do negócio.");
      // Don't surface errors for mock data to avoid annoyance, but still mark
      // fetchError so the panel renders an actionable retry state.
      if (!contract.id.startsWith('NEG-')) {
        toast.error("Não foi possível carregar os detalhes completos.");
        setFetchError(err);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetails();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contract.id]);

  // Fetch the contract alongside the deal so the "Assinatura" tab badge can
  // reflect the source-of-truth signature state (contract.status === SIGNED)
  // even when the deal.signers projection lags behind Clicksign webhooks.
  useEffect(() => {
    if (!contract.id) return;
    let cancelled = false;
    contractService
      .listByDeal(contract.id)
      .then((list) => {
        if (cancelled) return;
        // Pick the latest contract (last created) — matches what ContractTab uses.
        const sorted = [...(list ?? [])].sort((a, b) => {
          const aTs = a.created_at ? new Date(a.created_at).getTime() : 0;
          const bTs = b.created_at ? new Date(b.created_at).getTime() : 0;
          return bTs - aTs;
        });
        setLatestContract(sorted[0] ?? null);
      })
      .catch(() => {
        if (!cancelled) setLatestContract(null);
      });
    return () => {
      cancelled = true;
    };
  }, [contract.id]);

  const refreshDetails = async () => {
    if (!contract.id) return;
    try {
      const response = await dealService.getById(contract.id);
      const data = unwrapApiData<DealDTO>(response);
      setDealDetails(data);
    } catch (error) {
      console.error("Erro ao atualizar detalhes:", error);
    }
  };

  const formatCurrency = (val: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(val);
  const isMultiParty = !!(flags.multiPartyUI && dealDetails?.parties && dealDetails.parties.length > 0);
  const dealId = dealDetails?.id ?? "";
  const checklist = dealId ? (dealChecklists[dealId] ?? []) : [];
  const pendingDocs = checklist.filter((i) => (i.status === "pending" || i.status === "rejected") && !i.solicited).length;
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
  const primaryCustomer = dealDetails?.parties?.find((p) => p.role === customerRole && p.is_primary);
  const primaryOwner = dealDetails?.parties?.find((p) => p.role === "owner" && p.is_primary);
  const hasPrimaryGap = isMultiParty && (!primaryCustomer || !primaryOwner);
  const hasPendingDocs = pendingDocs > 0;
  const hasPendingSigners = requiredSignersCount > 0 && signedRequiredCount < requiredSignersCount;

  return (
    <>
    <ExpandableSidePanel
      open={true}
      onClose={onClose}
      defaultSize="4xl"
      expandedSize="full"
      renderHeader={({ expandButton, closeButton }) => (
        <div className="flex-none px-6 py-5 border-b border-border bg-card">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              {contract.avatarUrl ? (
                <img
                  src={getImgproxyUrl(getMediaUrl(contract.avatarUrl), { width: 48, height: 48 })}
                  alt={contract.client}
                  className="w-12 h-12 rounded-full object-cover border-2 border-white shadow-sm shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center font-bold border-2 border-white shadow-sm">
                  {contract.client?.charAt(0).toUpperCase() || 'C'}
                </div>
              )}
              <div>
                <div className="flex items-center gap-2">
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
                  <span className="text-[10px] font-mono font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded border border-border">
                    {contract.id}
                  </span>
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
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-semibold border border-primary/20">
                      <Award className="w-3 h-3" />
                      Captador
                    </span>
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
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
              {expandButton}
              {closeButton}
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex gap-1 mt-6 bg-muted/50 p-1 rounded-xl">
            {[
              { id: 'proposta', label: 'Propostas', icon: FileCheck, badge: proposalsCount, warn: false },
              ...(flags.multiPartyUI ? [{ id: 'partes', label: 'Partes', icon: UserPlus, badge: partiesCount, warn: hasPrimaryGap }] : []),
              { id: 'documentacao', label: 'Documentos', icon: UploadCloud, badge: checklist.length, warn: hasPendingDocs },
              { id: 'analise', label: 'Análise', icon: ShieldCheck, badge: null as any, warn: false },
              { id: 'contrato', label: 'Assinatura', icon: PenTool, badge: signersCount ? `${signedRequiredCount}/${requiredSignersCount || signersCount}` : null, warn: hasPendingSigners }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as TabType)}
                className={clsx(
                  "flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-medium rounded-lg transition-all",
                  activeTab === tab.id
                    ? "bg-card text-primary-600 shadow-sm border border-border"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted"
                )}
              >
                <tab.icon className="w-4 h-4" />
                <span className="hidden sm:inline">{tab.label}</span>
                {tab.badge ? (
                  <span
                    className={clsx(
                      "ml-1 text-[10px] font-bold px-2 py-0.5 rounded-full border",
                      activeTab === tab.id
                        ? "bg-muted text-foreground border-border"
                        : "bg-card text-muted-foreground border-border"
                    )}
                  >
                    {tab.badge}
                  </span>
                ) : null}
                {tab.warn ? <span className="w-2 h-2 rounded-full bg-status-warning" /> : null}
              </button>
            ))}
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
              {activeTab === 'proposta' && <ProposalTab contract={contract} dealDetails={dealDetails} onRefresh={refreshDetails} onGoToTab={setActiveTab} />}
              {activeTab === 'partes' && dealDetails && <PartiesPanel deal={dealDetails} onRefresh={refreshDetails} />}
              {activeTab === 'documentacao' && <DocumentationTab dealDetails={dealDetails} latestContract={latestContract} />}
              {activeTab === 'analise' && <AnalysisTab dealDetails={dealDetails} onRefresh={refreshDetails} />}
              {activeTab === 'contrato' && <ContractTab dealDetails={dealDetails} onRefresh={refreshDetails} onGoToTab={setActiveTab} />}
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
    </>
  );
}
