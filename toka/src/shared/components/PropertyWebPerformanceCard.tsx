import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Eye, Globe2, Loader2, Users } from "lucide-react";
import { Link } from "react-router";

import { useOptionalAuth } from "../context/AuthContext";
import { usePermissionsContext } from "../context/PermissionsContext";
import { siteService } from "../services/site.service";
import { safeExternalUrl } from "../utils/sanitizeHtmlUrl";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { MetricValue } from "../ui/metric-value";

/**
 * Link canônico do anúncio no host comercial (`{marca}.imoveis...`).
 *
 * Só aparece quando o imóvel está de fato publicado na vitrine. Um link para
 * uma URL que responde 404 é pior que nenhum link: o corretor manda para o
 * comprador e o comprador vê "não encontrado".
 */
export function PropertySiteLink({ propertyId }: { propertyId: string }) {
  const { can } = usePermissionsContext();
  const tenantId = useOptionalAuth()?.user?.current_company_id;
  // A URL é pública e o link mora no detalhe do imóvel: a leitura acompanha
  // `properties:read`, não a gestão da vitrine.
  const canReadProperty = can("properties:read");

  const { data } = useQuery({
    queryKey: ["site", "listing-url", tenantId ?? "no-tenant", propertyId],
    queryFn: () => siteService.listingUrl(propertyId),
    enabled: canReadProperty && Boolean(propertyId),
    staleTime: 60_000,
    retry: false,
  });

  const safePublicUrl = safeExternalUrl(data?.public_url, { allowRelative: false });
  if (!data?.published || !safePublicUrl) return null;

  return (
    <Button variant="outline" asChild>
      <a href={safePublicUrl} target="_blank" rel="noopener noreferrer">
        <ExternalLink className="size-4" aria-hidden="true" />
        Ver no site
      </a>
    </Button>
  );
}

/**
 * Card "Performance Web" do detalhe do imóvel.
 *
 * Pageviews não passam pelo barramento: são lidos sob demanda do toca-sites
 * (7/30 dias) e limitados ao tenant do JWT. Sem `sites:read` o card não é
 * renderizado — não há métrica de vitrine para quem não administra a vitrine.
 */
export function PropertyWebPerformanceCard({
  propertyId,
  publicationStatus,
  propertyStatus,
}: {
  propertyId: string;
  publicationStatus?: "draft" | "published";
  propertyStatus?: string;
}) {
  const { can } = usePermissionsContext();
  const tenantId = useOptionalAuth()?.user?.current_company_id;
  const canReadSite = can("sites:read");

  const { data, isLoading } = useQuery({
    queryKey: ["site", "listing-stats", tenantId ?? "no-tenant", propertyId],
    queryFn: () => siteService.listingStats(propertyId),
    enabled: canReadSite && Boolean(propertyId),
    staleTime: 60_000,
    retry: false,
  });

  if (!canReadSite) return null;

  const safePublicUrl = safeExternalUrl(data?.public_url, { allowRelative: false });
  const published = Boolean(safePublicUrl);
  const pendingSite =
    !published &&
    publicationStatus === "published" &&
    (!propertyStatus || propertyStatus === "Anunciado");
  const statusLabel = published ? "No site" : pendingSite ? "Site inativo" : "Fora do site";
  const statusClass = published
    ? "bg-status-ok-soft text-status-ok border-status-ok/30"
    : "bg-status-warning-soft text-status-warning border-status-warning/30";

  return (
    <Card className="overflow-hidden border-0 bg-gradient-to-br from-primary-900 to-primary-700 text-white">
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-caption font-bold uppercase tracking-wider text-white/80">
              <Globe2 className="size-4" aria-hidden="true" />
              Performance Web
            </p>
            <p className="mt-1 text-sm text-white/80">
              {published
                ? "Este anúncio está no site de imóveis da sua imobiliária."
                : pendingSite
                  ? "Imóvel liberado, mas o site público da imobiliária ainda não está ativo."
                  : "Este anúncio ainda não está publicado no site de imóveis."}
            </p>
          </div>
          <span className={`rounded-full border px-2.5 py-1 text-caption font-bold uppercase tracking-wider ${statusClass}`}>
            {statusLabel}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:max-w-md">
          <div className="min-w-0 rounded-xl border border-white/15 bg-white/10 px-4 py-3">
            <p className="flex items-center gap-1.5 text-caption font-bold uppercase tracking-wider text-white/80">
              <Eye className="size-3.5 shrink-0" aria-hidden="true" />
              Visualizações (7d)
            </p>
            {isLoading ? (
              <div className="mt-1">
                <Loader2 className="size-5 animate-spin text-white" aria-hidden="true" />
              </div>
            ) : (
              <MetricValue value={data?.views_7d ?? 0} size="lg" wrapperClassName="mt-1" className="text-white" />
            )}
          </div>
          <div className="min-w-0 rounded-xl border border-white/15 bg-white/10 px-4 py-3">
            <p className="flex items-center gap-1.5 text-caption font-bold uppercase tracking-wider text-white/80">
              <Users className="size-3.5 shrink-0" aria-hidden="true" />
              Leads gerados (7d)
            </p>
            {isLoading ? (
              <div className="mt-1">
                <Loader2 className="size-5 animate-spin text-white" aria-hidden="true" />
              </div>
            ) : (
              <MetricValue value={data?.leads_7d ?? 0} size="lg" wrapperClassName="mt-1" className="text-white" />
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {safePublicUrl ? (
            <Button variant="secondary" size="sm" asChild>
              <a href={safePublicUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-4" aria-hidden="true" />
                Abrir anúncio no site
              </a>
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" className="text-white hover:bg-white/10 hover:text-white" asChild>
            <Link to="/site">Configurar site de imóveis</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
