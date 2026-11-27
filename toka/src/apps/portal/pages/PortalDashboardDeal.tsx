/**
 * PortalDashboardDeal — Layout do Dashboard para a persona com negócio ativo.
 *
 * Layout: progresso → próxima ação → imóvel → atalhos → recomendações
 */
import { Link, useNavigate } from "react-router";
import {
  Briefcase,
  Receipt,
  Wrench,
  MessageSquareText,
  Heart,
  Home,
  FileText,
  ChevronRight,
  Clock,
  RefreshCw,
  Search,
  Eye,
  AlertCircle,
} from "lucide-react";
import { NotificationCenter } from "../components/NotificationCenter";
import { SystemNotificationPermissionPrompt } from "../../../shared/components/SystemNotificationPermissionPrompt";
import { RelationshipSwitcher } from "../components/RelationshipSwitcher";
import { AgencyIdentity } from "../components/AgencyIdentity";
import { PropertyMediaCarousel } from "../components/PropertyMediaCarousel";
import { PortalError, PortalLoading } from "../components/PortalState";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/skeleton";
import { PortalPage } from "../shell/PortalPage";
import { DealStageStepper } from "../components/DealStageStepper";
import { describeListingPrice } from "../../../shared/utils/listingPrice";
import { getStageMeta } from "../../../shared/deals/dealStages";
import { DEAL_STAGE_LABELS } from "../lib/portalLabels";
import { leadPropertyLabel, leadStatusLabel } from "../lib/portalRelationship";
import type { PortalCopy, PortalPersona, PortalQuickAction } from "../lib/portalPersona";
import type { DealDTO, ChecklistItemDTO } from "../../../shared/services/deal.service";
import type { DealStatus } from "../../../shared/services/deal.service";
import type { PortalPropertySummary, PortalOverviewLead } from "../services/portal.service";

/** Ícone de cada atalho */
const QUICK_ACTION_ICONS: Record<PortalQuickAction["key"], typeof Search> = {
  search: Search,
  properties: Briefcase,
  finance: Receipt,
  rentals: Home,
  tickets: Wrench,
  contact: MessageSquareText,
};

/** Helpers puros de exibição */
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
  return best ? "Combina com seu " + best.label : "Escolhido com base no seu interesse";
}

function buildPropertyTitle(p: PortalPropertySummary) {
  const parts: string[] = [];
  if (p.bedrooms) parts.push(p.bedrooms + " quartos");
  if (p.total_area_m2) parts.push(Math.round(p.total_area_m2) + "m²");
  return parts.join(" • ") || p.title || "Imóvel";
}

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

export interface PortalDashboardDealProps {
  greeting: string;
  activeDeal: DealDTO;
  copy: PortalCopy;
  persona: PortalPersona;
  deals: DealDTO[];
  activeProperty: PortalPropertySummary | null;
  isPropertyLoading: boolean;
  propertyError: boolean;
  checklist: ChecklistItemDTO[];
  isChecklistLoading: boolean;
  recommendations: PortalPropertySummary[];
  isRecommendationsLoading: boolean;
  recommendationsError: boolean;
  favoriteIds: Set<string>;
  toggleFavoriteMutation: { isPending: boolean };
  chatOpening: boolean;
  cancelLoading: string | null;
  overview: PortalOverviewLead[];
  activeOverviewLead: PortalOverviewLead | null;
  overviewLoading: boolean;
  handleOpenChat: (lead: PortalOverviewLead) => void;
  toggleFavorite: (propertyId: string) => Promise<void>;
  setActiveDealId: (id: string) => void;
  selectOverviewLead: (leadId: string) => void;
  refreshChecklist: (dealId: string) => Promise<void>;
  activeDealId: string | null;
  standaloneLeads: PortalOverviewLead[];
  hasPropertyError: boolean;
  hasRecommendationsError: boolean;
  hasChecklistError: boolean;
  onRetry: () => void;
}

export function PortalDashboardDeal({
  greeting,
  activeDeal,
  copy,
  persona,
  deals,
  activeProperty,
  isPropertyLoading,
  propertyError,
  checklist,
  isChecklistLoading,
  recommendations,
  isRecommendationsLoading,
  recommendationsError,
  favoriteIds,
  toggleFavoriteMutation,
  overview,
  activeOverviewLead,
  overviewLoading,
  standaloneLeads,
  selectOverviewLead,
  setActiveDealId,
  activeDealId,
  refreshChecklist,
  toggleFavorite,
  hasPropertyError,
  hasRecommendationsError,
  hasChecklistError,
  onRetry,
}: PortalDashboardDealProps) {
  const navigate = useNavigate();
  const progress = getStageProgress(activeDeal.status);
  const pendingDocs = checklist.filter((c) => c.status === "PENDING" || c.status === "REJECTED").length;
  const cityLine = activeProperty
    ? (activeProperty.neighborhood || "") +
      (activeProperty.neighborhood ? ", " : "") +
      (activeProperty.city || "") +
      (activeProperty.city ? ", " : "") +
      (activeProperty.state || "")
    : "";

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
          onSelectLead={(leadId) => navigate("/portal/atendimentos/" + leadId)}
          title="Minhas relações"
        />
      </div>

      {/* ── Alerta de erro parcial ── */}
      {(hasPropertyError || hasRecommendationsError || hasChecklistError) && (
        <div
          role="status"
          className="mx-5 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-warning/25 bg-status-warning-soft/60 p-4 sm:mx-8"
        >
          <p className="text-sm text-muted-foreground">Algumas informações não foram atualizadas. Tente novamente.</p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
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
                <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                  Tentar novamente
                </Button>
              </div>
            ) : (activeProperty?.images?.length || activeProperty?.image_url) ? (
              <PropertyMediaCarousel
                images={activeProperty?.images}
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
                  className={"h-1.5 w-1.5 rounded-full " + (
                    activeDeal.status === "CANCELLED"
                      ? "bg-status-critical"
                      : activeDeal.status === "CONVERTED"
                        ? "bg-status-ok"
                        : "bg-primary"
                  )}
                />
                {stageMeta.label}
              </span>
            </div>

            {/* Barra de progresso sobreposta */}
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/20">
              <div
                className="h-full bg-primary transition-all"
                style={{ width: progress.pct + "%" }}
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
                  <p className="text-sm font-bold text-foreground">{DEAL_STAGE_LABELS[activeDeal.status] || activeDeal.status}</p>
                </div>
                <span className="text-caption font-bold px-2 py-0.5 rounded-full bg-card text-foreground/80 border border-border">
                  {persona.label}
                </span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed mb-2">{stageMeta.description}</p>
              {/* Barra de progresso */}
              <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                <div className="h-full bg-status-ok rounded-full transition-all" style={{ width: progress.pct + "%" }} />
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
                onRetry={onRetry}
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
                      {prop?.images?.length || prop.image_url ? (
                        <PropertyMediaCarousel
                          images={prop?.images}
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
                        {typeof prop.match_score === "number" ? Math.round(prop.match_score) + "% match" : "Selecionado"}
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
