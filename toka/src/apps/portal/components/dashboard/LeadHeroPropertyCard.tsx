/**
 * LeadHeroPropertyCard — Card Hero do imóvel recomendado para a persona Lead.
 *
 * Ramo A (!rec): card de visita/contato sem imóvel recomendado.
 * Ramo B (rec existe): card hero com carousel, badge de compatibilidade, CTAs.
 */
import { Link } from "react-router";
import {
  CalendarDays,
  Eye,
  Heart,
  Home,
  Loader2,
  MessageSquareText,
  Sparkles,
  UserRound,
} from "lucide-react";
import { portalService, type PortalPropertySummary, type PortalOverviewLead } from "../../services/portal.service";
import { PropertyMediaCarousel } from "../PropertyMediaCarousel";
import { PortalVisitActions } from "../PortalVisitActions";
import { describeListingPrice, isRentListing } from "../../../../shared/utils/listingPrice";
import type { PortalCopy } from "../../lib/portalPersona";

// ── Helpers puros de exibição ────────────────────────────────────────────────

export function matchLabel(score?: number): string {
  if (typeof score !== "number") return "Selecionado para você";
  if (score >= 80) return "Excelente combinação";
  if (score >= 60) return "Boa combinação";
  return "Combinação possível";
}

export function matchReason(property: PortalPropertySummary): string {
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

// ── Tipos ────────────────────────────────────────────────────────────────────

export interface LeadHeroPropertyCardProps {
  lead: PortalOverviewLead;
  copy: PortalCopy;
  chatOpening: boolean;
  cancelLoading: string | null;
  dealIdByLead: Map<string, string>;
  handleOpenChat: (lead: PortalOverviewLead) => void;
  openVisitPicker: (lead: PortalOverviewLead) => void;
  handleCancelVisit: (leadId: string, visitId: string) => void;
}

// ── Componente ───────────────────────────────────────────────────────────────

export function LeadHeroPropertyCard({
  lead,
  copy,
  chatOpening,
  cancelLoading,
  dealIdByLead,
  handleOpenChat,
  openVisitPicker,
  handleCancelVisit,
}: LeadHeroPropertyCardProps) {
  const recId = lead.recommended_property_id;
  const recMatch = recId ? lead.matched_properties?.find((m) => m.property.id === recId) : undefined;
  const rec = lead.recommended_property || recMatch?.property;

  // ── Ramo A: sem imóvel recomendado ────────────────────────────────────────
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

  // ── Ramo B: imóvel recomendado ────────────────────────────────────────────
  const valor = describeListingPrice(
    rec ? (isRentListing(rec.listing_type) ? rec.rent_price : rec.sale_price) : 0,
    rec?.listing_type,
  );
  const recScore = recMatch?.score;

  return (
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
}
