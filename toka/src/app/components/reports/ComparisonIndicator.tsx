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

  if (compact) {
    return (
      <div className="inline-flex items-center gap-1.5">
        <span
          className={clsx(
            "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold",
            trend === "up" && "bg-emerald-50 text-emerald-700",
            trend === "down" && "bg-rose-50 text-rose-700",
            trend === "neutral" && "bg-slate-50 text-slate-500"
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
    <div className={clsx("rounded-xl border shadow-sm p-4", isDark ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200")}>
      <div className="flex items-center justify-between gap-4">
        {/* Previous */}
        <div className="text-center flex-1">
          <p className={clsx("text-[10px] font-bold uppercase tracking-wider mb-1", isDark ? "text-slate-500" : "text-slate-400")}>
            {previousLabel}
          </p>
          <p className={clsx("text-lg font-bold", isDark ? "text-slate-400" : "text-slate-500")}>{format(previousValue)}</p>
        </div>

        {/* Arrow + variation */}
        <div className="flex flex-col items-center gap-1">
          <ArrowRight className="w-4 h-4 text-slate-300" />
          <span
            className={clsx(
              "inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold",
              trend === "up" && "bg-emerald-50 text-emerald-700 border border-emerald-100",
              trend === "down" && "bg-rose-50 text-rose-700 border border-rose-100",
              trend === "neutral" && "bg-slate-50 text-slate-500 border border-slate-200"
            )}
          >
            {trend === "up" && <TrendingUp className="w-3 h-3" />}
            {trend === "down" && <TrendingDown className="w-3 h-3" />}
            {trend === "neutral" && <Minus className="w-3 h-3" />}
            {diff > 0 ? "+" : ""}
            {diff.toFixed(1)}%
          </span>
        </div>

        {/* Current */}
        <div className="text-center flex-1">
          <p className={clsx("text-[10px] font-bold uppercase tracking-wider mb-1", isDark ? "text-slate-500" : "text-slate-400")}>
            {label}
          </p>
          <p className={clsx("text-lg font-bold", isDark ? "text-slate-100" : "text-slate-900")}>{format(currentValue)}</p>
        </div>
      </div>
      {label && (
        <div className={clsx("mt-3 h-1.5 rounded-full overflow-hidden relative", isDark ? "bg-slate-700" : "bg-slate-100")}>
          <div
            className={clsx(
              "absolute inset-y-0 left-0 rounded-full transition-all",
              trend === "up"
                ? "bg-gradient-to-r from-emerald-400 to-emerald-500"
                : trend === "down"
                ? "bg-gradient-to-r from-rose-400 to-rose-500"
                : "bg-slate-300"
            )}
            style={{
              width: `${Math.min(
                previousValue > 0 ? (currentValue / previousValue) * 50 : 50,
                100
              )}%`,
            }}
          />
        </div>
      )}
    </div>
  );
}