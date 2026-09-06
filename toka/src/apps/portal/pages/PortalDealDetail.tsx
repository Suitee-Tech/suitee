import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router";
import {
  portalService,
  PortalAppointment,
  PortalPartyFieldsUpdateRequest,
  PortalPropertySummary,
  PortalSignatureView,
} from "../services/portal.service";
import { DealDTO, DealStatus, DealHistory, ChecklistItemDTO } from "../../../shared/services/deal.service";
import { ClicksignWidget } from "../../../shared/components/signature/ClicksignWidget";
import { SignatureStatusBadge } from "../../../shared/components/signature/SignatureStatusBadge";
import { ArrowLeft, CheckCircle2, ChevronDown, FileText, XCircle, Clock, Check, Download, Eye, CalendarDays, Loader2, MessageSquareText } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { format as formatDateFns } from "date-fns";
import { CHECKLIST_CATEGORY_LABELS } from "../../../shared/data";
import { PropertyMediaCarousel } from "../components/PropertyMediaCarousel";
import { getPortalAccessToken } from "../services/portal-api";
import { usePortalWebSocket } from "../hooks/usePortalWebSocket";
import { toGatewayUrl, withGatewayToken } from "../../../shared/services/api";
import { usePortalAuth } from "../context/PortalAuthContext";
import { usePortalDeals } from "../context/PortalDealsContext";
import { AppointmentPickerDialog } from "../components/AppointmentPickerDialog";
import { PortalEmpty, PortalLoading } from "../components/PortalState";
import { DealPartiesSection, DealSignersList } from "../components/DealPartiesSection";
import { DealStageStepper } from "../components/DealStageStepper";
import { Search as SearchIcon } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../../../shared/ui/dialog";
import { Textarea } from "../../../shared/ui/textarea";
import { Button } from "../../../shared/ui/button";
import { FileDropzone } from "../components/FileDropzone";
import { DocumentViewerDialog } from "../../../shared/components/DocumentViewerDialog";
import { MoneyInput } from "../../../shared/ui/money-input";
import { parseCpfCnpj, isValidCpfCnpj } from "../../../shared/utils/masks";
import { DocumentInput } from "../../../shared/ui/document-input";

const STAGES: Array<{ key: DealStatus; label: string }> = [
  { key: "NEGOTIATION", label: "Em Negociação" },
  { key: "PROPOSAL", label: "Proposta" },
  { key: "ANALYSIS", label: "Análise" },
  { key: "CONTRACT", label: "Contrato" },
  { key: "CONVERTED", label: "Concluído" },
];

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  const day = d.getDate();
  const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const hours = d.getHours().toString().padStart(2, "0");
  const mins = d.getMinutes().toString().padStart(2, "0");
  return `${day} ${months[d.getMonth()]}, ${hours}h${mins}`;
}

function stageTimestamp(stage: DealStatus, history: DealHistory[] | undefined, createdAt: string): string | null {
  if (history && history.length > 0) {
    const entry = [...history].reverse().find((h) => h.status === stage);
    if (entry) return formatDate(entry.timestamp);
  }
  if (stage === "NEGOTIATION") return formatDate(createdAt);
  return null;
}

function getCTA(status: DealStatus): { label: string; description: string } | null {
  switch (status) {
    case "CONTRACT":
      return {
        label: "Assinar contrato",
        description: "Assine o contrato digitalmente para avançar para a próxima etapa.",
      };
    case "ANALYSIS":
      return { label: "Enviar documentos", description: "Envie os documentos solicitados para avançar na análise." };
    case "PROPOSAL":
      return {
        label: "Acompanhar proposta",
        description: "Acompanhe o andamento da proposta e envie contraproposta se necessário.",
      };
    default:
      return null;
  }
}

