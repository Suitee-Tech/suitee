/**
 * DealPropertyCard — Card com foto, badge de estágio, barra de progresso e CTAs
 * do imóvel associado ao deal ativo.
 */
import { Link } from "react-router";
import { Home, FileText, Eye } from "lucide-react";
import { PropertyMediaCarousel } from "../PropertyMediaCarousel";
import { Button } from "../../../../shared/ui/button";
import { Skeleton } from "../../../../shared/ui/skeleton";
import { DEAL_STAGE_LABELS } from "../../lib/portalLabels";
import type { StageMeta } from "../../../../shared/deals/dealStages";
import type { DealDTO } from "../../../../shared/services/deal.service";
import type { PortalPropertySummary } from "../../services/portal.service";
import type { PortalCopy, PortalPersona } from "../../lib/portalPersona";

interface StageProgress {
  current: number;
  total: number;
  pct: number;
}

export interface DealPropertyCardProps {
  activeDeal: DealDTO;
  activeProperty: PortalPropertySummary | null;
  isPropertyLoading: boolean;
  propertyError: boolean;
  progress: StageProgress;
  stageMeta: StageMeta;
  persona: PortalPersona;
  copy: PortalCopy;
  cityLine: string;
  onRetry: () => void;
}

export function DealPropertyCard({
  activeDeal,
  activeProperty,
  isPropertyLoading,
  propertyError,
  progress,
  stageMeta,
  persona,
  copy,
  cityLine,
  onRetry,
}: DealPropertyCardProps) {
  return (
    <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm">
      {/* Foto */}
      <div className="relative h-48 bg-muted overflow-hidden">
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
  );
}
