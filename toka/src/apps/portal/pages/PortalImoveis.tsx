import { Link } from "react-router";
import { Building2, DollarSign, Loader2 } from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../../../shared/ui/button";
import { PortalEmpty, PortalError } from "../components/PortalState";
import { PortalSiteListingLink } from "../components/PortalSiteListingLink";
import { formatCurrencyBRL0, formatISODateBR } from "../../../shared/utils/format";
import { describeListingPrice } from "../../../shared/utils/listingPrice";
import { PortalPage } from "../shell/PortalPage";
import { PortalPageHeader } from "../shell/PortalPageHeader";
import { AgencyIdentity } from "../components/AgencyIdentity";
import { leadStatusLabel } from "../lib/portalRelationship";
import { usePortalImoveis } from "../hooks/usePortalImoveis";
import { usePortalPersona } from "../hooks/usePortalPersona";

export function PortalImoveis() {
  const { persona } = usePortalPersona();
  const {
    copy,
    items,
    loading,
    error,
    rentalsLoading,
    rentalsError,
    overviewProps,
    hasSuggestedProperties,
    relationGroups,
    reload,
  } = usePortalImoveis();

  return (
    <PortalPage width="xl" className="overflow-x-hidden">
      <PortalPageHeader title={copy.propertiesTitle} />

      <div className="px-5 pt-4 space-y-4">
        {loading && (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin" />
            <p className="text-sm">Carregando imóveis…</p>
          </div>
        )}

        {!loading && error && (
          <div className="space-y-3">
            <PortalError description={error} />
            <Button variant="outline" size="sm" onClick={reload}>
              Tentar novamente
            </Button>
          </div>
        )}

        {!loading && !error && !hasSuggestedProperties && items.length === 0 && !rentalsLoading && !rentalsError && (
          <PortalEmpty
            icon={Building2}
            title={copy.propertiesEmptyTitle}
            description={copy.propertiesEmptyBody}
            action={
              persona.isOwnerSide ? (
                <Button asChild>
                  <Link to="/portal/mensagens">Falar com a imobiliária</Link>
                </Button>
              ) : (
                <Button asChild>
                  <Link to="/portal/buscar">Explorar imóveis</Link>
                </Button>
              )
            }
          />
        )}

        {!loading && !error && hasSuggestedProperties && (
          <div className="space-y-6">
            {relationGroups.map(({ leadId, lead, entries }) => (
              <section key={leadId} className="space-y-3">
                <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <AgencyIdentity tenantId={lead?.tenant_id} showSiteLink />
                    {lead ? (
                      <span className="rounded-full border border-border bg-muted px-2.5 py-1 text-caption font-bold text-muted-foreground">
                        {leadStatusLabel(lead.status)}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      {lead?.broker_name ? "Atendimento com " + lead.broker_name : "Atendimento imobiliário"}
                    </span>
                    <span>· {entries.length} {entries.length === 1 ? "imóvel" : "imóveis"}</span>
                    {lead?.role ? <span>· {lead.role === "owner" ? "Proprietário" : lead.role === "tenant" ? "Locatário" : lead.role === "buyer" ? "Comprador" : "Cliente"}</span> : null}
                  </div>
                </div>
                {entries.map(({ property: p, score, recommended, tenantId }, i) => {
                  const valor = describeListingPrice(
                    p.listing_type === "rent" ? p.rent_price : p.sale_price,
                    p.listing_type,
                  );
                  return (
                    <div key={p.id || i} className="space-y-1">
                      <Link
                        to={"/portal/imoveis/" + p.id}
                        state={{ property: p, tenantId, leadId }}
                        className="block bg-card rounded-2xl border border-border p-4 hover:border-primary-300 hover:shadow-md transition-all"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-20 h-16 sm:w-24 sm:h-20 rounded-xl overflow-hidden shrink-0 bg-muted flex items-center justify-center text-muted-foreground">
                            {p.media_images?.length > 0 ? (
                              <img src={p.media_images[0]} alt={p.title || "Imóvel"} className="w-full h-full object-cover" />
                            ) : p.thumbnail_url ? (
                              <img src={p.thumbnail_url} alt={p.title || "Imóvel"} className="w-full h-full object-cover" />
                            ) : (
                              <Building2 className="w-5 h-5" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                              <p className="min-w-0 text-sm font-bold leading-snug text-foreground line-clamp-2">{p.title || "Imóvel"}</p>
                              {recommended && <span className="shrink-0 whitespace-nowrap rounded-full bg-primary-500/10 px-2 py-0.5 text-caption font-bold text-primary-600">Sugestão do corretor</span>}
                            </div>
                            {(p.neighborhood || p.city) && (
                              <p className="text-xs text-muted-foreground mt-0.5 truncate">{[ p.neighborhood, p.city ].filter(Boolean).join(", ")}</p>
                            )}
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                              <span className="text-sm font-bold text-foreground tabular-nums">
                                {valor.label && <span className="mr-1 text-caption font-bold uppercase tracking-wide text-muted-foreground">{valor.label}</span>}
                                {valor.amount}
                                {valor.period && <span className="text-caption font-normal text-muted-foreground">{valor.period}</span>}
                              </span>
                              {typeof score === "number" && <span className="text-caption font-bold text-status-ok">{(score).toFixed(0)}% compatível</span>}
                            </div>
                          </div>
                        </div>
                      </Link>
                      {tenantId ? (
                        <PortalSiteListingLink propertyId={p.id} tenantId={tenantId} />
                      ) : null}
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
        )}

        {rentalsLoading && (
          <div className="flex flex-col items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" />
            <p>Carregando locações…</p>
          </div>
        )}

        {rentalsError && (
          <div className="space-y-2 rounded-2xl border border-border bg-card p-4">
            <p className="text-sm text-muted-foreground">{rentalsError}</p>
            <Button variant="outline" size="sm" onClick={reload}>
              Tentar novamente
            </Button>
          </div>
        )}

        {items.length > 0 && (
          <p className="pt-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Suas locações
          </p>
        )}

        {items.map(({ rental: r }) => (
          <Link
            key={r.id}
            to={"/portal/locacao/" + r.id}
            className="block bg-card rounded-2xl border border-border p-4 hover:border-primary-300 hover:shadow-md transition-all"
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="w-12 h-12 rounded-xl bg-primary-50 flex items-center justify-center shrink-0">
                <Building2 className="w-6 h-6 text-primary-600" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-base font-bold text-foreground truncate">
                  {overviewProps.find((entry) => entry.property.id === r.property_id)?.property.title || "Imóvel locado"}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {r.status === "ACTIVE"
                    ? "Locação ativa desde "
                    : r.status === "ENDED"
                      ? "Locação iniciada em "
                      : "Locação rescindida — início em "}
                  {r.start_date ? formatISODateBR(r.start_date) : "—"}
                </p>
              </div>
              <span
                className={clsx(
                  "px-2.5 py-1 text-xs font-bold rounded-full shrink-0",
                  r.status === "ACTIVE"
                    ? "bg-status-ok-soft text-status-ok"
                    : r.status === "ENDED"
                      ? "bg-muted text-muted-foreground"
                      : "bg-status-critical-soft text-status-critical",
                )}
              >
                {r.status === "ACTIVE" ? "Locado" : r.status === "ENDED" ? "Encerrado" : "Rescindido"}
              </span>
            </div>
            <div className="bg-primary-50 rounded-xl px-3 py-2 flex items-center gap-2 text-sm">
              <DollarSign className="w-4 h-4 text-primary-600" />
              <span className="text-xs text-muted-foreground">Aluguel mensal:</span>
              <span className="font-bold text-foreground ml-auto">{formatCurrencyBRL0((r.monthly_value_cents || 0) / 100)}</span>
            </div>
          </Link>
        ))}
      </div>
    </PortalPage>
  );
}
