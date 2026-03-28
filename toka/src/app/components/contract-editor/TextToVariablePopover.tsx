import { useState, useCallback } from "react";
import { Plus, Type, ArrowRight, Search, ChevronLeft } from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "../ui/popover";
import { CONTRACT_VARIABLES } from "../../data/contractVariables";
import { slugifyVariableName } from "../../data/contractVariables";
import { ScrollArea } from "../ui/scroll-area";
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
  const [search, setSearch] = useState("");

  const searchLower = search.toLowerCase();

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
    setSearch("");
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
          className="flex items-center gap-1.5 px-3 py-2 bg-white text-primary-600 border border-primary-200 rounded-lg text-sm font-medium hover:bg-primary-50 transition-colors"
          title="Criar variável a partir da seleção de texto"
        >
          <Plus className="w-4 h-4" />
          Criar Variável
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0 !bg-white shadow-xl border-slate-200" sideOffset={8}>
        {/* Choose mode */}
        {mode === "choose" && (
          <div className="p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-primary-50 flex items-center justify-center shrink-0 mt-0.5">
                <Type className="w-4 h-4 text-primary-500" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-700">Texto selecionado</p>
                <p className="text-xs text-slate-500 mt-1 line-clamp-2 bg-slate-50 border border-slate-100 px-2.5 py-1.5 rounded-lg font-medium">
                  "{selectedText}"
                </p>
              </div>
            </div>
            <div className="space-y-1.5 pt-1">
              <button
                onClick={() => setMode("existing")}
                className="w-full flex items-center justify-between px-3 py-2.5 text-xs font-medium rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors"
              >
                Mapear para variável existente
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
              </button>
              <button
                onClick={() => setMode("custom")}
                className="w-full flex items-center justify-between px-3 py-2.5 text-xs font-medium rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors"
              >
                Criar variável customizada
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
              </button>
            </div>
          </div>
        )}

        {/* Existing variable selection */}
        {mode === "existing" && (
          <div className="flex flex-col bg-white">
            <div className="px-3 pt-3 pb-2 flex items-center gap-2">
              <button onClick={() => setMode("choose")} className="p-1 hover:bg-slate-100 rounded-md transition-colors text-slate-400">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Buscar variável..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-100 focus:border-primary-300 transition-colors"
                  autoFocus
                />
              </div>
            </div>
            <div className="border-t border-slate-100">
              <ScrollArea className="max-h-[250px]">
                <div className="py-1">
                  {CATEGORIES.map(cat => {
                    const vars = CONTRACT_VARIABLES.filter(v => {
                      if (!search) return v.category === cat;
                      return v.category === cat && (
                        v.key.toLowerCase().includes(searchLower) || v.label.toLowerCase().includes(searchLower)
                      );
                    });
                    if (vars.length === 0) return null;
                    return (
                      <div key={cat}>
                        <div className="px-4 py-1.5">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{cat}</span>
                        </div>
                        {vars.map(v => (
                          <button
                            key={v.key}
                            onClick={() => handleSelectExisting(v.key)}
                            className="w-full flex flex-col gap-0.5 px-4 py-2 hover:bg-primary-50 transition-colors text-left"
                          >
                            <span className="font-mono text-xs text-primary-600 font-medium">{`{{${v.key}}}`}</span>
                            <span className="text-[11px] text-slate-500">{v.label}</span>
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>
            </div>
          </div>
        )}

        {/* Custom variable */}
        {mode === "custom" && (
          <div className="p-4 space-y-4 bg-white">
            <div className="flex items-center gap-2">
              <button onClick={() => setMode("choose")} className="p-1 hover:bg-slate-100 rounded-md transition-colors text-slate-400">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold text-slate-700">Criar variável customizada</span>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 mb-1.5 block">
                Nome da variável
              </label>
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus-within:ring-2 focus-within:ring-primary-100 focus-within:border-primary-300 transition-colors">
                <span className="text-xs text-slate-400 font-mono font-bold">{"{{"}</span>
                <input
                  type="text"
                  value={customKey}
                  onChange={(e) => setCustomKey(e.target.value.replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase())}
                  className="flex-1 bg-transparent text-xs font-mono text-slate-700 focus:outline-none placeholder:text-slate-400"
                  placeholder="nome_variavel"
                  autoFocus
                />
                <span className="text-xs text-slate-400 font-mono font-bold">{"}}"}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => setMode("choose")}
                className="px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
              >
                Voltar
              </button>
              <button
                onClick={handleCreateCustom}
                className="flex-1 px-3 py-2 text-xs font-medium bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors shadow-sm"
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