export function PortalDealDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [property, setProperty] = useState<PortalPropertySummary | null>(null);
  const [checklist, setChecklist] = useState<ChecklistItemDTO[]>([]);
  const [appointments, setAppointments] = useState<PortalAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedStage, setExpandedStage] = useState<number | null>(null);
  const { user } = usePortalAuth();
  const { getDeal, fetchDeal, invalidateDeal, updateDeal } = usePortalDeals();
  const deal = useMemo(() => (id ? getDeal(id) : null), [getDeal, id]);
  const { onMessage } = usePortalWebSocket();
  const [signatureRealtimeNonce, setSignatureRealtimeNonce] = useState(0);
  const [signatureView, setSignatureView] = useState<PortalSignatureView | null>(null);
  const loadRequestRef = useRef(0);

  useEffect(() => {
    if (!id) return;
    const unsubscribe = onMessage((type, payload) => {
      if (type === "proposal_update" && payload?.deal_id === id) {
        invalidateDeal(id);
        return;
      }
      if (type === "signature_update") {
        if (!payload?.deal_id || payload.deal_id === id) {
          setSignatureRealtimeNonce((n) => n + 1);
        }
      }
    });
    return unsubscribe;
  }, [onMessage, id, invalidateDeal]);

  useEffect(() => {
    if (!id) return;
    const requestId = ++loadRequestRef.current;
    setLoading(true);
    (async () => {
      try {
        const [dealRes, propRes, checklistRes, apptRes] = await Promise.allSettled([
          fetchDeal(id),
          portalService.getDealProperty(id),
          portalService.getDealChecklist(id),
          portalService.getDealAppointments(id),
        ]);

        if (requestId !== loadRequestRef.current) return;

        if (dealRes.status === "rejected" || propRes.status === "rejected" || checklistRes.status === "rejected") {
          toast.error("Não foi possível carregar o negócio.");
          navigate("/portal");
          return;
        }

        setProperty(propRes.value);

        const checklistList = Array.isArray(checklistRes.value) ? checklistRes.value : [];
        setChecklist(checklistList);
        updateDeal(id, (prev) => ({ ...prev, checklist: checklistList }));

        if (apptRes.status === "fulfilled") {
          setAppointments(Array.isArray(apptRes.value) ? apptRes.value : []);
        } else {
          setAppointments([]);
        }
      } finally {
        if (requestId === loadRequestRef.current) setLoading(false);
      }
    })();
    return () => {
      if (loadRequestRef.current === requestId) loadRequestRef.current += 1;
    };
  }, [fetchDeal, id, navigate, updateDeal]);

  useEffect(() => {
    if (deal) {
      const idx = STAGES.findIndex((s) => s.key === deal.status);
      if (idx >= 0) setExpandedStage(idx);
    }
  }, [deal?.status]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    portalService
      .getDealSignature(id)
      .then((v) => {
        if (!cancelled) setSignatureView(v);
      })
      .catch(() => {
        if (!cancelled) setSignatureView(null);
      });
    return () => {
      cancelled = true;
    };
  }, [id, signatureRealtimeNonce]);

  const updateChecklistPartyFields = useCallback(
    async (itemId: string, req: PortalPartyFieldsUpdateRequest) => {
      if (!id) return;
      const updatedDeal = await portalService.updateChecklistPartyFields(id, itemId, req);
      updateDeal(id, (prev) => ({ ...prev, parties: updatedDeal.parties, checklist: updatedDeal.checklist }));
      if (Array.isArray(updatedDeal.checklist)) {
        setChecklist(updatedDeal.checklist);
      }
    },
    [id, updateDeal],
  );

  const handleUpload = useCallback(
    async (itemId: string, file: File) => {
      if (!id) return;
      const previousItem = checklist.find((item) => item.id === itemId);
      try {
        const optimisticUploadedAt = new Date().toISOString();
        setChecklist((prev) =>
          prev.map((it) =>
            it.id === itemId
              ? {
                  ...it,
                  status: "UPLOADED",
                  file_name: file.name,
                  file_size: file.size,
                  content_type: file.type || it.content_type,
                  uploaded_at: optimisticUploadedAt,
                }
              : it,
          ),
        );
        updateDeal(id, (prev) => ({
          ...prev,
          checklist: (prev.checklist || []).map((it) =>
            it.id === itemId
              ? {
                  ...it,
                  status: "UPLOADED",
                  file_name: file.name,
                  file_size: file.size,
                  content_type: file.type || it.content_type,
                  uploaded_at: optimisticUploadedAt,
                }
              : it,
          ),
        }));
        await portalService.uploadChecklistItem(id, itemId, file);
        toast.success("Documento enviado com sucesso!");
        const c = await portalService.getDealChecklist(id);
        const checklistList = Array.isArray(c) ? c : [];
        setChecklist(checklistList);
        updateDeal(id, (prev) => ({ ...prev, checklist: checklistList }));
        await invalidateDeal(id);
      } catch {
        if (previousItem) {
          const rollbackItem = previousItem;
          setChecklist((prev) => prev.map((item) => (item.id === itemId ? rollbackItem : item)));
          updateDeal(id, (prev) => ({
            ...prev,
            checklist: (prev.checklist || []).map((item) => (item.id === itemId ? rollbackItem : item)),
          }));
        }
        toast.error("Erro ao enviar documento.");
      }
    },
    [checklist, id, invalidateDeal, updateDeal],
  );

  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectCounterValue, setRejectCounterValue] = useState<number | null>(null);
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);
  const [isSubmittingProposal, setIsSubmittingProposal] = useState(false);

  const handleAcceptProposal = async (proposalId: string) => {
    if (!id) return;
    try {
      setIsSubmittingProposal(true);
      await portalService.acceptProposal(id, proposalId);
      toast.success("Proposta aceita! A imobiliária será notificada.");
      updateDeal(id, (prev) => ({
        ...prev,
        proposals: (prev.proposals || []).map((p) => (p.id === proposalId ? { ...p, status: "ACCEPTED" } : p)),
      }));
      await invalidateDeal(id);
    } catch {
      toast.error("Erro ao aceitar proposta.");
    } finally {
      setIsSubmittingProposal(false);
    }
  };

  const handleRejectClick = (proposalId: string) => {
    setSelectedProposalId(proposalId);
    setRejectReason("");
    setRejectCounterValue(null);
    setRejectModalOpen(true);
  };

  const handleRejectConfirm = async () => {
    if (!id || !selectedProposalId) return;
    if (!rejectReason.trim()) {
      toast.error("O motivo é obrigatório.");
      return;
    }
    const counterValue = rejectCounterValue === null ? undefined : rejectCounterValue;
    try {
      setIsSubmittingProposal(true);
      await portalService.rejectProposal(id, selectedProposalId, rejectReason, counterValue);
      toast.success("Contraproposta enviada com sucesso.");
      const nextStatus = counterValue != null ? "COUNTER_OFFER" : "REJECTED";
      updateDeal(id, (prev) => ({
        ...prev,
        proposals: (prev.proposals || []).map((p) =>
          p.id === selectedProposalId ? { ...p, status: nextStatus, notes: rejectReason, counter_value: counterValue } : p,
        ),
      }));
      await invalidateDeal(id);
      setRejectModalOpen(false);
    } catch {
      toast.error("Erro ao recusar proposta.");
    } finally {
      setIsSubmittingProposal(false);
    }
  };

  const handleScheduleSubmit = useCallback(
    async (data: { date: Date; startTime: string; endTime: string; note?: string }) => {
      if (!id) return;
      try {
        const dateStr = formatDateFns(data.date, "yyyy-MM-dd");
        await portalService.createDealAppointment(id, {
          title: "Visita",
          type: "Visita",
          date: dateStr,
          time: data.startTime,
          end_time: data.endTime,
          description: data.note || "Agendado via portal",
        });
        toast.success("Visita solicitada!");
        const a = await portalService.getDealAppointments(id);
        setAppointments(Array.isArray(a) ? a : []);
        setScheduleModalOpen(false);
        await invalidateDeal(id);
      } catch {
        toast.error("Não foi possível agendar a visita.");
      }
    },
    [id, invalidateDeal],
  );

  const [chatLoadingDeal, setChatLoadingDeal] = useState(false);
  const handleOpenChatDeal = async () => {
    if (!deal?.customer_id) return;
    setChatLoadingDeal(true);
    try {
      const res = await portalService.openDirectChannel(deal.customer_id);
      const channelId = res?.channel_id;
      window.location.href = `/portal/mensagens${channelId ? '?channel=' + encodeURIComponent(channelId) : ''}`;
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Não foi possível abrir o chat com o corretor.");
      setChatLoadingDeal(false);
    }
  };

  const currentIdx = useMemo(() => {
    if (!deal) return -1;
    return STAGES.findIndex((s) => s.key === deal.status);
  }, [deal]);

  const handlePrimaryAction = useCallback(() => {
    if (currentIdx < 0 || !deal) return;
    setExpandedStage(currentIdx);
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        document.getElementById(`portal-stage-${deal.status.toLowerCase()}`)?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      });
    }
  }, [currentIdx, deal]);

  if (loading) {
    return <PortalLoading rows={5} />;
  }

  if (!deal) {
    return (
      <div className="px-5 pt-8">
        <PortalEmpty
          icon={SearchIcon}
          title="Negócio não encontrado"
          description="Esse negócio pode ter sido encerrado ou você não tem mais acesso a ele."
        />
      </div>
    );
  }

  const roleLabel: Record<string, string> = {
    tenant: "Inquilino",
    buyer: "Comprador",
    owner: "Proprietário",
    guarantor: "Fiador/Avalista",
    witness: "Testemunha",
  };

  const displayTitle = property?.address || property?.title || "Minha transação";
  const cityLine = property
    ? `${property.neighborhood || ""}${property.neighborhood ? ", " : ""}${property.city || ""}${property.city ? ", " : ""}${property.state || ""}`
    : "";
  const cta = getCTA(deal.status);
  const appointmentPropertyLabel = property
    ? [property.title, property.address, [property.neighborhood, property.city, property.state].filter(Boolean).join(", ")]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
      <header className="sticky top-0 z-10 bg-[#fafafa] px-5 pt-8 pb-4">
        <div className="flex items-center gap-3 mb-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate("/portal")}
            className="size-10 shrink-0 rounded-full bg-muted text-muted-foreground"
          >
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-section font-bold text-foreground leading-tight tracking-tight truncate">Minha transação</h1>
              {(deal as any).my_role && (
                <span className="text-micro font-bold px-2 py-1 rounded-full bg-muted text-foreground/80 border border-border whitespace-nowrap">
                  {roleLabel[(deal as any).my_role] ?? (deal as any).my_role}
                </span>
              )}
            </div>
            <p className="text-sm text-muted-foreground mt-0.5 truncate">{displayTitle}</p>
          </div>
        </div>
      </header>

      <section className="px-5 mt-2">
        <div className="flex items-center gap-4 bg-card rounded-3xl border border-border p-4 shadow-sm">
          <div className="w-[60px] h-[60px] rounded-[14px] bg-muted flex items-center justify-center flex-shrink-0 overflow-hidden">
            {((property as any)?.media?.images?.length || property?.image_url) ? (
              <PropertyMediaCarousel
                images={(property as any)?.media?.images}
                fallbackUrl={property?.image_url}
                alt={property?.title || "Imóvel"}
                className="w-full h-full"
                imgClassName="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-border" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-foreground truncate">{displayTitle}</p>
            {cityLine && <p className="text-xs text-muted-foreground mt-0.5 truncate">{cityLine}</p>}
            <div className="flex items-center gap-1.5 mt-2">
              <span className="w-[6px] h-[6px] rounded-full bg-status-ok" />
              <span className="text-caption text-muted-foreground font-medium">Em andamento</span>
            </div>
          </div>
        </div>
      </section>

      <section className="px-5 mt-5">
        <DealStageStepper status={deal.status} />
      </section>

      <section className="px-5 mt-6">
        <DealPartiesSection
          parties={deal.parties}
          signers={deal.signers}
          myPartyId={deal.my_party_id}
          myEmail={user?.email}
          signatureSnapshot={signatureView ?? undefined}
        />
      </section>

      <section className="px-5 mt-8">
        <div className="relative">
          {STAGES.map((stage, i) => {
            const isCompleted = currentIdx >= 0 && i < currentIdx;
            const isCurrent = i === currentIdx;
            const isFuture = currentIdx >= 0 && i > currentIdx;
            const isExpanded = expandedStage === i;
            const subtitle = stageTimestamp(stage.key, deal.history, deal.created_at);

            return (
              <div id={`portal-stage-${stage.key.toLowerCase()}`} key={stage.key} className="relative flex gap-4">
                {i < STAGES.length - 1 && (
                  <div
                    className={clsx("absolute left-[11px] top-8 w-[2px] bottom-[-8px]", isCompleted ? "bg-border" : "bg-muted")}
                  />
                )}

                <div className="relative z-10 flex-shrink-0 mt-1 bg-[#fafafa] py-1">
                  {isCompleted ? (
                    <div className="w-6 h-6 rounded-full bg-foreground flex items-center justify-center">
                      <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
                    </div>
                  ) : isCurrent ? (
                    <div className="w-6 h-6 rounded-full border-2 border-status-ok bg-card flex items-center justify-center">
                      <div className="w-2.5 h-2.5 rounded-full bg-status-ok" />
                    </div>
                  ) : (
                    <div className="w-6 h-6 rounded-full border-2 border-border bg-[#fafafa]" />
                  )}
                </div>

                <div className={clsx("flex-1 pb-6", isFuture && "opacity-50")}>
                  <button onClick={() => setExpandedStage(isExpanded ? null : i)} className="w-full flex items-center justify-between mt-1">
                    <div className="text-left">
                      <p
                        className={clsx(
                          "text-title font-bold tracking-tight",
                          isCurrent ? "text-foreground" : isCompleted ? "text-foreground" : "text-muted-foreground/70",
                        )}
                      >
                        {stage.label}
                      </p>
                      {subtitle && <p className="text-label text-muted-foreground mt-0.5 font-medium">{subtitle}</p>}
                    </div>
                    <ChevronDown
                      className={clsx(
                        "w-4 h-4 text-muted-foreground/60 transition-transform duration-200",
                        isExpanded && "rotate-180",
                      )}
                    />
                  </button>

                  {isExpanded && (
                    <StageDetails
                      stageKey={stage.key}
                      deal={deal}
                      checklist={checklist}
                      appointments={appointments}
                      onUpload={handleUpload}
                      onUpdatePartyFields={updateChecklistPartyFields}
                      onCreateAppointment={() => setScheduleModalOpen(true)}
                      onOpenChat={handleOpenChatDeal}
                      isChatLoading={chatLoadingDeal}
                      onAcceptProposal={handleAcceptProposal}
                      onRejectProposal={handleRejectClick}
                      userEmail={user?.email}
                      isSubmittingProposal={isSubmittingProposal}
                      signatureRealtimeNonce={signatureRealtimeNonce}
                      signatureView={signatureView}
                      appointmentPropertyLabel={appointmentPropertyLabel}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {cta && (
        <section className="px-5 mt-2 mb-6">
          <div className="bg-card border border-border rounded-3xl p-6 shadow-sm">
            <p className="text-title font-bold text-foreground mb-1.5">O que fazer agora</p>
            <p className="text-label text-muted-foreground mb-5 leading-relaxed">{cta.description}</p>
            <Button
              type="button"
              onClick={handlePrimaryAction}
              className="w-full h-11 rounded-xl text-title font-bold bg-status-ok hover:bg-status-ok/90"
            >
              {cta.label}
            </Button>
          </div>
        </section>
      )}

      <AppointmentPickerDialog open={scheduleModalOpen} onOpenChange={setScheduleModalOpen} onSubmit={handleScheduleSubmit} propertyLabel={property?.title} />

      <Dialog open={rejectModalOpen} onOpenChange={setRejectModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Recusar / Contraproposta</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <div className="mb-3">
              <label className="text-xs font-bold text-foreground/80">Valor da contraproposta (opcional)</label>
              <MoneyInput
                withSymbol
                value={rejectCounterValue ?? undefined}
                onChange={(v) => setRejectCounterValue(v ?? null)}
                placeholder="R$ 0,00"
                className="mt-2 w-full h-11 rounded-xl border border-border px-3 text-sm outline-none bg-card"
              />
            </div>
            <Textarea
              placeholder="Digite o motivo ou sua contraproposta..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="min-h-[100px]"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectModalOpen(false)} disabled={isSubmittingProposal}>
              Cancelar
            </Button>
            <Button onClick={handleRejectConfirm} disabled={isSubmittingProposal}>
              {isSubmittingProposal ? "Enviando..." : "Enviar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="h-4" />
    </div>
  );
}

function StageDetails({
  stageKey,
  deal,
  checklist,
  appointments,
  onUpload,
  onUpdatePartyFields,
  onCreateAppointment,
  onOpenChat,
  isChatLoading,
  onAcceptProposal,
  onRejectProposal,
  userEmail,
  isSubmittingProposal,
  signatureRealtimeNonce,
  signatureView,
  appointmentPropertyLabel,
}: {
  stageKey: DealStatus;
  deal: DealDTO;
  checklist: ChecklistItemDTO[];
  appointments: PortalAppointment[];
  onUpload: (id: string, file: File) => void;
  onUpdatePartyFields: (id: string, req: PortalPartyFieldsUpdateRequest) => Promise<void>;
  onCreateAppointment: () => void;
  onOpenChat: () => void;
  isChatLoading: boolean;
  onAcceptProposal: (id: string) => void;
  onRejectProposal: (id: string) => void;
  userEmail?: string;
  isSubmittingProposal: boolean;
  signatureRealtimeNonce?: number;
  signatureView?: PortalSignatureView | null;
  appointmentPropertyLabel?: string;
}) {
  if (stageKey === "NEGOTIATION") {
    const statusConfig: Record<string, string> = {
      Agendado: "bg-muted text-muted-foreground",
      Confirmado: "bg-status-ok-soft text-status-ok",
      Concluido: "bg-status-info-soft text-status-info",
      "Concluído": "bg-status-info-soft text-status-info",
      Cancelado: "bg-status-critical-soft text-status-critical",
      Reagendado: "bg-status-warning-soft text-status-warning",
      Pendente: "bg-muted text-muted-foreground",
    };
    return (
      <div className="mt-3 p-4 bg-muted/50 border border-border rounded-2xl">
        <p className="text-label text-muted-foreground mb-3">Sua transação iniciou. Abaixo você pode conferir as visitas agendadas.</p>
        <div className="grid grid-cols-2 gap-2 mb-3">
          <Button
            onClick={onCreateAppointment}
            className="h-10 rounded-xl bg-status-ok hover:bg-status-ok/90 text-white font-semibold text-sm"
          >
            <CalendarDays className="w-4 h-4" /> Agendar visita
          </Button>
          <Button
            onClick={onOpenChat}
            disabled={isChatLoading}
            className="h-10 rounded-xl bg-primary hover:bg-primary-600 text-white font-semibold text-sm"
          >
            {isChatLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageSquareText className="w-4 h-4" />} Falar com corretor
          </Button>
        </div>
        {appointments && appointments.length > 0 ? (
          <div className="space-y-2">
            {appointments.map((appt) => (
              <div key={appt.id} className="flex items-start gap-3 p-3 bg-card border border-border rounded-xl shadow-sm">
                <div className="w-10 h-10 rounded-full bg-status-ok-soft flex items-center justify-center text-status-ok flex-shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-foreground">{appt.title || "Visita Agendada"}</p>
                  <p className="text-xs text-muted-foreground">
                    {appt.date} · {appt.time}
                  </p>
                  {(appt.property || appointmentPropertyLabel) && (
                    <p className="text-xs text-muted-foreground mt-1 truncate">{appt.property || appointmentPropertyLabel}</p>
                  )}
                </div>
                <span
                  className={clsx(
                    "px-2 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap",
                    statusConfig[appt.status] || "bg-muted text-muted-foreground",
                  )}
                >
                  {appt.status}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-label text-muted-foreground italic">Nenhuma visita agendada.</p>
        )}
      </div>
    );
  }

  if (stageKey === "PROPOSAL") {
    const latestProposal = deal.proposals && deal.proposals.length > 0 ? deal.proposals[deal.proposals.length - 1] : null;
    const proposals = deal.proposals || [];
    const proposalStatusConfig = {
      DRAFT: { label: "Rascunho", className: "bg-muted text-foreground/80" },
      SENT: { label: "Enviada", className: "bg-status-info-soft text-status-info" },
      ACCEPTED: { label: "Aceita", className: "bg-status-ok-soft text-status-ok" },
      REJECTED: { label: "Rejeitada", className: "bg-status-critical-soft text-status-critical" },
      COUNTER_OFFER: { label: "Contraproposta", className: "bg-status-warning-soft text-status-warning" },
    } as const;

    return (
      <div className="mt-3 p-4 bg-muted/50 border border-border rounded-2xl">
        {latestProposal ? (
          <div className="bg-card border border-border rounded-xl p-4 shadow-sm">
            <h4 className="text-sm font-bold text-foreground mb-2">Proposta Atual</h4>
            <div className="space-y-1 mb-4">
              <p className="text-label text-muted-foreground flex justify-between">
                <span>Valor:</span>
                <span className="font-semibold text-foreground">
                  {latestProposal.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                </span>
              </p>
              <p className="text-label text-muted-foreground flex justify-between">
                <span>Pagamento:</span>
                <span className="font-semibold text-foreground">{latestProposal.payment_method}</span>
              </p>
              <p className="text-label text-muted-foreground flex justify-between">
                <span>Status:</span>
                <span
                  className={clsx(
                    "text-caption font-bold px-2 py-0.5 rounded",
                    proposalStatusConfig[latestProposal.status]?.className ?? "bg-muted text-foreground/80",
                  )}
                >
                  {proposalStatusConfig[latestProposal.status]?.label ?? latestProposal.status}
                </span>
              </p>
              {latestProposal.status === "COUNTER_OFFER" && latestProposal.counter_value != null && (
                <p className="text-label text-muted-foreground flex justify-between">
                  <span>Contraproposta:</span>
                  <span className="font-semibold text-status-warning">
                    {latestProposal.counter_value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                  </span>
                </p>
              )}
              {latestProposal.notes && (
                <p className="text-xs text-muted-foreground mt-2 bg-muted/50 p-2 rounded-lg italic">"{latestProposal.notes}"</p>
              )}
            </div>

            {latestProposal.status === "ACCEPTED" ? (
              <div className="p-3 rounded-xl bg-status-ok-soft text-status-ok text-label font-semibold">
                Proposta aceita. A equipe foi notificada.
              </div>
            ) : latestProposal.status === "REJECTED" ? (
              <div className="p-3 rounded-xl bg-status-critical-soft text-status-critical text-label font-semibold">
                Proposta rejeitada. A equipe foi notificada.
              </div>
            ) : latestProposal.status === "SENT" || latestProposal.status === "COUNTER_OFFER" ? (
              <div className="flex gap-2">
                <Button
                  onClick={() => onAcceptProposal(latestProposal.id)}
                  disabled={isSubmittingProposal}
                  className="flex-1 h-10 text-label font-bold text-white bg-status-ok rounded-lg hover:bg-status-ok/90 transition-colors"
                >
                  {isSubmittingProposal ? "Aguarde..." : "Aceitar"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => onRejectProposal(latestProposal.id)}
                  disabled={isSubmittingProposal}
                  className="flex-1 h-10 text-label font-bold text-foreground/80 rounded-lg border-border hover:bg-muted/50 transition-colors"
                >
                  Contraproposta
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-label text-muted-foreground">Aguardando o envio da primeira proposta.</p>
        )}

        {proposals.length > 0 && (
          <div className="mt-3 space-y-2">
            <p className="text-xs font-bold text-foreground/80">Histórico</p>
            <div className="space-y-2">
              {proposals
                .slice()
                .reverse()
                .map((p, idx) => (
                  <div key={p.id ?? idx} className="bg-card border border-border rounded-xl p-3 shadow-sm">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-label font-bold text-foreground">
                        {p.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                      </p>
                      <span
                        className={clsx(
                          "text-caption font-bold px-2 py-0.5 rounded",
                          proposalStatusConfig[p.status]?.className ?? "bg-muted text-foreground/80",
                        )}
                      >
                        {proposalStatusConfig[p.status]?.label ?? p.status}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {p.payment_method} · {formatDate(p.created_at)}
                    </p>
                    {p.status === "COUNTER_OFFER" && p.counter_value != null && (
                      <p className="text-xs font-semibold text-status-warning mt-1">
                        Contraproposta: {p.counter_value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                      </p>
                    )}
                    {p.notes && <p className="text-xs text-muted-foreground mt-1 italic">"{p.notes}"</p>}
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (stageKey === "ANALYSIS") {
    const myPartyId = deal.my_party_id;
    const relevantItems = checklist
      .filter((c) => c.category === "financeiro" || c.category === "pessoal" || c.category === "imovel" || c.category === "juridico" || c.category === "outros")
      .filter((c) => !c.party_id || !myPartyId || c.party_id === myPartyId);
    if (relevantItems.length === 0) {
      return (
        <div className="mt-3 p-3 bg-muted/50 rounded-2xl">
          <p className="text-label text-muted-foreground">
            {deal.due_diligence?.status === "APPROVED"
              ? "Análise aprovada com sucesso."
              : deal.due_diligence?.score_serasa
                ? `Score Serasa: ${deal.due_diligence.score_serasa}`
                : "Aguardando documentos para iniciar a análise."}
          </p>
        </div>
      );
    }
    return (
      <div className="mt-3 space-y-2">
        {relevantItems.map((item) => (
          <ChecklistRow key={item.id} item={item} onUpload={onUpload} onUpdatePartyFields={onUpdatePartyFields} dealParties={deal.parties} />
        ))}
      </div>
    );
  }

  if (stageKey === "CONTRACT") {
    if (deal.status !== "CONTRACT" && deal.status !== "CONVERTED") {
      return (
        <div className="mt-3 p-3 bg-muted/50 rounded-2xl">
          <p className="text-label text-muted-foreground">O contrato será gerado após a aprovação da análise.</p>
        </div>
      );
    }

    const mySignerInfo = deal.signers?.find((s) => s.email === userEmail);

    return (
      <div className="mt-3 p-4 bg-muted/50 border border-border rounded-2xl space-y-4">
        <p className="text-label text-muted-foreground">O contrato está pronto para assinatura digital.</p>

        {mySignerInfo && (
          <ClientSignaturePanel dealId={deal.id} userEmail={userEmail} mySignerInfo={mySignerInfo} realtimeNonce={signatureRealtimeNonce} />
        )}

        <DealSignersList signers={deal.signers} myEmail={userEmail} signatureSnapshot={signatureView ?? undefined} />
      </div>
    );
  }

  const historyEntry = deal.history?.slice().reverse().find((h) => h.status === stageKey);
  if (historyEntry?.notes) {
    return (
      <div className="mt-3 p-3 bg-muted/50 rounded-2xl">
        <p className="text-label text-muted-foreground">{historyEntry.notes}</p>
      </div>
    );
  }

  return null;
}

function RequiredMark({ on }: { on?: boolean }) {
  return on ? <span className="text-status-critical"> *</span> : null;
}

function ChecklistRow({
  item,
  onUpload,
  onUpdatePartyFields,
  dealParties,
}: {
  item: ChecklistItemDTO;
  onUpload: (id: string, file: File) => void;
  onUpdatePartyFields: (id: string, req: PortalPartyFieldsUpdateRequest) => Promise<void>;
  dealParties?: DealDTO["parties"];
}) {
  const [viewerOpen, setViewerOpen] = useState(false);
  const [isSavingFields, setIsSavingFields] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const viewerUrl = useMemo(() => {
    if (!item.file_url) return "";
    return withGatewayToken(toGatewayUrl(item.file_url), getPortalAccessToken());
  }, [item.file_url]);

  const partyId = item.party_id;
  const myParty = useMemo(() => (dealParties || []).find((p) => p.id === partyId), [dealParties, partyId]);
  // Memoizado: `item.requested_fields ?? []` cria um array NOVO a cada render
  // e, como `customFields` e o effect de seed dependem dele, o formulário
  // re-seedava os campos a cada tecla — apagando o que o cliente digitava.
  const requestedFields = useMemo(() => item.requested_fields ?? [], [item.requested_fields]);
  const baseField = (key: string) => requestedFields.find((f) => (f.key ?? "").trim() === key);
  const fullNameField = baseField("full_name");
  const cpfField = baseField("cpf");
  const birthField = baseField("birth_date");
  const phoneField = baseField("phone");
  const isFormOnly = item.request_mode === "form";
  const customFields = useMemo(
    () =>
      requestedFields.filter((f) => {
        const k = (f.key ?? "").trim();
        return k !== "full_name" && k !== "cpf" && k !== "birth_date" && k !== "phone";
      }),
    [requestedFields],
  );

  const [fullName, setFullName] = useState("");
  const [cpf, setCpf] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [phone, setPhone] = useState("");
  const [customValues, setCustomValues] = useState<Record<string, string>>({});

  useEffect(() => {
    setFullName(myParty?.name ?? "");
    setCpf(parseCpfCnpj(myParty?.document ?? ""));
    setBirthDate(myParty?.birth_date ?? "");
    setPhone(myParty?.phone ?? "");
    const seed: Record<string, string> = {};
    for (const f of customFields) {
      const key = (f.key ?? "").trim();
      if (!key) continue;
      seed[key] = myParty?.custom_fields?.[key] ?? "";
    }
    setCustomValues(seed);
    setFieldErrors({});
  }, [myParty?.name, myParty?.document, myParty?.birth_date, myParty?.phone, myParty?.custom_fields, customFields]);

  const requiresField = (f?: { required?: boolean }) => !!f?.required;
  const isFilled = (v: string) => v.trim() !== "";

  // Labels dos campos obrigatórios ainda NÃO salvos na parte. Baseia-se na
  // parte PERSISTIDA (myParty), não no formulário — preserva a semântica
  // "salvar antes de enviar" e evita 422 no backend.
  const missingRequiredPersistedLabels = (): string[] => {
    const labels: string[] = [];
    if (fullNameField && requiresField(fullNameField) && !isFilled(myParty?.name ?? "")) labels.push("Nome completo");
    if (cpfField && requiresField(cpfField) && !isFilled(myParty?.document ?? "")) labels.push(cpfField.label || "CPF");
    if (birthField && requiresField(birthField) && !isFilled(myParty?.birth_date ?? "")) labels.push("Data de nascimento");
    if (phoneField && requiresField(phoneField) && !isFilled(myParty?.phone ?? "")) labels.push(phoneField.label || "Telefone/WhatsApp");
    for (const f of customFields) {
      const key = (f.key ?? "").trim();
      if (!key) continue;
      if (requiresField(f) && !isFilled(myParty?.custom_fields?.[key] ?? "")) labels.push(f.label || key);
    }
    return labels;
  };

  // Valida o formulário e devolve erros por campo (chave do campo → mensagem).
  const validateForm = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (fullNameField && requiresField(fullNameField) && !isFilled(fullName)) errs.full_name = "Campo obrigatório";
    if (cpfField) {
      if (requiresField(cpfField) && !isFilled(cpf)) errs.cpf = "Campo obrigatório";
      else if (isFilled(cpf) && !isValidCpfCnpj(cpf)) errs.cpf = "CPF/CNPJ inválido";
    }
    if (birthField && requiresField(birthField) && !isFilled(birthDate)) errs.birth_date = "Campo obrigatório";
    if (phoneField && requiresField(phoneField) && !isFilled(phone)) errs.phone = "Campo obrigatório";
    for (const f of customFields) {
      const key = (f.key ?? "").trim();
      if (!key) continue;
      if (requiresField(f) && !isFilled(customValues[key] ?? "")) errs[key] = "Campo obrigatório";
    }
    return errs;
  };

  const cpfInvalid = !!cpfField && isFilled(cpf) && !isValidCpfCnpj(cpf);
  const missingLabels = missingRequiredPersistedLabels();
  const canUpload = requestedFields.length === 0 || missingLabels.length === 0;
  const showFields = requestedFields.length > 0 && item.party_id;
  const hasRequired = requestedFields.some((f) => requiresField(f));

  const inputClass = (hasError?: boolean) =>
    clsx(
      "w-full px-3 py-2 bg-card border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary",
      hasError ? "border-status-critical" : "border-border",
    );

  const handleSaveFields = async () => {
    if (!item.party_id) return;
    const errs = validateForm();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setIsSavingFields(true);
    try {
      await onUpdatePartyFields(item.id, {
        name: fullName.trim() || undefined,
        document: parseCpfCnpj(cpf) || undefined,
        birth_date: birthDate.trim() || undefined,
        phone: phone.trim() || undefined,
        custom_fields: customValues,
      });
      toast.success(isFormOnly ? "Dados enviados — não é necessário anexar arquivo." : "Dados atualizados.");
    } catch {
      toast.error("Não foi possível salvar os dados.");
    } finally {
      setIsSavingFields(false);
    }
  };

  return (
    <div className="bg-card border border-border rounded-2xl p-4 flex flex-col gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <div className="mt-0.5">
          {item.status === "APPROVED" && <CheckCircle2 className="w-5 h-5 text-status-ok flex-shrink-0" />}
          {item.status === "UPLOADED" && <Clock className="w-5 h-5 text-status-warning flex-shrink-0" />}
          {item.status === "PENDING" && <FileText className="w-5 h-5 text-muted-foreground/70 flex-shrink-0" />}
          {item.status === "REJECTED" && <XCircle className="w-5 h-5 text-status-critical flex-shrink-0" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-foreground leading-snug">{item.name}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {CHECKLIST_CATEGORY_LABELS[item.category as keyof typeof CHECKLIST_CATEGORY_LABELS] || item.category}
          </p>
          {item.status === "REJECTED" && item.rejection_reason && (
            <p className="text-xs text-status-critical mt-1 font-medium">Recusado: {item.rejection_reason}</p>
          )}
          {(item.status === "APPROVED" || item.status === "UPLOADED") && item.file_url && (
            <>
              <Button
                type="button"
                variant="link"
                size="sm"
                onClick={() => setViewerOpen(true)}
                className="mt-2 h-auto p-0 text-xs font-bold text-status-ok hover:text-status-ok"
              >
                Visualizar documento enviado
              </Button>
              {viewerUrl && (
                <DocumentViewerDialog
                  open={viewerOpen}
                  onOpenChange={setViewerOpen}
                  url={viewerUrl}
                  title={item.name}
                  contentType={item.content_type || null}
                />
              )}
            </>
          )}
        </div>
      </div>

      {showFields && (
        <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-3">
          <div>
            <p className="text-xs font-bold text-foreground/80">
              {isFormOnly ? "Preencha os dados para enviar (sem anexo)" : "Preencha os dados antes de enviar"}
            </p>
            {hasRequired && (
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Campos com <span className="text-status-critical">*</span> são obrigatórios.
              </p>
            )}
          </div>
          {fullNameField && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-foreground">
                Nome completo<RequiredMark on={requiresField(fullNameField)} />
              </label>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className={inputClass(!!fieldErrors.full_name)}
                placeholder="Digite o nome completo"
              />
              {fieldErrors.full_name && (
                <p className="text-xs text-status-critical font-medium">{fieldErrors.full_name}</p>
              )}
            </div>
          )}
          {cpfField && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-foreground">
                {cpfField.label || "CPF"}<RequiredMark on={requiresField(cpfField)} />
              </label>
              <DocumentInput
                value={cpf}
                onChange={setCpf}
                className={inputClass(!!fieldErrors.cpf || cpfInvalid)}
                placeholder="Digite o CPF ou CNPJ"
              />
              {(fieldErrors.cpf || cpfInvalid) && (
                <p className="text-xs text-status-critical font-medium">{fieldErrors.cpf || "CPF/CNPJ inválido"}</p>
              )}
            </div>
          )}
          {birthField && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-foreground">
                Data de nascimento<RequiredMark on={requiresField(birthField)} />
              </label>
              <input
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className={inputClass(!!fieldErrors.birth_date)}
              />
              {fieldErrors.birth_date && (
                <p className="text-xs text-status-critical font-medium">{fieldErrors.birth_date}</p>
              )}
            </div>
          )}
          {phoneField && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-foreground">
                {phoneField.label || "Telefone/WhatsApp"}<RequiredMark on={requiresField(phoneField)} />
              </label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={inputClass(!!fieldErrors.phone)}
                placeholder="Digite o telefone/WhatsApp"
              />
              {fieldErrors.phone && (
                <p className="text-xs text-status-critical font-medium">{fieldErrors.phone}</p>
              )}
            </div>
          )}
          {customFields.map((f) => {
            const key = (f.key ?? "").trim();
            if (!key) return null;
            const inputType =
              (f.type ?? "text").trim() === "date"
                ? "date"
                : (f.type ?? "text").trim() === "number"
                  ? "number"
                  : "text";
            return (
              <div key={key} className="space-y-1">
                <label className="text-xs font-bold text-foreground">
                  {f.label || key}<RequiredMark on={requiresField(f)} />
                </label>
                <input
                  type={inputType}
                  value={customValues[key] ?? ""}
                  onChange={(e) => setCustomValues((prev) => ({ ...prev, [key]: e.target.value }))}
                  className={inputClass(!!fieldErrors[key])}
                  placeholder={`Digite ${f.label || key}`}
                />
                {fieldErrors[key] && <p className="text-xs text-status-critical font-medium">{fieldErrors[key]}</p>}
              </div>
            );
          })}
          <div className="flex justify-end">
            <Button type="button" size="sm" onClick={handleSaveFields} disabled={isSavingFields || !item.party_id}>
              {isSavingFields ? "Salvando..." : isFormOnly ? "Enviar dados (sem anexo)" : "Salvar dados"}
            </Button>
          </div>
        </div>
      )}

      {isFormOnly ? (
        (item.status === "UPLOADED" && (
          <p className="text-xs text-status-ok font-medium">
            ✓ Dados enviados sem anexo — aguardando verificação da imobiliária.
          </p>
        ))
      ) : (
        (item.status === "PENDING" || item.status === "REJECTED" || item.status === "UPLOADED") && (
          <div className="space-y-2">
            {!canUpload && (
              <div className="rounded-lg border border-status-warning/30 bg-status-warning-soft px-3 py-2">
                <p className="text-xs text-status-warning font-medium">
                  Para enviar o arquivo, preencha e salve {missingLabels.length === 1 ? "o campo" : "os campos"}: {missingLabels.join(", ")}.
                </p>
              </div>
            )}
            <FileDropzone
              className="mt-1"
              currentFile={item.status === "UPLOADED" && item.file_url ? { name: item.name, url: toGatewayUrl(item.file_url) } : null}
              disabled={!canUpload}
              onUpload={async (file) => onUpload(item.id, file)}
            />
          </div>
        )
      )}
    </div>
  );
}

function ClientSignaturePanel({
  dealId,
  mySignerInfo,
  realtimeNonce,
}: {
  dealId: string;
  userEmail?: string;
  mySignerInfo: { role?: string; status?: string };
  realtimeNonce?: number;
}) {
  const [view, setView] = useState<PortalSignatureView | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [contractViewerOpen, setContractViewerOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const v = await portalService.getDealSignature(dealId);
        if (!cancelled) setView(v);
      } catch {
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [dealId, refreshNonce, realtimeNonce]);

  const role = view?.my_signer?.role ?? mySignerInfo.role ?? "";
  const myStatus = view?.my_signer?.status ?? mySignerInfo.status ?? "PENDING";
  const signerKey = view?.my_signer?.request_signature_key;
  const alreadySigned = myStatus === "SIGNED";
  const otherSigners = view?.other_signers ?? [];

  return (
    <div className="bg-card border border-border rounded-xl p-4 shadow-sm">
      <h4 className="text-sm font-bold text-foreground mb-1">Sua Assinatura</h4>
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs text-muted-foreground capitalize">Papel: {role}</span>
        <SignatureStatusBadge kind="signer" size="sm" status={myStatus} />
      </div>

      {loading ? (
        <p className="text-xs text-muted-foreground">Carregando informações da assinatura…</p>
      ) : !view?.has_envelope ? (
        <p className="text-xs text-muted-foreground">
          O contrato ainda não foi enviado para assinatura. Você será notificado assim que estiver disponível.
        </p>
      ) : alreadySigned ? (
        (() => {
          const pendingOthers = otherSigners.filter((s) => s.status !== "SIGNED");
          const allDone = pendingOthers.length === 0;
          const summary =
            otherSigners.length === 0
              ? "Sua assinatura foi registrada. O contrato foi finalizado."
              : allDone
                ? `Sua assinatura foi registrada. Contrato finalizado (${view.signed_count}/${view.total_count}).`
                : `Sua assinatura foi registrada. Aguardando ${pendingOthers.length} de ${view.total_count} assinatura(s):`;
          return (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">{summary}</p>
              {otherSigners.length > 0 && (
                <ul className="space-y-1">
                  {otherSigners.map((s) => (
                    <li key={s.signer_id} className="flex items-center justify-between text-xs">
                      <span className="truncate">
                        <span className="font-medium text-foreground">{s.name}</span>
                        {s.role && <span className="text-muted-foreground"> · {s.role}</span>}
                      </span>
                      <SignatureStatusBadge kind="signer" size="sm" status={s.status} />
                    </li>
                  ))}
                </ul>
              )}
              {view.signed_document_url && (
                <>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => setContractViewerOpen(true)}
                      className="inline-flex items-center gap-2 px-3 py-2 bg-card border border-border rounded-lg text-xs font-bold text-foreground hover:bg-muted transition-colors"
                    >
                      <Eye className="w-4 h-4" /> Visualizar contrato assinado
                    </button>
                    <a
                      href={view.signed_document_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-3 py-2 bg-card border border-border rounded-lg text-xs font-bold text-foreground hover:bg-muted transition-colors"
                    >
                      <Download className="w-4 h-4" /> Baixar
                    </a>
                  </div>
                  <DocumentViewerDialog
                    open={contractViewerOpen}
                    onOpenChange={setContractViewerOpen}
                    url={view.signed_document_url}
                    title="Contrato assinado"
                    contentType="application/pdf"
                  />
                </>
              )}
            </div>
          );
        })()
      ) : !signerKey ? (
        <p className="text-xs text-muted-foreground">
          Estamos finalizando a preparação do envelope. Atualize esta página em alguns segundos.
          <Button
            variant="link"
            onClick={() => setRefreshNonce((n) => n + 1)}
            className="ml-2 h-auto p-0 align-baseline text-foreground underline"
          >
            Atualizar agora
          </Button>
        </p>
      ) : (
        <div>
          {otherSigners.length > 0 && (
            <p className="mb-2 text-xs text-muted-foreground">
              Progresso: {view.signed_count} de {view.total_count} assinatura(s).
            </p>
          )}
          <ClicksignWidget
            signerKey={signerKey}
            environment={view.environment === "production" ? "production" : "sandbox"}
            onSigned={() => {
              toast.success("Assinatura registrada! Aguardando os demais signatários.");
              setRefreshNonce((n) => n + 1);
            }}
            onClose={() => setRefreshNonce((n) => n + 1)}
          />
        </div>
      )}
    </div>
  );
}
