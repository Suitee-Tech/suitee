import { useState, useEffect, useCallback, ReactNode } from "react";
import { motion, AnimatePresence } from "motion/react";
import { X, Maximize2, Minimize2 } from "lucide-react";
import { clsx } from "clsx";
import { useTheme } from "../context/ThemeContext";

type PanelSize = "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl" | "full";

const SIZE_CLASSES: Record<PanelSize, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-xl",
  "2xl": "max-w-2xl",
  "3xl": "max-w-3xl",
  "4xl": "max-w-4xl",
  "full": "max-w-full",
};

interface ExpandableSidePanelProps {
  /** Controls visibility */
  open: boolean;
  /** Called when backdrop or close button is clicked */
  onClose: () => void;
  /** Default (collapsed) width */
  defaultSize?: PanelSize;
  /** Expanded width */
  expandedSize?: PanelSize;
  /** Panel background */
  bgClass?: string;
  /** Additional classes for the panel container */
  className?: string;
  /** Panel content - receives expanded state and toggle */
  children: ReactNode;
  /** Custom header - if provided, replaces default header area */
  header?: ReactNode;
  /** Render header with expand controls injected */
  renderHeader?: (props: {
    isExpanded: boolean;
    onToggleExpand: () => void;
    onClose: () => void;
    expandButton: ReactNode;
    closeButton: ReactNode;
  }) => ReactNode;
  /** z-index override */
  zIndex?: number;
}

export function ExpandableSidePanel({
  open,
  onClose,
  defaultSize = "lg",
  expandedSize = "full",
  bgClass = "bg-white",
  className,
  children,
  header,
  renderHeader,
  zIndex = 50,
}: ExpandableSidePanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const { resolvedMode } = useTheme();
  const isDark = resolvedMode === "dark";

  // Resolve bgClass based on dark mode if default
  const resolvedBg = bgClass === "bg-white"
    ? isDark ? "bg-slate-800" : "bg-white"
    : bgClass;

  const toggleExpand = useCallback(() => {
    setIsExpanded((prev) => !prev);
  }, []);

  // Reset expand state when panel closes
  useEffect(() => {
    if (!open) {
      const timer = setTimeout(() => setIsExpanded(false), 300);
      return () => clearTimeout(timer);
    }
  }, [open]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isExpanded) {
          setIsExpanded(false);
        } else {
          onClose();
        }
      }
      // Ctrl/Cmd + Shift + E to toggle expand
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === "E") {
        e.preventDefault();
        toggleExpand();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, isExpanded, onClose, toggleExpand]);

  const expandButton = (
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
      title={isExpanded ? "Recolher painel (Ctrl+Shift+E)" : "Expandir painel (Ctrl+Shift+E)"}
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
  );

  const closeButton = (
    <button
      onClick={onClose}
      className={clsx(
        "p-2 rounded-lg transition-colors",
        isDark
          ? "text-slate-400 hover:text-slate-200 hover:bg-slate-700"
          : "text-slate-400 hover:text-slate-600 hover:bg-slate-100"
      )}
      title="Fechar (Esc)"
    >
      <X className="w-5 h-5" />
    </button>
  );

  const sizeClass = isExpanded
    ? SIZE_CLASSES[expandedSize]
    : SIZE_CLASSES[defaultSize];

  if (!open) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 flex justify-end" style={{ zIndex }}>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
        />
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "spring", damping: 28, stiffness: 260 }}
          className={clsx(
            "relative w-full h-full shadow-2xl flex flex-col overflow-hidden transition-[max-width] duration-300 ease-in-out",
            sizeClass,
            resolvedBg,
            isDark && "border-l border-slate-700",
            className
          )}
        >
          {renderHeader
            ? renderHeader({
                isExpanded,
                onToggleExpand: toggleExpand,
                onClose,
                expandButton,
                closeButton,
              })
            : header
              ? header
              : null}
          {children}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

/** 
 * Hook for managing ExpandableSidePanel state. 
 * Returns open state, open/close/toggle functions.
 */
export function useSidePanelState(initialOpen = false) {
  const [isOpen, setIsOpen] = useState(initialOpen);
  return {
    isOpen,
    open: useCallback(() => setIsOpen(true), []),
    close: useCallback(() => setIsOpen(false), []),
    toggle: useCallback(() => setIsOpen((prev) => !prev), []),
  };
}