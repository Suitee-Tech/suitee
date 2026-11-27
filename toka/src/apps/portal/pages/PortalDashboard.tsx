/**
 * PortalDashboard — Home principal do Portal do Cliente.
 *
 * Dois layouts distintos por persona:
 *   • Lead (sem deal ativo): foco no imóvel recomendado + status do atendimento + visita
 *   • Negócio ativo (NEGOTIATION→CONTRACT): foco no progresso + próxima ação + documentos
 */
import { usePortalContact } from "../hooks/usePortalContact";
import { PortalVisitActions } from "../components/PortalVisitActions";
import { supportErrorMessage } from "../../../shared/lib/errorDiagnostics";
import { isAxiosError } from "axios";
import { useQueryClient } from "@tanstack/react-query";
import { usePortalOverview } from "../hooks/usePortalOverview";
import { portalKeys } from "../hooks/queryKeys";
import { isVisitClosed, visitPickerDefaults } from "./portalVisitPresentation";
import { describeListingPrice, isRentListing } from "../../../shared/utils/listingPrice";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { usePortalAuth } from "../context/PortalAuthContext";

import { usePortalDeals } from "../context/PortalDealsContext";
import { portalService, PortalPropertySummary, type PortalOverviewLead } from "../services/portal.service";
import { DealStatus } from "../../../shared/services/deal.service";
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
  ArrowRight,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import { NotificationCenter } from "../components/NotificationCenter";
import { SystemNotificationPermissionPrompt } from "../../../shared/components/SystemNotificationPermissionPrompt";
import { RelationshipSwitcher } from "../components/RelationshipSwitcher";
import { AgencyIdentity } from "../components/AgencyIdentity";
import { PropertyMediaCarousel } from "../components/PropertyMediaCarousel";
import { PortalError, PortalLoading } from "../components/PortalState";
import { DealStageStepper } from "../components/DealStageStepper";
import { AppointmentPickerDialog, type AppointmentPickerValues } from "../components/AppointmentPickerDialog";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/skeleton";
import { usePortalDealFavorites, usePortalDealProperty, usePortalDealChecklist, usePortalDealRecommendations } from "../hooks/useDealResources";
import { useToggleDealFavorite } from "../hooks/useDealMutations";
import { getStageMeta } from "../../../shared/deals/dealStages";
import { usePortalPersona } from "../hooks/usePortalPersona";
import {
  dealForLead,
  effectiveLeadStatus,
  leadJourney,
  leadPropertyLabel,
  leadRelationDate,
  leadStatusLabel,
  nextLeadAction,
  relationshipDateLabel,
  roleLabelForLead,
} from "../lib/portalRelationship";
import { format } from "date-fns";
import { PortalPage } from "../shell/PortalPage";
import type { PortalQuickAction } from "../lib/portalPersona";

/** Ícone de cada atalho — o atalho em si vem do dicionário por persona. */
const QUICK_ACTION_ICONS: Record<PortalQuickAction["key"], typeof Search> = {
  search: Search,
  properties: Briefcase,
  finance: Receipt,
  rentals: Home,
  tickets: Wrench,
  contact: MessageSquareText,
};

const STAGE_LABELS: Record<DealStatus, string> = {
  NEGOTIATION: "Em Negociação",
  PROPOSAL: "Proposta",
  ANALYSIS: "Análise",
  CONTRACT: "Contrato",
  CONVERTED: "Concluído",
  CANCELLED: "Perdido",
};

const STAGE_ORDER: DealStatus[] = ["NEGOTIATION", "PROPOSAL", "ANALYSIS", "CONTRACT", "CONVERTED"];

