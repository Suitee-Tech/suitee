import type { LucideIcon } from "lucide-react";
import { clsx } from "clsx";
import { MetricValue } from "../../ui/metric-value";

export type FinanceKpiTone = "default" | "ok" | "info" | "warning" | "critical";

const ICON_TONES: Record<FinanceKpiTone, string> = {
  default: "bg-muted text-muted-foreground border-border",
  ok: "bg-status-ok-soft text-status-ok border-status-ok/20",
  info: "bg-status-info-soft text-status-info border-status-info/20",
  warning: "bg-status-warning-soft text-status-warning border-status-warning/20",
  critical: "bg-status-critical-soft text-status-critical border-status-critical/20",
};

const VALUE_TONES: Record<FinanceKpiTone, string> = {
  default: "text-foreground",
  ok: "text-status-ok",
  info: "text-status-info",
  warning: "text-status-warning",
  critical: "text-status-critical",
};

export interface FinanceKpiCardProps {
  icon: LucideIcon;
  label: string;
  value: string | number;
  subtitle?: string;
  tone?: FinanceKpiTone;
  emphasizeValue?: boolean;
  valueAs?: "p" | "h3";
  onClick?: () => void;
  title?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Cartão KPI canônico do módulo Financeiro.
 * Garante padding uniforme, tipografia tabular sem quebra no meio de valores
 * monetários e suporte consistente a estado interativo e tons semânticos.
 */
export function FinanceKpiCard({
  icon: Icon,
  label,
  value,
  subtitle,
  tone = "default",
  emphasizeValue = false,
  valueAs: ValueTag = "p",
  onClick,
  title,
  ariaLabel,
  className,
}: FinanceKpiCardProps) {
  const content = (
    <>
      <div
        className={clsx(
          "flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl border",
          ICON_TONES[tone],
        )}
      >
        <Icon className="h-4.5 w-4.5 sm:h-5 sm:w-5" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium leading-tight text-muted-foreground">{label}</p>
        <MetricValue
          as={ValueTag}
          value={value}
          size="lg"
          wrapperClassName="mt-1"
          className={emphasizeValue ? VALUE_TONES[tone] : "text-foreground"}
        />
        {subtitle && (
          <p className="mt-0.5 text-caption leading-snug text-muted-foreground break-words">{subtitle}</p>
        )}
      </div>
    </>
  );

  const baseClass = clsx(
    "bg-card rounded-xl border border-border p-3.5 sm:p-5 shadow-sm flex items-start gap-2.5 sm:gap-3.5 min-w-0 h-full transition-colors",
    onClick &&
      "w-full text-left cursor-pointer hover:border-primary-200 hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    className,
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        aria-label={ariaLabel ?? label}
        className={baseClass}
      >
        {content}
      </button>
    );
  }

  return (
    <div title={title} className={baseClass}>
      {content}
    </div>
  );
}
