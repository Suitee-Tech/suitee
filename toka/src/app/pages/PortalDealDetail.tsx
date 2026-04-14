import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router";
import { usePortalAuth } from "../context/PortalAuthContext";
import { portalService } from "../services/portal.service";
import {
  DealDTO,
  DealStatus,
  DealHistory,
  ChecklistItemDTO,
} from "../services/deal.service";
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  ChevronDown,
  ChevronUp,
  Building2,
  Upload,
  FileText,
  XCircle,
  Clock,
} from "lucide-react";
import { clsx } from "clsx";
import { Toaster, toast } from "sonner";
import { CHECKLIST_CATEGORY_LABELS } from "../data";

// ── Stage definitions ──

interface StageDefinition {
  key: string;
  label: string;
  matchStatus: DealStatus[];
}

const RENT_STAGES: StageDefinition[] = [
  { key: "proposal_sent", label: "Proposta enviada", matchStatus: ["PROPOSAL"] },
  { key: "proposal_accepted", label: "Proposta aceita", matchStatus: ["PROPOSAL"] },
  { key: "credit_analysis", label: "Análise de crédito", matchStatus: ["ANALYSIS"] },
  { key: "contract_signing", label: "Assinatura do contrato", matchStatus: ["CONTRACT"] },
  { key: "inspection", label: "Vistoria de entrada", matchStatus: ["CONVERTED"] },
  { key: "key_delivery", label: "Entrega das chaves", matchStatus: ["CONVERTED"] },
];

const SALE_STAGES: StageDefinition[] = [
  { key: "proposal_sent", label: "Proposta enviada", matchStatus: ["PROPOSAL"] },
  { key: "proposal_accepted", label: "Proposta aceita", matchStatus: ["PROPOSAL"] },
  { key: "doc_analysis", label: "Análise documental", matchStatus: ["ANALYSIS"] },
  { key: "contract_signing", label: "Assinatura do contrato", matchStatus: ["CONTRACT"] },
  { key: "registry", label: "Registro em cartório", matchStatus: ["CONVERTED"] },
  { key: "key_delivery", label: "Entrega das chaves", matchStatus: ["CONVERTED"] },
];

function getCurrentStageIndex(status: DealStatus): number {
  switch (status) {
    case "NEGOTIATION": return -1;
    case "PROPOSAL": return 1;
    case "ANALYSIS": return 2;
    case "CONTRACT": return 3;
    case "CONVERTED": return 5;
    case "CANCELLED": return -1;
    default: return -1;
  }
}

function getStageDate(
  stageIndex: number,
  status: DealStatus,
  history: DealHistory[] | undefined,
  createdAt: string
): string | null {
  if (!history || history.length === 0) {
    if (stageIndex === 0) {
      return formatDate(createdAt);
    }
    return null;
  }

  const statusMap: Record<number, DealStatus[]> = {
    0: ["PROPOSAL"],
    1: ["PROPOSAL"],
    2: ["ANALYSIS"],
    3: ["CONTRACT"],
    4: ["CONVERTED"],
    5: ["CONVERTED"],
  };

  const targets = statusMap[stageIndex];
  if (!targets) return null;

  const entry = history.find((h) => targets.includes(h.status));
  return entry ? formatDate(entry.timestamp) : null;
}

function getStageSubtitle(
  stageIndex: number,
  currentIndex: number,
  deal: DealDTO
): string | null {
  const date = getStageDate(stageIndex, deal.status, deal.history, deal.created_at);
  if (date) return date;

  if (stageIndex === currentIndex) {
    if (stageIndex === 2) {
      return deal.due_diligence?.status === "IN_PROGRESS"
        ? "Em análise"
        : "Aguardando envio";
    }
    if (stageIndex === 3) return "Aguardando sua assinatura";
  }

  return null;
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  const day = d.getDate();
  const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const hours = d.getHours().toString().padStart(2, "0");
  const mins = d.getMinutes().toString().padStart(2, "0");
  return `${day} ${months[d.getMonth()]}, ${hours}h${mins}`;
}

function getCTA(status: DealStatus): { label: string; color: string } | null {
  switch (status) {
    case "CONTRACT":
      return { label: "Assinar contrato", color: "bg-primary-600 hover:bg-primary-700" };
    case "ANALYSIS":
      return { label: "Enviar documentos", color: "bg-primary-600 hover:bg-primary-700" };
    case "PROPOSAL":
      return { label: "Acompanhar proposta", color: "bg-primary-600 hover:bg-primary-700" };
    default:
      return null;
  }
}

// ── Component ──