function getStageProgress(status: DealStatus) {
  const idx = STAGE_ORDER.indexOf(status);
  if (idx < 0) return { current: 0, total: STAGE_ORDER.length, pct: 0 };
  return {
    current: idx + 1,
    total: STAGE_ORDER.length,
    pct: Math.round(((idx + 1) / STAGE_ORDER.length) * 100),
  };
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

function buildPropertyTitle(p: PortalPropertySummary) {
  const parts: string[] = [];
  if (p.bedrooms) parts.push(`${p.bedrooms} quartos`);
  if (p.total_area_m2) parts.push(`${Math.round(p.total_area_m2)}m²`);
  return parts.join(" • ") || p.title || "Imóvel";
}

/** Saudação por horário do dia */
function timeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

function LeadJourneyProgress({ lead }: { lead: PortalOverviewLead }) {
  const steps = leadJourney(effectiveLeadStatus(lead));
  const currentIdx = steps.findIndex((s) => s.state === "current");
  const doneCount = steps.filter((s) => s.state === "done").length;

  return (
    <div className="relative">
      {/* Linha de conexão atrás das bolinhas */}
      <div className="absolute top-[14px] left-0 right-0 h-px bg-border" aria-hidden="true" />
      {/* Preenchimento proporcional */}
      <div
        className="absolute top-[14px] left-0 h-px bg-primary transition-all duration-500"
        style={{
          width: currentIdx >= 0
            ? `${((doneCount + 0.5) / steps.length) * 100}%`
            : `${(doneCount / steps.length) * 100}%`,
        }}
        aria-hidden="true"
      />

      {/* Bolinhas + labels */}
      <div className="relative flex justify-between gap-0">
        {steps.map((step, i) => {
          const isDone = step.state === "done";
          const isCurrent = step.state === "current";
          return (
            <div key={step.key} className="flex flex-col items-center gap-1.5" style={{ flex: "1 1 0", minWidth: 0 }}>
              {/* Bolinha */}
              <div
                className={`relative z-10 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all shrink-0 ${
                  isDone
                    ? "bg-primary border-primary text-primary-foreground"
                    : isCurrent
                    ? "bg-background border-primary shadow-[0_0_0_3px] shadow-primary/20"
                    : "bg-background border-border"
                }`}
              >
                {isDone ? (
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  <span className={`text-[10px] font-bold ${isCurrent ? "text-primary" : "text-muted-foreground/50"}`}>
                    {i + 1}
                  </span>
                )}
              </div>
              {/* Label */}
              <span
                className={`text-[10px] font-semibold leading-tight text-center w-full px-0.5 ${
                  isDone || isCurrent ? "text-primary" : "text-muted-foreground/50"
                }`}
              >
                {step.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PortalDashboard() {
  const { user } = usePortalAuth();
  const navigate = useNavigate();
  const { deals, activeDeal, activeDealId, isLoading, error, retry, setActiveDealId, updateDeal } = usePortalDeals();
  const propertyQuery = usePortalDealProperty(activeDeal?.id);
  const recommendationsQuery = usePortalDealRecommendations(activeDeal?.id);
  const checklistQuery = usePortalDealChecklist(activeDeal?.id);
  const activeProperty = propertyQuery.data ?? null;
  const recommendations = recommendationsQuery.data ?? [];
  const checklist = checklistQuery.data ?? [];
  const isChecklistLoading = checklistQuery.isPending;
  const isPropertyLoading = propertyQuery.isPending;
  const isRecommendationsLoading = recommendationsQuery.isPending;
  const propertyError = propertyQuery.isError && !propertyQuery.data;
  const recommendationsError = recommendationsQuery.isError && !recommendationsQuery.data;
  const queryClient = useQueryClient();
  const overviewQuery = usePortalOverview(!isLoading);
  const overview = overviewQuery.data ?? [];
  const overviewLoading = overviewQuery.isPending;
  const overviewError = overviewQuery.isError;
  const setOverview = (update: (current: PortalOverviewLead[]) => PortalOverviewLead[]) =>
    queryClient.setQueryData<PortalOverviewLead[]>(portalKeys.overview(), (current) => update(current ?? []));
  const [visitOpen, setVisitOpen] = useState(false);
  const [visitLeadId, setVisitLeadId] = useState<string | null>(null);
  const [activeOverviewLeadId, setActiveOverviewLeadId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem("portal_active_lead_id");
    } catch {
      return null;
    }
  });
  const activeOverviewLead = useMemo(
    () => overview.find((lead) => lead.id === activeOverviewLeadId) ?? overview[0] ?? null,
    [activeOverviewLeadId, overview],
  );
  const selectOverviewLead = (leadId: string) => {
    setActiveOverviewLeadId(leadId);
    try {
      window.localStorage.setItem("portal_active_lead_id", leadId);
    } catch {}
  };
  const standaloneLeads = useMemo(
    () => overview.filter((lead) => !dealForLead(lead, deals)),
    [deals, overview],
  );
  const visitLead = useMemo(
    () => overview.find((lead) => lead.id === visitLeadId) ?? activeOverviewLead,
    [activeOverviewLead, overview, visitLeadId],
  );

  /**
   * Negócio de cada lead. Esta jornada (sem negócio ativo) é a única que mostra
   * a visita do lead, mas o `.ics` do portal é servido por NEGÓCIO — a agenda do
   * negócio também devolve as visitas anteriores do lead.
   */
  const dealIdByLead = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of deals) {
      if (d.lead_id) map.set(d.lead_id, d.id);
      if (d.customer_id && !map.has(d.customer_id)) map.set(d.customer_id, d.id);
    }
    return map;
  }, [deals]);

  // Vocabulário do cliente por persona
  const { persona, copy } = usePortalPersona({ leadRole: activeOverviewLead?.role ?? null });
  const openVisitPicker = (lead: PortalOverviewLead) => {
    setVisitLeadId(lead.id);
    setVisitOpen(true);
  };
  const handleRequestVisit = async (values: AppointmentPickerValues) => {
    if (!visitLead) return;
    const request = {
      date: format(values.date, "yyyy-MM-dd"),
      time: values.startTime,
      end_time: values.endTime,
      note: values.note?.trim(),
    };
    try {
      const updating = Boolean(visitLead.visit_request && !isVisitClosed(visitLead.visit_request));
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
                  property_id: updating ? lead.visit_request?.property_id : lead.recommended_property_id,
                  ...request,
                  status: "Aguardando",
                },
              }
            : lead,
        ),
      );
      void queryClient.invalidateQueries({ queryKey: portalKeys.overview() });
    } catch (err: unknown) {
      const message = isAxiosError<{ message?: string }>(err) && (err.response?.status ?? 500) < 500 ? err.response?.data?.message : undefined;
      toast.error(supportErrorMessage(err, message || "Não foi possível solicitar esse horário."));
      throw err;
    }
  };
  const { openContact, opening: chatOpening } = usePortalContact();
  const handleOpenChat = (le: PortalOverviewLead) => openContact({ leadId: le.id });
  const [cancelLoading, setCancelLoading] = useState<string | null>(null);
  const handleCancelVisit = async (le: PortalOverviewLead) => {
    setCancelLoading(le.id);
    try {
      await portalService.cancelLeadVisit(le.id);
      toast.success("Visita cancelada.");
      setOverview((prev) => prev.map((o) => o.id === le.id ? { ...o, visit_request: { ...(o.visit_request!), status: "Cancelado" } } : o));
      void queryClient.invalidateQueries({ queryKey: portalKeys.overview() });
    } catch (err: unknown) {
      toast.error(supportErrorMessage(err, "Não foi possível cancelar a visita."));
      throw err;
    } finally { setCancelLoading(null); }
  };
  const favoritesQuery = usePortalDealFavorites(activeDeal?.id);
  const toggleFavoriteMutation = useToggleDealFavorite(activeDeal?.id);
  const favoriteIds = useMemo(() => new Set(favoritesQuery.data ?? []), [favoritesQuery.data]);

  const refreshChecklist = useCallback(async (dealId: string) => {
    await queryClient.invalidateQueries({ queryKey: portalKeys.dealChecklist(dealId) });
  }, [queryClient]);

  useEffect(() => {
    if (activeDeal?.id && checklistQuery.data && checklistQuery.data !== activeDeal.checklist) {
      updateDeal(activeDeal.id, (previous) => ({ ...previous, checklist: checklistQuery.data }));
    }
  }, [activeDeal?.id, checklistQuery.data, updateDeal]);

  const firstName = user?.firstname || user?.name?.split(" ")[0] || "";
  const greeting = `${timeGreeting()}${firstName ? `, ${firstName}` : ""}`;

  if (isLoading) {
    return <PortalLoading rows={4} />;
  }

  if (error && deals.length === 0) {
    return (
      <PortalPage width="xl" className="px-5 pt-8 overflow-x-hidden">
        <h1 className="text-[24px] font-bold text-foreground tracking-tight">{greeting}</h1>
        <div className="mt-6">
          <PortalError onRetry={retry} />
        </div>
      </PortalPage>
    );
  }

  /* ─────────────────────────────────────────────────────────────────────
     PERSONA: LEAD (sem deal ativo na esteira)
     Layout: imóvel recomendado hero + status atendimento + visita + atalhos
  ───────────────────────────────────────────────────────────────────────*/
  if (!activeDeal) {
    return (
      <PortalPage width="xl" className="px-5 pt-6 pb-10 overflow-x-hidden">
        {/* ── Cabeçalho ── */}
        <header className="flex items-start justify-between gap-3 mb-6">
          <div className="min-w-0">
            <h1 className="text-[28px] font-bold tracking-tight text-foreground leading-tight">
              {greeting} 👋
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {copy.journeyBody}
            </p>
          </div>
          <div className="relative mt-1 shrink-0">
            <NotificationCenter />
            <SystemNotificationPermissionPrompt />
          </div>
        </header>

        <div className="space-y-4">
          {activeOverviewLead ? (
            <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
              {/* Header do card: agência + badge colorido */}
              <div className="flex items-center justify-between gap-2 px-5 pt-5 pb-4 border-b border-border">
                <AgencyIdentity tenantId={activeOverviewLead.tenant_id} showSiteLink />
                <span className={`rounded-full px-2.5 py-1 text-caption font-bold shrink-0 ${
                  ["Visita", "Atendimento", "Visita agendada"].some((s) => effectiveLeadStatus(activeOverviewLead).includes(s))
                    ? "bg-status-ok-soft text-status-ok border border-status-ok/20"
                    : effectiveLeadStatus(activeOverviewLead).toLowerCase().includes("contato")
                      ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400"
                      : "bg-primary/10 text-primary"
                }`}>
                  {leadStatusLabel(effectiveLeadStatus(activeOverviewLead))}
                </span>
              </div>

              <div className="p-5 space-y-4">
                {/* PRÓXIMA AÇÃO — callout visual */}
                <div className="flex items-start gap-3 rounded-xl bg-primary/[0.08] border border-primary/15 p-4">
                  <div className="mt-0.5 shrink-0 w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center">
                    <ArrowRight className="w-4 h-4 text-primary" />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-primary mb-0.5">Próxima ação</p>
                    <p className="text-sm font-bold text-foreground leading-snug">{nextLeadAction(activeOverviewLead).title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">{nextLeadAction(activeOverviewLead).description}</p>
                  </div>
                </div>

                {/* STEPPER VISUAL de etapas */}
                <LeadJourneyProgress lead={activeOverviewLead} />

                {/* Meta: corretor + data */}
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{roleLabelForLead(activeOverviewLead)}</span>
                  {leadRelationDate(activeOverviewLead) && (
                    <span>Atualizado em {relationshipDateLabel(leadRelationDate(activeOverviewLead))}</span>
                  )}
                </div>

                {/* CTA: Button outline w-full */}
                <Button variant="outline" className="w-full" asChild>
                  <Link to={"/portal/atendimentos/" + activeOverviewLead.id}>
                    Ver atendimento completo
                    <ChevronRight className="ml-1 size-4" />
                  </Link>
                </Button>
              </div>
            </div>
          ) : null}

          {/* ── Card: Switcher de atendimentos ── */}
          {overview.length > 1 && (
            <RelationshipSwitcher
              deals={deals}
              leads={overview}
              activeLeadId={activeOverviewLead?.id}
              onSelectDeal={setActiveDealId}
              onSelectLead={selectOverviewLead}
              title="Meus atendimentos"
            />
          )}
          {overviewLoading && <PortalLoading rows={2} header={false} className="px-0 pb-0 pt-0" />}
          {overviewError && !overviewLoading && (
            <PortalError
              title="Não foi possível carregar sua busca"
              description="Você ainda pode explorar os imóveis ou tentar novamente."
              onRetry={() => void overviewQuery.refetch()}
              className="py-8"
            />
          )}

          {/* ── Card Hero: Imóvel recomendado ── */}
          {!overviewLoading &&
            (() => {
              const lead = activeOverviewLead;
              if (!lead) return null;
              const recId = lead.recommended_property_id;
              const recMatch = recId ? lead.matched_properties?.find((m) => m.property.id === recId) : undefined;
              const rec = lead.recommended_property || recMatch?.property;

              // Lead sem imóvel recomendado: exibe card de visita/contato
              if (!recId || !rec) {
                return (
                  <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                    <div className="flex items-center gap-2 mb-3">
                      <CalendarDays className="w-4 h-4 text-primary" />
                      <h2 className="text-base font-bold text-foreground">{copy.visitsTitle}</h2>
                    </div>
                    <p className="text-sm text-muted-foreground mb-4">
                      {copy.propertyVisitCta
                        ? "Visitas agendadas pela imobiliária aparecem aqui. Você pode alterar o horário ou cancelar quando precisar."
                        : copy.visitsEmptyBody}
                    </p>

                    {/* Corretor */}
                    {lead.broker_name && (
                      <div className="flex items-center gap-2 mb-3 p-3 rounded-xl border border-border bg-muted/50">
                        {lead.broker_avatar ? (
                          <img src={lead.broker_avatar} alt={lead.broker_name} className="w-8 h-8 rounded-full object-cover" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center">
                            <UserRound className="w-4 h-4 text-primary" />
                          </div>
                        )}
                        <div>
                          <p className="text-caption text-muted-foreground">Seu corretor</p>
                          <p className="text-sm font-semibold text-foreground">{lead.broker_name}</p>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenChat(lead)}
                        disabled={chatOpening}
                        className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted hover:bg-muted/60 px-4 py-2.5 text-sm font-semibold text-foreground transition-colors disabled:opacity-60"
                      >
                        {chatOpening ? (
                          <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                        ) : (
                          <MessageSquareText className="w-4 h-4 text-muted-foreground" />
                        )}
                        Falar com meu corretor
                      </button>
                      {lead.visit_request?.status ? (
                        <PortalVisitActions
                          lead={lead}
                          dealId={dealIdByLead.get(lead.id)}
                          loadCalendar={() => portalService.downloadLeadVisitCalendar(lead.id)}
                          cancelLoading={cancelLoading === lead.id}
                          onReschedule={openVisitPicker}
                          onCancel={handleCancelVisit}
                        />
                      ) : (
                        <p className="text-sm text-muted-foreground self-center">{copy.visitsEmptyBody}</p>
                      )}
                    </div>
                  </div>
                );
              }

              const valor = describeListingPrice(
                rec ? (isRentListing((rec as any).listing_type) ? (rec as any).rent_price : (rec as any).sale_price) : 0,
                (rec as any)?.listing_type,
              );
              const recScore = recMatch?.score;

              return (
                /* Card Hero: imóvel recomendado com bordas de destaque */
                <div className="rounded-2xl border-2 border-primary/30 bg-card overflow-hidden shadow-sm">
                  {/* Imagem full-width — overflow-hidden impede que a imagem empurre o conteúdo abaixo */}
                  <div className="relative w-full h-52 bg-muted overflow-hidden">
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
                      <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                        <Home className="w-10 h-10 opacity-30" />
                      </div>
                    )}

                    {/* Badge de compatibilidade */}
                    {typeof recScore === "number" && (
                      <span className="absolute top-3 right-3 bg-primary/90 text-primary-foreground text-caption font-bold px-2.5 py-1 rounded-full backdrop-blur-sm">
                        {recScore.toFixed(0)}% compatível
                      </span>
                    )}

                    {/* Badge "Sugestão do corretor" */}
                    <span className="absolute top-3 left-3 inline-flex items-center gap-1 bg-card/95 text-foreground/80 text-caption font-semibold px-2.5 py-1 rounded-full backdrop-blur-sm shadow-sm">
                      <Heart className="w-3 h-3 text-primary" />
                      Sugestão do seu corretor
                    </span>
                  </div>

                  <div className="p-5">
                    {rec ? (
                      <>
                        {/* Título e localização */}
                        <h2 className="text-lg font-bold text-foreground leading-snug truncate">{rec.title}</h2>
                        <p className="mt-0.5 text-sm text-muted-foreground truncate">
                          {[rec.neighborhood, rec.city, rec.state].filter(Boolean).join(", ")}
                        </p>

                        {/* Preço e match */}
                        <div className="flex items-baseline justify-between mt-3 mb-1">
                          <p className="flex items-baseline gap-1.5 text-xl font-bold text-foreground tabular-nums">
                            {valor.label && (
                              <span className="text-caption font-bold uppercase tracking-wide text-muted-foreground">{valor.label}</span>
                            )}
                            <span>{valor.amount}</span>
                            {valor.period && <span className="text-xs font-normal text-muted-foreground">{valor.period}</span>}
                          </p>
                          {typeof recScore === "number" && (
                            <span className="text-xs font-bold text-status-ok">{matchLabel(recScore)}</span>
                          )}
                        </div>

                        {rec && (
                          <p className="text-xs text-muted-foreground flex items-center gap-1.5 mb-4">
                            <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                            {matchReason(rec as any)}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground mb-4">{copy.recommendationsIntro}</p>
                    )}

                    {/* Corretor compacto */}
                    {lead?.broker_name && (
                      <div className="flex items-center gap-2 mb-4 p-3 rounded-xl border border-border bg-muted/40">
                        {lead.broker_avatar ? (
                          <img src={lead.broker_avatar} alt={lead.broker_name} className="w-8 h-8 rounded-full object-cover" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center">
                            <UserRound className="w-4 h-4 text-primary" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-caption text-muted-foreground">Seu corretor</p>
                          <p className="text-sm font-semibold text-foreground truncate">{lead.broker_name}</p>
                        </div>
                      </div>
                    )}

                    {/* CTAs primários */}
                    <div className="flex flex-col gap-2">
                      {/* CTA 1: Ver imóvel — primário full-width */}
                      <Link
                        to={"/portal/imoveis/" + recId}
                        state={{ property: lead?.recommended_property, leadId: lead?.id }}
                        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                      >
                        <Eye className="w-4 h-4 shrink-0" />
                        Ver imóvel
                      </Link>

                      {/* CTA 2: Falar com corretor — secundário full-width, NUNCA flex-1 brigando com PortalVisitActions */}
                      <button
                        type="button"
                        onClick={() => handleOpenChat(lead)}
                        disabled={chatOpening}
                        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background hover:bg-muted py-3 text-sm font-semibold text-foreground transition-colors disabled:opacity-60"
                      >
                        {chatOpening ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0 text-muted-foreground" />
                        ) : (
                          <MessageSquareText className="w-4 h-4 shrink-0 text-muted-foreground" />
                        )}
                        Falar com corretor
                      </button>

                      {/* CTA 3: Visita — terciário full-width, renderizado ABAIXO dos anteriores */}
                      {copy.propertyVisitCta && (
                        lead?.visit_request?.status ? (
                          <div className="w-full">
                            <PortalVisitActions
                              lead={lead}
                              dealId={dealIdByLead.get(lead.id)}
                              loadCalendar={() => portalService.downloadLeadVisitCalendar(lead.id)}
                              cancelLoading={cancelLoading === lead.id}
                              onReschedule={openVisitPicker}
                              onCancel={handleCancelVisit}
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openVisitPicker(lead)}
                            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background hover:bg-muted py-3 text-sm font-semibold text-foreground transition-colors"
                          >
                            <CalendarDays className="w-4 h-4 shrink-0 text-muted-foreground" />
                            {copy.propertyVisitCta}
                          </button>
                        )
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
            mode={visitLead?.visit_request && !isVisitClosed(visitLead.visit_request) ? "reschedule" : "create"}
            defaultValues={visitPickerDefaults(visitLead?.visit_request)}
          />

          {/* ── Imóveis que combinam com você ── */}
          {!overviewLoading && (activeOverviewLead?.matched_properties?.length ?? 0) > 0 && (
            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                  <Heart className="w-4 h-4 text-primary" />
                  Imóveis que combinam com você
                </h2>
              </div>
              <div className="space-y-2">
                {activeOverviewLead!.matched_properties.slice(0, 3).map((mp, i) => {
                  const p = mp.property;
                  const valor = describeListingPrice(
                    isRentListing(p.listing_type) ? p.rent_price : p.sale_price,
                    p.listing_type,
                  );
                  return (
                    <Link
                      key={p.id || i}
                      to={"/portal/imoveis/" + p.id}
                      state={{ property: p, leadId: activeOverviewLead!.id }}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-3 py-2.5 hover:bg-muted/70 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{p.title}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {[p.neighborhood, p.city, p.state].filter(Boolean).join(", ")}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        {valor.hasPrice && (
                          <p className="text-sm font-bold text-foreground">
                            {valor.label && <span className="mr-1 text-caption font-bold uppercase tracking-wide text-muted-foreground">{valor.label}</span>}
                            {valor.amount}
                            {valor.period && <span className="text-caption font-normal text-muted-foreground">{valor.period}</span>}
                          </p>
                        )}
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

          {/* ── Atalhos rápidos (grid 2×2) ── */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="text-base font-bold text-foreground mb-4">Acesso rápido</h2>
            <div className="grid grid-cols-2 gap-3">
              {copy.quickActions.map((action) => {
                const Icon = QUICK_ACTION_ICONS[action.key];
                return (
                  <Link
                    key={action.key}
                    to={action.to}
                    className="flex flex-col gap-3 rounded-xl border border-border bg-card hover:bg-muted/60 p-4 text-left transition-colors active:scale-[0.98]"
                  >
                    <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5 text-primary" />
                    </div>
                    <span className="text-sm font-semibold text-foreground leading-tight">{action.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Texto informativo de quando vai aparecer o negócio */}
          {!activeOverviewLead && (
            <p className="text-xs text-muted-foreground text-center px-4 pb-2">
              Assim que um negócio for aberto para você, ele aparece aqui — acompanhe propostas, imóveis, financeiro e documentos.
            </p>
          )}
        </div>
      </PortalPage>
    );
  }

  /* ─────────────────────────────────────────────────────────────────────
     PERSONA: NEGÓCIO ATIVO (NEGOTIATION → CONTRACT → CONVERTED)
     Layout: progresso → próxima ação → imóvel → atalhos
  ───────────────────────────────────────────────────────────────────────*/
  const progress = getStageProgress(activeDeal.status);
  const pendingDocs = checklist.filter((c) => c.status === "PENDING" || c.status === "REJECTED").length;
  const cityLine = activeProperty
    ? `${activeProperty.neighborhood || ""}${activeProperty.neighborhood ? ", " : ""}${activeProperty.city || ""}${activeProperty.city ? ", " : ""}${activeProperty.state || ""}`
    : "";

  const retryOverview = () => {
    if (activeDeal?.id) void queryClient.invalidateQueries({ queryKey: portalKeys.deal(activeDeal.id) });
  };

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
    <PortalPage width="xl" className="overflow-x-hidden">
      {/* ── Cabeçalho com saudação ── */}
      <header className="relative flex items-start justify-between gap-4 px-5 pb-5 pt-6 sm:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold text-primary uppercase tracking-wide mb-1">{copy.overviewEyebrow}</p>
          <h1 className="text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-3xl">
            {greeting}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
            {copy.stageHeadline[activeDeal.status] ?? "Acompanhe aqui as etapas do seu negócio."}
          </p>
          <div className="mt-3">
            <AgencyIdentity tenantId={activeDeal.tenant_id} showSiteLink />
          </div>
        </div>
        <div className="relative mt-1 shrink-0">
          <NotificationCenter />
          <SystemNotificationPermissionPrompt />
        </div>
      </header>

      {/* ── Switcher de relações ── */}
      <div className="mb-4 px-5 sm:px-8">
        <RelationshipSwitcher
          deals={deals}
          leads={overview}
          activeDealId={activeDealId}
          activeLeadId={null}
          onSelectDeal={setActiveDealId}
          onSelectLead={(leadId) => navigate(`/portal/atendimentos/${leadId}`)}
          title="Minhas relações"
        />
      </div>

      {/* ── Alerta de erro parcial ── */}
      {(propertyQuery.isError || recommendationsQuery.isError || checklistQuery.isError) && (
        <div
          role="status"
          className="mx-5 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-warning/25 bg-status-warning-soft/60 p-4 sm:mx-8"
        >
          <p className="text-sm text-muted-foreground">Algumas informações não foram atualizadas. Tente novamente.</p>
          <Button type="button" variant="outline" size="sm" onClick={retryOverview}>
            Tentar novamente
          </Button>
        </div>
      )}

      <div className="px-5 sm:px-8 space-y-4 pb-6">
        {/* ── Card Progresso: stepper horizontal ── */}
        <DealStageStepper status={activeDeal.status} />

        {/* ── Card Próxima Ação ── */}
        {pendingDocs > 0 || activeDeal.status === "CONTRACT" ? (
          <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
            <div className="flex items-center justify-between p-4 pb-3 border-b border-border">
              <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-status-warning" />
                Sua próxima ação
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (!activeDeal?.id) return;
                  refreshChecklist(activeDeal.id).catch(() => {});
                }}
                disabled={isChecklistLoading}
                className="text-xs font-semibold text-muted-foreground h-7 px-2"
              >
                <RefreshCw className="w-3 h-3 mr-1" />
                {isChecklistLoading ? "Atualizando..." : "Atualizar"}
              </Button>
            </div>
            <div className="divide-y divide-border">
              {pendingDocs > 0 && (
                <Link
                  to={"/portal/deals/" + activeDeal.id}
                  className="flex items-center justify-between p-4 hover:bg-muted/50 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-status-warning-soft flex items-center justify-center shrink-0">
                      <FileText className="w-4 h-4 text-status-warning" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        {pendingDocs} documento{pendingDocs > 1 ? "s" : ""} pendente{pendingDocs > 1 ? "s" : ""}
                      </p>
                      <p className="text-xs text-muted-foreground">Envie para avançar</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground/60 shrink-0" />
                </Link>
              )}

              {activeDeal.status === "CONTRACT" && (
                <Link
                  to={"/portal/deals/" + activeDeal.id}
                  className="flex items-center justify-between p-4 hover:bg-muted/50 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4 text-primary" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-foreground">Contrato disponível</p>
                      <p className="text-xs text-muted-foreground">Pronto para assinatura</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground/60 shrink-0" />
                </Link>
              )}
            </div>
          </div>
        ) : null}

        {/* ── Card Imóvel do negócio ── */}
        <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm">
          {/* Foto */}
          <div className="relative h-48 bg-muted">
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
              <div className="w-full h-full bg-gradient-to-br from-slate-100 to-slate-200 flex flex-col items-center justify-center gap-2 px-4">
                <Home className="w-10 h-10 text-muted-foreground/25" />
                {activeProperty?.address && (
                  <p className="text-sm font-semibold text-muted-foreground/70 text-center leading-tight">
                    {activeProperty.address}
                  </p>
                )}
              </div>
            )}

            {/* Badge de estágio */}
            <div className="absolute top-3 left-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-card/95 px-3 py-1.5 text-caption font-semibold text-foreground/80 shadow-sm backdrop-blur-sm">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    activeDeal.status === "CANCELLED"
                      ? "bg-status-critical"
                      : activeDeal.status === "CONVERTED"
                        ? "bg-status-ok"
                        : "bg-primary"
                  }`}
                />
                {stageMeta.label}
              </span>
            </div>

            {/* Barra de progresso sobreposta */}
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/20">
              <div
                className="h-full bg-primary transition-all"
                style={{ width: `${progress.pct}%` }}
              />
            </div>
          </div>

          <div className="p-5">
            {/* Nome do imóvel */}
            <div className="mb-4">
              <h3 className="text-lg font-bold text-foreground leading-snug">
                {activeProperty?.address || activeProperty?.title || "Imóvel"}
              </h3>
              {cityLine && <p className="text-sm text-muted-foreground mt-0.5">{cityLine}</p>}
            </div>

            {/* Etapa + papel + progresso */}
            <div className="rounded-xl border border-border bg-muted/40 p-3 mb-4">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <p className="text-caption text-muted-foreground mb-0.5">Etapa atual</p>
                  <p className="text-sm font-bold text-foreground">{STAGE_LABELS[activeDeal.status] || activeDeal.status}</p>
                </div>
                <span className="text-caption font-bold px-2 py-0.5 rounded-full bg-card text-foreground/80 border border-border">
                  {persona.label}
                </span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed mb-2">{stageMeta.description}</p>
              {/* Barra de progresso */}
              <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                <div className="h-full bg-status-ok rounded-full transition-all" style={{ width: `${progress.pct}%` }} />
              </div>
              <p className="mt-1.5 text-caption text-muted-foreground">
                Etapa {progress.current} de {progress.total} — {progress.pct}% concluído
              </p>
            </div>

            {/* CTAs primários */}
            <div className="grid gap-2 sm:grid-cols-2">
              <Link
                to={"/portal/deals/" + activeDeal.id}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <FileText className="h-4 w-4" />
                {copy.primaryAction[activeDeal.status] ?? "Acompanhar"}
              </Link>
              {activeProperty?.id && (
                <Link
                  to={"/portal/imoveis/" + activeProperty.id}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card py-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  <Eye className="h-4 w-4" />
                  Ver detalhes do imóvel
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* ── Atalhos rápidos (grid 2×2) ── */}
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <h2 className="text-base font-bold text-foreground mb-3">Acesso rápido</h2>
          <div className="grid grid-cols-2 gap-2.5">
            {copy.quickActions.map((action) => {
              const Icon = QUICK_ACTION_ICONS[action.key];
              return (
                <Link
                  key={action.key}
                  to={action.to}
                  className="flex flex-col gap-2 rounded-xl border border-border bg-muted/40 hover:bg-muted/70 p-3.5 text-left transition-colors"
                >
                  <Icon className="w-5 h-5 text-primary" />
                  <span className="text-sm font-medium text-foreground leading-tight">{action.label}</span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* ── Outros atendimentos (leads sem deal) ── */}
        {standaloneLeads.length > 0 && (
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-base font-bold text-foreground">Outros atendimentos</h2>
                <p className="text-xs text-muted-foreground mt-0.5">Conversas que ainda não viraram negócio.</p>
              </div>
              <Button asChild variant="link" className="h-auto p-0 text-xs font-semibold text-status-ok">
                <Link to="/portal/leads">Ver todos</Link>
              </Button>
            </div>
            <div className="space-y-2">
              {standaloneLeads.slice(0, 3).map((lead) => (
                <Link
                  key={lead.id}
                  to={"/portal/atendimentos/" + lead.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-3.5 hover:bg-muted/70 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{leadPropertyLabel(lead)}</p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">{leadStatusLabel(lead.status)}</p>
                    <div className="mt-1.5"><AgencyIdentity tenantId={lead.tenant_id} compact /></div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* ── Recomendações do deal (carousel horizontal) ── */}
        {copy.recommendationsTitle && (isRecommendationsLoading || recommendationsError || recommendations.length > 0) && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-foreground">{copy.recommendationsTitle}</h2>
              {!recommendationsError && !isRecommendationsLoading && (
                <Button asChild variant="link" className="h-auto p-0 text-xs font-semibold text-status-ok hover:text-status-ok">
                  <Link to="/portal/buscar">Ver todos</Link>
                </Button>
              )}
            </div>

            {isRecommendationsLoading ? (
              <div className="flex gap-3 overflow-hidden -mx-5 px-5" aria-busy="true">
                {[0, 1].map((index) => (
                  <Skeleton key={index} className="min-w-[220px] h-60 rounded-2xl" />
                ))}
              </div>
            ) : recommendationsError ? (
              <PortalError
                title="Não foi possível carregar as recomendações"
                description="Você ainda pode falar com seu corretor e tentar novamente."
                onRetry={retryOverview}
                className="py-6"
              />
            ) : (
              <div className="flex gap-3 overflow-x-auto pb-3 -mx-5 px-5 snap-x scrollbar-hide">
                {recommendations.map((prop) => (
                  <div
                    key={prop.id}
                    className="min-w-[220px] w-[220px] bg-card rounded-2xl border border-border shadow-sm overflow-hidden snap-start shrink-0"
                  >
                    <div className="relative h-32 bg-muted">
                      {(prop as any)?.media?.images?.length || prop.image_url ? (
                        <PropertyMediaCarousel
                          images={(prop as any)?.media?.images}
                          fallbackUrl={prop.image_url}
                          alt={prop.title}
                          className="w-full h-full"
                          imgClassName="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-muted flex items-center justify-center">
                          <Home className="w-6 h-6 text-muted-foreground/30" />
                        </div>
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
                      <p className="text-micro text-muted-foreground mb-1 truncate">
                        {prop.neighborhood} · {prop.city}
                      </p>
                      <h4 className="text-sm font-bold text-foreground mb-1 truncate">{buildPropertyTitle(prop)}</h4>
                      <p className="text-micro text-status-ok font-semibold mb-2 truncate">
                        {matchLabel(prop.match_score)} · {matchReason(prop)}
                      </p>
                      {(() => {
                        const valor = describeListingPrice(prop.price, prop.listing_type);
                        return (
                          <p className="mb-3 flex items-baseline gap-1.5 text-sm font-bold text-foreground">
                            {valor.label && (
                              <span className="text-caption font-bold uppercase tracking-wide text-muted-foreground">{valor.label}</span>
                            )}
                            <span>{valor.amount}</span>
                            {valor.period && <span className="text-micro font-normal text-muted-foreground">{valor.period}</span>}
                          </p>
                        );
                      })()}
                      <div className="flex items-center gap-3 text-caption text-muted-foreground font-medium mb-3">
                        <span className="flex items-center gap-1">🛏 {prop.bedrooms ?? 0}</span>
                        <span className="flex items-center gap-1">🚿 {prop.bathrooms ?? 0}</span>
                        <span className="flex items-center gap-1">🚗 {prop.parking_spaces ?? 0}</span>
                      </div>
                      <Link
                        to={"/portal/imoveis/" + prop.id}
                        className="inline-flex min-h-9 w-full items-center justify-center rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        Ver detalhes
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </PortalPage>
  );
}
