import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Maximize2, Minimize2, X } from "lucide-react";
import { clsx } from "clsx";

type PanelSize = "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl" | "full";

const SIZE_CLASSES: Record<PanelSize, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-xl",
  "2xl": "max-w-2xl",
  "3xl": "max-w-3xl",
  "4xl": "max-w-4xl",
  full: "max-w-full",
};

interface ExpandableSidePanelProps {
  open: boolean;
  onClose: () => void;
  defaultSize?: PanelSize;
  expandedSize?: PanelSize;
  bgClass?: string;
  className?: string;
  children: ReactNode;
  header?: ReactNode;
  renderHeader?: (props: {
    isExpanded: boolean;
    onToggleExpand: () => void;
    onClose: () => void;
    expandButton: ReactNode;
    closeButton: ReactNode;
  }) => ReactNode;
  zIndex?: number;
}

export function ExpandableSidePanel({
  open,
  onClose,
  defaultSize = "lg",
  expandedSize = "full",
  bgClass = "bg-card",
  className,
  children,
  header,
  renderHeader,
  zIndex = 50,
}: ExpandableSidePanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const resolvedBg = bgClass === "bg-card" ? "bg-card dark:bg-foreground/90" : bgClass;

  const toggleExpand = useCallback(() => {
    setIsExpanded((prev) => !prev);
  }, []);

  useEffect(() => {
    if (!open) {
      const timer = setTimeout(() => setIsExpanded(false), 300);
      return () => clearTimeout(timer);
    }
  }, [open]);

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
          ? "text-primary-600 bg-primary-50 border-primary-200 hover:bg-primary-100 dark:text-primary-400 dark:bg-primary-900/30 dark:border-primary-700 dark:hover:bg-primary-900/50"
          : "text-muted-foreground bg-card border-border hover:bg-muted hover:text-foreground shadow-sm dark:text-muted-foreground dark:bg-foreground/85 dark:border-foreground/25 dark:hover:bg-foreground/75 dark:hover:text-foreground/90",
      )}
      title={isExpanded ? "Recolher painel (Ctrl+Shift+E)" : "Expandir painel (Ctrl+Shift+E)"}
    >
      {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
      <span className="hidden sm:inline">{isExpanded ? "Recolher" : "Expandir"}</span>
    </button>
  );

  const closeButton = (
    <button
      onClick={onClose}
      className="p-2 rounded-lg transition-colors text-muted-foreground hover:text-foreground hover:bg-muted dark:hover:text-foreground/90 dark:hover:bg-foreground/85"
      title="Fechar (Esc)"
    >
      <X className="w-5 h-5" />
    </button>
  );

  const sizeClass = isExpanded ? SIZE_CLASSES[expandedSize] : SIZE_CLASSES[defaultSize];

  if (!open) return null;

  const node = (
    <AnimatePresence>
      <div className="fixed inset-0 flex justify-end" style={{ zIndex }}>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-foreground/40 backdrop-blur-sm"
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
            "dark:border-l dark:border-foreground/30",
            className,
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
            : header ?? null}
          {children}
        </motion.div>
      </div>
    </AnimatePresence>
  );

  if (typeof document === "undefined") return null;
  return createPortal(node, document.body);
}

export function useSidePanelState(initialOpen = false) {
  const [isOpen, setIsOpen] = useState(initialOpen);
  return {
    isOpen,
    open: useCallback(() => setIsOpen(true), []),
    close: useCallback(() => setIsOpen(false), []),
    toggle: useCallback(() => setIsOpen((prev) => !prev), []),
  };
}
