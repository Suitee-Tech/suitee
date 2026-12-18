import { AlertTriangle, Crown, Lock } from "lucide-react";
import { cn } from "../../ui/utils";
import { useSubscriptionAccess } from "../../context/SubscriptionAccessContext";
import { dateBR, daysLabel, remainingDays } from "../../utils/subscription";
import { PlanActionButton } from "./PlanActionButton";
import { formatResourceLabel, useCanManageSubscription } from "./planLabels";

/**
 * Faixa discreta no topo da área autenticada para alertar toda a equipe nos
 * momentos críticos: fim iminente do teste grátis, pagamento pendente, conta
 * expirada ou uso acima da cota após mudança de plano.
 */
export function SubscriptionStatusBanner() {
  const { access } = useSubscriptionAccess();
  const canManage = useCanManageSubscription();

  if (!access?.access_control_enabled) return null;

  const isExpired = !access.entitled;
  const isPastDue = access.entitled && access.status === "PAST_DUE";
  const trialDaysLeft =
    access.entitled && access.status === "TRIALING" && access.trial_ends_at
      ? remainingDays(access.trial_ends_at)
      : null;
  const trialUrgent = trialDaysLeft !== null && trialDaysLeft <= 3;
  const overLimitResources = access.entitled && access.over_limit ? access.over_limit : [];

  if (!isExpired && !isPastDue && !trialUrgent && overLimitResources.length === 0) {
    return null;
  }

  let tone = "border-status-warning/30 bg-status-warning-soft/50 text-foreground";
  let icon = <AlertTriangle className="size-4 shrink-0 text-status-warning" />;
  let message = "";
  let cta = "Ver assinatura";

  if (isExpired) {
    tone = "border-status-critical/35 bg-status-critical-soft/55 text-foreground";
    icon = <Lock className="size-4 shrink-0 text-status-critical" />;
    message =
      "Seu período gratuito ou assinatura encerrou — o painel está em modo somente leitura para preservar seus dados.";
    cta = "Escolher plano";
  } else if (isPastDue) {
    tone = "border-status-critical/30 bg-status-critical-soft/40 text-foreground";
    icon = <AlertTriangle className="size-4 shrink-0 text-status-critical" />;
    message =
      "Há uma pendência de pagamento na assinatura. Regularize para evitar a interrupção de novos cadastros.";
    cta = "Regularizar pagamento";
  } else if (trialUrgent && trialDaysLeft !== null && access.trial_ends_at) {
    icon = <Crown className="size-4 shrink-0 text-status-warning" />;
    const endsOn = dateBR(access.trial_ends_at);
    const leftText = trialDaysLeft === 0 ? "termina hoje" : `termina em ${daysLabel(trialDaysLeft)}`;
    message = `Seu teste grátis completo (com todos os recursos Pro) ${leftText}${endsOn ? ` (${endsOn})` : ""}. Escolha um plano para continuar sem interrupções.`;
    cta = "Assinar agora";
  } else if (overLimitResources.length > 0) {
    const names = overLimitResources.map((r) => formatResourceLabel(r).plural).join(", ");
    message = `O uso atual de ${names} excede o limite do seu plano. Novas criações desses itens ficam pausadas até o upgrade.`;
    cta = "Ampliar capacidade";
  }

  return (
    <div
      className={cn(
        "border-b px-4 py-2 text-xs sm:px-6",
        tone,
      )}
      role="status"
      data-testid="subscription-status-banner"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {icon}
          <p className="leading-snug">{message}</p>
        </div>
        {canManage ? (
          <PlanActionButton size="sm" variant={isExpired ? "default" : "outline"} className="h-7 px-2.5 text-xs">
            {cta}
          </PlanActionButton>
        ) : (
          <span className="text-xs font-medium text-muted-foreground">
            Solicite ao administrador em Assinatura &amp; Consumo
          </span>
        )}
      </div>
    </div>
  );
}
