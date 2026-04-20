import { useState, useEffect } from "react";
import { getMediaUrl } from "./Layout";
import { motion, AnimatePresence } from "motion/react";
import {
  X,
  FileText,
  UploadCloud,
  ShieldCheck,
  PenTool,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileCheck,
  Send,
  MessageSquare,
  History,
  Lock,
  Download,
  Eye,
  CheckCircle,
  XCircle,
  UserCheck,
  Building,
  Briefcase,
  FileSignature,
  Plus,
  Loader2,
  Trash2,
  Maximize2,
  Minimize2,
  UserPlus,
  ChevronsUpDown,
  Check,
  User
} from "lucide-react";
import { clsx } from "clsx";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem, CommandSeparator } from "./ui/command";
import { EsteiraDeal, useCRM } from "../context/CRMContext";
import { DocumentChecklistItem, ChecklistTemplateId, ChecklistItemCategory, DEFAULT_CHECKLIST_TEMPLATES, CHECKLIST_CATEGORY_LABELS } from "../data";
import { ExpandableSidePanel } from "./ExpandableSidePanel";
import { dealService, DealDTO, Proposal } from "../services/deal.service";
import { flags } from "../config/flags";
import { PartiesPanel } from "./PartiesPanel";
import { PartyDueDiligenceCard } from "./PartyDueDiligenceCard";
import { PartyChecklistSection } from "./PartyChecklistSection";
import { ConfirmDialog } from "./ConfirmDialog";
import { documentService, DocumentDTO } from "../services/document.service";
import { contractService } from "../services/contract.service";
import { rentalChargeConfigService } from "../services/rentalChargeConfig.service";
import { propertyService, PropertyDTO } from "../services/property.service";
import { brokerService, BrokerDTO } from "../services/broker.service";
import { templateService, ContractTemplate } from "../services/template.service";
import { Contract, ContractStatus, CreateContractRequest, FirstChargeType } from "../types";
import { unwrapApiData, toGatewayUrl, getAccessToken } from "../services/api";
import { toast } from "sonner";
import { fillDocxTemplate, base64ToFile } from "../utils/docx";
import { capitalizeFirst, currencyToWordsBRL, formatCurrencyBRL, formatISODateBR } from "../utils/format";
import { SuperDocEditor, SuperDocRef } from "@superdoc-dev/react";
import "@superdoc-dev/react/style.css";
import { useRef } from "react";
import { PreviewVariableForm } from "./contract-editor/PreviewVariableForm";
import { DocumentViewerDialog } from "./DocumentViewerDialog";
import { getImgproxyUrl } from "../services/imgproxy";
import { logger } from "../../lib/logger";
import { ProposalTab } from "./esteira/ProposalTab";
import { DocumentationTab } from "./esteira/DocumentationTab";
import { AnalysisTab } from "./esteira/AnalysisTab";
import { ContractTab } from "./esteira/ContractTab";

interface EsteiraDealDetailsProps {
  contract: EsteiraDeal;
  onClose: () => void;
}

type TabType = 'proposta' | 'partes' | 'documentacao' | 'analise' | 'contrato';

const ROLE_LABEL: Record<string, string> = {
  tenant: "Inquilino",
  buyer: "Comprador",
  owner: "Proprietário",
  guarantor: "Fiador/Avalista",
  witness: "Testemunha",
  spouse: "Cônjuge",
  attorney: "Procurador",
  legal_representative: "Representante legal",
  guardian: "Tutor",
  curator: "Curador",
};

export function EsteiraDealDetails({ contract, onClose }: EsteiraDealDetailsProps) {
  const [activeTab, setActiveTab] = useState<TabType>('proposta');
  const [dealDetails, setDealDetails] = useState<DealDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const { dealChecklists } = useCRM();

  useEffect(() => {
    const fetchDetails = async () => {
      // Skip fetching for mock IDs if they don't look like MongoDB ObjectIDs (24 hex chars)
      // or just try and fail gracefully.
      if (!contract.id) return;

      setLoading(true);
      try {
        const response = await dealService.getById(contract.id);
        const data = unwrapApiData<DealDTO>(response);
        setDealDetails(data);
      } catch (error) {
        console.error("Erro ao buscar detalhes do negócio:", error);
        // Don't show error toast for mock data to avoid annoyance
        if (!contract.id.startsWith('NEG-')) {
          toast.error("Não foi possível carregar os detalhes completos.");
        }
      } finally {
        setLoading(false);
      }
    };

    fetchDetails();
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
  const signedCount = (dealDetails?.signers ?? []).filter((s) => (s.status ?? "").toUpperCase() === "SIGNED").length;
  const signersCount = (dealDetails?.signers ?? []).length;
  const proposalsCount = (dealDetails?.proposals ?? []).length;
  const partiesCount = (dealDetails?.parties ?? []).filter((p) => (p.name || p.email) && (p.name ?? "").toLowerCase() !== "unknown").length;

  const customerRole = dealDetails?.type === "RENT" ? "tenant" : "buyer";
  const primaryCustomer = dealDetails?.parties?.find((p) => p.role === customerRole && p.is_primary);
  const primaryOwner = dealDetails?.parties?.find((p) => p.role === "owner" && p.is_primary);
  const hasPrimaryGap = isMultiParty && (!primaryCustomer || !primaryOwner);
  const hasPendingDocs = pendingDocs > 0;
  const hasPendingSigners = signersCount > 0 && signedCount < signersCount;

  return (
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
                  <h2 className="text-xl font-bold text-foreground">{contract.client}</h2>
                  <span className="text-[10px] font-mono font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded border border-border">
                    {contract.id}
                  </span>
                  <span className={clsx(
                    "text-[10px] font-bold px-2 py-0.5 rounded",
                    contract.type === 'Venda' ? "bg-emerald-100 text-emerald-700" : "bg-primary-100 text-primary-700"
                  )}>
                    {contract.type}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground mt-0.5 flex items-center gap-2">
                  <Building className="w-3.5 h-3.5" /> {contract.property} • <span className="font-bold text-foreground">{formatCurrency(contract.value)}</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {loading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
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
              { id: 'contrato', label: 'Assinatura', icon: PenTool, badge: signersCount ? `${signedCount}/${signersCount}` : null, warn: hasPendingSigners }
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
                {tab.warn ? <span className="w-2 h-2 rounded-full bg-amber-400" /> : null}
              </button>
            ))}
          </div>
        </div>
      )}
    >
      {/* Content Area */}
      <div className="flex-1 overflow-y-auto bg-muted p-6">
        {loading && !dealDetails ? (
          <div className="h-full flex items-center justify-center">
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              Carregando detalhes…
            </div>
          </div>
        ) : null}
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
            {activeTab === 'documentacao' && <DocumentationTab dealDetails={dealDetails} />}
            {activeTab === 'analise' && <AnalysisTab dealDetails={dealDetails} onRefresh={refreshDetails} />}
            {activeTab === 'contrato' && <ContractTab dealDetails={dealDetails} onRefresh={refreshDetails} onGoToTab={setActiveTab} />}
          </motion.div>
        </AnimatePresence>
      </div>
    </ExpandableSidePanel>
  );
}
