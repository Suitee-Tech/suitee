import { useState, useCallback } from "react";
import { GripVertical, CheckCircle, AlertTriangle, Copy, ArrowRightLeft } from "lucide-react";

import { cn } from "../../ui/utils";
import { Tooltip, TooltipTrigger, TooltipContent } from "../../ui/tooltip";
import type { ContractVariable } from "../../contracts/contractVariables";
import { VariableStructureHelp } from "./VariableStructureHelp";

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
  variable?: ContractVariable;
}

const statusConfig: Record<
  VariableChipStatus,
  { bg: string; text: string; border: string; hover: string; icon: React.ReactNode }
> = {
  system: {
    bg: "bg-card",
    text: "text-foreground",
    border: "border-border",
    hover: "hover:border-primary-300 hover:shadow-md hover:bg-primary-50/50",
    icon: null,
  },
  identified: {
    bg: "bg-status-ok-soft/50",
    text: "text-status-ok",
    border: "border-status-ok/30",
    hover: "hover:bg-status-ok-soft hover:border-status-ok/40 hover:shadow-sm",
    icon: <CheckCircle className="w-3.5 h-3.5 text-status-ok shrink-0" />,
  },
  unidentified: {
    bg: "bg-status-warning-soft/50",
    text: "text-status-warning",
    border: "border-status-warning/30",
    hover: "hover:bg-status-warning-soft hover:border-status-warning/40 hover:shadow-sm",
    icon: <AlertTriangle className="w-3.5 h-3.5 text-status-warning shrink-0" />,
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
  variable,
}: VariableChipProps) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDragStart = useCallback(
    (e: React.DragEvent) => {
      const text = `{{${variableKey}}}`;
      e.dataTransfer.setData("text/plain", text);
      e.dataTransfer.setData("text/html", `<span>${text}</span>`);
      e.dataTransfer.effectAllowed = "copy";
      setIsDragging(true);
    },
    [variableKey],
  );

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
    } else if (status === "unidentified" && onMap) {
      onMap(variableKey);
    }
  };

  return (
    <div className="w-full min-w-0 space-y-1.5">
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          draggable
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onClick={handleClick}
          role="button"
          tabIndex={0}
          aria-label={`${status === "system" ? "Copiar" : status === "unidentified" ? "Mapear" : "Alterar"} {{${variableKey}}}`}
          onKeyDown={(event) => {
            if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault();
              handleClick();
            }
          }}
          className={cn(
            "group flex w-full items-start gap-2 px-2.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-all shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-300",
            config.bg,
            config.text,
            config.border,
            config.hover,
            isDragging && "opacity-40 scale-95",
            inDocument &&
              status === "system" &&
              "ring-1 ring-primary-300 bg-primary-50 border-primary-200 shadow-none",
          )}
        >
          <GripVertical className="w-3.5 h-3.5 mt-0.5 opacity-30 group-hover:opacity-60 group-hover:text-primary-600 shrink-0 cursor-grab transition-colors" />
          {config.icon}
          <div className="min-w-0 flex-1 space-y-1">
            <code className="block break-all font-mono text-xs leading-relaxed">{`{{${variableKey}}}`}</code>
            {label !== variableKey && <span className="block text-[11px] leading-relaxed text-muted-foreground">{label}</span>}
            {description && <span className="block text-[11px] leading-relaxed text-muted-foreground">{description}</span>}
            {inDocument && status === "system" && <span className="block text-caption text-primary-700">Em uso no documento</span>}
          </div>
          {status === "system" && (
            <Copy className="w-3.5 h-3.5 opacity-0 group-hover:opacity-50 group-hover:text-primary-600 shrink-0 ml-auto transition-all" />
          )}
          {(status === "identified" || status === "unidentified") && (
            <button
              type="button"
              aria-label={`${status === "unidentified" ? "Mapear" : "Alterar"} variável ${variableKey}`}
              onClick={handleSecondaryAction}
              className="shrink-0 ml-auto p-1 -m-1 rounded-md hover:bg-black/5 transition-all text-current"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        <div className="text-xs max-w-[200px]">
          <p className="font-semibold">{label}</p>
          {description && <p className="opacity-80 mt-0.5">{description}</p>}
          <p className="mt-1 opacity-60">
            {status === "unidentified" &&
              "Clique para mapear a uma variável do sistema"}
            {status === "system" && "Arraste para o documento ou clique para copiar"}
            {status === "identified" && "Identificada no documento"}
          </p>
        </div>
      </TooltipContent>
    </Tooltip>
    {variable && <VariableStructureHelp variable={variable} />}
    </div>
  );
}
