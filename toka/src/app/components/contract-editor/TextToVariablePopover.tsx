import { useState, useCallback } from "react";
import { Plus, Type, ArrowRight } from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "../ui/popover";
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "../ui/command";
import { CONTRACT_VARIABLES } from "../../data/contractVariables";
import { slugifyVariableName } from "../../data/contractVariables";
import { toast } from "sonner";

const CATEGORIES = ["Pessoas", "Imóvel", "Negócio", "Data"] as const;

interface TextToVariablePopoverProps {
  onCreateVariable: (selectedText: string, variableKey: string) => void;
}

export function TextToVariablePopover({ onCreateVariable }: TextToVariablePopoverProps) {
  const [open, setOpen] = useState(false);
  const [selectedText, setSelectedText] = useState("");
  const [mode, setMode] = useState<"choose" | "existing" | "custom">("choose");
  const [customKey, setCustomKey] = useState("");

  const handleOpen = useCallback(() => {
    const selection = window.getSelection();
    const text = selection?.toString().trim() || "";

    if (!text) {
      toast.info("Selecione um trecho de texto no documento primeiro");
      return;
    }

    setSelectedText(text);
    setCustomKey(slugifyVariableName(text));
    setMode("choose");
    setOpen(true);
  }, []);

  const handleSelectExisting = (key: string) => {
    onCreateVariable(selectedText, key);
    setOpen(false);
    toast.success(`Texto substituído por {{${key}}}`);
  };

  const handleCreateCustom = () => {
    if (!customKey.trim()) {
      toast.error("Nome da variável é obrigatório");
      return;
    }
    onCreateVariable(selectedText, customKey.trim());
    setOpen(false);
    toast.success(`Variável {{${customKey.trim()}}} criada`);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          onClick={handleOpen}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 text-indigo-600 border border-indigo-200 rounded-lg text-xs font-medium hover:bg-indigo-100 transition-colors"
          title="Criar variável a partir da seleção de texto"
        >
          <Plus className="w-3.5 h-3.5" />
          Criar Variável
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0 bg-white" sideOffset={8} style={{ backgroundColor: 'white' }}>
        {mode === "choose" && (
          <div className="p-3 space-y-3">
            <div className="flex items-start gap-2">
              <Type className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-medium text-slate-700">Texto selecionado:</p>
                <p className="text-xs text-slate-500 mt-0.5 line-clamp-2 bg-slate-50 px-2 py-1 rounded">
                  "{selectedText}"
                </p>
              </div>
            </div>
            <div className="space-y-1.5">
              <button
                onClick={() => setMode("existing")}
                className="w-full flex items-center justify-between px-3 py-2 text-xs rounded-md border border-slate-200 hover:bg-slate-50 transition-colors"
              >
                <span>Mapear para variável existente</span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
              </button>
              <button
                onClick={() => setMode("custom")}
                className="w-full flex items-center justify-between px-3 py-2 text-xs rounded-md border border-slate-200 hover:bg-slate-50 transition-colors"
              >
                <span>Criar variável customizada</span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
              </button>
            </div>
          </div>
        )}

        {mode === "existing" && (
          <Command className="bg-white" style={{ backgroundColor: 'white' }}>
            <CommandInput placeholder="Buscar variável..." />
            <CommandList className="max-h-[250px]">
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
                        onSelect={() => handleSelectExisting(v.key)}
                      >
                        <div className="flex flex-col">
                          <span className="font-mono text-xs text-indigo-600">{`{{${v.key}}}`}</span>
                          <span className="text-[10px] text-slate-500">{v.label}</span>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                );
              })}
            </CommandList>
          </Command>
        )}

        {mode === "custom" && (
          <div className="p-3 space-y-3">
            <div>
              <label className="text-xs font-medium text-slate-700 mb-1 block">
                Nome da variável
              </label>
              <div className="flex items-center gap-1">
                <span className="text-xs text-slate-400 font-mono">{"{{"}</span>
                <input
                  type="text"
                  value={customKey}
                  onChange={(e) => setCustomKey(e.target.value.replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase())}
                  className="flex-1 px-2 py-1.5 border border-slate-200 rounded text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-300"
                  placeholder="nome_variavel"
                />
                <span className="text-xs text-slate-400 font-mono">{"}}"}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setMode("choose")}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-md transition-colors"
              >
                Voltar
              </button>
              <button
                onClick={handleCreateCustom}
                className="flex-1 px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors"
              >
                Criar Variável
              </button>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
