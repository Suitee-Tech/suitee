import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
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
import { AppointmentPickerDialog, type AppointmentPickerValues } from "../components/AppointmentPickerDialog";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/skeleton";
import { usePortalDealFavorites } from "../hooks/useDealResources";
import { useToggleDealFavorite } from "../hooks/useDealMutations";
import { getStageMeta } from "../../../shared/deals/dealStages";
import { format } from "date-fns";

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
      return "Revisar contrato";
    case "ANALYSIS":
      return "Enviar documentos";
    case "PROPOSAL":
      return "Ver proposta";
    default:
      return "Acompanhar";
  }
}

function getJourneyHeadline(status: DealStatus) {
  switch (status) {
    case "NEGOTIATION":
      return "Vamos acompanhar cada próximo passo.";
    case "PROPOSAL":
      return "Sua proposta está pronta para revisão.";
    case "ANALYSIS":
      return "Sua documentação está em análise.";
    case "CONTRACT":
      return "Seu contrato está na reta final.";
    case "CONVERTED":
      return "Seu negócio foi concluído.";
    case "CANCELLED":
      return "Este negócio foi encerrado.";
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
  const navigate = useNavigate();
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
  const [overviewError, setOverviewError] = useState(false);
  const [visitOpen, setVisitOpen] = useState(false);
  const [visitLeadId, setVisitLeadId] = useState<string | null>(null);
  const [activeOverviewLeadId, setActiveOverviewLeadId] = useState<string | null>(null);
  const activeOverviewLead = useMemo(
    () => overview.find((lead) => lead.id === activeOverviewLeadId) ?? overview[0] ?? null,
    [activeOverviewLeadId, overview],
  );
  const visitLead = useMemo(
    () => overview.find((lead) => lead.id === visitLeadId) ?? activeOverviewLead,
    [activeOverviewLead, overview, visitLeadId],
  );
  const openVisitPicker = (lead: PortalOverviewLead) => {
    setVisitLeadId(lead.id);
    setVisitOpen(true);
  };
  const handleRequestVisit = async (values: AppointmentPickerValues) => {
    if (!visitLead) return;
    const request = {
      date: format(values.date, "yyyy-MM-dd"),
      time: values.startTime,
    };
    try {
      const updating = Boolean(visitLead.visit_request && visitLead.visit_request.status !== "Cancelado");
      if (updating) {
        await portalService.updateLeadVisit(visitLead.id, request);
      } else {
        await portalService.requestLeadVisit(visitLead.id, {
          property_id: visitLead.recommended_property_id,
          ...request,
        });
      }
      toast.success(
        updating
          ? "Novo horário solicitado. Seu corretor fará a confirmação."
          : "Visita solicitada. Seu corretor fará a confirmação.",
      );
      setOverview((prev) =>
        prev.map((lead) =>
          lead.id === visitLead.id
            ? {
                ...lead,
                visit_request: {
                  property_id: lead.recommended_property_id,
                  ...request,
                  status: "Aguardando",
                },
              }
            : lead,
        ),
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Não foi possível solicitar esse horário.");
      throw err;
    }
  };
  const [chatLoading, setChatLoading] = useState<string | null>(null);
  const handleOpenChat = async (le: PortalOverviewLead) => {
    setChatLoading(le.id);
    try {
      const res = await portalService.openDirectChannel(le.id);
      const channelId = res?.channel_id;
      navigate(channelId ? `/portal/mensagens?channel=${encodeURIComponent(channelId)}` : "/portal/mensagens");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Não foi possível abrir o chat com o corretor.");
      setChatLoading(null);
    }
  };
  const [cancelLoading, setCancelLoading] = useState<string | null>(null);
  const handleCancelVisit = async (le: PortalOverviewLead) => {
    setCancelLoading(le.id);
    try {
      await portalService.cancelLeadVisit(le.id);
      toast.success("Visita cancelada.");
      setOverview((prev) => prev.map((o) => o.id === le.id ? { ...o, visit_request: { ...(o.visit_request!), status: "Cancelado" } } : o));
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Não foi possível cancelar a visita.");
    } finally { setCancelLoading(null); }
  };
  const checklistHashRef = useRef<Record<string, string>>({});
  useEffect(() => {
    if (activeDeal) return;
    let ignore = false;
    setOverviewLoading(true);
    setOverviewError(false);
    portalService
      .getOverview()
      .then((data) => {
        if (!ignore) {
          const next = data ?? [];
          setOverview(next);
          setActiveOverviewLeadId((current) =>
            current && next.some((lead) => lead.id === current) ? current : next[0]?.id ?? null,
          );
        }
      })
      .catch(() => {
        if (!ignore) {
          setOverview([]);
          setOverviewError(true);
        }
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
      <div className="mx-auto min-h-screen max-w-3xl px-5 pt-8 overflow-x-hidden">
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
      <div className="mx-auto min-h-screen max-w-3xl px-5 pb-24 pt-8 overflow-x-hidden">
        <header className="max-w-2xl">
          <p className="text-sm font-semibold text-primary">Sua jornada imobiliária</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{greeting}</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Acompanhe suas buscas, converse com seu corretor e escolha o melhor momento para visitar.
          </p>
        </header>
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
          {overview.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Selecionar busca acompanhada">
              {overview.map((lead, index) => (
                <button
                  key={lead.id}
                  type="button"
                  onClick={() => setActiveOverviewLeadId(lead.id)}
                  aria-pressed={activeOverviewLead?.id === lead.id}
                  className={`min-h-10 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    activeOverviewLead?.id === lead.id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Busca {index + 1}
                </button>
              ))}
            </div>
          )}
          {overviewLoading && <PortalLoading rows={2} header={false} className="px-0 pb-0 pt-0" />}
          {overviewError && !overviewLoading && (
            <PortalError
              title="Não foi possível carregar sua busca"
              description="Você ainda pode explorar os imóveis ou tentar novamente."
              onRetry={() => setOverviewReload((value) => value + 1)}
              className="py-8"
            />
          )}
          {!overviewLoading &&
            (() => {
              const lead = activeOverviewLead;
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
                            <button type="button" onClick={() => openVisitPicker(lead)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Alterar horário</button>
                            <button type="button" onClick={() => handleCancelVisit(lead)} disabled={cancelLoading === lead.id} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-status-critical hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60">{cancelLoading === lead.id ? "Cancelando…" : "Cancelar visita"}</button>
                          </>
                        )}
                        {lead.visit_request.status === "Cancelado" && (
                          <button type="button" onClick={() => openVisitPicker(lead)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Agendar novamente</button>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openVisitPicker(lead)}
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
          <AppointmentPickerDialog
            open={visitOpen}
            onOpenChange={setVisitOpen}
            onSubmit={handleRequestVisit}
            propertyLabel={visitLead?.recommended_property?.title}
          />
          {!overviewLoading && activeOverviewLead?.matched_properties?.length > 0 && (
            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                <Heart className="w-4 h-4 text-primary-600" /> Imóveis que combinam com você
              </h2>
              <div className="mt-3 space-y-2">
                {activeOverviewLead.matched_properties.slice(0, 3).map((mp, i) => {
                  const p = mp.property;
                  const price = p.sale_price || p.rent_price || 0;
                  return (
                    <Link
                      key={p.id || i}
                      to={`/portal/imoveis/${p.id}`}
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
                    </Link>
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

  const stageMeta = getStageMeta(activeDeal.status);

  return (
    <div className="mx-auto min-h-screen max-w-5xl pb-24 overflow-x-hidden">
      <header className="relative flex items-start justify-between gap-4 px-5 pb-6 pt-8 sm:px-8">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold text-primary">Visão geral</p>
          <h1 className="mt-1 text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-3xl">
            {greeting}
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base">{getJourneyHeadline(activeDeal.status)}</p>
        </div>
        <div className="relative mt-1">
          <NotificationCenter />
        </div>
      </header>

      {deals.length > 1 && (
        <div className="-mt-2 mb-4 px-5 sm:px-8">
          <DealSwitcher deals={deals} activeDealId={activeDealId} onSelect={setActiveDealId} />
        </div>
      )}

      <div className="mb-4 px-5 sm:px-8">
        <DealStageStepper status={activeDeal.status} />
      </div>

      <section className="px-5 sm:px-8">
        <div className="bg-card rounded-3xl border border-border overflow-hidden shadow-sm">
          <div className="relative h-52 bg-border sm:h-72">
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
              <span className="inline-flex items-center gap-1.5 rounded-full bg-card/95 px-3 py-1.5 text-caption font-semibold text-foreground/80 shadow-sm backdrop-blur-sm">
                <span className={`h-1.5 w-1.5 rounded-full ${activeDeal.status === "CANCELLED" ? "bg-status-critical" : activeDeal.status === "CONVERTED" ? "bg-status-ok" : "bg-primary"}`} />
                {stageMeta.label}
              </span>
            </div>
          </div>

          <div className="p-5">
            <div className="mb-4">
              <h3 className="text-lg font-bold text-foreground">{activeProperty?.address || activeProperty?.title || "Imóvel"}</h3>
              {cityLine && <p className="text-sm text-muted-foreground mt-0.5">{cityLine}</p>}
            </div>

            <div className="mb-5 rounded-2xl bg-muted/50 p-4">
              <p className="mb-1 text-caption font-medium text-muted-foreground">Etapa atual</p>
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-foreground">{STAGE_LABELS[activeDeal.status] || activeDeal.status}</p>
                {(activeDeal as any).my_role && (
                  <span className="text-micro font-bold px-2 py-0.5 rounded-full bg-card text-foreground/80 border border-border">
                    {ROLE_LABELS[(activeDeal as any).my_role] ?? (activeDeal as any).my_role}
                  </span>
                )}
              </div>
              <p className="mt-1 text-caption leading-5 text-muted-foreground">{stageMeta.description}</p>
            </div>

            <div className="mb-6">
              <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden mb-2">
                <div className="h-full bg-status-ok rounded-full" style={{ width: `${progress.pct}%` }} />
              </div>
              <p className="text-caption text-muted-foreground font-medium">
                Etapa {progress.current} de {progress.total} — {progress.pct}% concluído
              </p>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <Link
                to={`/portal/deals/${activeDeal.id}`}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary py-3.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <FileText className="h-4 w-4" />
                {getPrimaryActionLabel(activeDeal.status)}
              </Link>
              {activeProperty?.id && (
                <Link
                  to={`/portal/imoveis/${activeProperty.id}`}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card py-3.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  <Eye className="h-4 w-4" />
                  Ver detalhes do imóvel
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      {(pendingDocs > 0 || activeDeal.status === "CONTRACT") && (
        <section className="mt-8 px-5 sm:px-8">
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

      <section className="mt-8 px-5 sm:px-8">
        <h2 className="text-title-lg font-bold text-foreground mb-4">Acesso rápido</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Link to="/portal/locacao" className="bg-card border border-border rounded-2xl p-4 text-left shadow-sm">
            <Home className="w-5 h-5 text-muted-foreground mb-3" />
            <span className="text-sm font-medium text-foreground">Minhas locações</span>
          </Link>
          <Link to="/portal/imoveis" className="bg-card border border-border rounded-2xl p-4 text-left shadow-sm">
            <Briefcase className="w-5 h-5 text-muted-foreground mb-3" />
            <span className="text-sm font-medium text-foreground">Meus imóveis</span>
          </Link>
          <Link to="/portal/buscar" className="bg-card border border-border rounded-2xl p-4 text-left shadow-sm">
            <Search className="w-5 h-5 text-muted-foreground mb-3" />
            <span className="text-sm font-medium text-foreground">Explorar imóveis</span>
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
        <section className="mt-10 px-5 sm:px-8">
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
                  <Link
                    to={`/portal/imoveis/${prop.id}`}
                    className="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Ver detalhes
                  </Link>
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
