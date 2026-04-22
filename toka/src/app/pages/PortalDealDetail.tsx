import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router";
import { portalService, PortalAppointment, PortalPropertySummary } from "../services/portal.service";
import { DealDTO, DealStatus, DealHistory, ChecklistItemDTO } from "../services/deal.service";
import { ArrowLeft, CheckCircle2, ChevronDown, Upload, FileText, XCircle, Clock, Check } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { format as formatDateFns } from "date-fns";
import { CHECKLIST_CATEGORY_LABELS } from "../data";
import { PropertyMediaCarousel } from "../components/portal/PropertyMediaCarousel";
import { getPortalAccessToken } from "../services/portal-api";
import { usePortalWebSocket } from "../hooks/usePortalWebSocket";
import { toGatewayUrl } from "../services/api";

import { usePortalAuth } from "../context/PortalAuthContext";
import { usePortalDeals } from "../context/PortalDealsContext";
import { AppointmentPickerDialog } from "../components/portal/AppointmentPickerDialog";
import { Skeleton } from "../components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../components/ui/dialog";
import { Textarea } from "../components/ui/textarea";
import { Button } from "../components/ui/button";
import { FileDropzone } from "../components/portal/FileDropzone";
import { DocumentViewerDialog } from "../components/DocumentViewerDialog";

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

