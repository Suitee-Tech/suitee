import { Crown, Sparkles } from "lucide-react";
import { useInRouterContext, useNavigate } from "react-router";
import { Badge } from "../../ui/badge";
import { cn } from "../../ui/utils";
import { useSubscriptionAccess } from "../../context/SubscriptionAccessContext";
import { daysLabel, remainingDays } from "../../utils/subscription";
import { type PlanFeatureKey, useCanManageSubscription } from "./planLabels";

export interface PremiumFeatureBadgeProps {
  feature: PlanFeatureKey;
  compact?: boolean;
  showWhenPro?: boolean;
  className?: string;
}

function InteractiveBadge({
  to,
  children,
  variant,
  title,
  className,
}: {
  to: string;
  children: React.ReactNode;
  variant: "info" | "warning" | "success";
  title: string;
  className?: string;
}) {
  const inRouter = useInRouterContext();
  if (!inRouter) {
    return (
      <Badge variant={variant} title={title} className={className}>
        {children}
      </Badge>
    );
  }
  return <RouterInteractiveBadge to={to} variant={variant} title={title} className={className}>{children}</RouterInteractiveBadge>;
}

function RouterInteractiveBadge({
  to,
  children,
  variant,
  title,
  className,
}: {
  to: string;
  children: React.ReactNode;
  variant: "info" | "warning" | "success";
  title: string;
  className?: string;
}) {
  const navigate = useNavigate();
  return (
    <Badge
      variant={variant}
      title={title}
      className={cn("cursor-pointer hover:opacity-90", className)}
      onClick={() => navigate(to)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          navigate(to);
        }
      }}
    >
      {children}
    </Badge>
  );
}

/**
 * Sinaliza durante o teste grátis (TRIALING) que o módulo em uso pertence ao
 * plano Pro, e destaca quando exige upgrade no Starter/expirado.
 */
export function PremiumFeatureBadge({
  feature,
  compact = false,
  showWhenPro = false,
  className,
}: PremiumFeatureBadgeProps) {
  const { access, hasFeature } = useSubscriptionAccess();
  const canManage = useCanManageSubscription();

  if (!access) return null;

  const isEnterpriseFeature = feature === "custom_domain";
  const entitled = hasFeature(feature);
  const isTrial = access.status === "TRIALING";

  if (isTrial && entitled) {
    const daysSuffix =
      !compact && access.trial_ends_at
        ? ` · ${daysLabel(remainingDays(access.trial_ends_at))}`
        : "";
    const text = compact
      ? "Recurso Pro · no seu teste grátis"
      : `Recurso Pro · no seu teste grátis${daysSuffix}`;
    const tooltip = "Você está usando um recurso do plano Pro liberado no período de teste.";

    if (canManage) {
      return (
        <InteractiveBadge to="/assinatura" variant="info" title={tooltip} className={className}>
          <Sparkles className="size-3" />
          {text}
        </InteractiveBadge>
      );
    }
    return (
      <Badge variant="info" title={tooltip} className={className}>
        <Sparkles className="size-3" />
        {text}
      </Badge>
    );
  }

  if (access.access_control_enabled && (!access.entitled || !entitled)) {
    const text = isEnterpriseFeature ? "Plano Enterprise" : "Plano Pro";
    const tooltip = isEnterpriseFeature
      ? "Recurso exclusivo do plano Enterprise sob consulta."
      : "Recurso disponível no plano Pro. Faça upgrade para liberar.";
    if (canManage) {
      return (
        <InteractiveBadge to="/assinatura" variant="warning" title={tooltip} className={className}>
          <Crown className="size-3" />
          {text}
        </InteractiveBadge>
      );
    }
    return (
      <Badge variant="warning" title={tooltip} className={className}>
        <Crown className="size-3" />
        {text}
      </Badge>
    );
  }

  if (showWhenPro && access.status === "ACTIVE" && entitled) {
    return (
      <Badge variant="success" className={className}>
        <Crown className="size-3" />
        Pro
      </Badge>
    );
  }

  return null;
}
