import { useState, useCallback } from "react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { X, ArrowUpRight, TrendingUp, TrendingDown, Maximize2, Minimize2 } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";

export interface DrillDownData {
  title: string;
  subtitle?: string;
  records: DrillDownRecord[];
  summary?: { label: string; value: string; trend?: number }[];
}

export interface DrillDownRecord {
  id: string;
  label: string;
  sublabel?: string;
  value?: string;
  status?: string;
  statusColor?: string;
}

interface DrillDownPanelProps {
  data: DrillDownData | null;
  onClose: () => void;
}

export function DrillDownPanel({ data, onClose }: DrillDownPanelProps) {
  const { resolvedMode } = useTheme();
  const isDark = resolvedMode === "dark";
  const [isExpanded, setIsExpanded] = useState(false);

  const toggleExpand = useCallback(() => {
    setIsExpanded((prev) => !prev);
  }, []);

  return (
    <AnimatePresence>
      {data && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/20 backdrop-blur-[2px] z-[60]"
          />
          {/* Panel */}
          <motion.div
            initial={{ x: "100%", opacity: 0.5 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: "100%", opacity: 0.5 }}
            transition={{ type: "spring", damping: 28, stiffness: 300 }}
            className={clsx(
              "fixed right-0 top-0 bottom-0 w-full shadow-2xl border-l z-[61] flex flex-col transition-[max-width] duration-300 ease-in-out",
              isExpanded ? "max-w-full" : "max-w-md",
              isDark ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"
            )}
          >
            {/* Header */}
            <div className={clsx("flex items-start justify-between px-6 py-5 border-b", isDark ? "border-slate-700" : "border-slate-200")}>
              <div>
                <h2 className={clsx("text-lg font-bold", isDark ? "text-slate-100" : "text-slate-900")}>{data.title}</h2>
                {data.subtitle && (
                  <p className={clsx("text-sm mt-0.5", isDark ? "text-slate-400" : "text-slate-500")}>{data.subtitle}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={toggleExpand}
                  className={clsx(
                    "p-2 rounded-lg border transition-all flex items-center gap-2 text-sm font-medium",
                    isExpanded
                      ? isDark
                        ? "text-primary-400 bg-primary-900/30 border-primary-700 hover:bg-primary-900/50"
                        : "text-primary-600 bg-primary-50 border-primary-200 hover:bg-primary-100"
                      : isDark
                        ? "text-slate-400 bg-slate-700 border-slate-600 hover:bg-slate-600 hover:text-slate-200 shadow-sm"
                        : "text-slate-500 bg-white border-slate-200 hover:bg-slate-50 hover:text-slate-700 shadow-sm"
                  )}
                  title={isExpanded ? "Recolher painel" : "Expandir painel"}
                >
                  {isExpanded ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">
                    {isExpanded ? "Recolher" : "Expandir"}
                  </span>
                </button>
                <button
                  onClick={onClose}
                  className={clsx(
                    "p-2 rounded-lg transition-colors",
                    isDark ? "text-slate-400 hover:bg-slate-700 hover:text-slate-200" : "text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  )}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Summary cards */}
            {data.summary && data.summary.length > 0 && (
              <div className={clsx("px-6 py-4 border-b grid grid-cols-2 gap-3", isDark ? "border-slate-700" : "border-slate-100")}>
                {data.summary.map((s) => (
                  <div
                    key={s.label}
                    className={clsx("rounded-xl p-3", isDark ? "bg-slate-900" : "bg-slate-50")}
                  >
                    <p className={clsx("text-[11px] uppercase tracking-wider font-bold", isDark ? "text-slate-500" : "text-slate-500")}>{s.label}</p>
                    <p className={clsx("text-lg font-bold mt-1", isDark ? "text-slate-100" : "text-slate-900")}>{s.value}</p>
                    {s.trend !== undefined && (
                      <div className={clsx(
                        "flex items-center gap-1 text-[11px] font-bold mt-1",
                        s.trend >= 0 ? "text-emerald-600" : "text-rose-600"
                      )}>
                        {s.trend >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {s.trend > 0 ? "+" : ""}{s.trend.toFixed(1)}%
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Records */}
            <div className="flex-1 overflow-y-auto px-6 py-4">
              <p className={clsx("text-[11px] font-bold uppercase tracking-wider mb-3", isDark ? "text-slate-500" : "text-slate-500")}>
                {data.records.length} registro{data.records.length !== 1 ? "s" : ""}
              </p>
              <div className="space-y-2">
                {data.records.map((rec) => (
                  <div
                    key={rec.id}
                    className={clsx(
                      "border rounded-xl p-3.5 transition-all group",
                      isDark
                        ? "bg-slate-800 border-slate-700 hover:border-slate-600 hover:shadow-sm"
                        : "bg-white border-slate-100 hover:border-slate-200 hover:shadow-sm"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className={clsx("text-sm font-bold truncate", isDark ? "text-slate-100" : "text-slate-900")}>{rec.label}</p>
                        {rec.sublabel && (
                          <p className={clsx("text-xs mt-0.5 truncate", isDark ? "text-slate-400" : "text-slate-500")}>{rec.sublabel}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {rec.value && (
                          <span className={clsx("text-sm font-bold", isDark ? "text-slate-300" : "text-slate-700")}>{rec.value}</span>
                        )}
                        <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-primary-500 transition-colors" />
                      </div>
                    </div>
                    {rec.status && (
                      <span
                        className={clsx(
                          "inline-block mt-2 px-2 py-0.5 text-[10px] font-bold rounded-full border",
                          rec.statusColor || "bg-slate-50 text-slate-600 border-slate-200"
                        )}
                      >
                        {rec.status}
                      </span>
                    )}
                  </div>
                ))}
                {data.records.length === 0 && (
                  <div className={clsx("text-center py-12 text-sm", isDark ? "text-slate-500" : "text-slate-400")}>
                    Nenhum registro encontrado
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}