function stageTimestamp(
  stage: DealStatus,
  history: DealHistory[] | undefined,
  createdAt: string
): string | null {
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
      return { label: "Assinar contrato", description: "Assine o contrato digitalmente para avançar para a próxima etapa." };
    case "ANALYSIS":
      return { label: "Enviar documentos", description: "Envie os documentos solicitados para avançar na análise." };
    case "PROPOSAL":
      return { label: "Acompanhar proposta", description: "Acompanhe o andamento da proposta e envie contraproposta se necessário." };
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

  useEffect(() => {
    if (!id) return;
    const unsubscribe = onMessage((type, payload) => {
      if (type === "proposal_update" && payload?.deal_id === id) {
        invalidateDeal(id);
      }
    });
    return unsubscribe;
  }, [onMessage, id, invalidateDeal]);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    (async () => {
      try {
        const [dealRes, propRes, checklistRes, apptRes] = await Promise.allSettled([
          fetchDeal(id),
          portalService.getDealProperty(id),
          portalService.getDealChecklist(id),
          portalService.getDealAppointments(id),
        ]);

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
        setLoading(false);
      }
    })();
  }, [fetchDeal, id, navigate, updateDeal]);

  useEffect(() => {
    if (deal) {
      const idx = STAGES.findIndex((s) => s.key === deal.status);
      if (idx >= 0) setExpandedStage(idx);
    }
  }, [deal?.status]);

  const handleUpload = useCallback(
    async (itemId: string, file: File) => {
      if (!id) return;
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
              : it
          )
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
              : it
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
        toast.error("Erro ao enviar documento.");
      }
    },
    [id, invalidateDeal, updateDeal]
  );

  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectCounterValue, setRejectCounterValue] = useState("");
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
    setRejectCounterValue("");
    setRejectModalOpen(true);
  };

  const handleRejectConfirm = async () => {
    if (!id || !selectedProposalId) return;
    if (!rejectReason.trim()) {
      toast.error("O motivo é obrigatório.");
      return;
    }
    let counterValue: number | undefined;
    if (rejectCounterValue.trim()) {
      const normalized = rejectCounterValue
        .trim()
        .replace(/\s/g, "")
        .replace(/[Rr]\$/g, "")
        .replace(/\./g, "")
        .replace(",", ".");
      const n = Number(normalized);
      if (!Number.isFinite(n) || n <= 0) {
        toast.error("Informe um valor válido para a contraproposta.");
        return;
      }
      counterValue = n;
    }
    try {
      setIsSubmittingProposal(true);
      await portalService.rejectProposal(id, selectedProposalId, rejectReason, counterValue);
      toast.success("Contraproposta enviada com sucesso.");
      const nextStatus = counterValue != null ? "COUNTER_OFFER" : "REJECTED";
      updateDeal(id, (prev) => ({
        ...prev,
        proposals: (prev.proposals || []).map((p) =>
          p.id === selectedProposalId ? { ...p, status: nextStatus, notes: rejectReason, counter_value: counterValue } : p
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

  const handleScheduleSubmit = useCallback(async (data: { date: Date; startTime: string; endTime: string; note?: string }) => {
    if (!id) return;
    try {
      const dateStr = formatDateFns(data.date, "yyyy-MM-dd");
      await portalService.createDealAppointment(id, {
        title: "Visita",
        type: "VISIT",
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
  }, [id, invalidateDeal]);

  const currentIdx = useMemo(() => {
    if (!deal) return -1;
    return STAGES.findIndex((s) => s.key === deal.status);
  }, [deal]);

  if (loading) {
    return (
      <div className="flex flex-col gap-3 p-5 min-h-[60vh]">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
      </div>
    );
  }

  if (!deal) {
    return null;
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

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">

      <header className="sticky top-0 z-10 bg-[#fafafa] px-5 pt-8 pb-4">
        <div className="flex items-center gap-3 mb-3">
          <button
            onClick={() => navigate("/portal")}
            className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 transition-colors hover:bg-slate-200 flex-shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-[22px] font-bold text-slate-800 leading-tight tracking-tight truncate">Minha transação</h1>
              {(deal as any).my_role && (
                <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
                  {roleLabel[(deal as any).my_role] ?? (deal as any).my_role}
                </span>
              )}
            </div>
            <p className="text-[14px] text-slate-500 mt-0.5 truncate">{displayTitle}</p>
          </div>
        </div>
      </header>

      <section className="px-5 mt-2">
        <div className="flex items-center gap-4 bg-white rounded-3xl border border-slate-100 p-4 shadow-sm">
          <div className="w-[60px] h-[60px] rounded-[14px] bg-slate-100 flex items-center justify-center flex-shrink-0 overflow-hidden">
            {((property as any)?.media?.images?.length || property?.image_url) ? (
              <PropertyMediaCarousel
                images={(property as any)?.media?.images}
                fallbackUrl={property?.image_url}
                alt={property?.title || "Imóvel"}
                className="w-full h-full"
                imgClassName="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-slate-200" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[14px] font-bold text-slate-800 truncate">{displayTitle}</p>
            {cityLine && <p className="text-[12px] text-slate-500 mt-0.5 truncate">{cityLine}</p>}
            <div className="flex items-center gap-1.5 mt-2">
              <span className="w-[6px] h-[6px] rounded-full bg-emerald-500" />
              <span className="text-[11px] text-slate-500 font-medium">Em andamento</span>
            </div>
          </div>
        </div>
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
              <div key={stage.key} className="relative flex gap-4">
                {i < STAGES.length - 1 && (
                  <div
                    className={clsx(
                      "absolute left-[11px] top-8 w-[2px] bottom-[-8px]",
                      isCompleted ? "bg-slate-200" : "bg-slate-100"
                    )}
                  />
                )}

                <div className="relative z-10 flex-shrink-0 mt-1 bg-[#fafafa] py-1">
                  {isCompleted ? (
                    <div className="w-6 h-6 rounded-full bg-slate-800 flex items-center justify-center">
                      <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
                    </div>
                  ) : isCurrent ? (
                    <div className="w-6 h-6 rounded-full border-2 border-emerald-500 bg-white flex items-center justify-center">
                      <div className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    </div>
                  ) : (
                    <div className="w-6 h-6 rounded-full border-2 border-slate-100 bg-[#fafafa]" />
                  )}
                </div>

                <div className={clsx("flex-1 pb-6", isFuture && "opacity-50")}>
                  <button
                    onClick={() => setExpandedStage(isExpanded ? null : i)}
                    className="w-full flex items-center justify-between mt-1"
                  >
                    <div className="text-left">
                      <p
                        className={clsx(
                          "text-[15px] font-bold tracking-tight",
                          isCurrent ? "text-slate-800" : isCompleted ? "text-slate-800" : "text-slate-400"
                        )}
                      >
                        {stage.label}
                      </p>
                      {subtitle && (
                        <p className="text-[13px] text-slate-500 mt-0.5 font-medium">{subtitle}</p>
                      )}
                    </div>
                    <ChevronDown
                      className={clsx(
                        "w-4 h-4 text-slate-300 transition-transform duration-200",
                        isExpanded && "rotate-180"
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
                      onCreateAppointment={() => setScheduleModalOpen(true)}
                      onAcceptProposal={handleAcceptProposal}
                      onRejectProposal={handleRejectClick}
                      userEmail={user?.email}
                      isSubmittingProposal={isSubmittingProposal}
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
          <div className="bg-white border border-slate-100 rounded-3xl p-6 shadow-sm">
            <p className="text-[15px] font-bold text-slate-800 mb-1.5">O que fazer agora</p>
            <p className="text-[13px] text-slate-500 mb-5 leading-relaxed">{cta.description}</p>
            <Button className="w-full h-11 rounded-xl text-[15px] font-bold bg-emerald-500 hover:bg-emerald-600">
              {cta.label}
            </Button>
          </div>
        </section>
      )}

      <AppointmentPickerDialog
        open={scheduleModalOpen}
        onOpenChange={setScheduleModalOpen}
        onSubmit={handleScheduleSubmit}
        propertyLabel={property?.title}
      />

      <Dialog open={rejectModalOpen} onOpenChange={setRejectModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Recusar / Contraproposta</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <div className="mb-3">
              <label className="text-[12px] font-bold text-slate-700">Valor da contraproposta (opcional)</label>
              <input
                value={rejectCounterValue}
                onChange={(e) => setRejectCounterValue(e.target.value)}
                placeholder="R$ 0,00"
                className="mt-2 w-full h-11 rounded-xl border border-slate-200 px-3 text-sm outline-none bg-white"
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
            <Button variant="outline" onClick={() => setRejectModalOpen(false)} disabled={isSubmittingProposal}>Cancelar</Button>
            <Button onClick={handleRejectConfirm} disabled={isSubmittingProposal}>{isSubmittingProposal ? "Enviando..." : "Enviar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="h-4" />
    </div>
  );
}

// ── Expanded stage content ──

function StageDetails({
  stageKey,
  deal,
  checklist,
  appointments,
  onUpload,
  onCreateAppointment,
  onAcceptProposal,
  onRejectProposal,
  userEmail,
  isSubmittingProposal,
}: {
  stageKey: DealStatus;
  deal: DealDTO;
  checklist: ChecklistItemDTO[];
  appointments: PortalAppointment[];
  onUpload: (id: string, file: File) => void;
  onCreateAppointment: () => void;
  onAcceptProposal: (id: string) => void;
  onRejectProposal: (id: string) => void;
  userEmail?: string;
  isSubmittingProposal: boolean;
}) {
  if (stageKey === "NEGOTIATION") {
    return (
      <div className="mt-3 p-4 bg-slate-50 border border-slate-100 rounded-2xl">
        <p className="text-[13px] text-slate-600 mb-3">
          Sua transação iniciou. Abaixo você pode conferir as visitas agendadas.
        </p>
        <Button
          onClick={onCreateAppointment}
          className="w-full mb-3 h-10 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-sm"
        >
          Agendar visita
        </Button>
        {appointments && appointments.length > 0 ? (
          <div className="space-y-2">
            {appointments.map((appt) => (
              <div key={appt.id} className="flex items-center gap-3 p-3 bg-white border border-slate-100 rounded-xl shadow-sm">
                <div className="w-10 h-10 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-600 flex-shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-[14px] font-bold text-slate-800">{appt.title || "Visita Agendada"}</p>
                  <p className="text-[12px] text-slate-500">
                    {appt.date} · {appt.time} — {appt.status}
                  </p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[13px] text-slate-500 italic">Nenhuma visita agendada.</p>
        )}
      </div>
    );
  }

  if (stageKey === "PROPOSAL") {
    const latestProposal = deal.proposals && deal.proposals.length > 0 
      ? deal.proposals[deal.proposals.length - 1] 
      : null;
    const proposals = deal.proposals || [];
    const proposalStatusConfig = {
      DRAFT: { label: "Rascunho", className: "bg-slate-100 text-slate-700" },
      SENT: { label: "Enviada", className: "bg-blue-50 text-blue-700" },
      ACCEPTED: { label: "Aceita", className: "bg-emerald-50 text-emerald-700" },
      REJECTED: { label: "Rejeitada", className: "bg-red-50 text-red-700" },
      COUNTER_OFFER: { label: "Contraproposta", className: "bg-amber-50 text-amber-700" },
    } as const;

    return (
      <div className="mt-3 p-4 bg-slate-50 border border-slate-100 rounded-2xl">
        {latestProposal ? (
          <div className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm">
            <h4 className="text-[14px] font-bold text-slate-800 mb-2">Proposta Atual</h4>
            <div className="space-y-1 mb-4">
              <p className="text-[13px] text-slate-600 flex justify-between">
                <span>Valor:</span>
                <span className="font-semibold text-slate-800">
                  {latestProposal.value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                </span>
              </p>
              <p className="text-[13px] text-slate-600 flex justify-between">
                <span>Pagamento:</span>
                <span className="font-semibold text-slate-800">{latestProposal.payment_method}</span>
              </p>
              <p className="text-[13px] text-slate-600 flex justify-between">
                <span>Status:</span>
                <span
                  className={clsx(
                    "text-[11px] font-bold px-2 py-0.5 rounded",
                    proposalStatusConfig[latestProposal.status]?.className ?? "bg-slate-100 text-slate-700"
                  )}
                >
                  {proposalStatusConfig[latestProposal.status]?.label ?? latestProposal.status}
                </span>
              </p>
              {latestProposal.status === "COUNTER_OFFER" && latestProposal.counter_value != null && (
                <p className="text-[13px] text-slate-600 flex justify-between">
                  <span>Contraproposta:</span>
                  <span className="font-semibold text-amber-700">
                    {latestProposal.counter_value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                  </span>
                </p>
              )}
              {latestProposal.notes && (
                <p className="text-[12px] text-slate-500 mt-2 bg-slate-50 p-2 rounded-lg italic">
                  "{latestProposal.notes}"
                </p>
              )}
            </div>
            
            {latestProposal.status === "ACCEPTED" ? (
              <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-[13px] font-semibold">
                Proposta aceita. A equipe foi notificada.
              </div>
            ) : latestProposal.status === "REJECTED" ? (
              <div className="p-3 rounded-xl bg-red-50 text-red-700 text-[13px] font-semibold">
                Proposta rejeitada. A equipe foi notificada.
              </div>
            ) : latestProposal.status === "SENT" || latestProposal.status === "COUNTER_OFFER" ? (
              <div className="flex gap-2">
                <Button 
                  onClick={() => onAcceptProposal(latestProposal.id)}
                  disabled={isSubmittingProposal}
                  className="flex-1 h-10 text-[13px] font-bold text-white bg-emerald-500 rounded-lg hover:bg-emerald-600 transition-colors"
                >
                  {isSubmittingProposal ? "Aguarde..." : "Aceitar"}
                </Button>
                <Button 
                  variant="outline"
                  onClick={() => onRejectProposal(latestProposal.id)}
                  disabled={isSubmittingProposal}
                  className="flex-1 h-10 text-[13px] font-bold text-slate-700 rounded-lg border-slate-200 hover:bg-slate-50 transition-colors"
                >
                  Contraproposta
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-[13px] text-slate-500">
            Aguardando o envio da primeira proposta.
          </p>
        )}

        {proposals.length > 0 && (
          <div className="mt-3 space-y-2">
            <p className="text-[12px] font-bold text-slate-700">Histórico</p>
            <div className="space-y-2">
              {proposals
                .slice()
                .reverse()
                .map((p, idx) => (
                  <div key={p.id ?? idx} className="bg-white border border-slate-100 rounded-xl p-3 shadow-sm">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[13px] font-bold text-slate-800">
                        {p.value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                      </p>
                      <span
                        className={clsx(
                          "text-[11px] font-bold px-2 py-0.5 rounded",
                          proposalStatusConfig[p.status]?.className ?? "bg-slate-100 text-slate-700"
                        )}
                      >
                        {proposalStatusConfig[p.status]?.label ?? p.status}
                      </span>
                    </div>
                    <p className="text-[12px] text-slate-500 mt-0.5">
                      {p.payment_method} · {formatDate(p.created_at)}
                    </p>
                    {p.status === "COUNTER_OFFER" && p.counter_value != null && (
                      <p className="text-[12px] font-semibold text-amber-700 mt-1">
                        Contraproposta: {p.counter_value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                      </p>
                    )}
                    {p.notes && <p className="text-[12px] text-slate-500 mt-1 italic">"{p.notes}"</p>}
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (stageKey === "ANALYSIS") {
    const relevantItems = checklist.filter(
      (c) => c.category === "financeiro" || c.category === "pessoal" || c.category === "imovel" || c.category === "juridico" || c.category === "outros"
    );
    if (relevantItems.length === 0) {
      return (
        <div className="mt-3 p-3 bg-slate-50 rounded-2xl">
          <p className="text-[13px] text-slate-500">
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
          <ChecklistRow key={item.id} item={item} onUpload={onUpload} />
        ))}
      </div>
    );
  }

  if (stageKey === "CONTRACT") {
    if (deal.status !== "CONTRACT" && deal.status !== "CONVERTED") {
      return (
        <div className="mt-3 p-3 bg-slate-50 rounded-2xl">
          <p className="text-[13px] text-slate-500">
            O contrato será gerado após a aprovação da análise.
          </p>
        </div>
      );
    }

    const mySignerInfo = deal.signers?.find(s => s.email === userEmail);
    const otherSigners = deal.signers?.filter(s => s.email !== userEmail) || [];

    return (
      <div className="mt-3 p-4 bg-slate-50 border border-slate-100 rounded-2xl space-y-4">
        <p className="text-[13px] text-slate-600">
          O contrato está pronto para assinatura digital.
        </p>

        {mySignerInfo && (
          <div className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm">
            <h4 className="text-[14px] font-bold text-slate-800 mb-1">Sua Assinatura</h4>
            <div className="flex items-center justify-between mb-3">
              <span className="text-[12px] text-slate-500 capitalize">Papel: {mySignerInfo.role}</span>
              <span className={clsx(
                "text-[11px] font-bold px-2 py-0.5 rounded",
                mySignerInfo.status === "SIGNED" ? "bg-emerald-50 text-emerald-600" :
                mySignerInfo.status === "REJECTED" ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-600"
              )}>
                {mySignerInfo.status === "SIGNED" ? "Assinado" : 
                 mySignerInfo.status === "REJECTED" ? "Rejeitado" : "Pendente"}
              </span>
            </div>
            
            {mySignerInfo.status === "PENDING" && (
              <button 
                onClick={() => {
                  if (mySignerInfo.signature_url) {
                    window.open(mySignerInfo.signature_url, "_blank", "noopener,noreferrer");
                  } else {
                    toast.info("Link de assinatura ainda não disponível.");
                  }
                }}
                className="w-full py-2.5 text-[13px] font-bold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
              >
                Assinar Documento
              </button>
            )}
          </div>
        )}

        {otherSigners.length > 0 && (
          <div>
            <h4 className="text-[12px] font-bold text-slate-500 uppercase tracking-wider mb-2 ml-1">Outros Assinantes</h4>
            <div className="space-y-2">
              {otherSigners.map(s => (
                <div key={s.id} className="flex items-center justify-between bg-white border border-slate-100 rounded-lg p-3">
                  <div>
                    <p className="text-[13px] font-bold text-slate-800">{s.name}</p>
                    <p className="text-[11px] text-slate-500 capitalize">{s.role}</p>
                  </div>
                  {s.status === "SIGNED" && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                  {s.status === "PENDING" && <Clock className="w-4 h-4 text-amber-500" />}
                  {s.status === "REJECTED" && <XCircle className="w-4 h-4 text-red-500" />}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const historyEntry = deal.history?.slice().reverse().find((h) => h.status === stageKey);
  if (historyEntry?.notes) {
    return (
      <div className="mt-3 p-3 bg-slate-50 rounded-2xl">
        <p className="text-[13px] text-slate-500">{historyEntry.notes}</p>
      </div>
    );
  }

  return null;
}

// ── Checklist item row ──

function ChecklistRow({
  item,
  onUpload,
}: {
  item: ChecklistItemDTO;
  onUpload: (id: string, file: File) => void;
}) {
  const [viewerOpen, setViewerOpen] = useState(false);
  const viewerUrl = useMemo(() => {
    if (!item.file_url) return "";
    return `${toGatewayUrl(item.file_url)}${item.file_url.includes("?") ? "&" : "?"}token=${getPortalAccessToken()}`;
  }, [item.file_url]);

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <div className="mt-0.5">
          {item.status === "APPROVED" && <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />}
          {item.status === "UPLOADED" && <Clock className="w-5 h-5 text-amber-500 flex-shrink-0" />}
          {item.status === "PENDING" && <FileText className="w-5 h-5 text-slate-400 flex-shrink-0" />}
          {item.status === "REJECTED" && <XCircle className="w-5 h-5 text-red-500 flex-shrink-0" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-bold text-slate-800 leading-snug">{item.name}</p>
          <p className="text-[12px] text-slate-500 mt-0.5">
            {CHECKLIST_CATEGORY_LABELS[item.category as keyof typeof CHECKLIST_CATEGORY_LABELS] || item.category}
          </p>
          {item.status === "REJECTED" && item.rejection_reason && (
            <p className="text-[12px] text-red-500 mt-1 font-medium">
              Recusado: {item.rejection_reason}
            </p>
          )}
          {(item.status === "APPROVED" || item.status === "UPLOADED") && item.file_url && (
            <>
              <button
                type="button"
                onClick={() => setViewerOpen(true)}
                className="inline-block mt-2 text-[12px] font-bold text-emerald-600 hover:text-emerald-700 hover:underline"
              >
                Visualizar documento enviado
              </button>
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

      {(item.status === "PENDING" || item.status === "REJECTED" || item.status === "UPLOADED") && (
        <FileDropzone
          className="mt-1"
          currentFile={
            (item.status === "UPLOADED") && item.file_url
              ? { name: item.name, url: toGatewayUrl(item.file_url) }
              : null
          }
          disabled={false}
          onUpload={async (file) => onUpload(item.id, file)}
        />
      )}
    </div>
  );
}