export function PortalDealDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = usePortalAuth();

  const [deal, setDeal] = useState<DealDTO | null>(null);
  const [checklist, setChecklist] = useState<ChecklistItemDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedStage, setExpandedStage] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<"RENT" | "SALE">("RENT");

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const data = (await portalService.getDealById(id)) as DealDTO;
        setDeal(data);
        setActiveTab(data.type === "SALE" ? "SALE" : "RENT");
        if (data.checklist && Array.isArray(data.checklist)) {
          setChecklist(data.checklist);
        }
      } catch {
        toast.error("Não foi possível carregar o negócio.");
        navigate("/portal");
      } finally {
        setLoading(false);
      }
    })();
  }, [id, navigate]);

  useEffect(() => {
    if (!id) return;
    portalService.getDealChecklist(id)
      .then((items) => {
        if (Array.isArray(items) && items.length > 0) setChecklist(items);
      })
      .catch(() => {});
  }, [id]);

  const handleUpload = useCallback(
    async (itemId: string) => {
      if (!id) return;
      try {
        await portalService.uploadChecklistItem(id, itemId);
        toast.success("Documento enviado com sucesso!");
        setChecklist((prev) =>
          prev.map((item) =>
            item.id === itemId
              ? { ...item, status: "UPLOADED" as const, uploaded_at: new Date().toISOString() }
              : item
          )
        );
      } catch {
        toast.error("Erro ao enviar documento.");
      }
    },
    [id]
  );

  if (loading || !deal) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-10 h-10 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
      </div>
    );
  }

  const stages = deal.type === "SALE" ? SALE_STAGES : RENT_STAGES;
  const currentIdx = getCurrentStageIndex(deal.status);
  const cta = getCTA(deal.status);
  const displayName = deal.display_id ? `Negócio ${deal.display_id}` : `Ref: ${deal.property_id.substring(0, 8)}`;

  return (
    <div className="max-w-lg mx-auto">
      <Toaster position="top-center" richColors />

      {/* Header */}
      <header className="sticky top-0 z-10 bg-muted px-5 pt-6 pb-3">
        <button onClick={() => navigate("/portal")} className="flex items-center gap-2 text-muted-foreground mb-3">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-xl font-bold text-foreground">Minha transação</h1>
        <p className="text-sm text-muted-foreground">{displayName}</p>
      </header>

      {/* Property card */}
      <section className="px-5 mt-2">
        <div className="flex items-center gap-3 bg-card rounded-xl border border-border p-3">
          <div className="w-12 h-12 rounded-lg bg-primary-50 flex items-center justify-center flex-shrink-0">
            <Building2 className="w-6 h-6 text-primary-600" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-foreground truncate">{displayName}</p>
            <p className="text-xs text-muted-foreground">
              {deal.type === "SALE" ? "Compra e Venda" : "Locação"}
            </p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="w-2 h-2 rounded-full bg-primary-500" />
              <span className="text-[11px] text-muted-foreground font-medium">Em andamento</span>
            </div>
          </div>
        </div>
      </section>

      {/* Type tabs */}
      <div className="flex items-center justify-center gap-2 mt-5 px-5">
        <button
          onClick={() => setActiveTab("RENT")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            activeTab === "RENT"
              ? "bg-foreground text-card"
              : "bg-card border border-border text-muted-foreground"
          )}
        >
          Locação
        </button>
        <button
          onClick={() => setActiveTab("SALE")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            activeTab === "SALE"
              ? "bg-foreground text-card"
              : "bg-card border border-border text-muted-foreground"
          )}
        >
          Compra
        </button>
      </div>

      {/* Timeline */}
      <section className="px-5 mt-6">
        <div className="relative">
          {stages.map((stage, i) => {
            const isCompleted = i < currentIdx;
            const isCurrent = i === currentIdx;
            const isFuture = i > currentIdx;
            const isExpanded = expandedStage === i;
            const subtitle = getStageSubtitle(i, currentIdx, deal);

            return (
              <div key={stage.key} className="relative flex gap-4">
                {/* Vertical line */}
                {i < stages.length - 1 && (
                  <div
                    className={clsx(
                      "absolute left-[11px] top-7 w-0.5 bottom-0",
                      isCompleted ? "bg-primary-500" : "bg-border"
                    )}
                  />
                )}

                {/* Icon */}
                <div className="relative z-10 flex-shrink-0 mt-0.5">
                  {isCompleted ? (
                    <CheckCircle2 className="w-6 h-6 text-primary-600 fill-primary-600" />
                  ) : isCurrent ? (
                    <div className="w-6 h-6 rounded-full border-[3px] border-primary-600 bg-primary-600 flex items-center justify-center">
                      <div className="w-2 h-2 rounded-full bg-white" />
                    </div>
                  ) : (
                    <Circle className="w-6 h-6 text-muted-foreground/40" />
                  )}
                </div>

                {/* Content */}
                <div className={clsx("flex-1 pb-6", isFuture && "opacity-50")}>
                  <button
                    onClick={() => setExpandedStage(isExpanded ? null : i)}
                    className="w-full flex items-center justify-between"
                  >
                    <div className="text-left">
                      <p
                        className={clsx(
                          "text-sm font-semibold",
                          isCurrent ? "text-foreground" : isCompleted ? "text-foreground" : "text-muted-foreground"
                        )}
                      >
                        {stage.label}
                      </p>
                      {subtitle && (
                        <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
                      )}
                    </div>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-muted-foreground" />
                    )}
                  </button>

                  {/* Expanded content */}
                  {isExpanded && (
                    <ExpandedStageContent
                      stageIndex={i}
                      deal={deal}
                      checklist={checklist}
                      onUpload={handleUpload}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* CTA box */}
      {cta && (
        <section className="px-5 mt-2 mb-6">
          <div className="bg-card border border-border rounded-2xl p-5">
            <p className="text-sm font-bold text-foreground mb-1">O que fazer agora</p>
            <p className="text-xs text-muted-foreground mb-4">
              {deal.status === "CONTRACT"
                ? "Assine o contrato digitalmente para avançar para a próxima etapa."
                : deal.status === "ANALYSIS"
                  ? "Envie os documentos solicitados para avançar na análise."
                  : "Acompanhe o andamento da sua proposta."}
            </p>
            <button className={clsx("w-full py-3 text-white font-bold rounded-xl text-sm", cta.color)}>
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
  stageIndex,
  deal,
  checklist,
  onUpload,
}: {
  stageIndex: number;
  deal: DealDTO;
  checklist: ChecklistItemDTO[];
  onUpload: (id: string) => void;
}) {
  // Show relevant checklist items for analysis/document stages
  if (stageIndex === 2) {
    const relevantItems = checklist.filter(
      (c) => c.category === "financeiro" || c.category === "pessoal"
    );
    if (relevantItems.length === 0) {
      return (
        <div className="mt-3 p-3 bg-muted rounded-xl">
          <p className="text-xs text-muted-foreground">
            {deal.due_diligence?.status === "APPROVED"
              ? "Análise aprovada com sucesso."
              : deal.due_diligence?.score_serasa
                ? `Score Serasa: ${deal.due_diligence.score_serasa}`
                : "Aguardando início da análise."}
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

  // Contract signing stage
  if (stageIndex === 3) {
    return (
      <div className="mt-3 p-3 bg-muted rounded-xl">
        <p className="text-xs text-muted-foreground">
          {deal.status === "CONTRACT" || deal.status === "CONVERTED"
            ? "Contrato pronto para assinatura digital."
            : "O contrato será gerado após a aprovação da análise."}
        </p>
      </div>
    );
  }

  // Generic stage info
  const historyEntry = deal.history?.find((h) => {
    const map: Record<number, DealStatus[]> = {
      0: ["PROPOSAL"],
      1: ["PROPOSAL"],
      4: ["CONVERTED"],
      5: ["CONVERTED"],
    };
    return map[stageIndex]?.includes(h.status);
  });

  if (historyEntry?.notes) {
    return (
      <div className="mt-3 p-3 bg-muted rounded-xl">
        <p className="text-xs text-muted-foreground">{historyEntry.notes}</p>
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
  onUpload: (id: string) => void;
}) {
  return (
    <div className="flex items-center justify-between bg-card border border-border rounded-xl p-3">
      <div className="flex items-center gap-2.5 min-w-0">
        {item.status === "APPROVED" && <CheckCircle2 className="w-4 h-4 text-primary-600 flex-shrink-0" />}
        {item.status === "UPLOADED" && <Clock className="w-4 h-4 text-amber-500 flex-shrink-0" />}
        {item.status === "PENDING" && <FileText className="w-4 h-4 text-muted-foreground flex-shrink-0" />}
        {item.status === "REJECTED" && <XCircle className="w-4 h-4 text-destructive flex-shrink-0" />}
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground truncate">{item.name}</p>
          <p className="text-[10px] text-muted-foreground">
            {CHECKLIST_CATEGORY_LABELS[item.category as keyof typeof CHECKLIST_CATEGORY_LABELS] || item.category}
          </p>
        </div>
      </div>
      {(item.status === "PENDING" || item.status === "REJECTED") && (
        <button
          onClick={() => onUpload(item.id)}
          className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-primary-600 bg-primary-50 rounded-lg"
        >
          <Upload className="w-3 h-3" />
          Enviar
        </button>
      )}
    </div>
  );
}
