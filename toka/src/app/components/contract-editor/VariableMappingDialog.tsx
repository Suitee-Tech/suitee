import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "../ui/dialog";
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "../ui/command";
import { CONTRACT_VARIABLES } from "../../data/contractVariables";
import { CheckCircle, ArrowRight } from "lucide-react";

const CATEGORIES = ["Pessoas", "Imóvel", "Negócio", "Data"] as const;

interface VariableMappingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  variableKey: string;
  mode: "map" | "remap";
  onSelect: (oldKey: string, newKey: string) => void;
}

export function VariableMappingDialog({
  open,
  onOpenChange,
  variableKey,
  mode,
  onSelect,
}: VariableMappingDialogProps) {
  const [search, setSearch] = useState("");

  const handleSelect = (newKey: string) => {
    onSelect(variableKey, newKey);
    onOpenChange(false);
    setSearch("");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md p-0 gap-0 overflow-hidden bg-white" style={{ backgroundColor: 'white' }}>
        <DialogHeader className="px-4 pt-4 pb-2 bg-white">
          <DialogTitle className="text-base flex items-center gap-2">
            {mode === "map" ? (
              <>Mapear variável</>
            ) : (
              <>Alterar variável</>
            )}
          </DialogTitle>
          <DialogDescription className="text-xs">
            <span className="inline-flex items-center gap-1.5 mt-1">
              <code className="px-1.5 py-0.5 bg-slate-100 rounded text-amber-700 font-mono text-xs">
                {`{{${variableKey}}}`}
              </code>
              <ArrowRight className="w-3 h-3 text-slate-400" />
              <span className="text-slate-500">Selecione a variável do sistema</span>
            </span>
          </DialogDescription>
        </DialogHeader>
        <Command className="border-t bg-white" style={{ backgroundColor: 'white' }}>
          <CommandInput
            placeholder="Buscar variável..."
            value={search}
            onValueChange={setSearch}
          />
          <CommandList className="max-h-[300px]">
            <CommandEmpty>Nenhuma variável encontrada.</CommandEmpty>
            {CATEGORIES.map(cat => {
              const vars = CONTRACT_VARIABLES.filter(v => v.category === cat);
              if (vars.length === 0) return null;
              return (
                <CommandGroup key={cat} heading={cat}>
                  {vars.map(v => (
                    <CommandItem
                      key={v.key}
                      value={`${v.key} ${v.label}`}
                      onSelect={() => handleSelect(v.key)}
                      className="flex items-center justify-between"
                    >
                      <div className="flex flex-col">
                        <span className="font-mono text-xs text-indigo-600">{`{{${v.key}}}`}</span>
                        <span className="text-[10px] text-slate-500">{v.label}</span>
                      </div>
                      {v.key === variableKey && (
                        <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                      )}
                    </CommandItem>
                  ))}
                </CommandGroup>
              );
            })}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
