import { Loader2, MapPin, MessageSquareText, CalendarDays, Sparkles } from "lucide-react";
import { Button } from "../../../shared/ui/button";
import { PropertyGallery } from "../components/PropertyGallery";
import { PortalError } from "../components/PortalState";
import { AppointmentPickerDialog } from "../components/AppointmentPickerDialog";
import { PortalPage } from "../shell/PortalPage";
import { PortalPageHeader } from "../shell/PortalPageHeader";
import { PortalSiteListingLink } from "../components/PortalSiteListingLink";
import { usePortalImovelDetail } from "../hooks/usePortalImovelDetail";
import { formatPortalLocation } from "../lib/portalRelationship";
import { amenityLabel, formatBRDate, propertyMatchLabel } from "./portalPropertyPresentation";
import { visitStatusLabel } from "./portalVisitPresentation";

export function PortalImovelDetail() {
  const {
    navigate, property, rec, lead, recMatch, activeVisit, copy,
    visitOpen, setVisitOpen, visitPickerDefaults,
    chatLoading, specs, siteTenantId,
    loading, error,
    handleScheduleVisit, handleOpenChat, handleRetry,
  } = usePortalImovelDetail();

  if (loading) {
    return (
      <PortalPage variant="full" className="items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </PortalPage>
    );
  }

  if (error) {
    return (
      <PortalPage variant="full" className="px-5 pt-8">
        <PortalError description={error} onRetry={handleRetry} />
      </PortalPage>
    );
  }

  if (!rec) {
    return (
      <PortalPage variant="full" className="items-center justify-center gap-3 px-8 text-center">
        <p className="text-sm text-muted-foreground">Imóvel não encontrado.</p>
        <p className="text-xs text-muted-foreground">
          Ele pode ter saído da carteira ou não faz parte das sugestões do seu atendimento.
        </p>
        <Button variant="outline" size="sm" onClick={() => navigate("/portal/buscar")}>
          Ver imóveis disponíveis
        </Button>
      </PortalPage>
    );
  }

  const matchLabel = typeof recMatch?.score === "number"
    ? propertyMatchLabel(recMatch.score) + " · "
    : "";

  return (
    <PortalPage variant="full">
      <PortalPageHeader title={property?.title || "Imóvel"} backTo="/portal/imoveis" />

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="relative">
          <PropertyGallery
            images={property?.images}
            fallbackUrl={property?.image_url}
            alt={property?.title}
            className="w-full h-56 sm:h-72"
          />
        </div>

        <div className="p-5 space-y-4">
          {/* Location */}
          <div>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <MapPin className="h-4 w-4 text-primary-600" aria-hidden="true" />
              {formatPortalLocation(property) || "Localização sob consulta"}
            </p>
            {property?.address ? (
              <p className="mt-1 text-xs text-muted-foreground">{property.address}</p>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">{copy.propertyAddressHint}</p>
            )}
          </div>

          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
            {matchLabel}{lead ? (
              typeof recMatch?.score === "number"
                ? propertyMatchLabel(recMatch.score)
                : "Selecionado para você"
            ) : ""}
          </p>

          {/* Specs grid */}
          {specs.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {specs.map((spec) => (
                <div key={spec.label} className="rounded-xl border border-border bg-muted/30 px-3 py-2">
                  <spec.icon className="h-4 w-4 text-primary-600" aria-hidden="true" />
                  <p className="mt-1 text-sm font-bold text-foreground tabular-nums">{spec.value}</p>
                  <p className="text-caption text-muted-foreground">{spec.label}</p>
                </div>
              ))}
            </div>
          )}

          {/* Amenities */}
          {property?.amenities && property.amenities.length > 0 && (
            <div>
              <h2 className="text-sm font-bold text-foreground">Características e lazer</h2>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {property.amenities.map((amenity) => (
                  <span
                    key={amenity}
                    className="rounded-full border border-border bg-card px-2.5 py-1 text-caption font-semibold text-muted-foreground"
                  >
                    {amenityLabel(amenity)}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Description */}
          {property?.description && (
            <div>
              <h2 className="text-sm font-bold text-foreground">Sobre o imóvel</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{property.description}</p>
            </div>
          )}

          {/* Broker */}
          {lead?.broker_name && (
            <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
              {lead.broker_avatar ? (
                <img src={lead.broker_avatar} alt={lead.broker_name} className="w-7 h-7 rounded-full object-cover" />
              ) : (
                <div className="w-7 h-7 rounded-full bg-primary/15 text-primary text-caption font-bold flex items-center justify-center">
                  C
                </div>
              )}
              Corretor: <strong className="text-foreground">{lead.broker_name}</strong>
            </div>
          )}

          {/* Visit status */}
          {lead?.visit_request?.status && lead.visit_request.property_id === property?.id && (
            <p className="text-xs font-bold text-status-ok mt-4">
              {visitStatusLabel(lead.visit_request) + " · " + formatBRDate(lead.visit_request.date) + " " + lead.visit_request.time + (lead.visit_request.end_time ? "–" + lead.visit_request.end_time : "")}
            </p>
          )}

          {/* Owner hint */}
          {copy.propertyVisitOwnerHint && (
            <p className="mt-4 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              {copy.propertyVisitOwnerHint}
            </p>
          )}

          {/* CTAs */}
          <div className="flex flex-col gap-2 mt-4">
            <button
              onClick={handleOpenChat}
              disabled={chatLoading}
              className="w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {chatLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageSquareText className="w-4 h-4" />}
              {copy.propertyContactCta}
            </button>
            {copy.propertyVisitCta && (
              <button
                onClick={() => setVisitOpen(true)}
                className="w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background hover:bg-muted text-sm font-semibold text-foreground transition-colors"
              >
                <CalendarDays className="w-4 h-4 text-muted-foreground" />
                {activeVisit ? copy.propertyVisitReschedule : copy.propertyVisitCta}
              </button>
            )}
            <PortalSiteListingLink propertyId={property?.id} tenantId={siteTenantId} />
          </div>
        </div>
      </div>

      {copy.propertyVisitCta && (
        <AppointmentPickerDialog
          open={visitOpen}
          onOpenChange={setVisitOpen}
          propertyLabel={property?.title}
          onSubmit={handleScheduleVisit}
          mode={activeVisit ? "reschedule" : "create"}
          defaultValues={visitPickerDefaults(activeVisit)}
        />
      )}
    </PortalPage>
  );
}
