import { GripVertical, CheckCircle, AlertTriangle, Copy, ArrowRightLeft } from "lucide-react";
import { cn } from "../ui/utils";
import { Tooltip, TooltipTrigger, TooltipContent } from "../ui/tooltip";
import { useDrag } from "react-dnd";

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

const statusStyles: Record<VariableChipStatus, string> = {
  system: "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100",
  identified: "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100",
  unidentified: "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100",
};

const statusIcons: Record<VariableChipStatus, React.ReactNode> = {
  system: null,
  identified: <CheckCircle className="w-3 h-3 text-emerald-500 shrink-0" />,
  unidentified: <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />,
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
  const [{ isDragging }, drag] = useDrag(() => ({
    type: "VARIABLE_CHIP",
    item: { key: variableKey, text: `{{${variableKey}}}` },
    collect: (monitor) => ({
      isDragging: monitor.isDragging(),
    }),
  }), [variableKey]);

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
          ref={drag as unknown as React.Ref<HTMLDivElement>}
          onClick={handleClick}
          className={cn(
            "group inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs font-medium cursor-pointer transition-all select-none",
            statusStyles[status],
            isDragging && "opacity-50 shadow-lg",
            inDocument && status === "system" && "ring-1 ring-indigo-300"
          )}
        >
          <GripVertical className="w-3 h-3 opacity-30 group-hover:opacity-60 shrink-0 cursor-grab" />
          {statusIcons[status]}
          <span className="truncate max-w-[140px] font-mono text-[11px]">
            {`{{${variableKey}}}`}
          </span>
          {status === "system" && (
            <Copy className="w-3 h-3 opacity-0 group-hover:opacity-60 shrink-0 ml-auto" />
          )}
          {(status === "identified" || status === "unidentified") && (
            <button
              onClick={handleSecondaryAction}
              className="opacity-0 group-hover:opacity-60 hover:!opacity-100 shrink-0 ml-auto"
            >
              <ArrowRightLeft className="w-3 h-3" />
            </button>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        <div className="text-xs">
          <p className="font-medium">{label}</p>
          {description && <p className="opacity-80 mt-0.5">{description}</p>}
          {status === "unidentified" && (
            <p className="mt-1 text-amber-200">Clique para mapear a uma variável do sistema</p>
          )}
          {status === "system" && (
            <p className="mt-1 opacity-70">Clique para copiar</p>
          )}
          {status === "identified" && (
            <p className="mt-1 text-emerald-200">Identificada no documento</p>
          )}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
