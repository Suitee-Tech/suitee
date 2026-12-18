import { AlertTriangle, Gauge } from "lucide-react";
import { useInRouterContext, useNavigate } from "react-router";
import { Badge } from "../../ui/badge";
import { cn } from "../../ui/utils";
import { useSubscriptionAccess } from "../../context/SubscriptionAccessContext";
import { formatResourceLabel, type PlanResourceKey, useCanManageSubscription } from "./planLabels";

export interface PlanQuotaBadgeProps {
  resource: PlanResourceKey;
  thresholdPct?: number;
  alwaysShow?: boolean;
  className?: string;
}

function QuotaBadgeInner({
  variant,
  title,
  canNavigate,
  className,
  children,
}: {
  variant: "critical" | "warning" | "neutral";
  title: string;
  canNavigate: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const inRouter = useInRouterContext();
  if (inRouter && canNavigate) {
    return (
      <RouterQuotaBadge variant={variant} title={title} className={className}>
        {children}
      </RouterQuotaBadge>
    );
  }
  return (
    <Badge variant={variant} title={title} className={className}>
      {children}
    </Badge>
  );
}

function RouterQuotaBadge({
  variant,
  title,
  className,
  children,
}: {
  variant: "critical" | "warning" | "neutral";
  title: string;
  className?: string;
  children: React.ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <Badge
      variant={variant}
      title={title}
      className={cn("cursor-pointer hover:opacity-90", className)}
      onClick={() => navigate("/assinatura")}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          navigate("/assinatura");
        }
      }}
    >
      {children}
    </Badge>
  );
}

/**
 * Mostra consumo vs cota do plano (ex.: 175/200 leads) perto do botão de criação
 * e incentiva upgrade quando próximo ou no limite.
 */
export function PlanQuotaBadge({
  resource,
  thresholdPct = 70,
  alwaysShow = false,
  className,
}: PlanQuotaBadgeProps) {
  const { access } = useSubscriptionAccess();
  const canManage = useCanManageSubscription();

  const used = access?.usage?.[resource];
  const limit = access?.plan?.limits?.[resource];

  if (
    !access?.access_control_enabled ||
    !access.entitled ||
    typeof used !== "number" ||
    typeof limit !== "number" ||
    limit <= 0
  ) {
    return null;
  }

  const pct = Math.min(100, Math.round((used / limit) * 100));
  if (!alwaysShow && pct < thresholdPct) {
    return null;
  }

  const label = formatResourceLabel(resource);
  const usedStr = used.toLocaleString("pt-BR");
  const limitStr = limit.toLocaleString("pt-BR");

  const isCritical = pct >= 100;
  const isWarning = pct >= 80 && pct < 100;
  const variant = isCritical ? "critical" : isWarning ? "warning" : "neutral";

  const copy = isCritical
    ? `Limite de ${label.plural} (${usedStr}/${limitStr}) · Ampliar`
    : isWarning
      ? `${usedStr}/${limitStr} ${label.plural} · Quase no limite`
      : `${usedStr}/${limitStr} ${label.plural}`;

  const title = isCritical
    ? `Você atingiu a cota de ${limitStr} ${label.plural} do seu plano atual.`
    : `Uso atual: ${usedStr} de ${limitStr} ${label.plural} (${pct}%).`;

  return (
    <QuotaBadgeInner
      variant={variant}
      title={title}
      canNavigate={canManage}
      className={cn("tabular-nums", className)}
    >
      {isCritical || isWarning ? <AlertTriangle className="size-3" /> : <Gauge className="size-3" />}
      {copy}
    </QuotaBadgeInner>
  );
}
