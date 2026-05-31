import { useParams, useNavigate, Link } from "react-router";
import {
  ArrowLeft,
  ArrowRight,
  Mail,
  Phone,
  Building2,
  Wallet,
  Calendar,
  Clock,
  MessageSquare,
  CheckCircle2,
  FileText,
  Edit,
  MoreVertical,
  X,
  Save,
  User,
  Users,
  Tag,
  Home,
  Handshake,
  BedDouble,
  Bath,
  Car,
  Maximize2,
  MapPin,
  DollarSign,
  TrendingUp,
  Briefcase,
  ClipboardList,
  ExternalLink,
  AlertCircle,
  Eye,
  Search,
  Key,
  UserCheck,
  Shield,
  ChevronRight,
  ChevronsUpDown,
  Check,
  Wrench
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../components/ui/command";
import { leadService, ApiLead, LeadPropertyInterest, ClientRole, UpdateLeadDTO } from "../services/lead.service";
import { LeadStatus, Lead, LeadType, LeadSource, resolvePropertyDisplay } from "../data";
import { clsx } from "clsx";
import { useState, useEffect, useMemo, useCallback } from "react";
import { useAuth } from "../context/AuthContext";
import type { EsteiraDeal } from "../context/CRMContext";
import { useLeadsContext } from "../context/LeadsContext";
import { useAgentsContext } from "../context/AgentsContext";
import { useEsteiraDealsContext } from "../context/EsteiraDealsContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import { useContractsContext } from "../context/ContractsContext";
import { useCalendarContext } from "../context/CalendarContext";
import { EsteiraDealModal } from "../components/EsteiraDealModal";
import { CaptacaoWizard } from "../components/CaptacaoWizard";
import { SharedBadge } from "../components/SharedBadge";
import { CounterpartyLancamentosLink } from "../components/lancamentos/CounterpartyLancamentosLink";
import { EmptyState } from "../components/ui/EmptyState";
import { toast } from "sonner";
import { ContractStatus } from "../types";
import { Avatar, AvatarImage, AvatarFallback } from "../components/ui/avatar";
import { Button } from "../components/ui/button";
import { ClientContextDrawer } from "../components/ClientContextDrawer";
import { MatchedPropertiesCard } from "../components/MatchedPropertiesCard";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { formatPhoneBR, parsePhoneBR } from "../utils/masks";
import { formatCurrencyBRL0, parseMoneyBR0 } from "../utils/format";
import { getAvatarThumbUrl } from "../lib/media";
import { useQuery } from "@tanstack/react-query";
import { fetchRentalsList, rentalsListQueryKey } from "../queries/rentals";
import { chargeService, type Charge } from "../services/charge.service";
import { maintenanceService, type MaintenanceTicket } from "../services/maintenance.service";
import { unwrapApiData } from "../services/api";
import { formatBRL, formatLeadDate } from "../lib/leads/format";
import { leadStatusLabel } from "../lib/leads/labels";

// ── Constants ──────────────────────────────────────────────────────

const PIPELINE_STAGES: LeadStatus[] = [
  'Novo', 'Em Atendimento', 'Qualificado', 'Visita Agendada',
  'Em Negociação', 'Proposta Enviada', 'Convertido'
];

const LEAD_TYPE_CONFIG: Record<LeadType, { label: string; color: string; bg: string; icon: typeof Home; roleLabel: string }> = {
  captacao: { label: 'Captação', color: 'text-status-warning', bg: 'bg-status-warning-soft border-status-warning/30', icon: Key, roleLabel: 'Proprietário' },
  compra_venda: { label: 'Compra e Venda', color: 'text-status-ok', bg: 'bg-status-ok-soft border-status-ok/30', icon: Handshake, roleLabel: 'Comprador' },
  locacao: { label: 'Locação', color: 'text-status-info', bg: 'bg-status-info-soft border-status-info/30', icon: Home, roleLabel: 'Inquilino' },
};

const SOURCE_LABELS: Record<string, string> = {
  'Site': 'Site', 'Indicacao': 'Indicação', 'Redes Sociais': 'Redes Sociais',
  'Manual': 'Manual', 'Campanha': 'Campanha', 'Outros': 'Outros',
};

type Tab = 'info' | 'negocios' | 'agenda' | 'documentos' | 'locacoes' | 'cobrancas' | 'tickets';

// ── Helpers ────────────────────────────────────────────────────────
// Currency + date + status-label helpers were inlined here pre-1.8. They now
// live in `lib/leads/{format,labels}` so the board, list and details views
// share a single source of truth. Local aliases below keep the call sites
// unchanged to minimize diff.

const fmt = formatBRL;
const fmtDate = (d: string) => formatLeadDate(d, "numeric");

// ── Component ──────────────────────────────────────────────────────

export function LeadDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { leads, updateLead, updateLeadStatus } = useLeadsContext();
  const { agents } = useAgentsContext();
  const { deals } = useEsteiraDealsContext();
  const { properties } = usePropertiesContext();
  const { contracts } = useContractsContext();
  const { appointments } = useCalendarContext();
  const { can } = usePermissionsContext();

  const originalLead = leads.find(l => l.id === id);

  const [activeTab, setActiveTab] = useState<Tab>('info');
  const [isEditing, setIsEditing] = useState(false);
  const [isCreatingDeal, setIsCreatingDeal] = useState(false);
  // Phase 7.5 dir1 — captação-leads abrem o wizard ao invés do EsteiraDealModal,
  // já que o fluxo correto pra owner-leads é registrar captação, não negócio.
  const [isCaptacaoWizardOpen, setIsCaptacaoWizardOpen] = useState(false);
  const [lead, setLead] = useState<Lead | null>(originalLead || null);
  const [noteText, setNoteText] = useState("");
  const [isSubmittingNote, setIsSubmittingNote] = useState(false);
  const [history, setHistory] = useState<any[]>([]);
  const [apiLead, setApiLead] = useState<ApiLead | null>(null);
  const [isConverting, setIsConverting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [brokerComboOpen, setBrokerComboOpen] = useState(false);
  const [isClientDrawerOpen, setIsClientDrawerOpen] = useState(false);
  // Issue #429 — desqualificação de lead (item "Mais ações" + modal).
  const [isDisqualifyOpen, setIsDisqualifyOpen] = useState(false);
  const [disqualifyReason, setDisqualifyReason] = useState("Sem renda comprovada");
  const [disqualifyNote, setDisqualifyNote] = useState("");
  const [isDisqualifying, setIsDisqualifying] = useState(false);
  const [isInvitingClient, setIsInvitingClient] = useState(false);

  // Editable structured interest (from ApiLead)
  const [editInterest, setEditInterest] = useState<LeadPropertyInterest>({});

  useEffect(() => {
    if (originalLead) setLead(originalLead);
  }, [originalLead]);

  // ── Fetch full API lead (with history, property_interest, etc.) ──
  const fetchLeadDetails = useCallback(async () => {
    if (!id) return;
    try {
      const data = await leadService.getById(id);
      setApiLead(data);
      if (data.property_interest) setEditInterest(data.property_interest);

      if (data.history) {
        const mappedHistory = data.history.map(h => ({
          id: h.id,
          type: h.action === 'NOTE' ? 'note' : h.action === 'STATUS_CHANGED' ? 'status' : 'system',
          badge: h.action === 'NOTE' ? { label: 'Nota', bg: 'bg-primary-50', border: 'border-primary-200', color: 'text-primary-700' }
            : h.action === 'STATUS_CHANGED' ? { label: 'Status', bg: 'bg-status-warning-soft', border: 'border-status-warning/30', color: 'text-status-warning' }
              : { label: 'Sistema', bg: 'bg-muted', border: 'border-border', color: 'text-muted-foreground' },
          title: h.action === 'NOTE' ? 'Nota adicionada'
            : h.action === 'STATUS_CHANGED' ? (
              <span className="inline-flex items-center gap-2 flex-wrap">
                <span>Status atualizado</span>
                {h.previous_status ? (
                  <>
                    <span className="px-2 py-0.5 text-micro font-bold rounded-full bg-muted border border-border text-muted-foreground">
                      {leadStatusLabel(h.previous_status)}
                    </span>
                    <ArrowRight className="w-3 h-3 text-muted-foreground" />
                  </>
                ) : null}
                <span className="px-2 py-0.5 text-micro font-bold rounded-full bg-primary-50 border border-primary-200 text-primary-700">
                  {leadStatusLabel(h.new_status)}
                </span>
              </span>
            )
              : h.details || h.action,
          desc: h.details || '',
          date: new Date(h.timestamp).toLocaleString('pt-BR'),
          icon: h.action === 'NOTE' ? FileText : h.action === 'STATUS_CHANGED' ? TrendingUp : CheckCircle2,
          color: h.action === 'NOTE' ? 'text-primary-600' : h.action === 'STATUS_CHANGED' ? 'text-status-warning' : 'text-muted-foreground',
          bg: h.action === 'NOTE' ? 'bg-primary-100' : h.action === 'STATUS_CHANGED' ? 'bg-status-warning-soft' : 'bg-muted'
        })).reverse();
        setHistory(mappedHistory);
      }
    } catch (error) {
      console.error("Error fetching lead details:", error);
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => { fetchLeadDetails(); }, [fetchLeadDetails]);

  // ── Related entities (derived from context, not re-fetched) ──
  // Lead pode ter múltiplos deals — como customer (comprador/inquilino) e/ou
  // como owner (proprietário). Filtramos por ambos para cobrir os dois papéis.
  const relatedDeals = useMemo(() =>
    deals.filter(d => d.clientId === id || d.ownerId === id), [deals, id]);

  // Stages de deal considerados "ativos" — usados para classificação e detecção
  // de duplicação. Os demais ('Concluído', 'Perdido') ficam em "Encerrados".
  const ACTIVE_DEAL_STAGES = useMemo(
    () => new Set(['Em Negociação', 'Proposta', 'Análise', 'Contrato']),
    []
  );

  const { activeDeals, closedDeals } = useMemo(() => {
    const active: EsteiraDeal[] = [];
    const closed: EsteiraDeal[] = [];
    relatedDeals.forEach(d => {
      (ACTIVE_DEAL_STAGES.has(d.stage) ? active : closed).push(d);
    });
    return { activeDeals: active, closedDeals: closed };
  }, [relatedDeals, ACTIVE_DEAL_STAGES]);

  const dealRoleForLead = useCallback((deal: EsteiraDeal): 'owner' | 'customer' | 'both' => {
    const isOwner = deal.ownerId === id;
    const isCustomer = deal.clientId === id;
    if (isOwner && isCustomer) return 'both';
    return isOwner ? 'owner' : 'customer';
  }, [id]);

  // Detecta deals ativos para a mesma propriedade — usado para badge "Duplicado".
  const duplicatePropertyIds = useMemo(() => {
    const counts = new Map<string, number>();
    activeDeals.forEach(d => {
      if (!d.propertyId) return;
      counts.set(d.propertyId, (counts.get(d.propertyId) ?? 0) + 1);
    });
    return new Set([...counts.entries()].filter(([, c]) => c > 1).map(([pid]) => pid));
  }, [activeDeals]);

  const relatedProperties = useMemo(() => {
    const propIds = new Set<string>();
    // Properties from deals
    relatedDeals.forEach(d => { if (d.propertyId) propIds.add(d.propertyId); });
    // Property from captacao
    if (apiLead?.captacao_property_id) propIds.add(apiLead.captacao_property_id);
    return properties.filter(p => propIds.has(p.id));
  }, [relatedDeals, properties, apiLead]);

  // Une contratos derivados dos deals do lead com o `contract_id` legado
  // (preenchido pela conversão antiga lead→cliente). Antes só retornávamos um
  // contrato quando `contract_id` estava setado, escondendo os demais.
  const relatedContracts = useMemo(() => {
    const dealIds = new Set(relatedDeals.map(d => d.id));
    const fromDeals = contracts.filter(c => c.deal_id && dealIds.has(c.deal_id));
    if (apiLead?.contract_id) {
      const legacy = contracts.find(c => c.id === apiLead.contract_id);
      if (legacy && !fromDeals.some(c => c.id === legacy.id)) {
        return [legacy, ...fromDeals];
      }
    }
    return fromDeals;
  }, [contracts, apiLead, relatedDeals]);

  const relatedAppointments = useMemo(() =>
    appointments.filter(a => a.leadId === id), [appointments, id]);

  // Phase 4.4 — fetch rentals/charges/maintenance via react-query so each
  // tab caches independently and refetches in background. We pick the role
  // (tenant/owner) from the lead's role field; for buyers/guarantors the
  // rentals tab simply renders empty.
  const leadRole = (apiLead?.role ?? '').toLowerCase();
  const rentalRole: 'tenant' | 'owner' | undefined =
    leadRole === 'tenant' ? 'tenant' :
    leadRole === 'owner' ? 'owner' : undefined;

  const rentalsQuery = useQuery({
    queryKey: rentalsListQueryKey({ lead_id: id, role: rentalRole }),
    queryFn: () => fetchRentalsList({ lead_id: id, role: rentalRole, limit: 50 }),
    enabled: Boolean(id && rentalRole),
    staleTime: 60_000,
  });

  const chargesQuery = useQuery({
    queryKey: ['lead-charges', id],
    queryFn: async () => {
      const res = await chargeService.getAll({ lead_id: id, limit: 50 });
      return unwrapApiData<Charge[]>(res);
    },
    enabled: Boolean(id),
    staleTime: 60_000,
  });

  const maintenanceQuery = useQuery({
    queryKey: ['lead-maintenance', id],
    queryFn: async () => {
      const res = await maintenanceService.getAll({ requester_lead_id: id });
      return unwrapApiData<MaintenanceTicket[]>(res);
    },
    enabled: Boolean(id),
    staleTime: 60_000,
  });

  const rentals = rentalsQuery.data ?? [];
  const charges = chargesQuery.data ?? [];
  const maintenanceTickets = maintenanceQuery.data ?? [];

  // ── Handlers ─────────────────────────────────────────────────────

  const handleAddNote = async () => {
    if (!id || !noteText.trim()) return;
    setIsSubmittingNote(true);
    try {
      await leadService.addNote(id, noteText);
      setNoteText("");
      fetchLeadDetails();
      toast.success("Nota adicionada!");
    } catch (error) {
      console.error("Error adding note:", error);
      toast.error("Erro ao adicionar nota.");
    } finally {
      setIsSubmittingNote(false);
    }
  };

  const sourceMap: Record<string, string> = {
    'Site': 'WEBSITE', 'Indicacao': 'REFERRAL', 'Redes Sociais': 'SOCIAL',
    'Manual': 'MANUAL', 'Campanha': 'CAMPAIGN', 'Outros': 'OTHER'
  };
  const leadTypeToRole: Record<string, ClientRole> = {
    captacao: 'owner', compra_venda: 'buyer', locacao: 'tenant',
  };

  const handleSave = async () => {
    if (!lead || !id) return;
    setIsSaving(true);
    try {
      // Build a single API DTO with ALL structured data
      const apiDto: UpdateLeadDTO = {
        name: lead.name,
        email: lead.email,
        phone: parsePhoneBR(lead.phone),
        source: lead.source ? (sourceMap[lead.source] || 'MANUAL') as any : undefined,
        assigned_broker_id: lead.agentId ?? "",
        property_interest: editInterest,
        role: lead.leadType ? leadTypeToRole[lead.leadType] : undefined,
      };

      // Captação-specific fields
      if (lead.leadType === 'captacao' && apiLead) {
        apiDto.captacao_property_id = apiLead.captacao_property_id;
        apiDto.owner_lead_id = apiLead.owner_lead_id;
      }

      // Update context state + send single API call via passthrough DTO
      const localUpdates: Partial<Lead> = {
        name: lead.name,
        email: lead.email,
        phone: parsePhoneBR(lead.phone),
        agentId: lead.agentId,
        source: lead.source,
        leadType: lead.leadType,
        role: lead.leadType ? leadTypeToRole[lead.leadType] : lead.role,
        budget: editInterest.price_range?.max || lead.budget,
        property: editInterest.preferred_location || lead.property,
      };
      await updateLead(id, localUpdates, apiDto);

      // Refresh API data to get updated history and server-side computed fields
      await fetchLeadDetails();
      toast.success("Lead atualizado!");
    } catch {
      toast.error("Erro ao salvar alteracoes.");
    } finally {
      setIsSaving(false);
      setIsEditing(false);
    }
  };

  const handleCancel = () => {
    setLead(originalLead!);
    if (apiLead?.property_interest) setEditInterest(apiLead.property_interest);
    setIsEditing(false);
  };

  const handleConvertToClient = async () => {
    if (!id || !lead) return;
    // Phase 7.5 — captação-leads vão para o wizard de captação (registrar
    // imóvel + owner). Demais leads continuam abrindo EsteiraDealModal.
    if (lead.leadType === "captacao") {
      setIsCaptacaoWizardOpen(true);
      return;
    }
    setIsCreatingDeal(true);
  };

  // Issue #429 — desqualifica o lead com motivo obrigatório. Quando o
  // motivo é "Outro", usa o texto livre digitado no modal.
  const handleDisqualify = async () => {
    if (!id) return;
    const reason = disqualifyReason === "Outro" ? disqualifyNote.trim() : disqualifyReason;
    if (!reason) {
      toast.error("Informe o motivo da desqualificação.");
      return;
    }
    setIsDisqualifying(true);
    try {
      await leadService.disqualifyLead(id, reason);
      setIsDisqualifyOpen(false);
      setDisqualifyNote("");
      await fetchLeadDetails();
      toast.success("Lead desqualificado.");
    } catch {
      toast.error("Erro ao desqualificar o lead.");
    } finally {
      setIsDisqualifying(false);
    }
  };

  const handleInviteClient = async () => {
    if (!id || !lead) return;
    if (!can("leads:write")) {
      toast.error("Sem permissão para enviar convites.");
      return;
    }
    if (!lead.email?.trim()) {
      toast.error("Preencha o e-mail do lead para enviar o convite.");
      return;
    }
    setIsInvitingClient(true);
    try {
      await leadService.inviteClient(id);
      toast.success("Convite enviado com sucesso para o portal do cliente!");
    } catch (error: any) {
      const message =
        error.response?.data?.message ||
        error.response?.data?.error ||
        error.response?.data?.details ||
        error.message ||
        "Erro ao enviar convite.";
      toast.error(message);
    } finally {
      setIsInvitingClient(false);
    }
  };

  // ── Guard ────────────────────────────────────────────────────────
  if (!lead) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-muted p-8">
        <AlertCircle className="w-12 h-12 text-muted-foreground/60 mb-4" />
        <h2 className="text-xl font-bold text-foreground">Lead não encontrado</h2>
        <Button onClick={() => navigate(-1)} className="mt-4">Voltar</Button>
      </div>
    );
  }

  const leadTypeConf = LEAD_TYPE_CONFIG[lead.leadType || 'compra_venda'];
  const isClient = lead.isClient || lead.status === 'Convertido';
  const budgetLabel = lead.leadType === 'locacao' ? 'Orçamento Mensal' : 'Orçamento';

  // ── Render ───────────────────────────────────────────────────────
  return (
    <div className="flex flex-col h-full bg-muted overflow-x-hidden overflow-y-auto">

      {/* ── Header ────────────────────────────────────────────── */}
      <div className="flex-none px-6 py-4 lg:px-8 border-b border-border bg-card sticky top-0 z-20">
        <div className="flex items-center gap-4 mb-4">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="flex-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 min-w-0">
            <div className="flex items-center gap-4 min-w-0">
              <Avatar className="w-12 h-12 border border-border">
                {lead.avatar ? <AvatarImage src={getAvatarThumbUrl(lead.avatar, 96)} alt={lead.name} /> : null}
                <AvatarFallback>{lead.name.charAt(0).toUpperCase()}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                {isEditing ? (
                  <input
                    type="text"
                    value={lead.name}
                    onChange={(e) => setLead({ ...lead, name: e.target.value })}
                    className="text-2xl font-bold text-foreground leading-tight bg-muted border border-border rounded px-2 py-0.5 outline-none focus:ring-2 focus:ring-primary-500"
                  />
                ) : (
                  <h1 className="text-2xl font-bold text-foreground leading-tight truncate">{lead.name}</h1>
                )}
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="text-xs text-muted-foreground">Ref: {lead.displayId || lead.id.substring(0, 8)}</span>
                  <span className="text-muted-foreground/60">|</span>
                  <span className="text-xs text-muted-foreground">{fmtDate(lead.date)}</span>
                  {lead.leadType && (
                    <>
                      <span className="text-muted-foreground/60">|</span>
                      <span className={clsx("inline-flex items-center gap-1 px-2 py-0.5 text-micro font-bold uppercase tracking-wider rounded-full border", leadTypeConf.bg, leadTypeConf.color)}>
                        <leadTypeConf.icon className="w-3 h-3" />
                        {leadTypeConf.label}
                      </span>
                    </>
                  )}
                  {isClient && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-micro font-bold uppercase tracking-wider rounded-full border bg-status-ok-soft border-status-ok/30 text-status-ok">
                      <UserCheck className="w-3 h-3" /> Cliente
                    </span>
                  )}
                  {lead.sharedFrom && (
                    <SharedBadge companyName={lead.sharedFrom.companyName} />
                  )}
                  {lead.source && (
                    <>
                      <span className="text-muted-foreground/60">|</span>
                      <span className="text-xs text-muted-foreground flex items-center gap-1">
                        <Tag className="w-3 h-3" /> {SOURCE_LABELS[lead.source] || lead.source}
                      </span>
                    </>
                  )}
                  {/* Chip de atalho para a Inbox de Lançamentos. Usamos */}
                  {/* searchTerm em vez de counterpartyId porque o Lead   */}
                  {/* não expõe party_id direto — o `applyFilters` da    */}
                  {/* Inbox bate o termo contra label da contraparte e   */}
                  {/* origem (lossy mas útil neste contexto).            */}
                  {isClient && (
                    <CounterpartyLancamentosLink
                      counterpartyKind={
                        lead.leadType === "captacao" ? "owner" : "tenant"
                      }
                      searchTerm={lead.name}
                      label="Ver lançamentos"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2 flex-wrap justify-end">
              {isEditing ? (
                <>
                  <Button variant="outline" onClick={handleCancel}>
                    <X className="w-4 h-4" /> Cancelar
                  </Button>
                  <Button onClick={handleSave} loading={isSaving} loadingText="Salvando...">
                    <Save className="w-4 h-4" /> Salvar
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="outline" onClick={() => setIsEditing(true)}>
                    <Edit className="w-4 h-4" /> Editar
                  </Button>
                  {/* CTAs primários — "Novo Negócio" sempre visível para permitir múltiplos deals por lead. */}
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {isClient && can('customers:read') && (
                      <Button
                        variant="outline"
                        onClick={() => setIsClientDrawerOpen(true)}
                        className="bg-stage-contract/10 text-stage-contract border-stage-contract/30 hover:bg-stage-contract/15 hover:text-stage-contract"
                      >
                        <User className="w-4 h-4" /> Perfil 360°
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      onClick={handleInviteClient}
                      loading={isInvitingClient}
                      loadingText="Enviando..."
                      disabled={!can("leads:write") || !lead.email?.trim()}
                      className="bg-status-info-soft text-status-info border-status-info/30 hover:bg-status-info-soft hover:text-status-info"
                    >
                      <Mail className="w-4 h-4" /> Convidar para Portal
                    </Button>
                    {/* Onda 9 — para um lead compartilhado por parceiro, iniciar
                        negócio é uma operação de co-corretagem: gated por
                        `shared_content:operate`. Leads próprios seguem livres. */}
                    <Button
                      variant="success"
                      onClick={() => setIsCreatingDeal(true)}
                      disabled={!!lead.sharedFrom && !can('shared_content:operate')}
                      title={
                        !!lead.sharedFrom && !can('shared_content:operate')
                          ? 'Sem permissão para operar conteúdo compartilhado'
                          : undefined
                      }
                    >
                      <Briefcase className="w-4 h-4" /> {lead.sharedFrom ? 'Iniciar negócio' : 'Novo Negocio'}
                    </Button>
                    {/* Menu de mais ações — "Converter Lead" vira ação secundária aqui.
                        A conversão automática deixa de acontecer ao criar deal; o trigger
                        principal de is_client=true passa a ser o contrato assinado. */}
                    {!isClient && (
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            size="icon"
                            aria-label="Mais ações"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent align="end" className="w-64 p-1">
                          <Button
                            variant="ghost"
                            onClick={handleConvertToClient}
                            loading={isConverting}
                            loadingText="Convertendo..."
                            className="w-full justify-start"
                          >
                            <CheckCircle2 className="w-4 h-4 text-status-ok" />
                            <span>Marcar como cliente</span>
                          </Button>
                          {can('leads:write') && String(lead.status) !== 'DISQUALIFIED' && (
                            <Button
                              variant="ghost"
                              onClick={() => setIsDisqualifyOpen(true)}
                              className="w-full justify-start text-status-critical hover:text-status-critical"
                            >
                              <X className="w-4 h-4" />
                              <span>Desqualificar lead</span>
                            </Button>
                          )}
                        </PopoverContent>
                      </Popover>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* ── Pipeline ──────────────────────────────────────────── */}
        <div className="mt-6 mb-2 hidden sm:block">
          <div className="flex items-center justify-between relative max-w-5xl mx-auto px-4">
            <div className="absolute left-4 right-4 top-1/2 -translate-y-1/2 h-1 bg-muted rounded-full z-0"></div>
            {PIPELINE_STAGES.map((stage, idx) => {
              const currentIdx = PIPELINE_STAGES.indexOf(lead.status);
              const isCompleted = idx <= currentIdx;
              const isCurrent = idx === currentIdx;
              return (
                <div
                  key={stage}
                  className={clsx("relative z-10 flex flex-col items-center gap-2 cursor-pointer group", !isEditing && "hover:opacity-80")}
                  onClick={async () => {
                    if (!isEditing) {
                      const updated = { ...lead, status: stage };
                      setLead(updated);
                      await updateLeadStatus(lead.id, stage);
                      // Refresh API data to get updated history entry
                      fetchLeadDetails();
                    }
                  }}
                >
                  <div className={clsx(
                    "w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold border-4 transition-colors",
                    isCompleted ? "bg-primary-600 border-primary-600 text-white" : "bg-card border-border text-muted-foreground",
                    isCurrent && "ring-4 ring-primary-100 border-primary-600 bg-card text-primary-600"
                  )}>
                    {isCompleted && !isCurrent ? <CheckCircle2 className="w-4 h-4" /> : idx + 1}
                  </div>
                  <span className={clsx(
                    "text-micro font-bold uppercase tracking-wider absolute -bottom-6 whitespace-nowrap",
                    isCurrent ? "text-primary-700" : isCompleted ? "text-foreground" : "text-muted-foreground"
                  )}>
                    {stage}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Tabs ──────────────────────────────────────────────── */}
        <div className="mt-10 flex gap-1 border-b border-border -mb-[1px] overflow-x-auto">
          {([
            { key: 'info' as Tab, label: 'Informações', icon: User },
            { key: 'negocios' as Tab, label: `Negócios (${relatedDeals.length})`, icon: Briefcase },
            { key: 'agenda' as Tab, label: `Agenda (${relatedAppointments.length})`, icon: Calendar },
            { key: 'documentos' as Tab, label: `Contratos (${relatedContracts.length})`, icon: FileText },
            // Phase 4.4 — tabs new in this iteration. Hidden when empty so
            // Lead detail of pure buyers/guarantors stays compact.
            ...(rentals.length > 0 ? [{ key: 'locacoes' as Tab, label: `Locações (${rentals.length})`, icon: Home }] : []),
            ...(charges.length > 0 ? [{ key: 'cobrancas' as Tab, label: `Cobranças (${charges.length})`, icon: Wallet }] : []),
            ...(maintenanceTickets.length > 0 ? [{ key: 'tickets' as Tab, label: `Manutenção (${maintenanceTickets.length})`, icon: Wrench }] : []),
          ]).map(tab => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={clsx(
                "flex items-center gap-2 px-4 py-2.5 text-sm font-bold transition-colors border-b-2 -mb-[2px] whitespace-nowrap",
                activeTab === tab.key
                  ? "text-primary-700 border-primary-600"
                  : "text-muted-foreground border-transparent hover:text-foreground hover:border-border"
              )}
            >
              <tab.icon className="w-4 h-4" /> {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Content ───────────────────────────────────────────── */}
      <div className="flex-1 p-6 lg:p-8">
        <div className="max-w-7xl mx-auto">

          {activeTab === 'info' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              {/* ── Left: Cards ── */}
              <div className="lg:col-span-1 space-y-6">

                {/* Broker Assignment */}
                <Card title="Corretor Responsável" icon={<Users className="w-5 h-5 text-primary-500" />}>
                  <div>
                    <Label>Atribuído para</Label>
                    {isEditing ? (
                      <Popover open={brokerComboOpen} onOpenChange={setBrokerComboOpen}>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            className="w-full flex items-center justify-between px-3 py-2 bg-muted border border-border rounded-md text-sm text-foreground hover:bg-muted focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none transition-all"
                          >
                            {lead.agentId ? (
                              <div className="flex items-center gap-2">
                                {(() => {
                                  const agent = agents.find(a => a.id === lead.agentId);
                                  const agentToDisplay = agent || (lead.agentId === user?.id ? { id: user.id, name: user.fullname || `${user.firstname || ''} ${user.lastname || ''}`.trim() || 'Você', role: user.role || 'Corretor', avatar: user.avatar_url || '' } : undefined);
                                  return agentToDisplay ? (
                                    <Avatar className="w-5 h-5 border border-border">
                                      {agentToDisplay.avatar ? (
                                        <AvatarImage src={getAvatarThumbUrl(agentToDisplay.avatar, 40)} alt={agentToDisplay.name} />
                                      ) : null}
                                      <AvatarFallback className="text-micro font-bold">{agentToDisplay.name.charAt(0).toUpperCase()}</AvatarFallback>
                                    </Avatar>
                                  ) : (
                                    <Avatar className="w-5 h-5 border border-border">
                                      <AvatarFallback className="text-micro font-bold bg-primary-100 text-primary-700">U</AvatarFallback>
                                    </Avatar>
                                  );
                                })()}
                                <span className="truncate">
                                  {(() => {
                                    const agent = agents.find(a => a.id === lead.agentId);
                                    const agentToDisplay = agent || (lead.agentId === user?.id ? { id: user.id, name: user.fullname || `${user.firstname || ''} ${user.lastname || ''}`.trim() || 'Você', role: user.role || 'Corretor', avatar: user.avatar_url || '' } : undefined);
                                    return agentToDisplay?.name || "Corretor desconhecido";
                                  })()}
                                </span>
                              </div>
                            ) : (
                              <span className="text-muted-foreground">Nao atribuido</span>
                            )}
                            <ChevronsUpDown className="w-4 h-4 text-muted-foreground opacity-50" />
                          </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
                          <Command>
                            <CommandInput placeholder="Buscar corretor..." />
                            <CommandList>
                              <CommandEmpty>Nenhum corretor encontrado.</CommandEmpty>
                              <CommandGroup>
                                <CommandItem
                                  value="unassigned"
                                  onSelect={() => {
                                    setLead({ ...lead, agentId: "" });
                                    setBrokerComboOpen(false);
                                  }}
                                  className="cursor-pointer"
                                >
                                  <Check className={clsx("w-4 h-4 mr-2", !lead.agentId ? "opacity-100" : "opacity-0")} />
                                  <span className="italic text-muted-foreground">Nao atribuido</span>
                                </CommandItem>
                                {agents.map((agent) => (
                                  <CommandItem
                                    key={agent.id}
                                    value={agent.name}
                                    onSelect={() => {
                                      setLead({ ...lead, agentId: agent.id });
                                      setBrokerComboOpen(false);
                                    }}
                                    className="cursor-pointer"
                                  >
                                    <Check className={clsx("w-4 h-4 mr-2", lead.agentId === agent.id ? "opacity-100" : "opacity-0")} />
                                    <div className="flex items-center gap-2">
                                      <Avatar className="w-5 h-5 border border-border">
                                        {agent.avatar ? <AvatarImage src={getAvatarThumbUrl(agent.avatar, 40)} alt={agent.name} /> : null}
                                        <AvatarFallback className="text-micro font-bold">{agent.name.charAt(0).toUpperCase()}</AvatarFallback>
                                      </Avatar>
                                      <span>{agent.name}</span>
                                    </div>
                                  </CommandItem>
                                ))}
                              </CommandGroup>
                            </CommandList>
                          </Command>
                        </PopoverContent>
                      </Popover>
                    ) : (
                      <AgentDisplay agentId={lead.agentId} agents={agents} user={user} />
                    )}
                  </div>
                </Card>

                {/* Contact Info */}
                <Card title="Informações de Contato" icon={<Mail className="w-5 h-5 text-primary-500" />}>
                  {/* Onda 9 — lead compartilhado por parceiro: dados de contato
                      podem vir em branco por projeção de privacidade. Em vez
                      de campos vazios, mostramos um aviso explícito. */}
                  {lead.sharedFrom && !lead.email && !lead.phone ? (
                    <div className="rounded-xl border border-stage-contract/30 bg-stage-contract/5 p-4">
                      <p className="text-sm font-bold text-foreground">Contato não compartilhado</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {lead.sharedFrom.companyName} não compartilhou os dados de contato deste
                        lead. Inicie um negócio de co-corretagem para avançar — a imobiliária
                        dona será notificada.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div>
                        <Label>E-mail Principal</Label>
                        {isEditing ? (
                          <input type="email" value={lead.email} onChange={(e) => setLead({ ...lead, email: e.target.value })}
                            className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500" />
                        ) : (
                          <p className="text-sm font-bold text-foreground">{lead.email || 'Não compartilhado'}</p>
                        )}
                      </div>
                      <div>
                        <Label>Telefone / WhatsApp</Label>
                        {isEditing ? (
                          <input type="tel" value={formatPhoneBR(lead.phone)}
                            onChange={(e) => setLead({ ...lead, phone: parsePhoneBR(e.target.value) })}
                            className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500" />
                        ) : (
                          <p className="text-sm font-bold text-foreground">{lead.phone ? formatPhoneBR(lead.phone) : 'Não compartilhado'}</p>
                        )}
                      </div>
                      <div>
                        <Label>Fonte / Origem</Label>
                        {isEditing ? (
                          <select value={lead.source || ''} onChange={(e) => setLead({ ...lead, source: (e.target.value || undefined) as LeadSource })}
                            className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500">
                            <option value="">Selecione</option>
                            {Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                        ) : (
                          <p className="text-sm font-bold text-foreground">{SOURCE_LABELS[lead.source || ''] || 'Nao informado'}</p>
                        )}
                      </div>
                    </div>
                  )}
                  {!isEditing && !(lead.sharedFrom && !lead.email && !lead.phone) && (
                    <div className="mt-6 flex gap-2">
                      <Button
                        variant="outline"
                        disabled={!lead.phone}
                        className="flex-1 bg-[#25D366]/10 text-[#075E54] border-transparent hover:bg-[#25D366]/20"
                      >
                        <MessageSquare className="w-4 h-4" /> WhatsApp
                      </Button>
                      <Button variant="secondary" disabled={!lead.phone} className="flex-1">
                        <Phone className="w-4 h-4" /> Ligar
                      </Button>
                    </div>
                  )}
                </Card>

                {/* ══════════════════════════════════════════════════════════
 PERFIL DE INTERESSE — contextual por tipo de negócio
 ══════════════════════════════════════════════════════════ */}

                {/* ── CAPTAÇÃO: Proprietário oferecendo imóvel ────────── */}
                {lead.leadType === 'captacao' && (
                  <>
                    <Card title="Imóvel para Captação" icon={<Key className="w-5 h-5 text-status-warning" />}>
                      <div className="space-y-4">
                        {/* Linked property from backend */}
                        <div>
                          <Label>Imóvel Vinculado</Label>
                          {apiLead?.captacao_property_id || lead.property ? (() => {
                            const propId = apiLead?.captacao_property_id || lead.property;
                            const p = properties.find(pp => pp.id === propId);
                            return p ? (
                              <Link to={`/imoveis/${p.id}`}
                                className="flex items-center gap-3 p-3 rounded-xl border border-border hover:border-status-warning/40 hover:bg-status-warning-soft/50 transition-all group">
                                <div className="w-12 h-12 rounded-lg bg-muted overflow-hidden shrink-0">
                                  <img src={p.image} className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-bold text-foreground truncate group-hover:text-status-warning">{p.title}</p>
                                  <p className="text-xs text-muted-foreground mt-0.5">{p.type} · {p.beds} quartos · {p.area}m² · {p.status}</p>
                                </div>
                                <ExternalLink className="w-4 h-4 text-muted-foreground group-hover:text-status-warning" />
                              </Link>
                            ) : (
                              <p className="text-sm text-muted-foreground bg-muted rounded-lg p-3 border border-border">Ref: {propId?.substring(0, 8)}</p>
                            );
                          })() : (
                            <p className="text-sm text-muted-foreground italic">Nenhum imóvel vinculado ainda</p>
                          )}
                        </div>

                        {/* Owner's property value expectation */}
                        <div>
                          <Label>Valor Pretendido pelo Proprietário</Label>
                          {isEditing ? (
                            <input type="text" inputMode="numeric" value={typeof editInterest.price_range?.max === "number" ? formatCurrencyBRL0(editInterest.price_range.max) : ""}
                              onChange={(e) => {
                                const parsed = parseMoneyBR0(e.target.value);
                                setEditInterest({ ...editInterest, price_range: { min: editInterest.price_range?.min || 0, max: parsed ?? 0 } });
                              }}
                              placeholder="Valor de venda ou aluguel pretendido"
                              className="w-full text-sm font-medium bg-muted border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-amber-500" />
                          ) : (
                            <p className="text-lg font-black text-status-warning flex items-center gap-1">
                              <Wallet className="w-5 h-5" />
                              {(() => {
                                const propId = apiLead?.captacao_property_id || lead.property;
                                const p = properties.find(pp => pp.id === propId);
                                return p ? fmt(p.price) : fmt(editInterest.price_range?.max || lead.budget || 0);
                              })()}
                            </p>
                          )}
                        </div>

                        {/* Available for sale/rent */}
                        <div>
                          <Label>Disponibilidade</Label>
                          {isEditing ? (
                            <div className="flex gap-3 mt-1">
                              {['sale', 'rent'].map(opt => {
                                const labels: Record<string, string> = { sale: 'Venda', rent: 'Locação' };
                                const selected = (editInterest.type || '').includes(opt);
                                return (
                                  <button key={opt} type="button"
                                    onClick={() => {
                                      const current = editInterest.type || '';
                                      const types = current.split(',').filter(Boolean);
                                      const next = selected ? types.filter(t => t !== opt) : [...types, opt];
                                      setEditInterest({ ...editInterest, type: next.join(',') });
                                    }}
                                    className={clsx("px-4 py-2 text-sm font-bold rounded-lg border transition-colors",
                                      selected ? "bg-status-warning-soft border-status-warning/40 text-status-warning" : "bg-card border-border text-muted-foreground hover:border-border"
                                    )}>
                                    {labels[opt]}
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="flex gap-2 mt-1">
                              {(() => {
                                const propId = apiLead?.captacao_property_id || lead.property;
                                const p = properties.find(pp => pp.id === propId);
                                if (p && p.availableFor && p.availableFor.length > 0) {
                                  return p.availableFor.map(t => (
                                    <span key={t} className="px-3 py-1 text-xs font-bold rounded-full bg-status-warning-soft border border-status-warning/30 text-status-warning">
                                      {t === 'sale' ? 'Venda' : t === 'rent' ? 'Locação' : t}
                                    </span>
                                  ));
                                }

                                const types = (editInterest.type || '').split(',').filter(Boolean);
                                if (types.length > 0) {
                                  return types.map(t => (
                                    <span key={t} className="px-3 py-1 text-xs font-bold rounded-full bg-status-warning-soft border border-status-warning/30 text-status-warning">
                                      {t === 'sale' ? 'Venda' : t === 'rent' ? 'Locação' : t}
                                    </span>
                                  ));
                                }
                                return <p className="text-sm text-muted-foreground italic">Não definido</p>;
                              })()}
                            </div>
                          )}
                        </div>

                        {/* Property features the owner describes */}
                        <div>
                          <Label>Características do Imóvel</Label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                            {(() => {
                              const propId = apiLead?.captacao_property_id || lead.property;
                              const p = properties.find(pp => pp.id === propId);
                              return (
                                <>
                                  <FeatureField icon={<BedDouble className="w-4 h-4" />} label="Quartos"
                                    value={isEditing ? editInterest.features?.bedrooms : (p ? p.beds : editInterest.features?.bedrooms)} isEditing={isEditing}
                                    onChange={(v) => setEditInterest({ ...editInterest, features: { ...editInterest.features, bedrooms: v } })} />
                                  <FeatureField icon={<Bath className="w-4 h-4" />} label="Banheiros"
                                    value={isEditing ? editInterest.features?.bathrooms : (p ? p.baths : editInterest.features?.bathrooms)} isEditing={isEditing}
                                    onChange={(v) => setEditInterest({ ...editInterest, features: { ...editInterest.features, bathrooms: v } })} />
                                  <FeatureField icon={<Car className="w-4 h-4" />} label="Vagas"
                                    value={isEditing ? editInterest.features?.parking : (p ? p.parkingSpaces : editInterest.features?.parking)} isEditing={isEditing}
                                    onChange={(v) => setEditInterest({ ...editInterest, features: { ...editInterest.features, parking: v } })} />
                                  <FeatureField icon={<Maximize2 className="w-4 h-4" />} label="Área (m²)"
                                    value={isEditing ? editInterest.features?.area_min : (p ? p.area : editInterest.features?.area_min)} isEditing={isEditing}
                                    onChange={(v) => setEditInterest({ ...editInterest, features: { ...editInterest.features, area_min: v } })} />
                                </>
                              );
                            })()}
                          </div>
                        </div>

                        {/* Location */}
                        <div>
                          <Label>Localização do Imóvel</Label>
                          {isEditing ? (
                            <input type="text" value={editInterest.preferred_location || ''}
                              onChange={(e) => setEditInterest({ ...editInterest, preferred_location: e.target.value })}
                              placeholder="Ex: Rua das Flores, 123 - Centro"
                              className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500" />
                          ) : (
                            <p className="text-sm font-bold text-foreground flex items-center gap-1">
                              <MapPin className="w-4 h-4 text-muted-foreground shrink-0" />
                              {(() => {
                                const propId = apiLead?.captacao_property_id || lead.property;
                                const p = properties.find(pp => pp.id === propId);
                                if (p) return `${p.address.street}, ${p.address.number} - ${p.address.neighborhood}`;
                                if (editInterest.preferred_location) return resolvePropertyDisplay(editInterest.preferred_location, properties);
                                if (lead.property) return resolvePropertyDisplay(lead.property, properties);
                                return 'Não informado';
                              })()}
                            </p>
                          )}
                        </div>

                        {/* Owner role & linked lead */}
                        <div className="pt-3 border-t border-border">
                          <Label>Papel</Label>
                          <p className="text-sm font-bold text-foreground flex items-center gap-2">
                            <Shield className="w-4 h-4 text-status-warning" />
                            {apiLead?.role === 'owner' ? 'Proprietário' : apiLead?.role || 'Proprietário'}
                          </p>
                        </div>
                        {apiLead?.owner_lead_id && (
                          <div>
                            <Label>Lead do Proprietário Vinculado</Label>
                            <Link to={`/leads/${apiLead.owner_lead_id}`}
                              className="flex items-center gap-2 text-sm font-bold text-primary-600 hover:text-primary-700">
                              <User className="w-4 h-4" /> Ver Proprietário <ChevronRight className="w-3 h-3" />
                            </Link>
                          </div>
                        )}

                        {/* Notes */}
                        <div>
                          <Label>Observações da Captação</Label>
                          {isEditing ? (
                            <textarea value={editInterest.notes || ''}
                              onChange={(e) => setEditInterest({ ...editInterest, notes: e.target.value })}
                              rows={3} placeholder="Ex: Proprietário tem pressa, aceita negociar valor..."
                              className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500 resize-none" />
                          ) : editInterest.notes ? (
                            <p className="text-sm text-foreground bg-muted rounded-lg p-3 border border-border">{editInterest.notes}</p>
                          ) : (
                            <p className="text-sm text-muted-foreground italic">Nenhuma observação</p>
                          )}
                        </div>
                      </div>
                    </Card>
                  </>
                )}

                {/* ── COMPRA E VENDA: Comprador buscando imóvel ──────── */}
                {lead.leadType === 'compra_venda' && (
                  <Card title="Perfil do Comprador" icon={<Handshake className="w-5 h-5 text-status-ok" />}>
                    <div className="space-y-4">
                      <div>
                        <Label>Localização Preferida</Label>
                        {isEditing ? (
                          <input type="text" value={editInterest.preferred_location || ''}
                            onChange={(e) => setEditInterest({ ...editInterest, preferred_location: e.target.value })}
                            placeholder="Ex: Centro, Zona Sul, Bairro X..."
                            className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500" />
                        ) : (
                          <p className="text-sm font-bold text-foreground flex items-center gap-1">
                            <MapPin className="w-4 h-4 text-muted-foreground" />
                            {(() => {
                              if (editInterest.preferred_location) return resolvePropertyDisplay(editInterest.preferred_location, properties);
                              if (lead.property) return resolvePropertyDisplay(lead.property, properties);
                              return 'Não informado';
                            })()}
                          </p>
                        )}
                      </div>

                      <div>
                        <Label>Tipo de Imóvel Desejado</Label>
                        {isEditing ? (
                          <select value={editInterest.type || ''} onChange={(e) => setEditInterest({ ...editInterest, type: e.target.value })}
                            className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500">
                            <option value="">Qualquer</option>
                            <option value="apartment">Apartamento</option>
                            <option value="house">Casa</option>
                            <option value="land">Terreno</option>
                            <option value="commercial">Comercial</option>
                          </select>
                        ) : (
                          <p className="text-sm font-bold text-foreground">
                            {({ apartment: 'Apartamento', house: 'Casa', land: 'Terreno', commercial: 'Comercial' } as any)[editInterest.type || ''] || 'Qualquer'}
                          </p>
                        )}
                      </div>

                      {/* Budget: purchase price range */}
                      <div className="p-4 rounded-xl bg-status-ok-soft/50 border border-status-ok/20">
                        <Label>Faixa de Preco de Compra</Label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                          <div>
                            <span className="text-micro text-muted-foreground font-bold">Minimo</span>
                            {isEditing ? (
                              <input type="text" inputMode="numeric" value={typeof editInterest.price_range?.min === "number" ? formatCurrencyBRL0(editInterest.price_range.min) : ""}
                                onChange={(e) => {
                                  const parsed = parseMoneyBR0(e.target.value);
                                  setEditInterest({ ...editInterest, price_range: { ...editInterest.price_range, min: parsed ?? 0, max: editInterest.price_range?.max || 0 } });
                                }}
                                placeholder="R$ 0"
                                className="w-full text-sm font-medium bg-card border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-status-ok" />
                            ) : (
                              <p className="text-sm font-bold text-foreground">{fmt(editInterest.price_range?.min || 0)}</p>
                            )}
                          </div>
                          <div>
                            <span className="text-micro text-muted-foreground font-bold">Maximo</span>
                            {isEditing ? (
                              <input type="text" inputMode="numeric" value={typeof editInterest.price_range?.max === "number" ? formatCurrencyBRL0(editInterest.price_range.max) : ""}
                                onChange={(e) => {
                                  const parsed = parseMoneyBR0(e.target.value);
                                  setEditInterest({ ...editInterest, price_range: { ...editInterest.price_range, min: editInterest.price_range?.min || 0, max: parsed ?? 0 } });
                                }}
                                placeholder="R$ 0"
                                className="w-full text-sm font-medium bg-card border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-status-ok" />
                            ) : (
                              <p className="text-lg font-black text-status-ok flex items-center gap-1">
                                <Wallet className="w-4 h-4" /> {fmt(editInterest.price_range?.max || lead.budget)}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Features desired */}
                      <div>
                        <Label>Características Desejadas</Label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                          <FeatureField icon={<BedDouble className="w-4 h-4" />} label="Quartos"
                            value={editInterest.features?.bedrooms} isEditing={isEditing}
                            onChange={(v) => setEditInterest({ ...editInterest, features: { ...editInterest.features, bedrooms: v } })} />
                          <FeatureField icon={<Bath className="w-4 h-4" />} label="Banheiros"
                            value={editInterest.features?.bathrooms} isEditing={isEditing}
                            onChange={(v) => setEditInterest({ ...editInterest, features: { ...editInterest.features, bathrooms: v } })} />
                          <FeatureField icon={<Car className="w-4 h-4" />} label="Vagas"
                            value={editInterest.features?.parking} isEditing={isEditing}
                            onChange={(v) => setEditInterest({ ...editInterest, features: { ...editInterest.features, parking: v } })} />
                          <FeatureField icon={<Maximize2 className="w-4 h-4" />} label="Área Mín. (m²)"
                            value={editInterest.features?.area_min} isEditing={isEditing}
                            onChange={(v) => setEditInterest({ ...editInterest, features: { ...editInterest.features, area_min: v } })} />
                        </div>
                      </div>

                      {/* Notes */}
                      <div>
                        <Label>Observações do Comprador</Label>
                        {isEditing ? (
                          <textarea value={editInterest.notes || ''}
                            onChange={(e) => setEditInterest({ ...editInterest, notes: e.target.value })}
                            rows={3} placeholder="Ex: Vai financiar pela Caixa, tem FGTS, urgencia para mudar..."
                            className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500 resize-none" />
                        ) : editInterest.notes ? (
                          <p className="text-sm text-foreground bg-muted rounded-lg p-3 border border-border">{editInterest.notes}</p>
                        ) : (
                          <p className="text-sm text-muted-foreground italic">Nenhuma observacao</p>
                        )}
                      </div>
                    </div>

                    {/* Related properties */}
                    {!isEditing && relatedProperties.length > 0 && (
                      <div className="mt-6 pt-4 border-t border-border">
                        <Label>Imóveis Vinculados / Visitados</Label>
                        <div className="space-y-2 mt-2">
                          {relatedProperties.map(p => (
                            <Link key={p.id} to={`/imoveis/${p.id}`}
                              className="flex items-center gap-3 p-3 rounded-xl border border-border hover:border-status-ok/40 hover:bg-status-ok-soft/50 transition-all group">
                              <div className="w-10 h-10 rounded-lg bg-muted overflow-hidden shrink-0">
                                <img src={p.image} className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-bold text-foreground truncate group-hover:text-status-ok">{p.title}</p>
                                <p className="text-xs text-muted-foreground">{fmt(p.price)} · {p.type} · {p.beds}q · {p.area}m²</p>
                              </div>
                              <ExternalLink className="w-4 h-4 text-muted-foreground group-hover:text-status-ok" />
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </Card>
                )}

                {/* ── LOCAÇÃO: Inquilino buscando imóvel ─────────────── */}
                {lead.leadType === 'locacao' && (
                  <Card title="Perfil do Inquilino" icon={<Home className="w-5 h-5 text-status-info" />}>
                    <div className="space-y-4">
                      <div>
                        <Label>Região / Bairro Preferido</Label>
                        {isEditing ? (
                          <input type="text" value={editInterest.preferred_location || ''}
                            onChange={(e) => setEditInterest({ ...editInterest, preferred_location: e.target.value })}
                            placeholder="Ex: Próximo ao metrô, Zona Sul..."
                            className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500" />
                        ) : (
                          <p className="text-sm font-bold text-foreground flex items-center gap-1">
                            <MapPin className="w-4 h-4 text-muted-foreground" />
                            {(() => {
                              if (editInterest.preferred_location) return resolvePropertyDisplay(editInterest.preferred_location, properties);
                              if (lead.property) return resolvePropertyDisplay(lead.property, properties);
                              return 'Não informado';
                            })()}
                          </p>
                        )}
                      </div>

                      <div>
                        <Label>Tipo de Imóvel</Label>
                        {isEditing ? (
                          <select value={editInterest.type || ''} onChange={(e) => setEditInterest({ ...editInterest, type: e.target.value })}
                            className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500">
                            <option value="">Qualquer</option>
                            <option value="apartment">Apartamento</option>
                            <option value="house">Casa</option>
                            <option value="commercial">Comercial / Sala</option>
                          </select>
                        ) : (
                          <p className="text-sm font-bold text-foreground">
                            {({ apartment: 'Apartamento', house: 'Casa', commercial: 'Comercial / Sala' } as any)[editInterest.type || ''] || 'Qualquer'}
                          </p>
                        )}
                      </div>

                      {/* Budget: monthly rent range */}
                      <div className="p-4 rounded-xl bg-status-info-soft/50 border border-status-info/20">
                        <Label>Orçamento Mensal (Aluguel)</Label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                          <div>
                            <span className="text-micro text-muted-foreground font-bold">Minimo</span>
                            {isEditing ? (
                              <input type="text" inputMode="numeric" value={typeof editInterest.price_range?.min === "number" ? formatCurrencyBRL0(editInterest.price_range.min) : ""}
                                onChange={(e) => {
                                  const parsed = parseMoneyBR0(e.target.value);
                                  setEditInterest({ ...editInterest, price_range: { ...editInterest.price_range, min: parsed ?? 0, max: editInterest.price_range?.max || 0 } });
                                }}
                                placeholder="R$ 0"
                                className="w-full text-sm font-medium bg-card border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500" />
                            ) : (
                              <p className="text-sm font-bold text-foreground">{fmt(editInterest.price_range?.min || 0)}</p>
                            )}
                          </div>
                          <div>
                            <span className="text-micro text-muted-foreground font-bold">Maximo</span>
                            {isEditing ? (
                              <input type="text" inputMode="numeric" value={typeof editInterest.price_range?.max === "number" ? formatCurrencyBRL0(editInterest.price_range.max) : ""}
                                onChange={(e) => {
                                  const parsed = parseMoneyBR0(e.target.value);
                                  setEditInterest({ ...editInterest, price_range: { ...editInterest.price_range, min: editInterest.price_range?.min || 0, max: parsed ?? 0 } });
                                }}
                                placeholder="R$ 0"
                                className="w-full text-sm font-medium bg-card border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500" />
                            ) : (
                              <p className="text-lg font-black text-status-info flex items-center gap-1">
                                <Wallet className="w-4 h-4" /> {fmt(editInterest.price_range?.max || lead.budget)}<span className="text-xs font-normal text-muted-foreground">/mes</span>
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Features desired */}
                      <div>
                        <Label>Características Desejadas</Label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                          <FeatureField icon={<BedDouble className="w-4 h-4" />} label="Quartos"
                            value={editInterest.features?.bedrooms} isEditing={isEditing}
                            onChange={(v) => setEditInterest({ ...editInterest, features: { ...editInterest.features, bedrooms: v } })} />
                          <FeatureField icon={<Bath className="w-4 h-4" />} label="Banheiros"
                            value={editInterest.features?.bathrooms} isEditing={isEditing}
                            onChange={(v) => setEditInterest({ ...editInterest, features: { ...editInterest.features, bathrooms: v } })} />
                          <FeatureField icon={<Car className="w-4 h-4" />} label="Vagas"
                            value={editInterest.features?.parking} isEditing={isEditing}
                            onChange={(v) => setEditInterest({ ...editInterest, features: { ...editInterest.features, parking: v } })} />
                          <FeatureField icon={<Maximize2 className="w-4 h-4" />} label="Área Mín. (m²)"
                            value={editInterest.features?.area_min} isEditing={isEditing}
                            onChange={(v) => setEditInterest({ ...editInterest, features: { ...editInterest.features, area_min: v } })} />
                        </div>
                      </div>

                      {/* Notes */}
                      <div>
                        <Label>Observações do Inquilino</Label>
                        {isEditing ? (
                          <textarea value={editInterest.notes || ''}
                            onChange={(e) => setEditInterest({ ...editInterest, notes: e.target.value })}
                            rows={3} placeholder="Ex: Tem fiador, aceita seguro fianca, urgencia, aceita pet..."
                            className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500 resize-none" />
                        ) : editInterest.notes ? (
                          <p className="text-sm text-foreground bg-muted rounded-lg p-3 border border-border">{editInterest.notes}</p>
                        ) : (
                          <p className="text-sm text-muted-foreground italic">Nenhuma observacao</p>
                        )}
                      </div>
                    </div>

                    {/* Related properties */}
                    {!isEditing && relatedProperties.length > 0 && (
                      <div className="mt-6 pt-4 border-t border-border">
                        <Label>Imóveis Vinculados / Visitados</Label>
                        <div className="space-y-2 mt-2">
                          {relatedProperties.map(p => (
                            <Link key={p.id} to={`/imoveis/${p.id}`}
                              className="flex items-center gap-3 p-3 rounded-xl border border-border hover:border-status-info/40 hover:bg-status-info-soft/50 transition-all group">
                              <div className="w-10 h-10 rounded-lg bg-muted overflow-hidden shrink-0">
                                <img src={p.image} className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-bold text-foreground truncate group-hover:text-status-info">{p.title}</p>
                                <p className="text-xs text-muted-foreground">{fmt(p.price)}/mes · {p.type} · {p.beds}q · {p.area}m²</p>
                              </div>
                              <ExternalLink className="w-4 h-4 text-muted-foreground group-hover:text-status-info" />
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </Card>
                )}

                {/* ── SEM TIPO: Formulario generico ──────────────────── */}
                {!lead.leadType && (
                  <Card title="Perfil e Interesse" icon={<Building2 className="w-5 h-5 text-muted-foreground" />}>
                    <div className="space-y-4">
                      {/* Lead type selection prompt */}
                      <div className="p-4 rounded-xl bg-status-warning-soft border border-status-warning/30 text-status-warning text-sm">
                        <p className="font-bold flex items-center gap-2 mb-1"><AlertCircle className="w-4 h-4" /> Tipo de negócio não definido</p>
                        <p className="text-xs">Defina o tipo de negócio deste lead para exibir o formulário adequado (Captação, Compra/Venda ou Locação).</p>
                      </div>

                      <div>
                        <Label>Localização do Interesse</Label>
                        {isEditing ? (
                          <input type="text" value={editInterest.preferred_location || ''}
                            onChange={(e) => setEditInterest({ ...editInterest, preferred_location: e.target.value })}
                            placeholder="Ex: Centro, Zona Sul..."
                            className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500" />
                        ) : (
                          <p className="text-sm font-bold text-foreground">{(() => {
                            if (editInterest.preferred_location) return resolvePropertyDisplay(editInterest.preferred_location, properties);
                            if (lead.property) return resolvePropertyDisplay(lead.property, properties);
                            return 'Não informado';
                          })()}</p>
                        )}
                      </div>

                      <div>
                        <Label>Orçamento</Label>
                        {isEditing ? (
                          <input type="text" inputMode="numeric" value={typeof editInterest.price_range?.max === "number" ? formatCurrencyBRL0(editInterest.price_range.max) : ""}
                            onChange={(e) => {
                              const parsed = parseMoneyBR0(e.target.value);
                              setEditInterest({ ...editInterest, price_range: { min: editInterest.price_range?.min || 0, max: parsed ?? 0 } });
                            }}
                            className="w-full text-sm font-medium bg-muted border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-status-ok" />
                        ) : (
                          <p className="text-lg font-black text-foreground flex items-center gap-1">
                            <Wallet className="w-4 h-4" /> {fmt(editInterest.price_range?.max || lead.budget)}
                          </p>
                        )}
                      </div>

                      {/* Notes */}
                      <div>
                        <Label>Observações</Label>
                        {isEditing ? (
                          <textarea value={editInterest.notes || ''}
                            onChange={(e) => setEditInterest({ ...editInterest, notes: e.target.value })}
                            rows={3} placeholder="Observações gerais..."
                            className="w-full text-sm font-medium text-foreground bg-muted border border-border rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500 resize-none" />
                        ) : editInterest.notes ? (
                          <p className="text-sm text-foreground bg-muted rounded-lg p-3 border border-border">{editInterest.notes}</p>
                        ) : (
                          <p className="text-sm text-muted-foreground italic">Nenhuma observacao</p>
                        )}
                      </div>
                    </div>
                  </Card>
                )}

                {/* Client Info (shown when converted) */}
                {isClient && (
                  <Card title="Dados do Cliente" icon={<UserCheck className="w-5 h-5 text-status-ok" />}>
                    <div className="space-y-3">
                      <div>
                        <Label>Papel no Negócio</Label>
                        <p className="text-sm font-bold text-foreground">
                          {({ owner: 'Proprietário', buyer: 'Comprador', tenant: 'Inquilino', guarantor: 'Fiador' } as any)[lead.role || apiLead?.role || ''] || 'Cliente'}
                        </p>
                      </div>
                      {apiLead?.contract_id && (
                        <div>
                          <Label>Contrato Vinculado</Label>
                          <p className="text-sm font-bold text-primary-600">{apiLead.contract_id}</p>
                        </div>
                      )}
                      {apiLead?.last_interaction && (
                        <div>
                          <Label>Última Interação</Label>
                          <p className="text-sm font-bold text-foreground">{fmtDate(apiLead.last_interaction)}</p>
                        </div>
                      )}
                    </div>
                  </Card>
                )}

                {/* Issue #415 — Sugestões de imóveis baseadas no property_interest
                    do lead. Só renderiza para roles que buscam imóvel (comprador,
                    inquilino) e quando o lead tem property_interest no cadastro.
                    Backend faz scoring e cut-off; aqui só apresentamos. */}
                {apiLead?.id &&
                  (apiLead.role === "buyer" || apiLead.role === "tenant") &&
                  apiLead.property_interest && (
                    <MatchedPropertiesCard leadId={apiLead.id} compact />
                  )}
              </div>

              {/* ── Right: Activity Timeline ── */}
              <div className="lg:col-span-2 space-y-6">
                <div className="bg-card rounded-3xl border border-border shadow-sm flex flex-col overflow-hidden">
                  <div className="p-6 border-b border-border bg-muted/50">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-lg font-bold text-foreground">Registro de Atividades</h3>
                    </div>
                    <div className="relative">
                      <textarea
                        value={noteText}
                        onChange={(e) => setNoteText(e.target.value)}
                        placeholder="Registre uma anotacao, ligacao ou visita..."
                        className="w-full h-24 text-sm text-foreground bg-card border border-border rounded-xl p-4 pr-32 focus:ring-2 focus:ring-primary-500 outline-none resize-none shadow-inner"
                      />
                      <Button
                        size="sm"
                        disabled={!noteText.trim()}
                        loading={isSubmittingNote}
                        loadingText="Salvando..."
                        onClick={handleAddNote}
                        className="absolute bottom-3 right-3"
                      >
                        Salvar Nota
                      </Button>
                    </div>
                  </div>

                  <div className="flex-1 p-6 relative bg-card min-h-[300px]">
                    <div className="absolute left-8 top-6 bottom-6 w-0.5 bg-gradient-to-b from-primary-100 via-muted to-transparent z-0"></div>
                    <div className="space-y-8 relative z-10">
                      {history.length > 0 ? (
                        history.map((event) => (
                          <div key={event.id} className="flex gap-4 items-start group">
                            <div className={clsx("w-10 h-10 rounded-full border-4 border-white flex items-center justify-center shrink-0 shadow-sm transition-transform group-hover:scale-110", event.bg, event.color)}>
                              <event.icon className="w-4 h-4" />
                            </div>
                            <div className="flex-1 pt-1.5">
                              <div className="flex items-baseline justify-between gap-4 mb-1">
                                <h4 className="text-sm font-bold text-foreground flex items-center gap-2 flex-wrap">
                                  {event.badge ? (
                                    <span className={clsx("px-2 py-0.5 text-micro font-bold uppercase tracking-wider rounded-md border", event.badge.bg, event.badge.border, event.badge.color)}>
                                      {event.badge.label}
                                    </span>
                                  ) : null}
                                  {event.title}
                                </h4>
                                <span className="text-micro font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                                  <Clock className="w-3 h-3" /> {event.date}
                                </span>
                              </div>
                              {event.desc && (
                                <div className="mt-2 text-sm p-4 rounded-2xl shadow-sm border bg-muted border-border text-foreground">
                                  {event.desc}
                                </div>
                              )}
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="text-center text-muted-foreground py-8 text-sm">
                          Nenhuma atividade registrada ainda.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── Tab: Negócios ──────────────────────────────────── */}
          {activeTab === 'negocios' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-foreground">Negócios do Lead</h3>
                <Button onClick={() => setIsCreatingDeal(true)}>
                  <Briefcase className="w-4 h-4" /> Novo Negocio
                </Button>
              </div>

              {relatedDeals.length === 0 && (
                <EmptyState icon={Briefcase} message="Nenhum negócio vinculado a este lead." />
              )}

              {activeDeals.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">
                    Ativos ({activeDeals.length})
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {activeDeals.map(deal => (
                      <DealCard
                        key={deal.id}
                        deal={deal}
                        properties={properties}
                        roleOfLead={dealRoleForLead(deal)}
                        isDuplicate={!!deal.propertyId && duplicatePropertyIds.has(deal.propertyId)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {closedDeals.length > 0 && (
                <details className="group">
                  <summary className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 cursor-pointer list-none flex items-center gap-2">
                    <ChevronRight className="w-3 h-3 transition-transform group-open:rotate-90" />
                    Encerrados ({closedDeals.length})
                  </summary>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
                    {closedDeals.map(deal => (
                      <DealCard
                        key={deal.id}
                        deal={deal}
                        properties={properties}
                        roleOfLead={dealRoleForLead(deal)}
                      />
                    ))}
                  </div>
                </details>
              )}

              {/* Related Contracts */}
              {relatedContracts.length > 0 && (
                <div className="mt-8">
                  <h4 className="text-base font-bold text-foreground mb-4 flex items-center gap-2">
                    <FileText className="w-5 h-5 text-primary-500" /> Contratos
                  </h4>
                  <div className="space-y-3">
                    {relatedContracts.map(c => (
                      <div key={c.id} className="bg-card rounded-xl border border-border p-4 flex items-center justify-between">
                        <div>
                          <p className="text-sm font-bold text-foreground">{c.property_title || 'Contrato'} - {c.type === 'SALE' || c.type === 'venda' ? 'Venda' : 'Locação'}</p>
                          <p className="text-xs text-muted-foreground mt-1">
                            {c.status === ContractStatus.ACTIVE ? 'Ativo' : c.status} | {fmt(c.value || 0)} | Início: {fmtDate(c.start_date)}
                          </p>
                        </div>
                        <span className={clsx(
                          "px-3 py-1 text-xs font-bold rounded-full",
                          c.status === ContractStatus.ACTIVE ? "bg-status-ok-soft text-status-ok" : "bg-muted text-muted-foreground"
                        )}>
                          {c.status === ContractStatus.ACTIVE ? 'Ativo' : c.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── Tab: Agenda ────────────────────────────────────── */}
          {activeTab === 'agenda' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-foreground">Compromissos</h3>
              </div>
              {relatedAppointments.length === 0 ? (
                <EmptyState icon={Calendar} message="Nenhum compromisso agendado para este lead." />
              ) : (
                <div className="space-y-3">
                  {relatedAppointments.map(apt => (
                    <div key={apt.id} className="bg-card rounded-xl border border-border p-4 flex items-center gap-4">
                      <div className={clsx(
                        "w-12 h-12 rounded-xl flex items-center justify-center shrink-0",
                        apt.status === 'Concluido' ? "bg-status-ok-soft text-status-ok" :
                          apt.status === 'Cancelado' ? "bg-status-critical-soft text-status-critical" :
                            "bg-primary-100 text-primary-600"
                      )}>
                        <Calendar className="w-5 h-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-foreground truncate">{apt.title}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {fmtDate(apt.date)} as {apt.time} - {apt.type} | {apt.status}
                        </p>
                        {apt.location && <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1"><MapPin className="w-3 h-3" /> {apt.location}</p>}
                      </div>
                      <span className={clsx(
                        "px-3 py-1 text-xs font-bold rounded-full shrink-0",
                        apt.status === 'Concluido' ? "bg-status-ok-soft text-status-ok" :
                          apt.status === 'Cancelado' ? "bg-status-critical-soft text-status-critical" :
                            "bg-primary-50 text-primary-700"
                      )}>
                        {apt.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── Tab: Documentos/Contratos ──────────────────────── */}
          {activeTab === 'documentos' && (
            <div className="space-y-4">
              <h3 className="text-lg font-bold text-foreground">Contratos e Documentos</h3>
              {relatedContracts.length === 0 ? (
                <EmptyState icon={FileText} message="Nenhum contrato vinculado a este lead." />
              ) : (
                <div className="space-y-3">
                  {relatedContracts.map(c => (
                    <div key={c.id} className="bg-card rounded-xl border border-border p-5">
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <p className="text-base font-bold text-foreground">{c.property_title || 'Contrato'}</p>
                          <p className="text-xs text-muted-foreground mt-1">Ref: {c.display_id || c.id.substring(0, 8)}</p>
                        </div>
                        <span className={clsx(
                          "px-3 py-1 text-xs font-bold rounded-full",
                          c.status === ContractStatus.ACTIVE ? "bg-status-ok-soft text-status-ok" : "bg-muted text-muted-foreground"
                        )}>
                          {c.status === ContractStatus.ACTIVE ? 'Ativo' : c.status}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-4 text-sm">
                        <div>
                          <Label>Tipo</Label>
                          <p className="font-bold text-foreground">{c.type === 'SALE' || c.type === 'venda' ? 'Venda' : 'Locação'}</p>
                        </div>
                        <div>
                          <Label>Valor</Label>
                          <p className="font-bold text-foreground">{fmt(c.value || 0)}</p>
                        </div>
                        <div>
                          <Label>Comissao</Label>
                          <p className="font-bold text-foreground">{c.commission_pct || 0}%</p>
                        </div>
                      </div>
                      {c.signatories && c.signatories.length > 0 && (
                        <div className="mt-4 pt-3 border-t border-border">
                          <Label>Signatarios</Label>
                          <div className="flex flex-wrap gap-2 mt-1">
                            {c.signatories.map(s => (
                              <span key={s.id} className={clsx(
                                "px-2.5 py-1 text-xs font-bold rounded-full border",
                                s.signed_at ? "bg-status-ok-soft border-status-ok/30 text-status-ok" : "bg-muted border-border text-muted-foreground"
                              )}>
                                {s.name} ({s.role}) {s.signed_at ? '✓' : '⏳'}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── Tab: Locações ─────────────────────────────────── */}
          {activeTab === 'locacoes' && (
            <div className="space-y-4">
              <h3 className="text-lg font-bold text-foreground">
                {rentalRole === 'owner' ? 'Imóveis locados' : 'Locações'}
              </h3>
              {rentals.length === 0 ? (
                <EmptyState icon={Home} message="Nenhuma locação encontrada." />
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {rentals.map(r => (
                    <Link
                      key={r.id}
                      to={`/locacao/${r.id}`}
                      className="bg-card rounded-xl border border-border p-5 hover:border-primary-300 hover:shadow-md transition-all group"
                    >
                      <div className="flex items-center justify-between mb-3">
                        <div className="min-w-0">
                          <p className="text-base font-bold text-foreground group-hover:text-primary-700 transition-colors truncate">
                            Locação #{r.id.slice(0, 8)}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Imóvel: {r.property_id.slice(0, 8)}
                          </p>
                        </div>
                        <span className={clsx(
                          "px-2.5 py-1 text-xs font-bold rounded-full shrink-0",
                          r.status === 'ACTIVE' ? "bg-status-ok-soft text-status-ok" :
                          r.status === 'ENDED' ? "bg-muted text-muted-foreground" :
                          "bg-status-critical-soft text-status-critical"
                        )}>
                          {r.status === 'ACTIVE' ? 'Ativa' : r.status === 'ENDED' ? 'Encerrada' : 'Rescindida'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-4 text-sm">
                        <div>
                          <Label>Aluguel mensal</Label>
                          <p className="font-bold text-foreground">{fmt((r.monthly_value_cents || 0) / 100)}</p>
                        </div>
                        <div>
                          <Label>Início</Label>
                          <p className="font-bold text-foreground">{r.start_date ? new Date(r.start_date).toLocaleDateString('pt-BR') : '—'}</p>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── Tab: Cobranças ─────────────────────────────────── */}
          {activeTab === 'cobrancas' && (
            <div className="space-y-4">
              <h3 className="text-lg font-bold text-foreground">Cobranças</h3>
              {charges.length === 0 ? (
                <EmptyState icon={Wallet} message="Nenhuma cobrança encontrada para este lead." />
              ) : (
                <div className="space-y-2">
                  {charges.map(c => (
                    <div key={c.id} className="bg-card rounded-xl border border-border p-4 flex items-center justify-between">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-foreground truncate">{c.description || c.type}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Vencimento: {c.due_date ? new Date(c.due_date).toLocaleDateString('pt-BR') : '—'}
                          {c.reference_month && ` · Ref: ${c.reference_month}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-bold text-foreground">{fmt(((c.total_amount as any)?.current_amount ?? (c.amount as any)?.current_amount ?? 0) / 100)}</span>
                        <span className={clsx(
                          "px-2.5 py-1 text-xs font-bold rounded-full",
                          c.status === 'PAID' ? "bg-status-ok-soft text-status-ok" :
                          c.status === 'OVERDUE' ? "bg-status-critical-soft text-status-critical" :
                          c.status === 'CANCELLED' ? "bg-muted text-muted-foreground" :
                          "bg-status-warning-soft text-status-warning"
                        )}>
                          {c.status === 'PAID' ? 'Pago' :
                           c.status === 'OVERDUE' ? 'Vencido' :
                           c.status === 'CANCELLED' ? 'Cancelado' :
                           c.status === 'PARTIALLY_PAID' ? 'Parcial' : 'Pendente'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── Tab: Manutenção ───────────────────────────────── */}
          {activeTab === 'tickets' && (
            <div className="space-y-4">
              <h3 className="text-lg font-bold text-foreground">Tickets de manutenção</h3>
              {maintenanceTickets.length === 0 ? (
                <EmptyState icon={Wrench} message="Nenhum ticket de manutenção." />
              ) : (
                <div className="space-y-2">
                  {maintenanceTickets.map(t => (
                    <Link
                      key={t.id}
                      to={`/manutencao?ticket=${t.id}`}
                      className="block bg-card rounded-xl border border-border p-4 hover:border-primary-300 hover:shadow-md transition-all group"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-foreground truncate group-hover:text-primary-700 transition-colors">
                            {t.category || 'Manutenção'} · {t.priority || 'Normal'}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
                            {t.description || t.property_title || '—'}
                          </p>
                        </div>
                        <span className={clsx(
                          "px-2.5 py-1 text-xs font-bold rounded-full shrink-0",
                          t.status === 'Concluído' ? "bg-status-ok-soft text-status-ok" :
                          t.status === 'Em Andamento' ? "bg-status-info-soft text-status-info" :
                          t.status === 'Cancelado' ? "bg-muted text-muted-foreground" :
                          "bg-status-warning-soft text-status-warning"
                        )}>
                          {t.status}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>
      </div>

      {/* Phase 7.5 dir1 — wizard de captação para owner-leads. O wizard
          já cuida de pré-selecionar o lead, criar Property + atribuir
          owner/captador, converter o lead pra cliente e refrescar o CRM. */}
      <CaptacaoWizard
        open={isCaptacaoWizardOpen}
        onClose={() => setIsCaptacaoWizardOpen(false)}
        initialOwnerLeadId={id ?? undefined}
      />

      {/* Issue #429 — Modal de desqualificação de lead */}
      {isDisqualifyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => { if (!isDisqualifying) setIsDisqualifyOpen(false); }}
        >
          <div className="bg-card rounded-2xl shadow-xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-foreground mb-1">Desqualificar lead</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Informe o motivo. O lead será marcado como desqualificado e o motivo fica registrado no histórico.
            </p>
            <label className="block text-xs font-semibold text-muted-foreground mb-1">Motivo</label>
            <select
              value={disqualifyReason}
              onChange={(e) => setDisqualifyReason(e.target.value)}
              className="w-full px-3 py-2 mb-3 bg-card border border-border rounded-lg text-sm text-foreground"
            >
              {["Sem renda comprovada", "Sem interesse", "Lead duplicado", "Dados inválidos", "Outro"].map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            {disqualifyReason === "Outro" && (
              <input
                type="text"
                value={disqualifyNote}
                onChange={(e) => setDisqualifyNote(e.target.value)}
                placeholder="Descreva o motivo"
                className="w-full px-3 py-2 mb-3 bg-card border border-border rounded-lg text-sm text-foreground"
              />
            )}
            <div className="flex justify-end gap-2 mt-2">
              <button
                onClick={() => setIsDisqualifyOpen(false)}
                disabled={isDisqualifying}
                className="px-4 py-2 bg-card border border-border text-foreground text-sm font-bold rounded-lg hover:bg-muted disabled:opacity-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleDisqualify}
                disabled={isDisqualifying}
                className="px-4 py-2 bg-status-critical text-white text-sm font-bold rounded-lg hover:bg-status-critical/90 disabled:opacity-50 transition-colors"
              >
                {isDisqualifying ? "Desqualificando..." : "Desqualificar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Deal Creation Modal ────────────────────────────────── */}
      {isCreatingDeal && (
        <EsteiraDealModal
          open={isCreatingDeal}
          onClose={() => {
            setIsCreatingDeal(false);
          }}
          onSuccess={async () => {
            // Lead pode ter múltiplos deals. Criar deal não converte mais o lead
            // automaticamente — a conversão (is_client=true) passa a ocorrer só
            // via contrato assinado (event-driven em toca-crm), captação concluída
            // (CaptacaoWizard) ou ação manual (menu "Marcar como cliente").
            // Mantemos o usuário na página para criar mais deals em sequência.
            setIsCreatingDeal(false);
            await fetchLeadDetails();
            toast.success("Negócio criado com sucesso!");
          }}
          initialLeadId={lead.id}
          initialPropertyTitle={lead.property}
        />
      )}

      {isClientDrawerOpen && id && (
        <ClientContextDrawer
          open={isClientDrawerOpen}
          onClose={() => setIsClientDrawerOpen(false)}
          clientId={lead?.accountId || id}
        />
      )}
    </div>
  );
}

// ── Sub-components ─────────────────────────────────────────────────

function Card({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-card rounded-3xl border border-border shadow-sm p-6 relative overflow-hidden">
      <div className="absolute top-0 right-0 w-24 h-24 bg-gradient-to-br from-primary-50 to-transparent rounded-bl-full -z-0"></div>
      <h3 className="text-base font-bold text-foreground mb-6 relative z-10 flex items-center gap-2">
        {icon} {title}
      </h3>
      <div className="relative z-10">{children}</div>
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <p className="text-micro font-bold text-muted-foreground uppercase tracking-wider mb-1">{children}</p>;
}

function AgentDisplay({ agentId, agents, user }: { agentId?: string; agents: { id: string; name: string; role: string; avatar?: string }[]; user?: any }) {
  const agent = agents.find(a => a.id === agentId);
  const agentToDisplay = agent || (agentId === user?.id ? { id: user.id, name: user.fullname || `${user.firstname || ''} ${user.lastname || ''}`.trim() || 'Você', role: user.role || 'Corretor', avatar: user.avatar_url || '' } : undefined);
  if (!agentToDisplay) return <div className="text-sm font-medium text-muted-foreground italic">Nao atribuido</div>;
  return (
    <div className="flex items-center gap-3">
      <Avatar className="w-8 h-8 border border-border">
        {agentToDisplay.avatar ? <AvatarImage src={getAvatarThumbUrl(agentToDisplay.avatar, 64)} alt={agentToDisplay.name} /> : null}
        <AvatarFallback className="text-sm font-bold">{agentToDisplay.name.charAt(0).toUpperCase()}</AvatarFallback>
      </Avatar>
      <div>
        <div className="text-sm font-bold text-foreground">{agentToDisplay.name}</div>
        <div className="text-xs text-muted-foreground">{agentToDisplay.role}</div>
      </div>
    </div>
  );
}

function FeatureField({ icon, label, value, isEditing, onChange }: {
  icon: React.ReactNode; label: string; value?: number; isEditing: boolean;
  onChange: (v: number | undefined) => void;
}) {
  return (
    <div className="flex items-center gap-2 p-2 rounded-lg border border-border bg-muted/50">
      <span className="text-muted-foreground">{icon}</span>
      {isEditing ? (
        <input type="number" min={0} value={value ?? ''}
          onChange={(e) => onChange(e.target.value ? Number(e.target.value) : undefined)}
          placeholder={label}
          className="w-full text-sm font-medium bg-transparent outline-none" />
      ) : (
        <span className="text-sm font-bold text-foreground">{value ?? '-'} <span className="text-xs text-muted-foreground font-normal">{label}</span></span>
      )}
    </div>
  );
}

function DealCard({ deal, properties, roleOfLead, isDuplicate }: {
  deal: EsteiraDeal;
  properties: { id: string; title: string; image: string }[];
  roleOfLead?: 'owner' | 'customer' | 'both';
  isDuplicate?: boolean;
}) {
  const property = properties.find(p => p.id === deal.propertyId);
  const stageColors: Record<string, string> = {
    'Em Negociação': 'bg-status-info-soft text-status-info',
    'Proposta': 'bg-status-warning-soft text-status-warning',
    'Análise': 'bg-stage-contract/10 text-stage-contract',
    'Contrato': 'bg-primary-50 text-primary-700',
    'Concluído': 'bg-status-ok-soft text-status-ok',
    'Perdido': 'bg-status-critical-soft text-status-critical',
  };
  const roleLabel = (() => {
    if (!roleOfLead) return null;
    if (roleOfLead === 'both') return 'Prop. & Cliente';
    if (roleOfLead === 'owner') return 'Proprietário';
    return deal.type === 'Venda' ? 'Comprador' : 'Inquilino';
  })();
  return (
    <Link to="/esteira" className="bg-card rounded-xl border border-border p-4 hover:border-primary-300 hover:shadow-md transition-all group block">
      <div className="flex items-start gap-3">
        {property && (
          <div className="w-14 h-14 rounded-lg bg-muted overflow-hidden shrink-0">
            <img src={property.image} className="w-full h-full object-cover" />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-1 gap-2">
            <p className="text-sm font-bold text-foreground truncate group-hover:text-primary-700">{deal.property}</p>
            <span className={clsx("px-2 py-0.5 text-micro font-bold rounded-full uppercase shrink-0", stageColors[deal.stage] || 'bg-muted text-muted-foreground')}>
              {deal.stage}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{deal.type} | {fmt(deal.value)}</p>
          <div className="flex items-center justify-between gap-2 mt-1">
            <p className="text-xs text-muted-foreground">{deal.date}</p>
            <div className="flex items-center gap-1.5 shrink-0">
              {isDuplicate && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-micro font-bold rounded-full bg-status-warning-soft text-status-warning border border-status-warning/30">
                  <AlertCircle className="w-3 h-3" /> Duplicado
                </span>
              )}
              {roleLabel && (
                <span className="px-2 py-0.5 text-micro font-bold rounded-full bg-primary-50 text-primary-700 border border-primary-200">
                  {roleLabel}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </Link>
  );
}
