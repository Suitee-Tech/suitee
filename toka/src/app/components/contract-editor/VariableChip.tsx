import { useState, useCallback } from "react";
import { GripVertical, CheckCircle, AlertTriangle, Copy, ArrowRightLeft } from "lucide-react";
import { cn } from "../ui/utils";
import { Tooltip, TooltipTrigger, TooltipContent } from "../ui/tooltip";

export type VariableChipStatus = "system" | "identified" | "unidentified";

interface VariableChipProps {
  variableKey: string;
  label: string;
  status: VariableChipStatus;
  category?: string;
  description?: string;
  inDocument?: boolean;
  onInsert?: (key: string) => void;
  onMap?: (key: string) => void;
  onRemap?: (key: string) => void;
}

const statusConfig: Record<VariableChipStatus, { bg: string; text: string; border: string; hover: string; icon: React.ReactNode }> = {
  system: {
    bg: "bg-slate-50",
    text: "text-primary-700",
    border: "border-slate-200",
    hover: "hover:bg-primary-50 hover:border-primary-200",
    icon: null,
  },
  identified: {
    bg: "bg-emerald-50",
    text: "text-emerald-700",
    border: "border-emerald-200",
    hover: "hover:bg-emerald-100",
    icon: <CheckCircle className="w-3 h-3 text-emerald-500 shrink-0" />,
  },
  unidentified: {
    bg: "bg-amber-50",
    text: "text-amber-700",
    border: "border-amber-200",
    hover: "hover:bg-amber-100",
    icon: <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />,
  },
};

export function VariableChip({
  variableKey,
  label,
  status,
  description,
  inDocument,
  onInsert,
  onMap,
  onRemap,
}: VariableChipProps) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDragStart = useCallback((e: React.DragEvent) => {
    const text = `{{${variableKey}}}`;
    e.dataTransfer.setData("text/plain", text);
    e.dataTransfer.setData("text/html", `<span>${text}</span>`);
    e.dataTransfer.effectAllowed = "copyMove";
    setIsDragging(true);
  }, [variableKey]);

  const handleDragEnd = useCallback(() => {
    setIsDragging(false);
  }, []);

  const config = statusConfig[status];

  const handleClick = () => {
    if (status === "unidentified" && onMap) {
      onMap(variableKey);
    } else if (status === "identified" && onRemap) {
      onRemap(variableKey);
    } else if (onInsert) {
      onInsert(variableKey);
    }
  };

  const handleSecondaryAction = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (status === "identified" && onRemap) {
      onRemap(variableKey);
    } else if (status === "system" && onInsert) {
      onInsert(variableKey);
    }
  };

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          draggable
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onClick={handleClick}
          className={cn(
            "group inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs font-medium cursor-pointer transition-all select-none",
            config.bg, config.text, config.border, config.hover,
            isDragging && "opacity-40 scale-95",
            inDocument && status === "system" && "ring-1 ring-primary-300 bg-primary-50 border-primary-200"
          )}
        >
          <GripVertical className="w-3 h-3 opacity-25 group-hover:opacity-50 shrink-0 cursor-grab" />
          {config.icon}
          <span className="truncate max-w-[130px] font-mono text-[11px] leading-tight">
            {variableKey}
          </span>
          {status === "system" && (
            <Copy className="w-3 h-3 opacity-0 group-hover:opacity-50 shrink-0 ml-auto" />
          )}
          {(status === "identified" || status === "unidentified") && (
            <button
              onClick={handleSecondaryAction}
              className="opacity-0 group-hover:opacity-50 hover:!opacity-100 shrink-0 ml-auto p-0.5 -m-0.5 rounded"
            >
              <ArrowRightLeft className="w-3 h-3" />
            </button>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        <div className="text-xs max-w-[200px]">
          <p className="font-semibold">{label}</p>
          {description && <p className="opacity-80 mt-0.5">{description}</p>}
          <p className="mt-1 opacity-60">
            {status === "unidentified" && "Clique para mapear a uma variavel do sistema"}
            {status === "system" && "Arraste para o documento ou clique para copiar"}
            {status === "identified" && "Identificada no documento"}
          </p>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
