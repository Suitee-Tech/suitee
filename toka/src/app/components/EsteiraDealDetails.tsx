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
  Link as LinkIcon,
  Plus,
  Loader2,
  Copy,
  ClipboardCheck,
  FileUp,
  Search as SearchIcon,
  UserCheck2,
  ScrollText,
  Trash2,
  Maximize2,
  Minimize2,
  UserPlus,
  Mail,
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
import { ClientContextDrawer } from "./ClientContextDrawer";
import { dealService, DealDTO, Proposal } from "../services/deal.service";
import { flags } from "../config/flags";
import { PartiesPanel } from "./PartiesPanel";
import { PartyDueDiligenceCard } from "./PartyDueDiligenceCard";
import { PartyChecklistSection } from "./PartyChecklistSection";
import { documentService, DocumentDTO } from "../services/document.service";
import { contractService } from "../services/contract.service";
import { rentalChargeConfigService } from "../services/rentalChargeConfig.service";
import { propertyService, PropertyDTO } from "../services/property.service";
import { brokerService, BrokerDTO } from "../services/broker.service";
import { templateService, ContractTemplate } from "../services/template.service";
import { Contract, ContractStatus, CreateContractRequest, FirstChargeType } from "../types";
import { unwrapApiData, toGatewayUrl, getAccessToken } from "../services/api";
import { useWsSubscription } from "../hooks/useWsSubscription";
import { toast } from "sonner";
import { fillDocxTemplate, base64ToFile } from "../utils/docx";
import { capitalizeFirst, currencyToWordsBRL, formatCurrencyBRL, formatISODateBR } from "../utils/format";
import { SuperDocEditor, SuperDocRef } from "@superdoc-dev/react";
import "@superdoc-dev/react/style.css";
import { useRef } from "react";
import { PreviewVariableForm } from "./contract-editor/PreviewVariableForm";
import { DocumentViewerDialog } from "./DocumentViewerDialog";
import { getImgproxyUrl } from "../services/imgproxy";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";

interface EsteiraDealDetailsProps {
  contract: EsteiraDeal;
  onClose: () => void;
}

type TabType = 'proposta' | 'partes' | 'documentacao' | 'analise' | 'contrato';

export function EsteiraDealDetails({ contract, onClose }: EsteiraDealDetailsProps) {
  const [activeTab, setActiveTab] = useState<TabType>('proposta');
  const [dealDetails, setDealDetails] = useState<DealDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [isClientDrawerOpen, setIsClientDrawerOpen] = useState(false);
  const [isInviting, setIsInviting] = useState(false);
  const [lastInviteAt, setLastInviteAt] = useState<number | null>(null);
  const { inviteClient } = useCRM();
  const { can } = usePermissionsContext();

  const handleSendPortalInvite = async () => {
    if (!dealDetails?.customer_id) {
      toast.error("Associe um cliente/lead ao negócio antes de enviar o convite.");
      return;
    }
    if (lastInviteAt) {
      toast.error("Aguarde 1 minuto antes de reenviar o convite.");
      return;
    }
    setIsInviting(true);
    setLastInviteAt(Date.now());
    window.setTimeout(() => setLastInviteAt(null), 60000);
    try {
      await inviteClient(dealDetails.customer_id);
    } finally {
      setIsInviting(false);
    }
  };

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
              {dealDetails?.customer_id && (
                <button
                  onClick={handleSendPortalInvite}
                  disabled={isInviting || !!lastInviteAt}
                  className="flex items-center gap-2 px-3 py-1.5 bg-blue-50 text-blue-700 border border-blue-200 text-xs font-bold rounded-lg hover:bg-blue-100 transition-colors shadow-sm disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <Mail className="w-3.5 h-3.5" /> {isInviting ? "Enviando..." : "Enviar Convite por E-mail"}
                </button>
              )}
              {dealDetails?.customer_id && (
                can('customers:read') && (
                  <button onClick={() => setIsClientDrawerOpen(true)} className="flex items-center gap-2 px-3 py-1.5 bg-purple-50 text-purple-700 border border-purple-200 text-xs font-bold rounded-lg hover:bg-purple-100 transition-colors shadow-sm">
                    <User className="w-3.5 h-3.5" /> Perfil 360°
                  </button>
                )
              )}
              {expandButton}
              {closeButton}
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex gap-1 mt-6 bg-muted/50 p-1 rounded-xl">
            {[
              { id: 'proposta', label: 'Gestao de Propostas', icon: FileCheck },
              ...(flags.multiPartyUI ? [{ id: 'partes', label: 'Partes', icon: UserPlus }] : []),
              { id: 'documentacao', label: 'Checklist / Docs', icon: UploadCloud },
              { id: 'analise', label: 'Due Diligence', icon: ShieldCheck },
              { id: 'contrato', label: 'Assinatura', icon: PenTool }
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
              </button>
            ))}
          </div>
        </div>
      )}
    >
      {/* Content Area */}
      <div className="flex-1 overflow-y-auto bg-muted p-6">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
            className="h-full"
          >
            {activeTab === 'proposta' && <TabProposta contract={contract} dealDetails={dealDetails} onRefresh={refreshDetails} />}
            {activeTab === 'partes' && dealDetails && <PartiesPanel deal={dealDetails} onRefresh={refreshDetails} />}
            {activeTab === 'documentacao' && <TabDocumentacao dealDetails={dealDetails} />}
            {activeTab === 'analise' && <TabAnalise dealDetails={dealDetails} onRefresh={refreshDetails} />}
            {activeTab === 'contrato' && <TabContrato dealDetails={dealDetails} onRefresh={refreshDetails} />}
          </motion.div>
        </AnimatePresence>
      </div>
      {isClientDrawerOpen && dealDetails?.customer_id && (
        <ClientContextDrawer
          open={isClientDrawerOpen}
          onClose={() => setIsClientDrawerOpen(false)}
          clientId={dealDetails.customer_account_id || dealDetails.customer_id}
        />
      )}
    </ExpandableSidePanel>
  );
}

