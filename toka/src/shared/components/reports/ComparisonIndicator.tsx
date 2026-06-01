import { clsx } from "clsx";
import { TrendingUp, TrendingDown, Minus, ArrowRight } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";

interface ComparisonIndicatorProps {
  currentValue: number;
  previousValue: number;
  format?: (v: number) => string;
  label?: string;
  previousLabel?: string;
  compact?: boolean;
}

export function ComparisonIndicator({
  currentValue,
  previousValue,
  format = (v) => String(v),
  label = "Atual",
  previousLabel = "Anterior",
  compact = false,
}: ComparisonIndicatorProps) {
  const diff = previousValue !== 0 ? ((currentValue - previousValue) / previousValue) * 100 : 0;
  const trend = diff > 0 ? "up" : diff < 0 ? "down" : "neutral";
  const { resolvedMode } = useTheme();
  const isDark = resolvedMode === "dark";

  void isDark;

  if (compact) {
    return (
      <div className="inline-flex items-center gap-1.5">
        <span
          className={clsx(
            "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-micro font-bold",
            trend === "up" && "bg-status-ok-soft text-status-ok",
            trend === "down" && "bg-status-critical-soft text-status-critical",
            trend === "neutral" && "bg-muted text-muted-foreground",
          )}
        >
          {trend === "up" && <TrendingUp className="w-2.5 h-2.5" />}
          {trend === "down" && <TrendingDown className="w-2.5 h-2.5" />}
          {trend === "neutral" && <Minus className="w-2.5 h-2.5" />}
          {diff > 0 ? "+" : ""}
          {diff.toFixed(1)}%
        </span>
      </div>
    );
  }

  return (
    <div className={clsx("rounded-xl border shadow-sm p-4", "bg-card border-border")}>
      <div className="flex items-center justify-between gap-4">
        <div className="text-center flex-1">
          <p className={clsx("text-micro font-bold uppercase tracking-wider mb-1", "text-muted-foreground")}>{previousLabel}</p>
          <p className={clsx("text-lg font-bold", "text-muted-foreground")}>{format(previousValue)}</p>
        </div>

        <div className="flex flex-col items-center gap-1">
          <ArrowRight className="w-4 h-4 text-muted-foreground/60" />
          <span
            className={clsx(
              "inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold",
              trend === "up" && "bg-status-ok-soft text-status-ok border border-status-ok/20",
              trend === "down" && "bg-status-critical-soft text-status-critical border border-status-critical/20",
              trend === "neutral" && "bg-muted text-muted-foreground border border-border",
            )}
          >
            {trend === "up" && <TrendingUp className="w-3 h-3" />}
            {trend === "down" && <TrendingDown className="w-3 h-3" />}
            {trend === "neutral" && <Minus className="w-3 h-3" />}
            {diff > 0 ? "+" : ""}
            {diff.toFixed(1)}%
          </span>
        </div>

        <div className="text-center flex-1">
          <p className={clsx("text-micro font-bold uppercase tracking-wider mb-1", "text-muted-foreground")}>{label}</p>
          <p className={clsx("text-lg font-bold", "text-foreground")}>{format(currentValue)}</p>
        </div>
      </div>
      {label && (
        <div className={clsx("mt-3 h-1.5 rounded-full overflow-hidden relative", "bg-muted")}>
          <div
            className={clsx(
              "absolute inset-y-0 left-0 rounded-full transition-all",
              trend === "up"
                ? "bg-gradient-to-r from-emerald-400 to-emerald-500"
                : trend === "down"
                  ? "bg-gradient-to-r from-rose-400 to-rose-500"
                  : "bg-muted-foreground/30",
            )}
            style={{
              width: `${Math.min(previousValue > 0 ? (currentValue / previousValue) * 50 : 50, 100)}%`,
            }}
          />
        </div>
      )}
    </div>
  );
}
