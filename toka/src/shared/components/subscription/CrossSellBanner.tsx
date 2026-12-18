import { useState } from "react";
import { ArrowUpRight, Crown, Sparkles, X } from "lucide-react";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { cn } from "../../ui/utils";
import { useSubscriptionAccess } from "../../context/SubscriptionAccessContext";
import { PlanActionButton } from "./PlanActionButton";
import { type PlanFeatureKey, useCanManageSubscription } from "./planLabels";

export interface CrossSellBannerProps {
  feature: PlanFeatureKey;
  title: string;
  description: string;
  trialDescription?: string;
  ctaLabel?: string;
  storageKey?: string;
  className?: string;
}

function readDismissed(storageKey?: string): boolean {
  if (!storageKey || typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(storageKey) === "1";
  } catch {
    return false;
  }
}

/**
 * Conecta fluxos do plano Starter às capacidades avançadas do plano Pro
 * (cross-sell contextual) ou reforça durante o trial que o recurso é Pro.
 */
export function CrossSellBanner({
  feature,
  title,
  description,
  trialDescription,
  ctaLabel,
  storageKey,
  className,
}: CrossSellBannerProps) {
  const { access, hasFeature } = useSubscriptionAccess();
  const canManage = useCanManageSubscription();
  const [dismissed, setDismissed] = useState(() => readDismissed(storageKey));

  if (!access?.access_control_enabled || dismissed) {
    return null;
  }

  const hasAccess = hasFeature(feature);
  const isTrial = access.status === "TRIALING";

  if (hasAccess && !isTrial) {
    return null;
  }

  const dismiss = () => {
    setDismissed(true);
    if (storageKey && typeof window !== "undefined") {
      try {
        window.sessionStorage.setItem(storageKey, "1");
      } catch {
        // Ignora indisponibilidade de storage em ambientes restritos.
      }
    }
  };

  const inTrialMode = hasAccess && isTrial;
  const isEnterpriseFeature = feature === "custom_domain";

  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between",
        inTrialMode
          ? "border-primary/25 bg-primary/5"
          : "border-status-warning/30 bg-status-warning-soft/35",
        className,
      )}
      role="region"
      aria-label={title}
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={inTrialMode ? "info" : "warning"}>
            {inTrialMode ? (
              <>
                <Sparkles className="size-3" />
                Recurso Pro no teste grátis
              </>
            ) : (
              <>
                <Crown className="size-3" />
                {isEnterpriseFeature ? "Plano Enterprise" : "Plano Pro"}
              </>
            )}
          </Badge>
          <p className="text-sm font-semibold text-foreground">{title}</p>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {inTrialMode ? (trialDescription ?? description) : description}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {canManage ? (
          <PlanActionButton size="sm" variant={inTrialMode ? "outline" : "default"}>
            {ctaLabel ?? (inTrialMode ? "Garantir no Pro" : isEnterpriseFeature ? "Conhecer Enterprise" : "Desbloquear no Pro")}
            <ArrowUpRight className="ml-1 size-3.5" />
          </PlanActionButton>
        ) : (
          <span className="text-xs text-muted-foreground">
            {inTrialMode
              ? "Incluso no plano Pro durante o teste grátis"
              : "Disponível para administradores em Assinatura & Consumo"}
          </span>
        )}
        {storageKey && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground"
            aria-label="Ocultar aviso"
            onClick={dismiss}
          >
            <X className="size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
