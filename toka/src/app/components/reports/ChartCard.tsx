import { useState, type ReactNode } from "react";
import { clsx } from "clsx";
import { motion } from "motion/react";
import { Maximize2, Minimize2, Download } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";

interface ChartCardProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
  delay?: number;
  fullHeight?: boolean;
  onExport?: () => void;
}

export function ChartCard({
  title,
  subtitle,
  children,
  actions,
  className,
  delay = 0,
  fullHeight,
  onExport,
}: ChartCardProps) {
  const [expanded, setExpanded] = useState(false);
  const { resolvedMode } = useTheme();

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay }}
      className={clsx(
        "rounded-2xl border shadow-sm flex flex-col overflow-hidden min-w-0",
        resolvedMode === "dark"
          ? "bg-slate-800 border-slate-700"
          : "bg-white border-slate-200",
        expanded && "col-span-full",
        fullHeight && "h-full",
        className
      )}
    >
      {/* Header */}
      <div className={clsx(
        "px-5 py-4 border-b flex items-center justify-between gap-3",
        resolvedMode === "dark" ? "border-slate-700" : "border-slate-100"
      )}>
        <div className="min-w-0">
          <h3 className={clsx("text-sm font-bold truncate", resolvedMode === "dark" ? "text-slate-100" : "text-slate-900")}>{title}</h3>
          {subtitle && <p className={clsx("text-[11px] mt-0.5 truncate", resolvedMode === "dark" ? "text-slate-400" : "text-slate-500")}>{subtitle}</p>}
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          {actions}
          {onExport && (
            <button
              onClick={onExport}
              className={clsx(
                "p-1.5 rounded-lg transition-colors",
                resolvedMode === "dark"
                  ? "text-slate-400 hover:text-primary-400 hover:bg-slate-700"
                  : "text-slate-400 hover:text-primary-600 hover:bg-primary-50"
              )}
              title="Exportar dados"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => setExpanded((e) => !e)}
            className={clsx(
              "p-1.5 rounded-lg transition-colors",
              resolvedMode === "dark"
                ? "text-slate-400 hover:text-slate-200 hover:bg-slate-700"
                : "text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            )}
            title={expanded ? "Reduzir" : "Expandir"}
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Content */}
      <div className={clsx("p-5 min-w-0 flex-1", expanded ? "min-h-[400px]" : "min-h-[300px]")} style={{ minWidth: 1, overflow: "hidden" }}>
        {children}
      </div>
    </motion.div>
  );
}