import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router";
import { portalService, PortalAppointment, PortalPropertySummary } from "../services/portal.service";
import { DealDTO, DealStatus, DealHistory, ChecklistItemDTO } from "../services/deal.service";
import { ArrowLeft, CheckCircle2, ChevronDown, Upload, FileText, XCircle, Clock } from "lucide-react";
import { clsx } from "clsx";
import { Toaster, toast } from "sonner";
import { CHECKLIST_CATEGORY_LABELS } from "../data";
import { toGatewayUrl } from "../services/api";

import { usePortalAuth } from "../context/PortalAuthContext";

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

  const [deal, setDeal] = useState<DealDTO | null>(null);
  const [property, setProperty] = useState<PortalPropertySummary | null>(null);
  const [checklist, setChecklist] = useState<ChecklistItemDTO[]>([]);
  const [appointments, setAppointments] = useState<PortalAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedStage, setExpandedStage] = useState<number | null>(null);
  const { user } = usePortalAuth();

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    (async () => {
      try {
        const [d, p, c, a] = await Promise.all([
          portalService.getDealById(id) as Promise<DealDTO>,
          portalService.getDealProperty(id),
          portalService.getDealChecklist(id),
          portalService.getDealAppointments(id),
        ]);
        setDeal(d);
        setProperty(p);
        setChecklist(Array.isArray(c) ? c : []);
        setAppointments(Array.isArray(a) ? a : []);
      } catch {
        toast.error("Não foi possível carregar o negócio.");
        navigate("/portal");
      } finally {
        setLoading(false);
      }
    })();
  }, [id, navigate]);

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
        await portalService.uploadChecklistItem(id, itemId, file);
        toast.success("Documento enviado com sucesso!");
        const c = await portalService.getDealChecklist(id);
        setChecklist(Array.isArray(c) ? c : []);
      } catch {
        toast.error("Erro ao enviar documento.");
      }
    },
    [id]
  );

  const handleCreateAppointment = useCallback(async () => {
    if (!id) return;
    const date = window.prompt("Qual data para a visita? (AAAA-MM-DD)");
    if (!date) return;
    const time = window.prompt("Qual horário de início? (HH:MM)");
    if (!time) return;
    const endTime = window.prompt("Qual horário de término? (HH:MM)");
    if (!endTime) return;

    try {
      await portalService.createDealAppointment(id, {
        title: "Visita",
        type: "Visita",
        date,
        time,
        end_time: endTime,
      });
      toast.success("Visita solicitada!");
      const a = await portalService.getDealAppointments(id);
      setAppointments(Array.isArray(a) ? a : []);
    } catch {
      toast.error("Não foi possível agendar a visita.");
    }
  }, [id]);

  const currentIdx = useMemo(() => {
    if (!deal) return -1;
    return STAGES.findIndex((s) => s.key === deal.status);
  }, [deal]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-10 h-10 border-4 border-emerald-200 border-t-emerald-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (!deal) {
    return null;
  }

  const displayTitle = property?.address || property?.title || "Minha transação";
  const cityLine = property
    ? `${property.neighborhood || ""}${property.neighborhood ? ", " : ""}${property.city || ""}${property.city ? ", " : ""}${property.state || ""}`
    : "";
  const cta = getCTA(deal.status);

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
      <Toaster position="top-center" richColors />

      <header className="sticky top-0 z-10 bg-[#fafafa] px-5 pt-8 pb-4">
        <div className="flex items-center gap-3 mb-3">
          <button
            onClick={() => navigate("/portal")}
            className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 transition-colors hover:bg-slate-200"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-[24px] font-bold text-slate-800 leading-tight tracking-tight truncate">Minha transação</h1>
            <p className="text-[15px] text-slate-500 mt-0.5 truncate">{displayTitle}</p>
          </div>
        </div>
      </header>

      <section className="px-5 mt-2">
        <div className="flex items-center gap-4 bg-white rounded-[20px] border border-slate-100 p-4 shadow-sm">
          <div className="w-16 h-16 rounded-2xl bg-slate-200 flex items-center justify-center flex-shrink-0 overflow-hidden">
            {property?.image_url ? (
              <img
                src={toGatewayUrl(property.image_url)}
                alt={property.title || "Imóvel"}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-slate-200 to-slate-100" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[15px] font-bold text-slate-800 truncate">{displayTitle}</p>
            {cityLine && <p className="text-[13px] text-slate-500 mt-0.5 truncate">{cityLine}</p>}
            <div className="flex items-center gap-1.5 mt-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span className="text-[12px] text-slate-500 font-medium">Em andamento</span>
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
              <div key={stage.key} className="relative flex gap-5">
                {i < STAGES.length - 1 && (
                  <div
                    className={clsx(
                      "absolute left-[11px] top-8 w-px bottom-[-8px]",
                      isCompleted ? "bg-slate-200" : "bg-slate-100"
                    )}
                  />
                )}

                <div className="relative z-10 flex-shrink-0 mt-1 bg-[#fafafa] py-1">
                  {isCompleted ? (
                    <div className="w-6 h-6 rounded-full bg-slate-800 flex items-center justify-center">
                      <CheckCircle2 className="w-4 h-4 text-white" />
                    </div>
                  ) : isCurrent ? (
                    <div className="w-6 h-6 rounded-full bg-emerald-500 flex items-center justify-center">
                      <div className="w-2 h-2 rounded-full bg-white" />
                    </div>
                  ) : (
                    <div className="w-6 h-6 rounded-full border-2 border-slate-100 bg-[#fafafa]" />
                  )}
                </div>

                <div className={clsx("flex-1 pb-8", isFuture && "opacity-50")}>
                  <button
                    onClick={() => setExpandedStage(isExpanded ? null : i)}
                    className="w-full flex items-center justify-between mt-1"
                  >
                    <div className="text-left">
                      <p
                        className={clsx(
                          "text-[15px] font-bold tracking-tight",
                          isCurrent ? "text-slate-800" : isCompleted ? "text-slate-800" : "text-slate-500"
                        )}
                      >
                        {stage.label}
                      </p>
                      {subtitle && (
                        <p className="text-[13px] text-slate-500 mt-1 font-medium">{subtitle}</p>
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
                    <ExpandedStageContent
                      stageKey={stage.key}
                      deal={deal}
                      checklist={checklist}
                      appointments={appointments}
                      onUpload={handleUpload}
                      onCreateAppointment={handleCreateAppointment}
                      userEmail={user?.email}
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
            <button className="w-full py-3.5 text-white font-bold rounded-xl text-[15px] transition-colors bg-emerald-500 hover:bg-emerald-600">
              {cta.label}
            </button>
          </div>
        </section>
      )}

      <div className="h-4" />
    </div>
  );
}

// ── Expanded stage content ──

function ExpandedStageContent({
  stageKey,
  deal,
  checklist,
  appointments,
  onUpload,
  onCreateAppointment,
  userEmail,
}: {
  stageKey: DealStatus;
  deal: DealDTO;
  checklist: ChecklistItemDTO[];
  appointments: PortalAppointment[];
  onUpload: (id: string, file: File) => void;
  onCreateAppointment: () => void;
  userEmail?: string;
}) {
  if (stageKey === "NEGOTIATION") {
    return (
      <div className="mt-3 p-4 bg-slate-50 border border-slate-100 rounded-2xl">
        <p className="text-[13px] text-slate-600 mb-3">
          Sua transação iniciou. Abaixo você pode conferir as visitas agendadas.
        </p>
        <button
          onClick={onCreateAppointment}
          className="w-full mb-3 h-10 rounded-xl bg-emerald-500 text-white font-semibold text-sm"
        >
          Agendar visita
        </button>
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
                <span>Status:</span>
                <span className="font-semibold text-slate-800">
                  {latestProposal.status === "SENT" ? "Enviada" : 
                   latestProposal.status === "ACCEPTED" ? "Aceita" : 
                   latestProposal.status === "REJECTED" ? "Rejeitada" : 
                   latestProposal.status === "COUNTER_OFFER" ? "Contraproposta" : latestProposal.status}
                </span>
              </p>
              {latestProposal.notes && (
                <p className="text-[12px] text-slate-500 mt-2 bg-slate-50 p-2 rounded-lg italic">
                  "{latestProposal.notes}"
                </p>
              )}
            </div>
            
            {latestProposal.status === "SENT" || latestProposal.status === "COUNTER_OFFER" ? (
              <div className="flex gap-2">
                <button 
                  onClick={async () => {
                    try {
                      await portalService.acceptProposal(deal.id, latestProposal.id);
                      toast.success("Proposta aceita! A imobiliária será notificada.");
                      // Atualizar estado ou recarregar deal aqui
                      window.location.reload();
                    } catch (e) {
                      toast.error("Erro ao aceitar proposta.");
                    }
                  }}
                  className="flex-1 py-2 text-[13px] font-bold text-white bg-emerald-500 rounded-lg hover:bg-emerald-600 transition-colors"
                >
                  Aceitar
                </button>
                <button 
                  onClick={async () => {
                    const reason = window.prompt("Motivo ou contraproposta:");
                    if (reason !== null) {
                      try {
                        await portalService.rejectProposal(deal.id, latestProposal.id, reason);
                        toast.success("Contraproposta enviada com sucesso.");
                        window.location.reload();
                      } catch (e) {
                        toast.error("Erro ao enviar contraproposta.");
                      }
                    }
                  }}
                  className="flex-1 py-2 text-[13px] font-bold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  Contraproposta
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-[13px] text-slate-500">
            Aguardando o envio da primeira proposta.
          </p>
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
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setIsUploading(true);
    try {
      await onUpload(item.id, f);
    } finally {
      setIsUploading(false);
      e.target.value = "";
    }
  };

  return (
    <div className="flex items-center justify-between bg-card border border-border rounded-xl p-3">
      <div className="flex items-center gap-2.5 min-w-0">
        {item.status === "APPROVED" && <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />}
        {item.status === "UPLOADED" && <Clock className="w-4 h-4 text-amber-500 flex-shrink-0" />}
        {item.status === "PENDING" && <FileText className="w-4 h-4 text-slate-400 flex-shrink-0" />}
        {item.status === "REJECTED" && <XCircle className="w-4 h-4 text-red-500 flex-shrink-0" />}
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground truncate">{item.name}</p>
          <p className="text-[10px] text-muted-foreground">
            {CHECKLIST_CATEGORY_LABELS[item.category as keyof typeof CHECKLIST_CATEGORY_LABELS] || item.category}
          </p>
          {item.status === "REJECTED" && item.rejection_reason && (
            <p className="text-[10px] text-red-500 mt-0.5 font-medium line-clamp-2">
              Recusado: {item.rejection_reason}
            </p>
          )}
        </div>
      </div>
      <div className="flex items-center gap-3">
        {item.status === "UPLOADED" && item.file_url && (
          <a
            href={toGatewayUrl(item.file_url)}
            target="_blank"
            rel="noreferrer"
            className="text-[11px] font-bold text-slate-600 hover:text-slate-800"
          >
            Ver arquivo
          </a>
        )}
        {(item.status === "PENDING" || item.status === "REJECTED") && (
          <>
            <input
              ref={inputRef}
              type="file"
              className="hidden"
              onChange={handleFileChange}
              disabled={isUploading}
            />
            <button
              onClick={() => inputRef.current?.click()}
              disabled={isUploading}
              className={clsx(
                "flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg transition-colors",
                isUploading 
                  ? "bg-slate-100 text-slate-400 cursor-not-allowed" 
                  : "bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
              )}
            >
              {isUploading ? (
                <>
                  <div className="w-3 h-3 border-2 border-slate-300 border-t-slate-500 rounded-full animate-spin" />
                  Enviando...
                </>
              ) : (
                <>
                  <Upload className="w-3 h-3" />
                  Enviar
                </>
              )}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
