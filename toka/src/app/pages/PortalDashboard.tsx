import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { usePortalAuth } from "../context/PortalAuthContext";
import { usePortalDeals } from "../context/PortalDealsContext";
import { portalService, PortalPropertySummary } from "../services/portal.service";
import { DealDTO, DealStatus, ChecklistItemDTO } from "../services/deal.service";
import {
  Bell,
  Briefcase,
  Clock,
  FileText,
  ChevronRight,
  CalendarDays,
  Receipt,
  Wrench,
  MessageSquareText,
  Heart,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { NotificationCenter } from "../components/portal/NotificationCenter";
import { DealSwitcher } from "../components/portal/DealSwitcher";
import { PropertyMediaCarousel } from "../components/portal/PropertyMediaCarousel";
import { PortalEmpty, PortalError, PortalLoading } from "../components/portal/PortalState";
import { DealStageStepper } from "../components/portal/DealStageStepper";
import { Skeleton } from "../components/ui/skeleton";
import { Button } from "../components/ui/button";

const STAGE_LABELS: Record<DealStatus, string> = {
  NEGOTIATION: "Em Negociação",
  PROPOSAL: "Proposta",
  ANALYSIS: "Análise",
  CONTRACT: "Contrato",
  CONVERTED: "Concluído",
  CANCELLED: "Perdido",
};

const STAGE_ORDER: DealStatus[] = [
  "NEGOTIATION",
  "PROPOSAL",
  "ANALYSIS",
  "CONTRACT",
  "CONVERTED",
];

const ROLE_LABELS: Record<string, string> = {
  tenant: "Inquilino",
  buyer: "Comprador",
  owner: "Proprietário",
  guarantor: "Fiador/Avalista",
  witness: "Testemunha",
};

function getStageProgress(status: DealStatus) {
  const idx = STAGE_ORDER.indexOf(status);
  if (idx < 0) return { current: 0, total: STAGE_ORDER.length, pct: 0 };
  return {
    current: idx + 1,
    total: STAGE_ORDER.length,
    pct: Math.round(((idx + 1) / STAGE_ORDER.length) * 100),
  };
}

function formatCurrencyBRL(value: number) {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function getPrimaryActionLabel(status: DealStatus) {
  switch (status) {
    case "CONTRACT":
      return "Assinar contrato";
    case "ANALYSIS":
      return "Enviar documentos";
    case "PROPOSAL":
      return "Ver proposta";
    default:
      return "Acompanhar";
  }
}

function buildPropertyTitle(p: PortalPropertySummary) {
  const parts: string[] = [];
  if (p.bedrooms) parts.push(`${p.bedrooms} quartos`);
  if (p.total_area_m2) parts.push(`${Math.round(p.total_area_m2)}m²`);
  return parts.join(" • ") || p.title || "Imóvel";
}

export function PortalDashboard() {
  const { user } = usePortalAuth();
  const { deals, activeDeal, activeDealId, isLoading, error, retry, setActiveDealId, updateDeal } = usePortalDeals();
  const [activeProperty, setActiveProperty] = useState<PortalPropertySummary | null>(null);
  const [recommendations, setRecommendations] = useState<PortalPropertySummary[]>([]);
  const [checklist, setChecklist] = useState<ChecklistItemDTO[]>([]);
  const [isChecklistLoading, setIsChecklistLoading] = useState(false);
  const checklistHashRef = useRef<Record<string, string>>({});

  const hashChecklist = (items: ChecklistItemDTO[]) => {
    return (items || [])
      .slice()
      .sort((a, b) => (a.id || "").localeCompare(b.id || ""))
      .map((i) => [
        i.id,
        i.status,
        i.required ? "1" : "0",
        i.file_name || "",
        i.storage_key || "",
        i.rejection_reason || "",
        i.uploaded_at || "",
        i.reviewed_at || "",
      ].join(":"))
      .join("|");
  };

  const refreshChecklist = useCallback(
    async (dealId: string, cachedChecklist?: ChecklistItemDTO[], options?: { force?: boolean }) => {
      if (!dealId) return;

      if (!options?.force && Array.isArray(cachedChecklist) && cachedChecklist.length > 0) {
        setChecklist(cachedChecklist);
        checklistHashRef.current[dealId] = hashChecklist(cachedChecklist);
        return;
      }

      setIsChecklistLoading(true);
      try {
        const c = await portalService.getDealChecklist(dealId);
        const list = Array.isArray(c) ? c : [];
        const hash = hashChecklist(list);
        setChecklist(list);

        if (checklistHashRef.current[dealId] !== hash) {
          checklistHashRef.current[dealId] = hash;
          updateDeal(dealId, (prev) => ({ ...prev, checklist: list }));
        }
      } catch {
        toast.error("Erro ao carregar checklist.");
        setChecklist([]);
      } finally {
        setIsChecklistLoading(false);
      }
    },
    [updateDeal]
  );

  useEffect(() => {
    if (!activeDeal?.id) return;
    const dealId = activeDeal.id;
    setActiveProperty(null);
    setRecommendations([]);
    setChecklist([]);

    portalService.getDealProperty(dealId).then(setActiveProperty).catch(() => toast.error("Erro ao carregar imóvel."));
    portalService.getDealRecommendations(dealId).then((r) => setRecommendations(Array.isArray(r) ? r : [])).catch(() => toast.error("Erro ao carregar recomendações."));
    refreshChecklist(dealId, activeDeal.checklist).catch(() => {});
  }, [activeDeal?.id]);

  const firstName = user?.firstname || user?.name?.split(" ")[0] || "";
  const greeting = firstName ? `Olá ${firstName}` : "Olá";

  if (isLoading) {
    return <PortalLoading rows={4} />;
  }

  if (error && deals.length === 0) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8">
        <h1 className="text-[24px] font-bold text-slate-800 tracking-tight">{greeting}</h1>
        <div className="mt-6">
          <PortalError onRetry={retry} />
        </div>
      </div>
    );
  }

  if (!activeDeal) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8">
        <h1 className="text-[24px] font-bold text-slate-800 tracking-tight">{greeting}</h1>
        <div className="mt-6">
          <PortalEmpty
            icon={Briefcase}
            title="Nenhum negócio ativo"
            description="Quando um corretor abrir um negócio para você, ele aparecerá aqui."
          />
        </div>
      </div>
    );
  }

  const progress = getStageProgress(activeDeal.status);
  const pendingDocs = checklist.filter((c) => c.status === "PENDING" || c.status === "REJECTED").length;
  const cityLine = activeProperty
    ? `${activeProperty.neighborhood || ""}${activeProperty.neighborhood ? ", " : ""}${activeProperty.city || ""}${activeProperty.city ? ", " : ""}${activeProperty.state || ""}`
    : "";

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">

      <header className="px-5 pt-8 pb-6 flex items-start justify-between relative">
          <div>
            <h1 className="text-[28px] font-bold text-emerald-600 leading-tight tracking-tight">
              {greeting}
              {firstName ? "," : ""}
            </h1>
            <p className="text-[28px] font-bold text-emerald-600 leading-tight tracking-tight">
              seu novo lar está quase pronto.
            </p>
          </div>
          <div className="relative mt-1">
            <NotificationCenter />
          </div>
        </header>

      {deals.length > 1 && (
        <div className="px-5 -mt-2 mb-4">
          <DealSwitcher deals={deals} activeDealId={activeDealId} onSelect={setActiveDealId} />
        </div>
      )}

      <div className="px-5 mb-4">
        <DealStageStepper status={activeDeal.status} />
      </div>

      <section className="px-5">
        <div className="bg-white rounded-3xl border border-slate-100 overflow-hidden shadow-sm">
          <div className="relative h-48 bg-slate-200">
            {((activeProperty as any)?.media?.images?.length || activeProperty?.image_url) ? (
              <PropertyMediaCarousel
                images={(activeProperty as any)?.media?.images}
                fallbackUrl={activeProperty?.image_url}
                alt={activeProperty?.title || "Imóvel"}
                className="w-full h-full"
                imgClassName="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-slate-200 to-slate-100" />
            )}
            <div className="absolute top-4 left-4">
              <span className="inline-flex items-center gap-1.5 bg-white/95 backdrop-blur-sm rounded-full px-3 py-1.5 text-[11px] font-semibold text-slate-700 shadow-sm">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Em andamento
              </span>
            </div>
          </div>

          <div className="p-5">
            <div className="mb-4">
              <h3 className="text-lg font-bold text-slate-800">
                {activeProperty?.address || activeProperty?.title || "Imóvel"}
              </h3>
              {cityLine && <p className="text-sm text-slate-500 mt-0.5">{cityLine}</p>}
            </div>

            <div className="bg-slate-50 rounded-2xl p-4 mb-5">
              <p className="text-[11px] text-slate-500 font-medium mb-1">Etapa atual</p>
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-slate-800">
                  {STAGE_LABELS[activeDeal.status] || activeDeal.status}
                </p>
                {(activeDeal as any).my_role && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-slate-700 border border-slate-200">
                    {ROLE_LABELS[(activeDeal as any).my_role] ?? (activeDeal as any).my_role}
                  </span>
                )}
              </div>
            </div>

            <div className="mb-6">
              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mb-2">
                <div
                  className="h-full bg-emerald-500 rounded-full"
                  style={{ width: `${progress.pct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 font-medium">
                Etapa {progress.current} de {progress.total} — {progress.pct}% concluído
              </p>
            </div>

            <Link
              to={`/portal/deals/${activeDeal.id}`}
              className="w-full flex items-center justify-center gap-2 py-3.5 bg-emerald-500 hover:bg-emerald-600 text-white font-semibold rounded-xl text-sm transition-colors"
            >
              <FileText className="w-4 h-4" />
              {getPrimaryActionLabel(activeDeal.status)}
            </Link>
          </div>
        </div>
      </section>

      {(pendingDocs > 0 || activeDeal.status === "CONTRACT") && (
        <section className="px-5 mt-8">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-[17px] font-bold text-slate-800">Lembretes</h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (!activeDeal?.id) return;
                refreshChecklist(activeDeal.id, activeDeal.checklist, { force: true }).catch(() => {});
              }}
              disabled={isChecklistLoading}
              className="text-xs font-semibold text-slate-600"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1" />
              {isChecklistLoading ? "Atualizando..." : "Atualizar"}
            </Button>
          </div>
          <div className="space-y-3">
            {pendingDocs > 0 && (
              <Link
                to={`/portal/deals/${activeDeal.id}`}
                className="flex items-center justify-between bg-white rounded-2xl border border-slate-100 p-4 shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <FileText className="w-5 h-5 text-slate-400" />
                  <span className="text-sm font-medium text-slate-700">
                    {pendingDocs} documento{pendingDocs > 1 ? "s" : ""} pendente{pendingDocs > 1 ? "s" : ""}
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-300" />
              </Link>
            )}

            {activeDeal.status === "CONTRACT" && (
                <Link
                  to={`/portal/deals/${activeDeal.id}`}
                  className="flex items-center justify-between bg-white rounded-2xl border border-slate-100 p-4 shadow-sm"
                >
                  <div className="flex items-center gap-3">
                    <Clock className="w-5 h-5 text-slate-400" />
                    <span className="text-sm font-medium text-slate-700">
                      Contrato disponível para assinatura
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-300" />
                </Link>
              )}
            </div>
          </section>
        )}

      <section className="px-5 mt-8">
        <h2 className="text-[17px] font-bold text-slate-800 mb-4">Acesso rápido</h2>
        <div className="grid grid-cols-2 gap-3">
          <Link to="/portal/buscar" className="bg-white border border-slate-100 rounded-2xl p-4 text-left shadow-sm">
            <CalendarDays className="w-5 h-5 text-slate-500 mb-3" />
            <span className="text-sm font-medium text-slate-800">Agendar visita</span>
          </Link>
          <Link to="/portal/finance" className="bg-white border border-slate-100 rounded-2xl p-4 text-left shadow-sm">
            <Receipt className="w-5 h-5 text-slate-500 mb-3" />
            <span className="text-sm font-medium text-slate-800">Meus boletos</span>
          </Link>
          <Link to="/portal/chamados" className="bg-white border border-slate-100 rounded-2xl p-4 text-left shadow-sm">
            <Wrench className="w-5 h-5 text-slate-500 mb-3" />
            <span className="text-sm font-medium text-slate-800">Chamado</span>
          </Link>
          <Link to="/portal/mensagens" className="bg-white border border-slate-100 rounded-2xl p-4 text-left shadow-sm">
            <MessageSquareText className="w-5 h-5 text-slate-500 mb-3" />
            <span className="text-sm font-medium text-slate-800">Falar com IA</span>
          </Link>
        </div>
      </section>

      {recommendations.length > 0 && (
        <section className="px-5 mt-10">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-[17px] font-bold text-slate-800">Selecionados para você</h2>
            <button className="text-sm font-medium text-emerald-500">Ver todos</button>
          </div>

          <div className="flex gap-4 overflow-x-auto pb-4 -mx-5 px-5 snap-x">
            {recommendations.map((prop) => (
              <div
                key={prop.id}
                className="min-w-[240px] w-[240px] bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden snap-start"
              >
                <div className="relative h-32 bg-slate-200">
                  {(prop as any)?.media?.images?.length || prop.image_url ? (
                    <PropertyMediaCarousel
                      images={(prop as any)?.media?.images}
                      fallbackUrl={prop.image_url}
                      alt={prop.title}
                      className="w-full h-full"
                      imgClassName="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-slate-200 to-slate-100" />
                  )}
                  <span className="absolute top-2 left-2 bg-white/90 backdrop-blur-sm px-2 py-1 rounded text-[10px] font-bold text-slate-700">
                    Match
                  </span>
                  <button className="absolute top-2 right-2 w-7 h-7 bg-white/90 backdrop-blur-sm rounded-full flex items-center justify-center">
                    <Heart className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                </div>
                <div className="p-3">
                  <p className="text-[10px] text-slate-500 mb-1">
                    {prop.neighborhood} · {prop.city}
                  </p>
                  <h4 className="text-sm font-bold text-slate-800 mb-1 truncate">{buildPropertyTitle(prop)}</h4>
                  <p className="text-sm font-bold text-slate-800 mb-3">
                    {formatCurrencyBRL(prop.price)}{" "}
                    {prop.listing_type === "rent" && (
                      <span className="text-[10px] font-normal text-slate-500">/mês</span>
                    )}
                  </p>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500 font-medium">
                    <span className="flex items-center gap-1">🛏 {prop.bedrooms ?? 0}</span>
                    <span className="flex items-center gap-1">🚿 {prop.bathrooms ?? 0}</span>
                    <span className="flex items-center gap-1">🚗 {prop.parking_spaces ?? 0}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
