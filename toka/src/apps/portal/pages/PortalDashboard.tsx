import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { usePortalAuth } from "../context/PortalAuthContext";

function formatBRDate(iso?: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}
import { usePortalDeals } from "../context/PortalDealsContext";
import { portalService, PortalPropertySummary, type PortalOverviewLead } from "../services/portal.service";
import { DealStatus, ChecklistItemDTO } from "../../../shared/services/deal.service";
import {
  Briefcase,
  Clock,
  FileText,
  ChevronRight,
  CalendarDays,
  Receipt,
  Wrench,
  MessageSquareText,
  Heart,
  Home,
  RefreshCw,
  Search,
  UserRound,
  Loader2,
  Eye,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { NotificationCenter } from "../components/NotificationCenter";
import { DealSwitcher } from "../components/DealSwitcher";
import { PropertyMediaCarousel } from "../components/PropertyMediaCarousel";
import { PortalError, PortalLoading } from "../components/PortalState";
import { DealStageStepper } from "../components/DealStageStepper";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/skeleton";
import { usePortalDealFavorites } from "../hooks/useDealResources";
import { useToggleDealFavorite } from "../hooks/useDealMutations";

const STAGE_LABELS: Record<DealStatus, string> = {
  NEGOTIATION: "Em Negociação",
  PROPOSAL: "Proposta",
  ANALYSIS: "Análise",
  CONTRACT: "Contrato",
  CONVERTED: "Concluído",
  CANCELLED: "Perdido",
};

const STAGE_ORDER: DealStatus[] = ["NEGOTIATION", "PROPOSAL", "ANALYSIS", "CONTRACT", "CONVERTED"];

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

function matchLabel(score?: number) {
  if (typeof score !== "number") return "Selecionado para você";
  if (score >= 80) return "Excelente combinação";
  if (score >= 60) return "Boa combinação";
  return "Combinação possível";
}

function matchReason(property: PortalPropertySummary) {
  const reasons = property.match_reasons;
  if (!reasons) return "Escolhido com base no seu interesse";
  const matches = [
    { value: reasons.business ?? 0, weight: reasons.used_weights.business ?? 0, label: "tipo de negócio" },
    { value: reasons.price, weight: reasons.used_weights.price, label: "orçamento" },
    { value: reasons.location, weight: reasons.used_weights.location, label: "região" },
    { value: reasons.bedrooms, weight: reasons.used_weights.bedrooms, label: "quartos" },
    { value: reasons.area, weight: reasons.used_weights.area, label: "área" },
  ]
    .filter((item) => item.weight > 0)
    .sort((a, b) => b.value / b.weight - a.value / a.weight);
  const best = matches[0];
  return best ? `Combina com seu ${best.label}` : "Escolhido com base no seu interesse";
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
  const [isPropertyLoading, setIsPropertyLoading] = useState(false);
  const [isRecommendationsLoading, setIsRecommendationsLoading] = useState(false);
  const [propertyError, setPropertyError] = useState(false);
  const [recommendationsError, setRecommendationsError] = useState(false);
  const [overviewReload, setOverviewReload] = useState(0);
  const [overview, setOverview] = useState<PortalOverviewLead[]>([]);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [visitOpen, setVisitOpen] = useState(false);
  const [visitReq, setVisitReq] = useState({ date: "", time: "" });
  const [visitLoading, setVisitLoading] = useState(false);
  const handleRequestVisit = async (le: PortalOverviewLead) => {
    if (!visitReq.date || !visitReq.time) { toast.error("Informe a data e o horário da visita."); return; }
    setVisitLoading(true);
    try {
      await portalService.requestLeadVisit(le.id, { property_id: le.recommended_property_id, date: visitReq.date, time: visitReq.time });
      toast.success("Visita solicitada! Seu corretor confirmará o horário.");
      setOverview((prev) => prev.map((o) => o.id === le.id ? { ...o, visit_request: { property_id: o.recommended_property_id, date: visitReq.date, time: visitReq.time, status: "Aguardando" } } : o));
      setVisitOpen(false);
      setVisitReq({ date: "", time: "" });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Não foi possível solicitar a visita.");
    } finally { setVisitLoading(false); }
  };
  const [chatLoading, setChatLoading] = useState<string | null>(null);
  const handleOpenChat = async (le: PortalOverviewLead) => {
    setChatLoading(le.id);
    try {
      const res = await portalService.openDirectChannel(le.id);
      const channelId = res?.channel_id;
      if (channelId) { window.location.href = `/portal/mensagens?channel=${encodeURIComponent(channelId)}`; }
      else { window.location.href = "/portal/mensagens"; }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Não foi possível abrir o chat com o corretor.");
      setChatLoading(null);
    }
  };
  const [cancelLoading, setCancelLoading] = useState(false);
  const handleCancelVisit = async (le: PortalOverviewLead) => {
    setCancelLoading(true);
    try {
      await portalService.cancelLeadVisit(le.id);
      toast.success("Visita cancelada.");
      setOverview((prev) => prev.map((o) => o.id === le.id ? { ...o, visit_request: { ...(o.visit_request!), status: "Cancelado" } } : o));
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Não foi possível cancelar a visita.");
    } finally { setCancelLoading(false); }
  };
  const checklistHashRef = useRef<Record<string, string>>({});
  useEffect(() => {
    if (activeDeal) return;
    let ignore = false;
    setOverviewLoading(true);
    portalService
      .getOverview()
      .then((data) => {
        if (!ignore) setOverview(data ?? []);
      })
      .catch(() => {
        if (!ignore) setOverview([]);
      })
      .finally(() => {
        if (!ignore) setOverviewLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [activeDeal, overviewReload]);
  const favoritesQuery = usePortalDealFavorites(activeDeal?.id);
  const toggleFavoriteMutation = useToggleDealFavorite(activeDeal?.id);
  const favoriteIds = useMemo(() => new Set(favoritesQuery.data ?? []), [favoritesQuery.data]);

  const hashChecklist = (items: ChecklistItemDTO[]) => {
    return (items || [])
      .slice()
      .sort((a, b) => (a.id || "").localeCompare(b.id || ""))
      .map((i) =>
        [
          i.id,
          i.status,
          i.required ? "1" : "0",
          i.file_name || "",
          i.storage_key || "",
          i.rejection_reason || "",
          i.uploaded_at || "",
          i.reviewed_at || "",
        ].join(":"),
      )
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
    [updateDeal],
  );

  useEffect(() => {
    if (!activeDeal?.id) return;
    const dealId = activeDeal.id;
    let cancelled = false;
    setActiveProperty(null);
    setRecommendations([]);
    setChecklist([]);
    setPropertyError(false);
    setRecommendationsError(false);
    setIsPropertyLoading(true);
    setIsRecommendationsLoading(true);

    portalService
      .getDealProperty(dealId)
      .then((property) => {
        if (!cancelled) setActiveProperty(property);
      })
      .catch(() => {
        if (!cancelled) setPropertyError(true);
      })
      .finally(() => {
        if (!cancelled) setIsPropertyLoading(false);
      });
    portalService
      .getDealRecommendations(dealId)
      .then((r) => {
        if (!cancelled) setRecommendations(Array.isArray(r) ? r : []);
      })
      .catch(() => {
        if (!cancelled) setRecommendationsError(true);
      })
      .finally(() => {
        if (!cancelled) setIsRecommendationsLoading(false);
      });
    refreshChecklist(dealId, activeDeal.checklist).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeDeal?.id, overviewReload, refreshChecklist]);

  const firstName = user?.firstname || user?.name?.split(" ")[0] || "";
  const greeting = firstName ? `Olá ${firstName}` : "Olá";

  if (isLoading) {
    return <PortalLoading rows={4} />;
  }

  if (error && deals.length === 0) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8">
        <h1 className="text-[24px] font-bold text-foreground tracking-tight">{greeting}</h1>
        <div className="mt-6">
          <PortalError onRetry={retry} />
        </div>
      </div>
    );
  }

  if (!activeDeal) {
    // Jornada pré-negócio: cliente convidado ao portal ainda sem negócio na
    // esteira. Em vez de um estado vazio, apresentamos a jornada (imóveis +
    // contato) e deixamos claro que, quando um negócio for aberto, ele aparece
    // aqui — sem perder o contexto do convite.
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8">
        <h1 className="text-[24px] font-bold text-foreground tracking-tight">{greeting}</h1>
        <div className="mt-6 space-y-4">
          <div className="rounded-2xl border border-border bg-card p-5">
            <h2 className="text-base font-bold text-foreground flex items-center gap-2">
              <Home className="w-4 h-4 text-primary-600" /> Bem-vindo(a) à sua jornada
            </h2>
            <p className="text-sm text-muted-foreground mt-2">
              {firstName ? `${firstName}, seu` : "Seu"} corretor está buscando a melhor oportunidade
              para você. Explore imóveis e fale com seu corretor enquanto a negociação acontece.
            </p>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Link
                to="/portal/buscar"
                className="rounded-xl border border-border bg-muted hover:bg-muted/60 px-4 py-3 text-sm font-semibold text-foreground flex items-center gap-2 transition-colors"
              >
                <Search className="w-4 h-4 text-muted-foreground" /> Conhecer imóveis
              </Link>
              <Link
                to="/portal/mensagens"
                className="rounded-xl border border-border bg-muted hover:bg-muted/60 px-4 py-3 text-sm font-semibold text-foreground flex items-center gap-2 transition-colors"
              >
                <MessageSquareText className="w-4 h-4 text-muted-foreground" /> Falar com meu corretor
              </Link>
            </div>
          </div>
          {overviewLoading && (
            <p className="text-sm text-muted-foreground text-center">Buscando imóveis que combinam com você…</p>
          )}
          {!overviewLoading &&
            (() => {
              const lead = overview[0];
              const recId = lead?.recommended_property_id;
              if (!recId) return null;
              const recMatch = lead?.matched_properties?.find((m) => m.property.id === recId);
              const rec = lead?.recommended_property || recMatch?.property;
              const price = rec ? rec.sale_price || rec.rent_price || 0 : 0;
              const recScore = recMatch?.score;
              return (
                <div className="rounded-2xl border-2 border-primary/40 bg-card overflow-hidden shadow-sm">
                  {/* Imagem em destaque — COVER full-width com carrossel */}
                  <div className="relative w-full h-48 bg-muted overflow-hidden">
                    {(rec as any)?.media_images?.length > 0 ? (
                      <PropertyMediaCarousel
                        images={(rec as any).media_images.map((u: string) => ({ url: u }))}
                        fallbackUrl={(rec as any).thumbnail_url}
                        alt={rec?.title || "Imóvel"}
                        className="w-full h-full"
                        imgClassName="w-full h-full object-cover"
                      />
                    ) : (rec as any)?.thumbnail_url ? (
                      <img src={(rec as any).thumbnail_url} alt={rec?.title || "Imóvel"} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-muted-foreground"><Home className="w-8 h-8" /></div>
                    )}
                    {typeof recScore === "number" && (
                      <span className="absolute top-3 right-3 bg-primary-600/90 text-white text-[11px] font-bold px-2.5 py-1 rounded-full backdrop-blur-sm">
                        {recScore.toFixed(0)}% compatível
                      </span>
                    )}
                  </div>
                  <div className="p-4">
                    <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                      <Heart className="w-4 h-4 text-primary-600" /> Sugestão do seu corretor
                    </h2>
                    {rec ? (
                      <div className="mt-2">
                        <p className="text-lg font-bold text-foreground truncate">{rec.title}</p>
                        <p className="text-sm text-muted-foreground truncate">
                          {[rec.neighborhood, rec.city, rec.state].filter(Boolean).join(", ")}
                        </p>
                        <div className="flex items-center justify-between mt-2">
                          <p className="text-xl font-bold text-foreground tabular-nums">
                            {price > 0 ? formatCurrencyBRL(price) : "Preço sob consulta"}
                          </p>
                          {typeof recScore === "number" && (
                            <span className="text-xs font-bold text-status-ok">{matchLabel(recScore)}</span>
                          )}
                        </div>
                        {rec && (
                          <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-primary-600" />
                            {matchReason(rec as any)}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground mt-2">
                        Seu corretor selecionou um imóvel especialmente para você. Fale com ele para
                        agendar uma visita.
                      </p>
                    )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {lead?.broker_name && (
                      <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                        {lead.broker_avatar ? (
                          <img src={lead.broker_avatar} alt={lead.broker_name} className="w-6 h-6 rounded-full object-cover" />
                        ) : (
                          <div className="w-6 h-6 rounded-full bg-primary/15 text-primary text-[10px] font-bold flex items-center justify-center"><UserRound className="w-3 h-3" /></div>
                        )}
                        Corretor: <strong className="text-foreground">{lead.broker_name}</strong>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenChat(lead)}
                      disabled={!!chatLoading}
                      className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted hover:bg-muted/60 px-4 py-3 text-sm font-semibold text-foreground transition-colors disabled:opacity-60"
                    >
                      {chatLoading ? <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /> : <MessageSquareText className="w-4 h-4 text-muted-foreground" />} Falar com meu corretor
                    </button>
                    <Link
                      to={`/portal/imoveis/${recId}`}
                      className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted hover:bg-muted/60 px-4 py-3 text-sm font-semibold text-foreground transition-colors"
                    >
                      <Eye className="w-4 h-4 text-muted-foreground" /> Ver imóvel
                    </Link>
                    {lead?.visit_request?.status ? (
                      <div className="w-full flex flex-wrap items-center gap-2 mt-1">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-status-ok">
                          {lead.visit_request.status === "Cancelado" ? "Visita cancelada" : `Visita ${lead.visit_request.status === "Confirmado" ? "confirmada" : "solicitada"} · ${formatBRDate(lead.visit_request.date)} ${lead.visit_request.time}`}
                        </span>
                        {lead.visit_request.status !== "Cancelado" && (
                          <>
                            <button type="button" onClick={() => { setVisitReq({ date: lead.visit_request?.date || "", time: lead.visit_request?.time || "" }); setVisitOpen(true); }} className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground border border-border hover:bg-muted px-3 py-1.5 rounded-lg">Editar</button>
                            <button type="button" onClick={() => handleCancelVisit(lead)} disabled={cancelLoading} className="inline-flex items-center gap-1.5 text-xs font-semibold text-status-critical border border-border hover:bg-muted px-3 py-1.5 rounded-lg disabled:opacity-60">{cancelLoading ? "…" : "Cancelar"}</button>
                          </>
                        )}
                        {lead.visit_request.status === "Cancelado" && (
                          <button type="button" onClick={() => { setVisitReq({ date: "", time: "" }); setVisitOpen(true); }} className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground border border-border hover:bg-muted px-3 py-1.5 rounded-lg">Agendar novamente</button>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setVisitOpen(true)}
                        className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted hover:bg-muted/60 px-4 py-3 text-sm font-semibold text-foreground transition-colors"
                      >
                        <CalendarDays className="w-4 h-4 text-muted-foreground" /> Agendar visita
                      </button>
                    )}
                  </div>
                  </div>
                </div>
              );
            })()}
          {visitOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
              <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-lg">
                <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-primary-600" /> Agendar visita
                </h3>
                <p className="text-sm text-muted-foreground mt-1">Escolha a data e o horário para visitar o imóvel recomendado.</p>
                <div className="mt-4 space-y-3">
                  <label className="block"><span className="text-xs font-bold text-foreground mb-1 block">Data</span>
                    <input type="date" value={visitReq.date} onChange={(e) => setVisitReq((v) => ({ ...v, date: e.target.value }))} className="w-full bg-muted border border-border text-foreground text-sm rounded-xl px-4 py-2.5 outline-none focus:border-primary-500" />
                  </label>
                  <label className="block"><span className="text-xs font-bold text-foreground mb-1 block">Horário</span>
                    <input type="time" value={visitReq.time} onChange={(e) => setVisitReq((v) => ({ ...v, time: e.target.value }))} className="w-full bg-muted border border-border text-foreground text-sm rounded-xl px-4 py-2.5 outline-none focus:border-primary-500" />
                  </label>
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <button type="button" onClick={() => setVisitOpen(false)} className="px-4 py-2 rounded-lg border border-border text-sm font-semibold text-muted-foreground hover:text-foreground">Cancelar</button>
                  <button type="button" onClick={() => overview[0] && handleRequestVisit(overview[0])} disabled={visitLoading} className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-600 disabled:opacity-60">
                    {visitLoading ? "Solicitando…" : "Solicitar visita"}
                  </button>
                </div>
              </div>
            </div>
          )}
          {!overviewLoading && overview[0]?.matched_properties?.length > 0 && (
            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                <Heart className="w-4 h-4 text-primary-600" /> Imóveis que combinam com você
              </h2>
              <div className="mt-3 space-y-2">
                {overview[0].matched_properties.slice(0, 3).map((mp, i) => {
                  const p = mp.property;
                  const price = p.sale_price || p.rent_price || 0;
                  return (
                    <div
                      key={p.id || i}
                      className="flex items-start justify-between gap-3 rounded-xl border border-border bg-muted/50 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{p.title}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {[p.neighborhood, p.city, p.state].filter(Boolean).join(", ")}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        {price > 0 && <p className="text-sm font-bold text-foreground">{formatCurrencyBRL(price)}</p>}
                        {mp.score != null && (
                          <p className="text-xs font-bold text-status-ok">{Math.round(mp.score)}% match</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <p className="text-xs text-muted-foreground text-center">
            Assim que um negócio for aberto para você, ele aparece aqui — acompanhe propostas,
            imóveis, financeiro e documentos.
          </p>
        </div>
      </div>
    );
  }

  const progress = getStageProgress(activeDeal.status);
  const pendingDocs = checklist.filter((c) => c.status === "PENDING" || c.status === "REJECTED").length;
  const cityLine = activeProperty
    ? `${activeProperty.neighborhood || ""}${activeProperty.neighborhood ? ", " : ""}${activeProperty.city || ""}${activeProperty.city ? ", " : ""}${activeProperty.state || ""}`
    : "";

  const retryOverview = () => setOverviewReload((value) => value + 1);

  const toggleFavorite = async (propertyId: string) => {
    if (!activeDeal?.id || toggleFavoriteMutation.isPending) return;
    const favorite = !favoriteIds.has(propertyId);
    try {
      await toggleFavoriteMutation.mutateAsync({ propertyId, favorite });
      toast.success(favorite ? "Imóvel salvo nos favoritos." : "Imóvel removido dos favoritos.");
    } catch {
      toast.error("Não foi possível atualizar favoritos.");
    }
  };

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
      <header className="px-5 pt-8 pb-6 flex items-start justify-between relative">
        <div>
          <h1 className="text-[28px] font-bold text-status-ok leading-tight tracking-tight">
            {greeting}
            {firstName ? "," : ""}
          </h1>
          <p className="text-[28px] font-bold text-status-ok leading-tight tracking-tight">seu novo lar está quase pronto.</p>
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
        <div className="bg-card rounded-3xl border border-border overflow-hidden shadow-sm">
          <div className="relative h-48 bg-border">
            {isPropertyLoading ? (
              <Skeleton className="w-full h-full rounded-none" />
            ) : propertyError ? (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-muted px-5 text-center">
                <p className="text-sm font-semibold text-foreground">Não foi possível carregar o imóvel.</p>
                <Button type="button" variant="outline" size="sm" onClick={retryOverview}>
                  Tentar novamente
                </Button>
              </div>
            ) : ((activeProperty as any)?.media?.images?.length || activeProperty?.image_url) ? (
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
              <span className="inline-flex items-center gap-1.5 bg-card/95 backdrop-blur-sm rounded-full px-3 py-1.5 text-caption font-semibold text-foreground/80 shadow-sm">
                <span className="w-1.5 h-1.5 rounded-full bg-status-ok" />
                Em andamento
              </span>
            </div>
          </div>

          <div className="p-5">
            <div className="mb-4">
              <h3 className="text-lg font-bold text-foreground">{activeProperty?.address || activeProperty?.title || "Imóvel"}</h3>
              {cityLine && <p className="text-sm text-muted-foreground mt-0.5">{cityLine}</p>}
            </div>

            <div className="bg-muted/50 rounded-2xl p-4 mb-5">
              <p className="text-caption text-muted-foreground font-medium mb-1">Etapa atual</p>
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-foreground">{STAGE_LABELS[activeDeal.status] || activeDeal.status}</p>
                {(activeDeal as any).my_role && (
                  <span className="text-micro font-bold px-2 py-0.5 rounded-full bg-card text-foreground/80 border border-border">
                    {ROLE_LABELS[(activeDeal as any).my_role] ?? (activeDeal as any).my_role}
                  </span>
                )}
              </div>
            </div>

            <div className="mb-6">
              <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden mb-2">
                <div className="h-full bg-status-ok rounded-full" style={{ width: `${progress.pct}%` }} />
              </div>
              <p className="text-caption text-muted-foreground font-medium">
                Etapa {progress.current} de {progress.total} — {progress.pct}% concluído
              </p>
            </div>

            <Link
              to={`/portal/deals/${activeDeal.id}`}
              className="w-full flex items-center justify-center gap-2 py-3.5 bg-status-ok hover:bg-status-ok/90 text-white font-semibold rounded-xl text-sm transition-colors"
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
            <h2 className="text-title-lg font-bold text-foreground">Lembretes</h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (!activeDeal?.id) return;
                refreshChecklist(activeDeal.id, activeDeal.checklist, { force: true }).catch(() => {});
              }}
              disabled={isChecklistLoading}
              className="text-xs font-semibold text-muted-foreground"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1" />
              {isChecklistLoading ? "Atualizando..." : "Atualizar"}
            </Button>
          </div>
          <div className="space-y-3">
            {pendingDocs > 0 && (
              <Link
                to={`/portal/deals/${activeDeal.id}`}
                className="flex items-center justify-between bg-card rounded-2xl border border-border p-4 shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <FileText className="w-5 h-5 text-muted-foreground/70" />
                  <span className="text-sm font-medium text-foreground/80">
                    {pendingDocs} documento{pendingDocs > 1 ? "s" : ""} pendente{pendingDocs > 1 ? "s" : ""}
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground/60" />
              </Link>
            )}

            {activeDeal.status === "CONTRACT" && (
              <Link
                to={`/portal/deals/${activeDeal.id}`}
                className="flex items-center justify-between bg-card rounded-2xl border border-border p-4 shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <Clock className="w-5 h-5 text-muted-foreground/70" />
                  <span className="text-sm font-medium text-foreground/80">Contrato disponível para assinatura</span>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground/60" />
              </Link>
            )}
          </div>
        </section>
      )}

      <section className="px-5 mt-8">
        <h2 className="text-title-lg font-bold text-foreground mb-4">Acesso rápido</h2>
        <div className="grid grid-cols-2 gap-3">
          <Link to="/portal/locacao" className="bg-card border border-border rounded-2xl p-4 text-left shadow-sm">
            <Home className="w-5 h-5 text-muted-foreground mb-3" />
            <span className="text-sm font-medium text-foreground">Minhas locações</span>
          </Link>
          <Link to="/portal/imoveis" className="bg-card border border-border rounded-2xl p-4 text-left shadow-sm">
            <Briefcase className="w-5 h-5 text-muted-foreground mb-3" />
            <span className="text-sm font-medium text-foreground">Meus imóveis</span>
          </Link>
          <Link to="/portal/buscar" className="bg-card border border-border rounded-2xl p-4 text-left shadow-sm">
            <CalendarDays className="w-5 h-5 text-muted-foreground mb-3" />
            <span className="text-sm font-medium text-foreground">Agendar visita</span>
          </Link>
          <Link to="/portal/finance" className="bg-card border border-border rounded-2xl p-4 text-left shadow-sm">
            <Receipt className="w-5 h-5 text-muted-foreground mb-3" />
            <span className="text-sm font-medium text-foreground">Meus boletos</span>
          </Link>
          <Link to="/portal/chamados" className="bg-card border border-border rounded-2xl p-4 text-left shadow-sm">
            <Wrench className="w-5 h-5 text-muted-foreground mb-3" />
            <span className="text-sm font-medium text-foreground">Chamado</span>
          </Link>
          <Link to="/portal/mensagens" className="bg-card border border-border rounded-2xl p-4 text-left shadow-sm">
            <MessageSquareText className="w-5 h-5 text-muted-foreground mb-3" />
            <span className="text-sm font-medium text-foreground">Falar com meu corretor</span>
          </Link>
        </div>
      </section>

      {(isRecommendationsLoading || recommendationsError || recommendations.length > 0) && (
        <section className="px-5 mt-10">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-title-lg font-bold text-foreground">Selecionados para você</h2>
            {!recommendationsError && !isRecommendationsLoading && (
              <Button asChild variant="link" className="h-auto p-0 text-sm font-medium text-status-ok hover:text-status-ok">
                <Link to="/portal/buscar">Ver todos</Link>
              </Button>
            )}
          </div>

          {isRecommendationsLoading ? (
            <div className="flex gap-4 overflow-hidden -mx-5 px-5" aria-busy="true">
              {[0, 1].map((index) => (
                <Skeleton key={index} className="min-w-[240px] h-64 rounded-2xl" />
              ))}
            </div>
          ) : recommendationsError ? (
            <PortalError
              title="Não foi possível carregar as recomendações"
              description="Você ainda pode buscar imóveis manualmente."
              onRetry={retryOverview}
              className="py-8"
            />
          ) : (
            <div className="flex gap-4 overflow-x-auto pb-4 -mx-5 px-5 snap-x">
            {recommendations.map((prop) => (
              <div
                key={prop.id}
                className="min-w-[240px] w-[240px] bg-card rounded-2xl border border-border shadow-sm overflow-hidden snap-start"
              >
                <div className="relative h-32 bg-border">
                  {(prop as any)?.media?.images?.length || prop.image_url ? (
                    <PropertyMediaCarousel
                      images={(prop as any)?.media?.images}
                      fallbackUrl={prop.image_url}
                      alt={prop.title}
                      className="w-full h-full"
                      imgClassName="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-muted" />
                  )}
                  <span className="absolute top-2 left-2 bg-card/95 backdrop-blur-sm px-2 py-1 rounded text-micro font-bold text-foreground/80">
                    {typeof prop.match_score === "number" ? `${Math.round(prop.match_score)}% match` : "Selecionado"}
                  </span>
                  <button
                    type="button"
                    aria-label={favoriteIds.has(prop.id) ? "Remover dos favoritos" : "Salvar nos favoritos"}
                    onClick={() => void toggleFavorite(prop.id)}
                    disabled={toggleFavoriteMutation.isPending}
                    className="absolute top-2 right-2 w-7 h-7 bg-card/90 backdrop-blur-sm rounded-full flex items-center justify-center disabled:opacity-60"
                  >
                    <Heart
                      className={
                        favoriteIds.has(prop.id)
                          ? "w-3.5 h-3.5 text-status-ok fill-emerald-600"
                          : "w-3.5 h-3.5 text-muted-foreground/70"
                      }
                    />
                  </button>
                </div>
                <div className="p-3">
                  <p className="text-micro text-muted-foreground mb-1">
                    {prop.neighborhood} · {prop.city}
                  </p>
                  <h4 className="text-sm font-bold text-foreground mb-1 truncate">{buildPropertyTitle(prop)}</h4>
                  <p className="text-micro text-status-ok font-semibold mb-2 truncate">{matchLabel(prop.match_score)} · {matchReason(prop)}</p>
                  <p className="text-sm font-bold text-foreground mb-3">
                    {formatCurrencyBRL(prop.price)}{" "}
                    {prop.listing_type === "rent" && <span className="text-micro font-normal text-muted-foreground">/mês</span>}
                  </p>
                  <div className="flex items-center gap-3 text-caption text-muted-foreground font-medium">
                    <span className="flex items-center gap-1">🛏 {prop.bedrooms ?? 0}</span>
                    <span className="flex items-center gap-1">🚿 {prop.bathrooms ?? 0}</span>
                    <span className="flex items-center gap-1">🚗 {prop.parking_spaces ?? 0}</span>
                  </div>
                </div>
              </div>
            ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
