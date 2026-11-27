/**
 * PortalDashboardLead — Layout do Dashboard para a persona Lead (sem deal ativo).
 *
 * Foco: imóvel recomendado hero + status do atendimento + visita + atalhos
 */
import { Link } from "react-router";
import { portalService, type PortalPropertySummary, type PortalOverviewLead } from "../services/portal.service";
import {
  CalendarDays,
  ChevronRight,
  Heart,
  Home,
  Loader2,
  MessageSquareText,
  ArrowRight,
  Eye,
  Sparkles,
  Search,
  Briefcase,
  Receipt,
  Wrench,
} from "lucide-react";
import { NotificationCenter } from "../components/NotificationCenter";
import { SystemNotificationPermissionPrompt } from "../../../shared/components/SystemNotificationPermissionPrompt";
import { RelationshipSwitcher } from "../components/RelationshipSwitcher";
import { AgencyIdentity } from "../components/AgencyIdentity";
import { PropertyMediaCarousel } from "../components/PropertyMediaCarousel";
import { PortalError, PortalLoading } from "../components/PortalState";
import { AppointmentPickerDialog, type AppointmentPickerValues } from "../components/AppointmentPickerDialog";
import { PortalVisitActions } from "../components/PortalVisitActions";
import { Button } from "../../../shared/ui/button";
import { PortalPage } from "../shell/PortalPage";
import { describeListingPrice, isRentListing } from "../../../shared/utils/listingPrice";
import { isVisitClosed, visitPickerDefaults } from "./portalVisitPresentation";
import {
  effectiveLeadStatus,
  leadJourney,
  leadRelationDate,
  leadStatusLabel,
  nextLeadAction,
  relationshipDateLabel,
  roleLabelForLead,
} from "../lib/portalRelationship";
import type { PortalCopy, PortalQuickAction } from "../lib/portalPersona";
import type { DealDTO } from "../../../shared/services/deal.service";
import { UserRound } from "lucide-react";

/** Ícone de cada atalho — reutilizado do dashboard pai */
const QUICK_ACTION_ICONS: Record<PortalQuickAction["key"], typeof Search> = {
  search: Search,
  properties: Briefcase,
  finance: Receipt,
  rentals: Home,
  tickets: Wrench,
  contact: MessageSquareText,
};

/** Helpers puros de exibição — movidos do PortalDashboard */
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

/** Stepper de jornada do lead */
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

export interface PortalDashboardLeadProps {
  greeting: string;
  copy: PortalCopy;
  overview: PortalOverviewLead[];
  activeOverviewLead: PortalOverviewLead | null;
  overviewLoading: boolean;
  overviewError: boolean;
  overviewRefetch: () => void;
  deals: DealDTO[];
  visitOpen: boolean;
  setVisitOpen: (v: boolean) => void;
  visitLead: PortalOverviewLead | null;
  cancelLoading: string | null;
  chatOpening: boolean;
  favoriteIds: Set<string>;
  toggleFavoriteMutation: { isPending: boolean };
  recommendations: PortalPropertySummary[];
  isRecommendationsLoading: boolean;
  recommendationsError: boolean;
  standaloneLeads: PortalOverviewLead[];
  selectOverviewLead: (id: string) => void;
  handleOpenChat: (lead: PortalOverviewLead) => void;
  handleRequestVisit: (values: AppointmentPickerValues) => Promise<void>;
  handleCancelVisit: (lead: PortalOverviewLead) => Promise<void>;
  openVisitPicker: (lead: PortalOverviewLead) => void;
  toggleFavorite: (propertyId: string) => Promise<void>;
  setActiveDealId: (id: string) => void;
  dealIdByLead: Map<string, string>;
}

export function PortalDashboardLead({
  greeting,
  copy,
  overview,
  activeOverviewLead,
  overviewLoading,
  overviewError,
  overviewRefetch,
  deals,
  visitOpen,
  setVisitOpen,
  visitLead,
  cancelLoading,
  chatOpening,
  visitOpen: _visitOpen,
  standaloneLeads,
  selectOverviewLead,
  handleOpenChat,
  handleRequestVisit,
  handleCancelVisit,
  openVisitPicker,
  setActiveDealId,
  dealIdByLead,
}: PortalDashboardLeadProps) {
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
            onRetry={overviewRefetch}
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
              rec ? (isRentListing(rec.listing_type) ? rec.rent_price : rec.sale_price) : 0,
              rec?.listing_type,
            );
            const recScore = recMatch?.score;

            return (
              /* Card Hero: imóvel recomendado com bordas de destaque */
              <div className="rounded-2xl border-2 border-primary/30 bg-card overflow-hidden shadow-sm">
                {/* Imagem full-width */}
                <div className="relative w-full h-52 bg-muted overflow-hidden">
                  {rec?.media_images?.length > 0 ? (
                    <PropertyMediaCarousel
                      images={rec.media_images.map((u: string) => ({ url: u }))}
                      fallbackUrl={rec.thumbnail_url}
                      alt={rec?.title || "Imóvel"}
                      className="w-full h-full"
                      imgClassName="w-full h-full object-cover"
                    />
                  ) : rec?.thumbnail_url ? (
                    <img src={rec.thumbnail_url} alt={rec?.title || "Imóvel"} className="w-full h-full object-cover" />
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
                          {matchReason(rec)}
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

                    {/* CTA 2: Falar com corretor — secundário full-width */}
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

                    {/* CTA 3: Visita — terciário full-width */}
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