function TabProposta({ contract, dealDetails, onRefresh }: { contract: EsteiraDeal, dealDetails: DealDTO | null, onRefresh: () => void }) {
  const [isAdding, setIsAdding] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [newValue, setNewValue] = useState(contract.value);
  const [paymentMethod, setPaymentMethod] = useState('À Vista');
  const [notes, setNotes] = useState('');

  const proposalStatusConfig = {
    DRAFT: { label: 'Rascunho', className: 'bg-slate-100 text-slate-600' },
    SENT: { label: 'Enviada', className: 'bg-blue-100 text-blue-700' },
    ACCEPTED: { label: 'Aceita', className: 'bg-emerald-100 text-emerald-700' },
    REJECTED: { label: 'Recusada', className: 'bg-red-100 text-red-700' },
    COUNTER_OFFER: { label: 'Contraproposta', className: 'bg-amber-100 text-amber-700' },
  } as const;

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

  useWsSubscription('proposal_update', (event) => {
    if (event?.payload?.deal_id === contract.id) {
      onRefresh();
    }
  });

  const handleAddProposal = async () => {
    try {
      await dealService.addProposal(contract.id, {
        value: Number(newValue),
        payment_method: paymentMethod,
        notes,
        installments: 1,
        down_payment: 0
      });
      toast.success("Proposta adicionada com sucesso!");
      setIsAdding(false);
      onRefresh();
    } catch (error) {
      console.error(error);
      toast.error("Erro ao adicionar proposta.");
    }
  };

  const proposals = dealDetails?.proposals || [];
  const latestProposal = proposals.length > 0 ? proposals[proposals.length - 1] : null;
  const parties = dealDetails?.parties ?? [];
  const customerRole = dealDetails?.type === 'RENT' ? 'tenant' : 'buyer';
  const primaryCustomer = parties.find(p => p.role === customerRole && p.is_primary);
  const primaryOwner = parties.find(p => p.role === 'owner' && p.is_primary);
  const acceptedBy = latestProposal?.accepted_by ?? [];
  const isAcceptedBy = (partyId?: string) => !!partyId && acceptedBy.some(a => a.party_id === partyId);
  const requiredParties = [primaryCustomer, primaryOwner].filter(Boolean) as any[];
  const allRequiredAccepted = requiredParties.length > 0 && requiredParties.every(p => isAcceptedBy(p.id));

  return (
    <div className="space-y-6">
      {/* Resumo e Ações Rápidas */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="col-span-2 bg-card p-5 rounded-2xl border border-border shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold text-foreground flex items-center gap-2">
              <FileCheck className="w-5 h-5 text-primary-600" />
              Proposta Atual
            </h3>
            {latestProposal && (
              <span className="bg-amber-100 text-amber-700 text-xs font-bold px-2 py-1 rounded-lg flex items-center gap-1">
                <Clock className="w-3 h-3" /> {new Date(latestProposal.created_at).toLocaleDateString()}
              </span>
            )}
          </div>

          {latestProposal ? (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-muted-foreground">Valor Ofertado</p>
                <p className="text-lg font-bold text-foreground">{formatCurrency(latestProposal.value)}</p>
                <span
                  className={clsx(
                    "inline-flex mt-1 text-[10px] font-bold px-2 py-1 rounded-lg",
                    proposalStatusConfig[latestProposal.status]?.className ?? "bg-slate-100 text-slate-600"
                  )}
                >
                  {proposalStatusConfig[latestProposal.status]?.label ?? latestProposal.status}
                </span>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Forma de Pagamento</p>
                <p className="text-sm font-medium text-foreground">{latestProposal.payment_method}</p>
                {latestProposal.notes && <p className="text-xs text-muted-foreground mt-1 italic">"{latestProposal.notes}"</p>}
              </div>
              {latestProposal.status === 'COUNTER_OFFER' && latestProposal.counter_value && (
                <div className="col-span-2">
                  <p className="text-xs text-muted-foreground">Contraproposta do cliente</p>
                  <p className="text-lg font-bold text-amber-600">{formatCurrency(latestProposal.counter_value)}</p>
                  {latestProposal.notes && (
                    <p className="text-xs text-muted-foreground italic">"{latestProposal.notes}"</p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="text-center py-4 text-muted-foreground text-sm">
              Nenhuma proposta registrada.
            </div>
          )}

          {flags.multiPartyUI && latestProposal && requiredParties.length > 0 && (
            <div className="mt-4 p-4 bg-muted rounded-xl border border-border">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold text-foreground">Aceite das partes primárias</p>
                <span className={clsx(
                  "text-[10px] font-bold px-2 py-1 rounded-lg border",
                  allRequiredAccepted ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-700 border-amber-200"
                )}>
                  {allRequiredAccepted ? "Unânime" : "Pendente"}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {requiredParties.map((p) => (
                  <div key={p.id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-card border border-border">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-foreground truncate">{p.name || p.email || p.id}</div>
                      <div className="text-[10px] text-muted-foreground truncate">{p.role}</div>
                    </div>
                    {isAcceptedBy(p.id) ? (
                      <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Aceitou
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200">
                        Aguardando
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 flex gap-2">
            <button
              onClick={() => setIsAdding(!isAdding)}
              className="flex-1 bg-primary-600 text-white text-sm font-bold py-2 rounded-lg hover:bg-primary-700 transition-colors flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" /> Nova Proposta
            </button>
            <button
              onClick={() => setShowHistory((v) => !v)}
              className="flex-1 bg-card border border-border text-foreground text-sm font-bold py-2 rounded-lg hover:bg-muted transition-colors flex items-center justify-center gap-2"
            >
              <History className="w-4 h-4" /> Histórico ({proposals.length})
            </button>
          </div>

          {isAdding && (
            <div className="mt-4 p-4 bg-muted rounded-xl border border-border animate-in fade-in slide-in-from-top-2">
              <h4 className="font-bold text-sm text-foreground mb-3">Nova Proposta</h4>
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-medium text-foreground">Valor</label>
                  <input
                    type="number"
                    value={newValue}
                    onChange={e => setNewValue(Number(e.target.value))}
                    className="w-full mt-1 px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-foreground">Forma de Pagamento</label>
                  <select
                    value={paymentMethod}
                    onChange={e => setPaymentMethod(e.target.value)}
                    className="w-full mt-1 px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  >
                    <option value="À Vista">À Vista</option>
                    <option value="Financiamento">Financiamento</option>
                    <option value="Permuta">Permuta</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-foreground">Observações</label>
                  <textarea
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    className="w-full mt-1 px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                    rows={2}
                  />
                </div>
                <div className="flex gap-2 pt-2">
                  <button onClick={() => setIsAdding(false)} className="flex-1 px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted rounded-lg">Cancelar</button>
                  <button onClick={handleAddProposal} className="flex-1 px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg">Salvar Proposta</button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Status de Bloqueio do Imóvel */}
        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm flex flex-col justify-center items-center text-center relative overflow-hidden">
          <div className="absolute -right-4 -top-4 w-20 h-20 bg-emerald-50 rounded-full blur-xl"></div>
          <Lock className="w-8 h-8 text-emerald-500 mb-2 relative z-10" />
          <h4 className="font-bold text-foreground relative z-10">Imóvel Bloqueado</h4>
          <p className="text-xs text-muted-foreground mt-1 relative z-10">Não visível no site durante a negociação.</p>
          <button className="mt-3 text-xs font-bold text-primary-600 hover:text-primary-700">Configurar Duração</button>
        </div>
      </div>

      {showHistory && (
        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
          <h3 className="font-bold text-foreground mb-4">Histórico de Propostas</h3>
          <div className="relative">
            <div className="absolute left-6 top-4 bottom-4 w-0.5 bg-muted"></div>
            <div className="space-y-4">
              {proposals.map((p, i) => (
                <div key={p.id ?? i} className="flex items-center gap-4 relative z-10">
                  <div className="w-12 h-12 rounded-full bg-primary-100 border-4 border-white shadow-sm flex items-center justify-center flex-shrink-0">
                    <FileText className="w-6 h-6 text-primary-600" />
                  </div>
                  <div className="flex-1 bg-muted border border-border rounded-xl p-3">
                    <div className="flex justify-between items-center gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <p className="text-sm font-bold text-foreground">Proposta #{i + 1}</p>
                        <span
                          className={clsx(
                            "text-[10px] font-bold px-2 py-0.5 rounded-lg",
                            proposalStatusConfig[p.status]?.className ?? "bg-slate-100 text-slate-600"
                          )}
                        >
                          {proposalStatusConfig[p.status]?.label ?? p.status}
                        </span>
                      </div>
                      <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                        {new Date(p.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Valor: {formatCurrency(p.value)} ({p.payment_method})
                    </p>
                    {p.status === 'COUNTER_OFFER' && p.counter_value && (
                      <p className="text-xs text-amber-700 font-bold mt-1">
                        Contraproposta: {formatCurrency(p.counter_value)}
                      </p>
                    )}
                    {p.notes && <p className="text-xs text-muted-foreground mt-1">"{p.notes}"</p>}
                  </div>
                </div>
              ))}
              {proposals.length === 0 && <p className="text-sm text-muted-foreground italic pl-14">Aguardando propostas...</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TabDocumentacao({ dealDetails }: { dealDetails: DealDTO | null }) {
  const { dealChecklists, initDealChecklist, addChecklistItem, removeChecklistItem, updateChecklistItemStatus, solicitChecklistItem, solicitAllPending } = useCRM();
  const [copied, setCopied] = useState(false);
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [newItemName, setNewItemName] = useState('');
  const [newItemCategory, setNewItemCategory] = useState<ChecklistItemCategory>('pessoal');
  const [newItemRequired, setNewItemRequired] = useState(true);
  const [selectedPartyId, setSelectedPartyId] = useState<string>('');
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [viewer, setViewer] = useState<{ url: string; title?: string } | null>(null);

  const dealId = dealDetails?.id || '';
  const parties = dealDetails?.parties ?? [];
  const roleOptionLabel: Record<string, string> = {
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
  const partyNameById = parties.reduce<Record<string, string>>((acc, p) => {
    acc[p.id] = p.name || p.email || p.lead_id || p.id;
    return acc;
  }, {});
  const partyRoleById = parties.reduce<Record<string, string>>((acc, p) => {
    acc[p.id] = p.role;
    return acc;
  }, {});
  const checklist = dealChecklists[dealId] || [];
  const approvedCount = checklist.filter(i => i.status === 'approved').length;

  const generatePortalLink = (tenantId: string, id: string) => {
    return `${window.location.origin}/portal/deals/${id}`;
  };

  const portalLink = dealId && dealDetails?.tenant_id ? generatePortalLink(dealDetails.tenant_id, dealId) : '';

  const handleCopyLink = async () => {
    if (!portalLink) {
      toast.error("Nao foi possivel gerar o link. Aguarde o carregamento dos dados.");
      return;
    }
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(portalLink);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = portalLink;
        textarea.style.position = "fixed";
        textarea.style.left = "-9999px";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopied(true);
      toast.success("Link do portal copiado para a area de transferencia!");
      setTimeout(() => setCopied(false), 3000);
    } catch {
      toast.error("Erro ao copiar o link. Tente novamente.");
    }
  };

  const handleAddItem = () => {
    if (!newItemName.trim() || !dealId) return;
    addChecklistItem(dealId, { name: newItemName.trim(), category: newItemCategory, required: newItemRequired, partyId: selectedPartyId || undefined });
    setNewItemName('');
    setNewItemCategory('pessoal');
    setNewItemRequired(true);
    setIsAddingItem(false);
  };

  const handleReject = (itemId: string) => {
    if (!rejectReason.trim()) { toast.error("Informe o motivo da rejeição."); return; }
    updateChecklistItemStatus(dealId, itemId, 'rejected', rejectReason.trim());
    setRejectingId(null);
    setRejectReason('');
    toast.success("Documento rejeitado.");
  };

  const portalFeatures = [
    { icon: SearchIcon, label: "Acompanhamento do processo" },
    { icon: AlertCircle, label: "Solucao de pendencias" },
    { icon: FileUp, label: "Upload de documentos" },
    { icon: ScrollText, label: "Aceite de termos" },
    { icon: UserCheck2, label: "KYC - Verificacao de identidade" },
  ];

  const renderChecklistItem = (item: DocumentChecklistItem, keyPrefix: string) => (
    <div key={`${keyPrefix}${item.id}`} className="flex items-center justify-between p-3 border border-border rounded-xl hover:bg-muted transition-colors group">
      <div className="flex items-center gap-3">
        {item.status === 'approved' && <CheckCircle className="w-5 h-5 text-emerald-500 flex-shrink-0" />}
        {item.status === 'pending' && <Clock className="w-5 h-5 text-amber-500 flex-shrink-0" />}
        {item.status === 'rejected' && <XCircle className="w-5 h-5 text-rose-500 flex-shrink-0" />}
        {item.status === 'uploaded' && <UploadCloud className="w-5 h-5 text-blue-500 flex-shrink-0" />}
        <div>
          <p className={clsx("text-sm font-bold", item.status === 'rejected' ? "text-rose-900" : "text-foreground")}>{item.name}</p>
          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
            <span className="text-[10px] bg-muted text-muted-foreground px-1.5 py-0.5 rounded font-medium">{CHECKLIST_CATEGORY_LABELS[item.category]}</span>
            {item.required && <span className="text-[10px] bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded font-bold border border-amber-100">Obrigatório</span>}
            {flags.multiPartyUI && item.partyId && (
              <span className="text-[10px] bg-primary-50 text-primary-700 px-1.5 py-0.5 rounded font-bold border border-primary-100">
                {(partyRoleById[item.partyId] ? `${roleOptionLabel[partyRoleById[item.partyId]] ?? partyRoleById[item.partyId]} — ` : "") + (partyNameById[item.partyId] ?? item.partyId)}
              </span>
            )}
            {item.ocrValidated && <span className="text-[10px] bg-primary-50 text-primary-600 px-1.5 py-0.5 rounded font-bold border border-primary-100">OCR</span>}
            {item.solicited && <span className="text-[10px] text-primary-500 font-medium">Solicitado {item.solicitedAt ? new Date(item.solicitedAt).toLocaleDateString('pt-BR') : ''}</span>}
            {item.rejectionReason && <span className="text-[10px] text-rose-600 font-medium">{item.rejectionReason}</span>}
            {item.status === 'uploaded' && <span className="text-[10px] text-blue-600 font-medium">Enviado pelo cliente</span>}
            {item.fileUrl && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  const fileUrl = item.fileUrl;
                  if (!fileUrl) return;
                  setViewer({
                    url: `${toGatewayUrl(fileUrl)}${fileUrl.includes('?') ? '&' : '?'}token=${getAccessToken()}`,
                    title: item.name,
                  });
                }}
                className="text-[10px] font-bold text-emerald-600 underline hover:text-emerald-700 ml-1"
              >
                Ver Arquivo
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1">
        {(item.status === 'uploaded' || item.status === 'pending') && (
          <button
            onClick={() => updateChecklistItemStatus(dealId, item.id, 'approved')}
            className="p-1.5 text-muted-foreground hover:text-emerald-600 hover:bg-emerald-50 rounded transition-colors opacity-0 group-hover:opacity-100"
            title="Aprovar"
          >
            <CheckCircle className="w-4 h-4" />
          </button>
        )}
        {(item.status === 'uploaded' || item.status === 'pending') && (
          <button
            onClick={() => { setRejectingId(item.id); setRejectReason(''); }}
            className="p-1.5 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 rounded transition-colors opacity-0 group-hover:opacity-100"
            title="Rejeitar"
          >
            <XCircle className="w-4 h-4" />
          </button>
        )}
        {(item.status === 'pending' || item.status === 'rejected') && (
          <button
            onClick={() => solicitChecklistItem(dealId, item.id, item.partyId || selectedPartyId || undefined)}
            className="p-1.5 text-muted-foreground hover:text-primary-600 hover:bg-primary-50 rounded transition-colors opacity-0 group-hover:opacity-100"
            title="Solicitar ao cliente"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
        <button
          onClick={() => removeChecklistItem(dealId, item.id)}
          className="p-1.5 text-muted-foreground hover:text-rose-500 hover:bg-rose-50 rounded transition-colors opacity-0 group-hover:opacity-100"
          title="Remover"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Portal Cliente */}
      <div className="bg-primary-600 rounded-2xl overflow-hidden shadow-md">
        <div className="p-5 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-card/20 rounded-xl flex items-center justify-center backdrop-blur-sm">
              <ShieldCheck className="w-6 h-6 text-white" />
            </div>
            <div>
              <h3 className="font-bold text-lg">Portal Seguro do Cliente</h3>
              <p className="text-primary-100 text-sm">Link individual e seguro para o cliente.</p>
            </div>
          </div>
          <button
            onClick={handleCopyLink}
            disabled={!portalLink}
            className={clsx(
              "px-4 py-2 rounded-lg font-bold text-sm transition-colors flex items-center gap-2 whitespace-nowrap",
              copied ? "bg-emerald-500 text-white" : "bg-card text-primary-600 hover:bg-primary-50",
              !portalLink && "opacity-50 cursor-not-allowed"
            )}
          >
            {copied ? <ClipboardCheck className="w-4 h-4" /> : <LinkIcon className="w-4 h-4" />}
            {copied ? "Link Copiado!" : "Copiar Link de Acesso"}
          </button>
        </div>
        <div className="px-5 pb-4 flex flex-wrap gap-2">
          {portalFeatures.map((feat, i) => (
            <span key={i} className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-card/10 rounded-lg text-xs text-primary-100 font-medium">
              <feat.icon className="w-3.5 h-3.5" />
              {feat.label}
            </span>
          ))}
        </div>
        {portalLink && (
          <div className="px-5 pb-5">
            <div className="flex items-center gap-2 bg-card/10 rounded-lg p-2 backdrop-blur-sm">
              <input type="text" readOnly value={portalLink} className="flex-1 bg-transparent text-white text-xs font-mono outline-none placeholder-primary-200 select-all min-w-0" onClick={(e) => (e.target as HTMLInputElement).select()} />
              <button onClick={handleCopyLink} className="p-1.5 text-white/70 hover:text-white hover:bg-card/10 rounded transition-colors flex-shrink-0" title="Copiar link">
                {copied ? <ClipboardCheck className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Checklist de Documentos */}
      <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
        {checklist.length === 0 ? (
          /* Template selector when empty */
          <div className="text-center py-8">
            <UploadCloud className="w-10 h-10 mx-auto mb-3 text-slate-300" />
            <h3 className="font-bold text-foreground mb-1">Checklist de Documentos</h3>
            <p className="text-sm text-muted-foreground mb-5">Selecione um modelo para iniciar o checklist deste negócio.</p>
            <div className="max-w-sm mx-auto space-y-2">
              {DEFAULT_CHECKLIST_TEMPLATES.map(tpl => (
                <button
                  key={tpl.id}
                  onClick={() => dealId && initDealChecklist(dealId, tpl.id)}
                  className="w-full text-left px-4 py-3 bg-muted border border-border rounded-xl hover:bg-primary-50 hover:border-primary-200 transition-colors group"
                >
                  <span className="text-sm font-bold text-foreground group-hover:text-primary-700">{tpl.label}</span>
                  <span className="text-xs text-muted-foreground ml-2">({tpl.items.length} docs)</span>
                </button>
              ))}
            </div>
            <button
              onClick={() => setIsAddingItem(true)}
              className="mt-4 text-sm text-primary-600 font-medium hover:text-primary-700"
            >
              ou crie um checklist personalizado
            </button>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-foreground">Checklist de Documentos</h3>
                <p className="text-xs text-muted-foreground">Gerencie os documentos exigidos para este negócio.</p>
              </div>
              <div className="flex items-center gap-2">
                {flags.multiPartyUI && parties.length > 0 && (
                  <select
                    value={selectedPartyId}
                    onChange={(e) => setSelectedPartyId(e.target.value)}
                    className="text-xs bg-card text-foreground px-2 py-1.5 rounded-lg font-bold border border-border hover:bg-muted transition-colors"
                  >
                    <option value="">Geral</option>
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {partyNameById[p.id] ?? p.id}
                      </option>
                    ))}
                  </select>
                )}
                <span className="text-sm font-bold text-foreground">
                  <span className="text-emerald-500 text-lg">{approvedCount}</span>/{checklist.length}
                </span>
                <button
                  onClick={() => dealId && solicitAllPending(dealId)}
                  className="text-xs bg-primary-50 text-primary-700 px-3 py-1.5 rounded-lg font-bold border border-primary-100 hover:bg-primary-100 transition-colors flex items-center gap-1"
                >
                  <Send className="w-3 h-3" /> Solicitar Todos
                </button>
                <button
                  onClick={() => setIsAddingItem(true)}
                  className="text-xs bg-muted text-foreground px-3 py-1.5 rounded-lg font-bold border border-border hover:bg-muted transition-colors flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Adicionar
                </button>
              </div>
            </div>

            {/* Add item form */}
            {isAddingItem && (
              <div className="mb-4 p-4 bg-muted rounded-xl border border-border animate-in fade-in slide-in-from-top-2">
                <h4 className="font-bold text-sm text-foreground mb-3">Novo Documento</h4>
                <div className="space-y-3">
                  <input
                    value={newItemName}
                    onChange={e => setNewItemName(e.target.value)}
                    placeholder="Nome do documento"
                    className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <div className="flex gap-3">
                    <select
                      value={newItemCategory}
                      onChange={e => setNewItemCategory(e.target.value as ChecklistItemCategory)}
                      className="flex-1 px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                    >
                      {(Object.entries(CHECKLIST_CATEGORY_LABELS) as [ChecklistItemCategory, string][]).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                    <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
                      <input type="checkbox" checked={newItemRequired} onChange={e => setNewItemRequired(e.target.checked)} className="rounded border-border text-primary-600 focus:ring-primary-500" />
                      Obrigatório
                    </label>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button onClick={() => setIsAddingItem(false)} className="flex-1 px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted rounded-lg">Cancelar</button>
                    <button onClick={handleAddItem} className="flex-1 px-3 py-2 text-xs font-bold text-white bg-primary-600 hover:bg-primary-700 rounded-lg">Adicionar</button>
                  </div>
                </div>
              </div>
            )}

            {/* Checklist items */}
            {flags.multiPartyUI && parties.length > 0 ? (
              <div className="space-y-3">
                <PartyChecklistSection title="Geral">
                  {checklist.filter((i) => !i.partyId).map((i) => renderChecklistItem(i, 'general-'))}
                </PartyChecklistSection>
                {parties.map((p) => (
                  <PartyChecklistSection
                    key={p.id}
                    title={`${roleOptionLabel[p.role] ?? p.role} — ${partyNameById[p.id] ?? p.id}`}
                    defaultOpen={false}
                  >
                    {checklist.filter((i) => i.partyId === p.id).map((i) => renderChecklistItem(i, `${p.id}-`))}
                  </PartyChecklistSection>
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {checklist.map((i) => renderChecklistItem(i, 'all-'))}
              </div>
            )}

            {/* Reject reason modal inline */}
            {rejectingId && (
              <div className="mt-3 p-4 bg-rose-50 rounded-xl border border-rose-200 animate-in fade-in">
                <h4 className="text-sm font-bold text-rose-900 mb-2">Motivo da Rejeição</h4>
                <input
                  value={rejectReason}
                  onChange={e => setRejectReason(e.target.value)}
                  placeholder="Ex: Documento ilegível, fora da validade..."
                  className="w-full px-3 py-2 bg-card border border-rose-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-rose-500 mb-2"
                  onKeyDown={e => e.key === 'Enter' && handleReject(rejectingId)}
                />
                <div className="flex gap-2">
                  <button onClick={() => setRejectingId(null)} className="flex-1 px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted rounded-lg">Cancelar</button>
                  <button onClick={() => handleReject(rejectingId)} className="flex-1 px-3 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg">Rejeitar</button>
                </div>
              </div>
            )}
          </>
        )}

        {viewer && (
          <DocumentViewerDialog
            open={!!viewer}
            onOpenChange={(o) => !o && setViewer(null)}
            url={viewer.url}
            title={viewer.title}
          />
        )}
      </div>
    </div>
  );

}

function TabAnalise({ dealDetails, onRefresh }: { dealDetails: DealDTO | null, onRefresh: () => void }) {
  const dd = dealDetails?.due_diligence;
  const parties = dealDetails?.parties ?? [];

  if (dealDetails && flags.multiPartyUI && parties.length > 0) {
    const relevant = parties.filter((p) => p.role !== 'witness');
    const roleOptionLabel: Record<string, string> = {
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
    const order = (dealDetails.type === "SALE"
      ? (["buyer", "owner", "guarantor", "spouse", "attorney", "legal_representative", "guardian", "curator"] as const)
      : (["tenant", "owner", "guarantor", "spouse", "attorney", "legal_representative", "guardian", "curator"] as const)
    ) as unknown as string[];
    const byRole: Record<string, typeof relevant> = {};
    for (const p of relevant) byRole[p.role] = [...(byRole[p.role] ?? []), p];
    return (
      <div className="space-y-4">
        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-foreground">Due Diligence (Agregado)</h3>
              <p className="text-xs text-muted-foreground">Status derivado das análises por parte.</p>
            </div>
            <span className="text-xs px-2 py-1 rounded font-bold bg-muted text-foreground border border-border">
              {(dd?.status ?? 'PENDING').toUpperCase()}
            </span>
          </div>
        </div>

        <div className="space-y-4">
          {order.map((role) => {
            const items = byRole[role] ?? [];
            if (items.length === 0) return null;
            return (
              <div key={role} className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-foreground">{roleOptionLabel[role] ?? role}</h4>
                  <div className="text-xs text-muted-foreground">{items.length}</div>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {items.map((p) => (
                    <PartyDueDiligenceCard
                      key={p.id}
                      dealId={dealDetails.id}
                      dealType={dealDetails.type}
                      party={p}
                      onRefresh={onRefresh}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }
  const [editing, setEditing] = useState(false);
  const [scoreSerasa, setScoreSerasa] = useState(dd?.score_serasa != null ? String(dd.score_serasa) : '');
  const [cndStatus, setCndStatus] = useState(dd?.cnd_status ?? '');
  const [legalOpinion, setLegalOpinion] = useState(dd?.legal_opinion ?? '');
  const [status, setStatus] = useState((dd?.status ?? 'PENDING').toUpperCase());

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Bureaus de Crédito */}
        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold text-foreground flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-primary-600" />
              Consulta CPF/CNPJ
            </h3>
            <button
              onClick={() => setEditing((v) => !v)}
              className="text-xs text-primary-600 font-bold bg-primary-50 px-2 py-1 rounded hover:bg-primary-100"
            >
              {editing ? 'Fechar' : 'Editar'}
            </button>
          </div>

          {dd?.score_serasa ? (
            <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-xl mb-3">
              <div className="flex items-center gap-2 mb-1">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span className="font-bold text-emerald-900">Nada Consta (Serasa / SPC)</span>
              </div>
              <p className="text-xs text-emerald-700">Score: {dd.score_serasa} (Excelente). Sem restrições financeiras.</p>
            </div>
          ) : (
            <div className="p-4 bg-muted border border-border rounded-xl mb-3 text-center">
              <p className="text-sm text-muted-foreground">Nenhuma análise realizada.</p>
            </div>
          )}

          {editing && dealDetails && (
            <div className="space-y-3 mt-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-muted-foreground">Status</div>
                  <select
                    value={status}
                    onChange={e => setStatus(e.target.value)}
                    className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  >
                    <option value="PENDING">Pendente</option>
                    <option value="APPROVED">Aprovado</option>
                    <option value="REJECTED">Reprovado</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-muted-foreground">Score Serasa</div>
                  <input
                    value={scoreSerasa}
                    onChange={e => setScoreSerasa(e.target.value)}
                    placeholder="Ex: 750"
                    className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold text-muted-foreground">CND</div>
                <input
                  value={cndStatus}
                  onChange={e => setCndStatus(e.target.value)}
                  placeholder="Ex: OK / PENDENTE"
                  className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold text-muted-foreground">Parecer jurídico</div>
                <textarea
                  value={legalOpinion}
                  onChange={e => setLegalOpinion(e.target.value)}
                  rows={3}
                  placeholder="Descreva o parecer..."
                  className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  onClick={() => setEditing(false)}
                  className="px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  onClick={async () => {
                    try {
                      const n = scoreSerasa.trim() ? Number(scoreSerasa.trim()) : undefined;
                      await dealService.updateDueDiligence(dealDetails.id, {
                        score_serasa: Number.isFinite(n as any) ? (n as number) : undefined,
                        cnd_status: cndStatus.trim() || undefined,
                        legal_opinion: legalOpinion.trim() || undefined,
                        status,
                      });
                      toast.success("Análise atualizada!");
                      setEditing(false);
                      onRefresh();
                    } catch (error) {
                      console.error(error);
                      toast.error("Erro ao atualizar análise.");
                    }
                  }}
                  className="px-3 py-2 text-xs font-bold text-white bg-primary-600 hover:bg-primary-700 rounded-lg"
                >
                  Salvar
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Emissão de Certidões */}
        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold text-foreground flex items-center gap-2">
              <Briefcase className="w-5 h-5 text-primary-600" />
              Certidões (Despachante)
            </h3>
            <span className={clsx("text-xs px-2 py-1 rounded font-bold", dd?.cnd_status === 'OK' ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")}>
              {dd?.cnd_status === 'OK' ? 'Concluído' : 'Pendente'}
            </span>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between items-center text-sm border-b border-border pb-1">
              <span className="text-muted-foreground">CND Federal</span>
              <span className={clsx("font-bold text-xs flex items-center gap-1", dd?.cnd_status === 'OK' ? "text-emerald-600" : "text-muted-foreground")}>
                {dd?.cnd_status === 'OK' ? <><CheckCircle className="w-3 h-3" /> Emitida</> : <><Clock className="w-3 h-3" /> Aguardando</>}
              </span>
            </div>
            {/* ... other CNDs hardcoded for now or derived from status */}
          </div>
        </div>
      </div>

      {/* Parecer Jurídico */}
      <div className="bg-slate-900 p-5 rounded-2xl shadow-sm text-white">
        <div className="flex justify-between items-center mb-3">
          <h3 className="font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary-400" />
            Parecer Jurídico
          </h3>
          <span className={clsx("text-xs px-2 py-1 rounded font-bold border", dd?.status === 'APPROVED' ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/30" : "bg-slate-700 text-muted-foreground border-slate-600")}>
            {dd?.status === 'APPROVED' ? 'Viável' : 'Pendente'}
          </span>
        </div>
        <p className="text-sm text-slate-300">
          {dd?.legal_opinion || "Aguardando análise jurídica..."}
        </p>
      </div>
    </div>
  );
}

const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  DRAFT: { label: 'Rascunho', color: 'bg-muted text-muted-foreground border-border' },
  PENDING_SIGNATURE: { label: 'Aguardando Assinatura', color: 'bg-amber-50 text-amber-600 border-amber-200' },
  SIGNED: { label: 'Assinado', color: 'bg-emerald-50 text-emerald-600 border-emerald-200' },
  ACTIVE: { label: 'Ativo', color: 'bg-blue-50 text-blue-600 border-blue-200' },
};

import { leadService, ApiLead } from "../services/lead.service";

// ... existing imports ...

function TabContrato({ dealDetails, onRefresh }: { dealDetails: DealDTO | null, onRefresh: () => void }) {
  const { createContractFromDeal, inviteSigner } = useCRM();
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState(dealDetails?.type === 'SALE' ? 'comprador' : 'inquilino');
  const [isFullScreen, setIsFullScreen] = useState(false);

  const [buyerLead, setBuyerLead] = useState<ApiLead | null>(null);
  const [sellerLead, setSellerLead] = useState<ApiLead | null>(null);
  const [brokersById, setBrokersById] = useState<Record<string, BrokerDTO>>({});
  const [ownerLeadsById, setOwnerLeadsById] = useState<Record<string, ApiLead>>({});

  const [contract, setContract] = useState<Contract | null>(null);
  const [property, setProperty] = useState<PropertyDTO | null>(null);
  const todayDate = new Date().toISOString().split('T')[0];
  const [rentalStartDate, setRentalStartDate] = useState<string>(todayDate);
  const [rentalEndDate, setRentalEndDate] = useState<string>("");
  const [defaultDueDay, setDefaultDueDay] = useState<number>(7);
  const [firstChargeType, setFirstChargeType] = useState<FirstChargeType>("same_month_pro_rata");
  const [firstChargeDate, setFirstChargeDate] = useState<string>(todayDate);

  const addMonthsToDate = (dateStr: string, months: number): string => {
    const d = new Date(`${dateStr}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return "";
    d.setUTCMonth(d.getUTCMonth() + months);
    return d.toISOString().split('T')[0];
  };

  const computedEndDate = addMonthsToDate(rentalStartDate, 30);

  // Fetch buyer lead for contract template data
  useEffect(() => {
    if (!dealDetails) return;
    if (dealDetails.customer_id) {
      leadService.getById(dealDetails.customer_id)
        .then(data => setBuyerLead(data))
        .catch(() => console.log("Could not fetch buyer lead details"));
    }
  }, [dealDetails]);

  useEffect(() => {
    if (!dealDetails) return;
    if (dealDetails.owner_id) {
      leadService.getById(dealDetails.owner_id)
        .then(data => setSellerLead(data))
        .catch(() => console.log("Could not fetch seller lead details"));
    }
  }, [dealDetails]);

  useEffect(() => {
    const ownerIds = property?.owners?.map(o => o.id).filter(Boolean) || [];
    if (ownerIds.length === 0) {
      setOwnerLeadsById({});
      return;
    }

    const uniqueOwnerIds = Array.from(new Set(ownerIds));
    Promise.all(uniqueOwnerIds.map(id => leadService.getById(id).then(data => ({ id, data })).catch(() => null)))
      .then(results => {
        const next: Record<string, ApiLead> = {};
        for (const r of results) {
          if (!r?.data) continue;
          next[r.id] = r.data;
        }
        setOwnerLeadsById(next);
      });
  }, [property?.id, property?.owners?.length]);

  useEffect(() => {
    const ids = new Set<string>();
    if (dealDetails?.broker_id) ids.add(dealDetails.broker_id);
    for (const p of dealDetails?.broker_participations || []) ids.add(p.broker_id);
    for (const b of property?.capturing_brokers || []) ids.add(b.id);

    const missing = Array.from(ids).filter(id => id && !brokersById[id]);
    if (missing.length === 0) return;

    Promise.all(missing.map(id => brokerService.getById(id).then(res => ({ id, data: unwrapApiData<BrokerDTO>(res) })).catch(() => null)))
      .then(results => {
        const next = { ...brokersById };
        let changed = false;
        for (const r of results) {
          if (!r?.data) continue;
          next[r.id] = r.data;
          changed = true;
        }
        if (changed) setBrokersById(next);
      });
  }, [dealDetails?.id, property?.id, property?.capturing_brokers?.length, dealDetails?.broker_participations?.length, brokersById]);

  const [loadingContract, setLoadingContract] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [showPreview, setShowPreview] = useState(false);
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [showVariableForm, setShowVariableForm] = useState(false);
  const [autoFilledData, setAutoFilledData] = useState<Record<string, any>>({});
  const editorRef = useRef<SuperDocRef>(null);

  const signers = dealDetails?.signers || [];
  const proposals = dealDetails?.proposals || [];
  const latestProposal = proposals.length > 0 ? proposals[proposals.length - 1] : null;
  const parties = dealDetails?.parties ?? [];
  const customerRole = dealDetails?.type === 'RENT' ? 'tenant' : 'buyer';
  const primaryCustomer = parties.find(p => p.role === customerRole && p.is_primary);
  const primaryOwner = parties.find(p => p.role === 'owner' && p.is_primary);
  const acceptedBy = latestProposal?.accepted_by ?? [];
  const isAcceptedBy = (partyId?: string) => !!partyId && acceptedBy.some(a => a.party_id === partyId);
  const requiredPartyIDs = [primaryCustomer?.id, primaryOwner?.id].filter(Boolean) as string[];
  const requiredAccepted = requiredPartyIDs.length > 0 && requiredPartyIDs.every((id) => isAcceptedBy(id));
  const canProceedContract = !flags.multiPartyUI || !latestProposal || latestProposal.status === 'ACCEPTED' || requiredAccepted;

  useEffect(() => {
    // Load available templates
    templateService.list().then(data => {
      setTemplates(data || []);
      if (data && data.length > 0) {
        setSelectedTemplateId(data[0].id);
      }
    }).catch(err => console.error("Error loading templates", err));
  }, []);

  // Load existing contract for this deal
  useEffect(() => {
    if (!dealDetails?.id) return;
    setLoadingContract(true);
    contractService.listByDeal(dealDetails.id)
      .then(contracts => {
        setContract(contracts?.length > 0 ? contracts[0] : null);
      })
      .catch(() => setContract(null))
      .finally(() => setLoadingContract(false));
  }, [dealDetails?.id]);

  // Fetch Property Details
  useEffect(() => {
    if (!dealDetails?.property_id) return;
    propertyService.getById(dealDetails.property_id)
      .then(data => setProperty(unwrapApiData(data)))
      .catch(err => console.error("Error loading property", err));
  }, [dealDetails?.property_id]);

  const buildVariableData = (): Record<string, any> => {
    if (!dealDetails) return {};

    const PLACEHOLDER = '______________________';
    const isRentalDeal = dealDetails.type === 'RENT';

    let formattedAddress = 'N/A';
    if (property?.address) {
      const { street, number, complement, neighborhood, city, state, postal_code } = property.address;
      formattedAddress = `${street}, ${number}${complement ? ' - ' + complement : ''}, ${neighborhood}, ${city} - ${state}, CEP ${postal_code}`;
    }

    const parties = dealDetails.parties || [];
    const tenants = parties.filter(p => p.role === 'tenant');
    const buyers = parties.filter(p => p.role === 'buyer');
    const owners = parties.filter(p => p.role === 'owner');
    const guarantors = parties.filter(p => p.role === 'guarantor');
    const witnesses = parties.filter(p => p.role === 'witness');

    const primaryTenant = tenants.find(p => p.is_primary) || tenants[0];
    const primaryBuyer = buyers.find(p => p.is_primary) || buyers[0];
    const primaryOwner = owners.find(p => p.is_primary) || owners[0];

    const buyerSigner = signers.find(s => s.role.toLowerCase() === 'comprador' || s.role.toLowerCase() === 'inquilino');
    const sellerSigner = signers.find(s => s.role.toLowerCase() === 'vendedor' || s.role.toLowerCase() === 'proprietario');

    const buyerParty = isRentalDeal ? primaryTenant : primaryBuyer;
    const sellerParty = primaryOwner;

    const buyerName = buyerParty?.name || buyerSigner?.name || buyerLead?.name || PLACEHOLDER;
    const buyerEmail = buyerParty?.email || buyerSigner?.email || buyerLead?.email || PLACEHOLDER;
    const buyerPhone = buyerParty?.phone || buyerLead?.phone || PLACEHOLDER;

    const sellerName = sellerParty?.name || sellerSigner?.name || sellerLead?.name || PLACEHOLDER;
    const sellerEmail = sellerParty?.email || sellerSigner?.email || sellerLead?.email || PLACEHOLDER;
    const sellerPhone = sellerParty?.phone || sellerLead?.phone || PLACEHOLDER;

    const proposal: Proposal | undefined = dealDetails.proposals?.[0];
    const dealValue = dealDetails.value || 0;
    const downPayment = proposal?.down_payment || 0;
    const installments = proposal?.installments || 1;
    const financedValue = Math.max(dealValue - downPayment, 0);
    const installmentValue = installments > 0 ? financedValue / installments : 0;

    const commissionPct = dealDetails.commission || 0;
    const commissionValue = (dealValue * commissionPct) / 100;

    const firstChargeTypeLabel =
      firstChargeType === 'same_month_pro_rata'
        ? 'Mesmo mês (pro rata)'
        : 'Próximo mês (acumulado)';

    const rentalEndBase = rentalEndDate || computedEndDate;
    const contractStartIso = isRentalDeal
      ? new Date(`${rentalStartDate}T00:00:00Z`).toISOString()
      : new Date().toISOString();
    const contractEndIso = isRentalDeal && rentalEndBase
      ? new Date(`${rentalEndBase}T00:00:00Z`).toISOString()
      : '';

    const firstChargeIso = isRentalDeal
      ? new Date(`${firstChargeDate}T00:00:00Z`).toISOString()
      : '';

    const computeNextDueDate = (baseDate: string, dueDay: number): string => {
      const base = new Date(baseDate);
      if (Number.isNaN(base.getTime())) return '';
      const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), 1));
      d.setUTCDate(dueDay);
      if (d <= base) d.setUTCMonth(d.getUTCMonth() + 1);
      return d.toISOString();
    };

    const standardDueIso = isRentalDeal && firstChargeIso ? computeNextDueDate(firstChargeIso, defaultDueDay) : '';

    const propertyTypeLabel =
      property?.property_type === 'apartment'
        ? 'Apartamento'
        : property?.property_type === 'house'
          ? 'Casa'
          : property?.property_type === 'commercial'
            ? 'Comercial'
            : property?.property_type === 'land'
              ? 'Terreno'
              : '';

    const listingTypeLabel =
      property?.listing_type === 'sale'
        ? 'Venda'
        : property?.listing_type === 'rent'
          ? 'Locação'
          : property?.listing_type === 'exchange'
            ? 'Permuta'
            : '';

    const propertySalePrice = property?.pricing?.sale_price?.current_amount ?? null;
    const propertyRentPrice = property?.pricing?.rent_price?.current_amount ?? null;
    const propertyCondoFee = property?.pricing?.condominium_fee?.current_amount ?? null;
    const propertyPropertyTax = property?.pricing?.property_tax?.current_amount ?? null;

    const dd = dealDetails.due_diligence;
    const checklist = dealDetails.checklist || [];
    const checklistPending = checklist.filter(i => i.status === 'PENDING' || i.status === 'UPLOADED').length;
    const checklistApproved = checklist.filter(i => i.status === 'APPROVED').length;
    const checklistRejected = checklist.filter(i => i.status === 'REJECTED').length;
    const checklistPendingRequired = checklist.filter(i => i.required && (i.status === 'PENDING' || i.status === 'UPLOADED')).length;

    const primaryBroker = dealDetails.broker_id ? brokersById[dealDetails.broker_id] : undefined;
    const participations = dealDetails.broker_participations || [];
    const captador = participations.find(p => p.role === 'captador');
    const visitador = participations.find(p => p.role === 'visitador');
    const fechamento = participations.find(p => p.role === 'fechamento');

    const participationToText = (p: typeof captador) => {
      if (!p) return '';
      const b = brokersById[p.broker_id];
      const name = b?.name || p.broker_id;
      const pct = typeof p.percentage === 'number' ? `${p.percentage}%` : (typeof p.commission === 'number' ? `${p.commission}%` : '');
      return pct ? `${name} (${pct})` : name;
    };

    const brokerParticipationsSummary = [
      captador ? `captador: ${participationToText(captador)}` : '',
      visitador ? `visitador: ${participationToText(visitador)}` : '',
      fechamento ? `fechamento: ${participationToText(fechamento)}` : '',
    ].filter(Boolean).join(' | ') || PLACEHOLDER;

    const propertyOwners = property?.owners || [];
    const propertyOwnerIds = propertyOwners.map(o => o.id).filter(Boolean);
    const propertyOwnerNames = propertyOwners.map(o => {
      const lead = ownerLeadsById[o.id];
      const name = lead?.name || o.id;
      const pct = typeof o.percentage === 'number' ? ` (${o.percentage}%)` : '';
      return `${name}${pct}`;
    }).filter(Boolean).join('; ') || PLACEHOLDER;

    const capturing = property?.capturing_brokers || [];
    const capturingSummary = capturing.map(c => {
      const b = brokersById[c.id];
      const name = b?.name || c.id;
      return `${c.role}: ${name}`;
    }).join(' | ') || PLACEHOLDER;

    const buyerObj = {
      id: buyerParty?.id || '',
      name: buyerName,
      email: buyerEmail,
      phone: buyerPhone,
      document: PLACEHOLDER,
      address: PLACEHOLDER,
    };

    const sellerObj = {
      id: sellerParty?.id || '',
      name: sellerName,
      email: sellerEmail,
      phone: sellerPhone,
      document: PLACEHOLDER,
      address: PLACEHOLDER,
    };

    const tenantObj = isRentalDeal ? buyerObj : { id: '', name: PLACEHOLDER, email: PLACEHOLDER, phone: PLACEHOLDER, document: PLACEHOLDER, address: PLACEHOLDER };
    const landlordObj = isRentalDeal ? sellerObj : { id: '', name: PLACEHOLDER, email: PLACEHOLDER, phone: PLACEHOLDER, document: PLACEHOLDER, address: PLACEHOLDER };

    const partiesArray = parties.map(p => ({
      id: p.id,
      lead_id: p.lead_id,
      account_id: p.account_id,
      name: p.name,
      email: p.email,
      phone: p.phone,
      document: p.document,
      role: p.role,
      is_primary: p.is_primary,
      share_pct: p.share_pct,
    }));

    const toPartyLoopItem = (p: any) => ({
      id: p.id,
      name: p.name || PLACEHOLDER,
      email: p.email || PLACEHOLDER,
      phone: p.phone || PLACEHOLDER,
      document: p.document || PLACEHOLDER,
      is_primary: !!p.is_primary,
      share_pct: typeof p.share_pct === 'number' ? p.share_pct : undefined,
    });

    const buildRoleLegacy = (singular: string, plural: string, arr: any[], primary: any) => {
      const out: Record<string, any> = {};
      out[`${plural}_count`] = String(arr.length);
      out[`${plural}_primary_name`] = primary?.name || PLACEHOLDER;
      out[`${plural}_names_list`] = arr.map(p => p.name || PLACEHOLDER).join('; ') || PLACEHOLDER;
      out[`${plural}_documents_list`] = arr.map(p => p.document || PLACEHOLDER).join('; ') || PLACEHOLDER;

      const fields: Array<'name' | 'document' | 'email' | 'phone'> = ['name', 'document', 'email', 'phone'];
      for (let i = 0; i < 5; i++) {
        const idx = i;
        const p = arr[idx];
        const suffix = i === 0 ? '' : `_${i + 1}`;
        for (const f of fields) {
          out[`${singular}${suffix}_${f}`] = p?.[f] || PLACEHOLDER;
        }
      }
      return out;
    };

    const tenantsLegacy = buildRoleLegacy('tenant', 'tenants', tenants, primaryTenant);
    const buyersLegacy = buildRoleLegacy('buyer', 'buyers', buyers, primaryBuyer);
    const ownersLegacy = buildRoleLegacy('owner', 'owners', owners, primaryOwner);
    const guarantorsLegacy = buildRoleLegacy('guarantor', 'guarantors', guarantors, guarantors.find(p => p.is_primary) || guarantors[0]);

    return {
      buyer_name: buyerName,
      buyer_email: buyerEmail,
      buyer_document: PLACEHOLDER,
      buyer_phone: buyerPhone,
      buyer_address: PLACEHOLDER,

      tenant_name: isRentalDeal ? buyerName : PLACEHOLDER,
      tenant_email: isRentalDeal ? buyerEmail : PLACEHOLDER,
      tenant_document: PLACEHOLDER,
      tenant_phone: isRentalDeal ? buyerPhone : PLACEHOLDER,
      tenant_address: PLACEHOLDER,

      seller_name: sellerName,
      seller_email: sellerEmail,
      seller_document: PLACEHOLDER,
      seller_phone: sellerPhone,
      seller_address: PLACEHOLDER,

      landlord_name: isRentalDeal ? sellerName : PLACEHOLDER,
      landlord_email: isRentalDeal ? sellerEmail : PLACEHOLDER,
      landlord_document: PLACEHOLDER,
      landlord_phone: isRentalDeal ? sellerPhone : PLACEHOLDER,
      landlord_address: PLACEHOLDER,

      buyer: buyerObj,
      seller: sellerObj,
      tenant: tenantObj,
      landlord: landlordObj,
      parties: partiesArray,
      buyers: buyers.map(toPartyLoopItem),
      tenants: tenants.map(toPartyLoopItem),
      owners: owners.map(toPartyLoopItem),
      guarantors: guarantors.map(toPartyLoopItem),
      witnesses: witnesses.map(toPartyLoopItem),

      ...tenantsLegacy,
      ...buyersLegacy,
      ...ownersLegacy,
      ...guarantorsLegacy,

      property_title: property?.title || '',
      property_display_id: property?.display_id || '',
      property_address: formattedAddress,
      property_street: property?.address?.street || '',
      property_number: property?.address?.number || '',
      property_complement: property?.address?.complement || '',
      property_neighborhood: property?.address?.neighborhood || '',
      property_city: property?.address?.city || '',
      property_state: property?.address?.state || '',
      property_zip: property?.address?.postal_code || '',
      property_registration: PLACEHOLDER,
      property_area: property?.areas?.total_area_m2?.toString() || '',
      property_rooms: property?.features?.bedrooms?.toString() || '',
      property_type: propertyTypeLabel,
      property_listing_type: listingTypeLabel,
      property_sale_price: propertySalePrice !== null ? formatCurrencyBRL(propertySalePrice) : PLACEHOLDER,
      property_rent_price: propertyRentPrice !== null ? formatCurrencyBRL(propertyRentPrice) : PLACEHOLDER,
      property_condominium_fee: propertyCondoFee !== null ? formatCurrencyBRL(propertyCondoFee) : PLACEHOLDER,
      property_property_tax: propertyPropertyTax !== null ? formatCurrencyBRL(propertyPropertyTax) : PLACEHOLDER,
      property_owners_count: String(propertyOwnerIds.length),
      property_owner_ids: propertyOwnerIds.join(', ') || PLACEHOLDER,
      property_owner_names: propertyOwnerNames,
      property_capturing_brokers_count: String(capturing.length),
      property_capturing_brokers_summary: capturingSummary,

      deal_value: formatCurrencyBRL(dealValue),
      deal_value_written: currencyToWordsBRL(dealValue),
      down_payment: formatCurrencyBRL(downPayment),
      installments: String(installments),
      installment_value: formatCurrencyBRL(installmentValue),
      financed_value: formatCurrencyBRL(financedValue),
      financed_value_written: currencyToWordsBRL(financedValue),
      commission_value: formatCurrencyBRL(commissionValue),
      commission_pct: String(commissionPct),
      payment_method: proposal?.payment_method || 'À Vista',

      deal_id: dealDetails.id,
      deal_display_id: dealDetails.display_id || '',
      deal_type: dealDetails.type,
      deal_type_label: dealDetails.type === 'SALE' ? 'Venda' : 'Locação',
      deal_status: dealDetails.status,
      proposal_value: formatCurrencyBRL(proposal?.value || dealValue),
      proposal_payment_method: proposal?.payment_method || '',
      proposal_installments: proposal?.installments ? String(proposal.installments) : '',
      proposal_down_payment: formatCurrencyBRL(proposal?.down_payment || 0),
      signers_count: String(signers.length),
      signers_list: signers.map(s => `${s.name} (${s.role})`).join('; ') || PLACEHOLDER,
      broker_primary_id: dealDetails.broker_id || PLACEHOLDER,
      broker_primary_name: primaryBroker?.name || PLACEHOLDER,
      broker_primary_email: primaryBroker?.email || PLACEHOLDER,
      broker_participations_count: String(participations.length),
      broker_participations_summary: brokerParticipationsSummary,
      broker_captador_name: captador ? (brokersById[captador.broker_id]?.name || captador.broker_id) : PLACEHOLDER,
      broker_visitador_name: visitador ? (brokersById[visitador.broker_id]?.name || visitador.broker_id) : PLACEHOLDER,
      broker_fechamento_name: fechamento ? (brokersById[fechamento.broker_id]?.name || fechamento.broker_id) : PLACEHOLDER,
      due_diligence_status: dd?.status || PLACEHOLDER,
      due_diligence_score_serasa: typeof dd?.score_serasa === 'number' ? String(dd.score_serasa) : PLACEHOLDER,
      due_diligence_cnd_status: dd?.cnd_status || PLACEHOLDER,
      due_diligence_legal_opinion: dd?.legal_opinion || PLACEHOLDER,
      due_diligence_updated_at: dd?.updated_at ? formatISODateBR(dd.updated_at) : PLACEHOLDER,
      checklist_total: String(checklist.length),
      checklist_pending: String(checklistPending),
      checklist_approved: String(checklistApproved),
      checklist_rejected: String(checklistRejected),
      checklist_pending_required: String(checklistPendingRequired),

      rent_monthly_amount: isRentalDeal ? formatCurrencyBRL(dealValue) : PLACEHOLDER,
      rent_monthly_amount_written: isRentalDeal ? currencyToWordsBRL(dealValue) : PLACEHOLDER,
      rent_default_due_day: isRentalDeal ? String(defaultDueDay) : PLACEHOLDER,
      rent_first_charge_date: isRentalDeal ? formatISODateBR(firstChargeIso) : PLACEHOLDER,
      rent_first_charge_type: isRentalDeal ? firstChargeType : PLACEHOLDER,
      rent_first_charge_type_label: isRentalDeal ? firstChargeTypeLabel : PLACEHOLDER,
      rent_standard_due_date: isRentalDeal ? formatISODateBR(standardDueIso) : PLACEHOLDER,

      contract_id: contract?.id || PLACEHOLDER,
      contract_display_id: contract?.display_id || PLACEHOLDER,
      contract_status: contract?.status || PLACEHOLDER,
      contract_value: contract?.value !== undefined ? formatCurrencyBRL(contract.value) : PLACEHOLDER,
      contract_commission_pct: contract?.commission_pct !== undefined ? String(contract.commission_pct) : PLACEHOLDER,
      contract_adjust_index: contract?.index || PLACEHOLDER,
      contract_auto_adjust: contract?.autoIndex !== undefined ? (contract.autoIndex ? 'Sim' : 'Não') : PLACEHOLDER,
      contract_next_adjustment: contract?.nextAdjustment ? formatISODateBR(contract.nextAdjustment) : PLACEHOLDER,
      contract_start_date: formatISODateBR(contractStartIso),
      contract_end_date: contractEndIso ? formatISODateBR(contractEndIso) : PLACEHOLDER,
      contract_start_date_iso: contractStartIso,
      contract_end_date_iso: contractEndIso || PLACEHOLDER,
      contract_term_months: isRentalDeal ? '30' : '',

      current_date: new Date().toLocaleDateString('pt-BR'),
      current_day: new Date().getDate().toString(),
      current_month: capitalizeFirst(new Date().toLocaleString('pt-BR', { month: 'long' })),
      current_year: new Date().getFullYear().toString(),
      city_date: property?.address?.city ? `${property.address.city}, ${new Date().toLocaleDateString('pt-BR')}` : new Date().toLocaleDateString('pt-BR'),
    };
  };

  const handlePreviewContract = () => {
    if (!dealDetails) return;
    const template = templates.find(t => t.id === selectedTemplateId);
    if (!template) {
      toast.error("Selecione um template");
      return;
    }

    const data = buildVariableData();
    setAutoFilledData(data);
    setShowVariableForm(true);
  };

  const handleVariableFormConfirm = (finalData: Record<string, any>) => {
    const template = templates.find(t => t.id === selectedTemplateId);
    if (!template) return;

    setShowVariableForm(false);

    try {
      const base64Filled = fillDocxTemplate(template.content, finalData);
      const file = base64ToFile(base64Filled, `Preview_${template.name}.docx`);
      setPreviewFile(file);
      setShowPreview(true);
    } catch (e: any) {
      if (e.properties && e.properties.errors) {
        const errorMessages = e.properties.errors.map((err: any) => err.properties.explanation || err.message).join(", ");
        toast.error(`Erro de formatação no template: ${errorMessages}`);
      } else {
        toast.error("Erro ao gerar preview. Verifique as variáveis do template.");
      }
      console.error(e);
    }
  };


  const fileToBase64 = (file: File | Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (error) => reject(error);
    });
  };

  const handleGenerateContract = async () => {
    if (!dealDetails) return;
    setGenerating(true);
    try {
      let finalContent = "";

      if (showPreview && editorRef.current) {
        // If preview is open, get modified docx
        const superdoc = editorRef.current.getInstance();
        if (superdoc) {
          try {
            const blobs = await superdoc.exportEditorsToDOCX();
            if (blobs && blobs.length > 0) {
              finalContent = await fileToBase64(blobs[0]);
            }
          } catch (e) {
            console.error("Failed to export docx from editor, falling back to original preview file", e);
          }
        }
      }

      if (!finalContent && previewFile) {
        finalContent = await fileToBase64(previewFile);
      }

      if (!finalContent) {
        toast.error("Gere o preview antes de salvar");
        setGenerating(false);
        return;
      }

      const signatories = signers.map(s => ({
        id: s.id || crypto.randomUUID(),
        name: s.name,
        email: s.email,
        role: s.role,
      }));

      const isRentalDeal = dealDetails.type !== 'SALE';
      const startDateIso = isRentalDeal ? new Date(`${rentalStartDate}T00:00:00Z`).toISOString() : new Date().toISOString();
      const endDateBase = isRentalDeal ? (rentalEndDate || computedEndDate) : "";
      const endDateIso = isRentalDeal ? new Date(`${endDateBase}T00:00:00Z`).toISOString() : undefined;

      if (isRentalDeal && (!rentalStartDate || isNaN(Date.parse(`${rentalStartDate}T00:00:00Z`)))) {
        toast.error("Informe a data de início do contrato (locação).");
        setGenerating(false);
        return;
      }
      if (isRentalDeal && (!endDateBase || isNaN(Date.parse(`${endDateBase}T00:00:00Z`)))) {
        toast.error("Não foi possível calcular a data de término (30 meses). Informe manualmente.");
        setGenerating(false);
        return;
      }
      if (isRentalDeal && new Date(`${endDateBase}T00:00:00Z`) < new Date(`${rentalStartDate}T00:00:00Z`)) {
        toast.error("A data de término não pode ser menor que a data de início.");
        setGenerating(false);
        return;
      }

      const req: CreateContractRequest = {
        deal_id: dealDetails.id,
        content: finalContent, // Now passing Base64 DOCX
        signatories,
        start_date: startDateIso,
        end_date: endDateIso,
        type: dealDetails.type === 'SALE' ? 'venda' : 'locacao',
        property_id: dealDetails.property_id,
        client: dealDetails.customer_id,
        value: dealDetails.value,
        commission_pct: dealDetails.commission,
      };

      const created = await createContractFromDeal(dealDetails.id, req);
      if (created) {
        if (isRentalDeal) {
          try {
            await rentalChargeConfigService.create({
              contract_id: created.id,
              tenant_party_id: dealDetails.customer_id,
              owner_id: dealDetails.owner_id,
              property_id: dealDetails.property_id,
              start_date: startDateIso,
              end_date: endDateIso || startDateIso,
              first_charge_date: new Date(`${firstChargeDate}T00:00:00Z`).toISOString(),
              first_charge_type: firstChargeType,
              default_due_day: defaultDueDay,
              monthly_amount: dealDetails.value || 0,
            });
          } catch (e: any) {
            toast.error(e?.response?.data?.error || "Erro ao configurar cobrança da locação.");
          }
        }
        setContract(created);
        setShowPreview(false);
        toast.success("Contrato gerado com sucesso!");
      }
    } catch (error: any) {
      console.error("Erro ao gerar contrato:", error);
      toast.error(error?.response?.data?.error || "Erro ao gerar contrato. Verifique os assinantes.");
    } finally {
      setGenerating(false);
    }
  };

  const handleAddSigner = async () => {
    if (!dealDetails) return;
    try {
      await dealService.addSigner(dealDetails.id, { name, email, role: role.toLowerCase() });
      toast.success("Assinante adicionado com sucesso!");
      setIsAdding(false);
      setName('');
      setEmail('');
      setSearchLeadTerm('');
      setManualEntryMode(false);
      setSelectedLead(null);
      setSuggestedLeads([]);
      onRefresh();
    } catch (error: any) {
      console.error(error);
      toast.error(error?.response?.data?.error || "Erro ao adicionar assinante. Verifique o tipo de negócio.");
    }
  };

  const [searchLeadTerm, setSearchLeadTerm] = useState('');
  const [suggestedLeads, setSuggestedLeads] = useState<ApiLead[]>([]);
  const [searchingLeads, setSearchingLeads] = useState(false);
  const [manualEntryMode, setManualEntryMode] = useState(false);
  const [selectedLead, setSelectedLead] = useState<ApiLead | null>(null);
  const [leadComboOpen, setLeadComboOpen] = useState(false);

  const translateLeadRole = (role?: string): string => {
    switch (role) {
      case 'owner': return 'Proprietário';
      case 'buyer': return 'Comprador';
      case 'tenant': return 'Inquilino';
      case 'guarantor': return 'Fiador';
      default: return 'Lead';
    }
  };

  const leadRoleToBadgeColor = (role?: string): string => {
    switch (role) {
      case 'owner': return 'bg-blue-100 text-blue-700';
      case 'buyer': return 'bg-purple-100 text-purple-700';
      case 'tenant': return 'bg-amber-100 text-amber-700';
      case 'guarantor': return 'bg-rose-100 text-rose-700';
      default: return 'bg-muted text-muted-foreground';
    }
  };

  const mapLeadRoleToSignerRole = (leadRole: string, dealType?: string): string | null => {
    switch (leadRole) {
      case 'buyer': return dealType === 'SALE' ? 'comprador' : 'locatario';
      case 'owner': return dealType === 'SALE' ? 'vendedor' : 'locador';
      case 'tenant': return 'inquilino';
      case 'guarantor': return dealType === 'SALE' ? 'avalista' : 'fiador';
      default: return null;
    }
  };

  const getAutoRoleByContext = (dealType?: string): string => {
    return dealType === 'SALE' ? 'comprador' : 'inquilino';
  };

  const handleSelectLead = (lead: ApiLead) => {
    setSelectedLead(lead);
    setName(lead.name);
    setEmail(lead.email);
    if (lead.role) {
      const signerRole = mapLeadRoleToSignerRole(lead.role, dealDetails?.type);
      if (signerRole) {
        setRole(signerRole);
      } else {
        setRole(getAutoRoleByContext(dealDetails?.type));
      }
    } else {
      setRole(getAutoRoleByContext(dealDetails?.type));
    }
    setLeadComboOpen(false);
  };

  const handleClearSelection = () => {
    setSelectedLead(null);
    setName('');
    setEmail('');
    setManualEntryMode(false);
  };

  const handleEnterManualMode = () => {
    setManualEntryMode(true);
    setSelectedLead(null);
    setLeadComboOpen(false);
  };

  // Search leads for combobox
  useEffect(() => {
    if (!leadComboOpen) return;

    if (!searchLeadTerm || searchLeadTerm.length < 2) {
      // Load initial leads when combobox opens
      if (suggestedLeads.length === 0) {
        setSearchingLeads(true);
        leadService.getAll({ limit: 10 })
          .then(data => setSuggestedLeads(data.data || []))
          .catch(err => console.error("Error loading leads:", err))
          .finally(() => setSearchingLeads(false));
      }
      return;
    }

    const timer = setTimeout(() => {
      setSearchingLeads(true);
      leadService.getAll({ search: searchLeadTerm, limit: 10 })
        .then(data => setSuggestedLeads(data.data || []))
        .catch(err => console.error("Error searching leads:", err))
        .finally(() => setSearchingLeads(false));
    }, 300);

    return () => clearTimeout(timer);
  }, [searchLeadTerm, leadComboOpen]);

  if (loadingContract) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> Carregando contrato...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Contract Generation / Status */}
      {!contract ? (
        /* No contract yet — show generation UI */
        <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
          <div className="flex items-start gap-4 mb-5">
            <div className="w-14 h-14 bg-primary-50 rounded-2xl flex items-center justify-center flex-shrink-0">
              <FileText className="w-7 h-7 text-primary-600" />
            </div>
            <div>
              <h3 className="font-bold text-foreground text-lg">Gerar Contrato</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Selecione o template e gere o contrato automaticamente com os dados da esteira.
              </p>
            </div>
          </div>

          {/* Template Selection */}
          <div className="mb-5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2 block">Template</label>
            {templates.length === 0 ? (
              <div className="text-sm text-muted-foreground p-3 border border-border rounded-lg">
                Nenhum template encontrado. Crie um em Configurações.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {templates.map(t => (
                  <button
                    key={t.id}
                    onClick={() => setSelectedTemplateId(t.id)}
                    className={clsx(
                      "p-3 rounded-xl border-2 text-left transition-all text-sm font-medium",
                      selectedTemplateId === t.id
                        ? "border-primary-500 bg-primary-50 text-primary-700"
                        : "border-border bg-card text-muted-foreground hover:border-border"
                    )}
                  >
                    <FileText className="w-4 h-4 mb-1" />
                    {t.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Data Preview */}
          <div className="bg-muted rounded-xl p-4 mb-5 border border-border">
            <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Dados do Contrato</h4>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-muted-foreground text-xs">Tipo</span>
                <p className="font-medium text-foreground">{dealDetails?.type === 'SALE' ? 'Venda' : 'Locação'}</p>
              </div>
              <div>
                <span className="text-muted-foreground text-xs">Valor</span>
                <p className="font-medium text-foreground">
                  {(dealDetails?.value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                </p>
              </div>
              <div>
                <span className="text-muted-foreground text-xs">Comissão</span>
                <p className="font-medium text-foreground">{dealDetails?.commission || 0}%</p>
              </div>
              <div>
                <span className="text-muted-foreground text-xs">Signatários</span>
                <p className="font-medium text-foreground">{signers.length} pessoa(s)</p>
              </div>
            </div>
            {signers.length === 0 && (
              <p className="text-xs text-amber-600 mt-3 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" />
                Adicione pelo menos um signatário antes de gerar o contrato.
              </p>
            )}
          </div>

          {/* Variable Fill Form */}
          {showVariableForm && (
            <div className="mb-5 border border-border rounded-xl bg-card overflow-hidden shadow-sm">
              <PreviewVariableForm
                templateVariables={templates.find(t => t.id === selectedTemplateId)?.variables || []}
                autoFilledData={autoFilledData}
                onConfirm={handleVariableFormConfirm}
                onCancel={() => setShowVariableForm(false)}
              />
            </div>
          )}

          {/* Preview / Editor */}
          {showPreview && previewFile && (
            <div className={clsx(
              "flex flex-col bg-card",
              isFullScreen ? "fixed inset-0 z-50 p-4 bg-muted" : "mb-5 border border-border rounded-xl h-[500px]"
            )}>
              <div className="flex justify-between items-center px-4 py-2 border-b border-border bg-card">
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Editor de Contrato</h4>
                <button
                  onClick={() => setIsFullScreen(!isFullScreen)}
                  className="p-1.5 text-muted-foreground hover:bg-muted rounded-lg transition-colors flex items-center gap-1 text-xs font-medium"
                >
                  {isFullScreen ? <><Minimize2 className="w-4 h-4" /> Sair da Tela Cheia</> : <><Maximize2 className="w-4 h-4" /> Tela Cheia</>}
                </button>
              </div>
              <div className={clsx(
                "flex-1 overflow-hidden",
                isFullScreen ? "flex justify-center bg-[#f3f3f3]" : ""
              )}>
                <div className={clsx(
                  "h-full overflow-y-auto",
                  isFullScreen ? "w-full max-w-[850px] bg-card shadow-xl" : "w-full"
                )}>
                  <div className="min-h-full">
                    <SuperDocEditor
                      ref={editorRef}
                      document={previewFile}
                      user={{ name: "Admin", email: "admin@suitee.com" }}
                      isInternal={true}
                      hideToolbar={false}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {dealDetails?.type !== 'SALE' && (
            <div className="bg-card p-5 rounded-2xl border border-border shadow-sm mb-5">
              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-4">Configuração de Cobrança (Locação)</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1.5">Início do contrato</label>
                  <input
                    type="date"
                    value={rentalStartDate}
                    onChange={(e) => setRentalStartDate(e.target.value)}
                    className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1.5">Término do contrato</label>
                  <input
                    type="date"
                    value={rentalEndDate}
                    onChange={(e) => setRentalEndDate(e.target.value)}
                    className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                  />
                  {!rentalEndDate && computedEndDate && (
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Padrão: 30 meses a partir do início ({computedEndDate})
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1.5">Tipo do 1º vencimento</label>
                  <select
                    value={firstChargeType}
                    onChange={(e) => setFirstChargeType(e.target.value as FirstChargeType)}
                    className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                  >
                    <option value="same_month_pro_rata">Pró-rata no mês</option>
                    <option value="next_month_accumulated">Acumulado no próximo mês</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1.5">Dia padrão de vencimento</label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={defaultDueDay}
                    onChange={(e) => setDefaultDueDay(parseInt(e.target.value || '0', 10) || 1)}
                    className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-foreground mb-1.5">Data do 1º vencimento</label>
                  <input
                    type="date"
                    value={firstChargeDate}
                    onChange={(e) => setFirstChargeDate(e.target.value)}
                    className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          {flags.multiPartyUI && latestProposal && !canProceedContract && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-900">
              É necessário o aceite das partes primárias para gerar o contrato.
            </div>
          )}
          <div className="flex gap-3">
            {!showPreview ? (
              <button
                onClick={handlePreviewContract}
                disabled={templates.length === 0 || signers.length === 0 || !canProceedContract}
                className="flex-1 py-3 rounded-xl font-bold text-primary-600 bg-primary-50 border border-primary-100 flex items-center justify-center gap-2 hover:bg-primary-100 transition-all disabled:opacity-50"
              >
                <Eye className="w-4 h-4" /> Pré-visualizar Contrato
              </button>
            ) : (
              <button
                onClick={handleGenerateContract}
                disabled={generating}
                className={clsx(
                  "flex-1 py-3 rounded-xl font-bold text-white flex items-center justify-center gap-2 transition-all",
                  generating
                    ? "bg-primary-400 cursor-not-allowed"
                    : "bg-primary-600 hover:bg-primary-700 active:scale-[0.98]"
                )}
              >
                {generating ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Gerando contrato...</>
                ) : (
                  <><FileText className="w-4 h-4" /> Finalizar e Gerar Contrato</>
                )}
              </button>
            )}
          </div>
        </div>
      ) : (
        /* Contract exists — show status */
        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
          <div className="flex flex-col sm:flex-row gap-5 items-start">
            <div className="w-14 h-14 bg-emerald-50 rounded-2xl flex items-center justify-center flex-shrink-0">
              <FileCheck className="w-7 h-7 text-emerald-600" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 mb-1">
                <h3 className="font-bold text-foreground text-lg">Minuta Gerada</h3>
                <span className={clsx("text-xs font-bold px-2.5 py-1 rounded-lg border", STATUS_CONFIG[contract.status]?.color || STATUS_CONFIG.DRAFT.color)}>
                  {STATUS_CONFIG[contract.status]?.label || contract.status}
                </span>
              </div>
              <p className="text-sm text-muted-foreground">
                Contrato gerado em {new Date(contract.created_at).toLocaleDateString('pt-BR')} usando template com dados validados na esteira.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={() => {
                    if (!showPreview) {
                      setIsFullScreen(true);
                      setShowPreview(true);
                    } else {
                      setIsFullScreen(false);
                      setShowPreview(false);
                    }
                  }}
                  className="text-xs font-bold text-primary-600 bg-primary-50 px-3 py-1.5 rounded-lg hover:bg-primary-100 flex items-center gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5" /> {showPreview ? 'Ocultar Preview' : 'Revisar Documento'}
                </button>
                <button
                  onClick={() => {
                    const file = base64ToFile(contract.content, `Contrato_${dealDetails?.id}.docx`);
                    const url = URL.createObjectURL(file);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = file.name;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="text-xs font-bold text-muted-foreground bg-muted px-3 py-1.5 rounded-lg hover:bg-muted flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar DOCX
                </button>
                {contract.status === 'DRAFT' && (
                  <button
                    onClick={async () => {
                      try {
                        const updated = await contractService.update(contract.id, {
                          ...({} as any),
                        });
                        // Optimistically set to PENDING_SIGNATURE
                        setContract({ ...contract, status: ContractStatus.PENDING_SIGNATURE });
                        toast.success("Contrato enviado para assinatura!");
                      } catch {
                        toast.error("Erro ao enviar para assinatura.");
                      }
                    }}
                    className="text-xs font-bold text-white bg-emerald-600 px-3 py-1.5 rounded-lg hover:bg-emerald-700 flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" /> Enviar para Assinatura
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Contract Preview */}
          <AnimatePresence>
            {showPreview && contract.content && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className={clsx(
                  "overflow-hidden",
                  isFullScreen ? "fixed inset-0 z-50 flex flex-col bg-muted p-4" : ""
                )}
              >
                {isFullScreen && (
                  <div className="flex justify-between items-center px-4 py-2 mb-4 border-b border-border bg-card rounded-xl shadow-sm">
                    <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Visualização do Contrato</h4>
                    <button
                      onClick={() => setIsFullScreen(false)}
                      className="p-1.5 text-muted-foreground hover:bg-muted rounded-lg transition-colors flex items-center gap-1 text-xs font-medium"
                    >
                      <Minimize2 className="w-4 h-4" /> Sair da Tela Cheia
                    </button>
                  </div>
                )}

                <div className={clsx(
                  "flex-1 overflow-hidden",
                  isFullScreen ? "flex justify-center bg-[#f3f3f3]" : "mt-4 border border-border rounded-xl h-[500px]"
                )}>
                  <div className={clsx(
                    "h-full overflow-y-auto",
                    isFullScreen ? "w-full max-w-[850px] bg-card shadow-xl" : "w-full"
                  )}>
                    <div className="min-h-full">
                      <SuperDocEditor
                        document={base64ToFile(contract.content, 'contrato.docx')}
                        user={{ name: "Admin", email: "admin@suitee.com" }}
                        isInternal={true}
                        hideToolbar={true}
                      />
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Assinatura Eletrônica */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
        <div className="bg-muted border-b border-border p-4 flex justify-between items-center">
          <h3 className="font-bold text-foreground flex items-center gap-2">
            <FileSignature className="w-5 h-5 text-primary-600" />
            Assinatura Eletrônica
          </h3>
          <button
            onClick={() => setIsAdding(!isAdding)}
            className="text-xs font-bold bg-card border border-border px-2 py-1 rounded hover:bg-muted flex items-center gap-1"
          >
            <Plus className="w-3 h-3" /> Adicionar Assinante
          </button>
        </div>

        {isAdding && (
          <div className="p-4 bg-muted border-b border-border animate-in fade-in slide-in-from-top-2">
            <h4 className="font-bold text-sm text-foreground mb-3">Novo Assinante</h4>

            {/* Lead/Client Combobox */}
            <div className="mb-4">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5 block">
                Contato
              </label>
              {!manualEntryMode ? (
                <div className="flex gap-2">
                  <Popover open={leadComboOpen} onOpenChange={(open) => {
                    setLeadComboOpen(open);
                    if (open) {
                      setSearchLeadTerm('');
                      setSuggestedLeads([]);
                    }
                  }}>
                    <PopoverTrigger asChild>
                      <button
                        role="combobox"
                        aria-expanded={leadComboOpen}
                        className="flex-1 flex items-center justify-between px-3 py-2 bg-card border border-border rounded-lg text-sm hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary-500 min-h-[38px]"
                      >
                        {selectedLead ? (
                          <div className="flex items-center gap-2 truncate">
                            <User className="w-4 h-4 text-muted-foreground shrink-0" />
                            <span className="font-medium text-foreground truncate">{selectedLead.name}</span>
                            <span className="text-xs text-muted-foreground truncate">{selectedLead.email}</span>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 ${leadRoleToBadgeColor(selectedLead.role)}`}>
                              {translateLeadRole(selectedLead.role)}
                            </span>
                            {selectedLead.is_client && (
                              <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded font-bold shrink-0">
                                Cliente
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">Buscar lead ou cliente...</span>
                        )}
                        <ChevronsUpDown className="w-4 h-4 text-muted-foreground shrink-0 ml-2" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
                      <Command shouldFilter={false}>
                        <CommandInput
                          placeholder="Buscar por nome ou email..."
                          onValueChange={setSearchLeadTerm}
                        />
                        <CommandList>
                          {searchingLeads && (
                            <div className="flex items-center justify-center py-4">
                              <Loader2 className="w-4 h-4 text-primary-500 animate-spin" />
                            </div>
                          )}
                          {!searchingLeads && suggestedLeads.length === 0 && searchLeadTerm.length > 1 && (
                            <CommandEmpty>Nenhum contato encontrado.</CommandEmpty>
                          )}
                          {!searchingLeads && suggestedLeads.length === 0 && searchLeadTerm.length <= 1 && (
                            <CommandEmpty>Digite para buscar...</CommandEmpty>
                          )}
                          {suggestedLeads.length > 0 && (
                            <CommandGroup heading="Leads / Clientes">
                              {suggestedLeads.map(lead => (
                                <CommandItem
                                  key={lead.id}
                                  value={lead.id}
                                  onSelect={() => handleSelectLead(lead)}
                                  className="flex items-center justify-between cursor-pointer"
                                >
                                  <div className="flex items-center gap-2 truncate">
                                    <Check className={clsx("w-4 h-4 shrink-0", selectedLead?.id === lead.id ? "opacity-100 text-primary-600" : "opacity-0")} />
                                    <div className="truncate">
                                      <p className="font-medium text-foreground truncate text-sm">{lead.name}</p>
                                      <p className="text-xs text-muted-foreground truncate">{lead.email}{lead.phone ? ` · ${lead.phone}` : ''}</p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0 ml-2">
                                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${leadRoleToBadgeColor(lead.role)}`}>
                                      {translateLeadRole(lead.role)}
                                    </span>
                                    {lead.is_client && (
                                      <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded font-bold">
                                        Cliente
                                      </span>
                                    )}
                                  </div>
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          )}
                          <CommandSeparator />
                          <CommandGroup>
                            <CommandItem
                              onSelect={handleEnterManualMode}
                              className="cursor-pointer text-primary-600"
                            >
                              <UserPlus className="w-4 h-4 mr-2" />
                              <span className="font-medium">Destinatário não cadastrado</span>
                            </CommandItem>
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                  {selectedLead && (
                    <button
                      onClick={handleClearSelection}
                      className="px-2 py-2 text-muted-foreground hover:text-muted-foreground hover:bg-muted rounded-lg transition-colors"
                      title="Limpar seleção"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700">
                    <UserPlus className="w-4 h-4 shrink-0" />
                    <span>Preenchimento manual — destinatário não cadastrado no sistema.</span>
                    <button
                      onClick={() => setManualEntryMode(false)}
                      className="ml-auto text-amber-600 hover:text-amber-800 font-bold underline whitespace-nowrap"
                    >
                      Buscar existente
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      placeholder="Nome do destinatário"
                      value={name}
                      onChange={e => setName(e.target.value)}
                      className="px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                    />
                    <input
                      type="email"
                      placeholder="Email"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      className="px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Role selector */}
            <div className="mb-4">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5 block">
                Papel na assinatura
              </label>
              <select
                value={role}
                onChange={e => setRole(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                {dealDetails?.type === 'SALE' ? (
                  <>
                    <option value="comprador">Comprador</option>
                    <option value="vendedor">Vendedor</option>
                    <option value="avalista">Avalista</option>
                    <option value="testemunha">Testemunha</option>
                  </>
                ) : (
                  <>
                    <option value="inquilino">Inquilino</option>
                    <option value="proprietario">Proprietário</option>
                    <option value="fiador">Fiador</option>
                    <option value="locador">Locador</option>
                    <option value="locatario">Locatário</option>
                    <option value="testemunha">Testemunha</option>
                  </>
                )}
              </select>
            </div>

            {/* Selected lead info summary */}
            {selectedLead && !manualEntryMode && (
              <div className="mb-4 px-3 py-2.5 bg-primary-50 border border-primary-200 rounded-lg text-sm text-foreground">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-primary-100 rounded-full flex items-center justify-center shrink-0">
                    <User className="w-4 h-4 text-primary-600" />
                  </div>
                  <div className="truncate">
                    <p className="font-medium text-foreground">{selectedLead.name}</p>
                    <p className="text-xs text-muted-foreground">{selectedLead.email}{selectedLead.phone ? ` · ${selectedLead.phone}` : ''}</p>
                  </div>
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-1 justify-end">
              <button onClick={() => { setIsAdding(false); setManualEntryMode(false); setSelectedLead(null); setSuggestedLeads([]); }} className="px-3 py-1.5 text-xs font-bold text-muted-foreground hover:bg-muted rounded-lg">Cancelar</button>
              <button onClick={handleAddSigner} disabled={!name || !email} className={clsx("px-3 py-1.5 text-xs font-bold text-white rounded-lg", name && email ? "bg-primary-600 hover:bg-primary-700" : "bg-slate-300 cursor-not-allowed")}>Adicionar</button>
            </div>
          </div>
        )}

        <div className="p-5">
          <div className="space-y-4 relative before:absolute before:inset-0 before:ml-5 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-slate-200 before:to-transparent">
            {signers.map((signer, i) => (
              <div key={i} className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
                <div className={clsx(
                  "flex items-center justify-center w-10 h-10 rounded-full border-4 border-white shadow shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2 z-10",
                  signer.status === 'SIGNED' ? "bg-emerald-100 text-emerald-600" : "bg-amber-100 text-amber-600"
                )}>
                  {signer.status === 'SIGNED' ? <CheckCircle2 className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
                </div>
                <div className="w-[calc(100%-4rem)] md:w-[calc(50%-2.5rem)] p-4 rounded-xl border border-border bg-card shadow-sm">
                  <div className="flex items-center justify-between space-x-2 mb-1">
                    <div className="font-bold text-foreground">{signer.role}</div>
                    <time className={clsx("text-xs font-bold px-2 py-0.5 rounded", signer.status === 'SIGNED' ? "text-emerald-600 bg-emerald-50" : "text-amber-600 bg-amber-50")}>
                      {signer.status === 'SIGNED' ? 'Assinado' : 'Pendente'}
                    </time>
                  </div>
                  <div className="text-sm text-muted-foreground">{signer.name} ({signer.email})</div>
                  {signer.status === 'PENDING' && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button className="text-[10px] font-bold text-primary-600 bg-primary-50 px-2 py-1 rounded hover:bg-primary-100 transition-colors">Reenviar link doc</button>
                      {dealDetails && signer.id && (
                        <button
                          onClick={() => inviteSigner(dealDetails.id, signer.id)}
                          className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-1 rounded border border-blue-200 hover:bg-blue-100 transition-colors shadow-sm"
                        >
                          Convidar para Portal
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {signers.length === 0 && (
              <div className="text-center py-4 text-muted-foreground text-sm">Nenhum assinante adicionado.</div>
            )}
          </div>
        </div>
      </div>

      {/* Cofre and Gatilhos */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-slate-900 rounded-2xl p-5 text-white flex items-center gap-4">
          <div className="w-12 h-12 bg-card/10 rounded-full flex items-center justify-center">
            <Lock className="w-6 h-6 text-primary-300" />
          </div>
          <div>
            <h4 className="font-bold">Cofre Digital</h4>
            <p className="text-xs text-muted-foreground mt-0.5">Criptografia AES-256 ativa.</p>
          </div>
        </div>
        <div className="bg-card rounded-2xl p-5 border border-border flex items-center gap-4 shadow-sm">
          <div className="w-12 h-12 bg-emerald-50 rounded-full flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6 text-emerald-600" />
          </div>
          <div>
            <h4 className="font-bold text-foreground">Gatilhos Pós-Assinatura</h4>
            <p className="text-xs text-muted-foreground mt-0.5">Financeiro e chaves configurados.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
