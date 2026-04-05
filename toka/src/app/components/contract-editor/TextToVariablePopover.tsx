import { useState, useCallback } from "react";
import { Plus, Type, ArrowRight, Search, ChevronLeft, CheckCircle } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetTrigger } from "../ui/sheet";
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

  const handleOpen = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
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
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          onClick={handleOpen}
          className="flex items-center gap-1.5 px-3 py-2 bg-white text-primary-600 border border-primary-200 rounded-lg text-sm font-medium hover:bg-primary-50 transition-colors"
          title="Criar variável a partir da seleção de texto"
        >
          <Plus className="w-4 h-4" />
          Criar Variável
        </button>
      </SheetTrigger>
      <SheetContent side="right" className="p-0 gap-0 overflow-hidden !bg-white sm:max-w-[400px] w-full flex flex-col">
        <SheetHeader className="px-5 pt-5 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            {mode !== "choose" && (
              <button onClick={() => setMode("choose")} className="p-1.5 hover:bg-slate-100 rounded-md transition-colors text-slate-400 -ml-1.5">
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            <SheetTitle className="text-base font-semibold text-slate-900">
              {mode === "choose" ? "Nova Variável" : mode === "existing" ? "Mapear para Existente" : "Variável Customizada"}
            </SheetTitle>
          </div>
        </SheetHeader>

        {/* Choose mode */}
        {mode === "choose" && (
          <div className="flex flex-col flex-1 p-5 space-y-6">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Texto selecionado</p>
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-primary-100 flex items-center justify-center shrink-0">
                  <Type className="w-4 h-4 text-primary-600" />
                </div>
                <p className="text-sm text-slate-700 font-medium leading-relaxed italic">
                  "{selectedText}"
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">O que deseja fazer?</p>
              <button
                onClick={() => setMode("existing")}
                className="w-full flex items-center justify-between p-4 text-sm font-medium rounded-xl border border-slate-200 bg-white hover:border-primary-300 hover:shadow-md transition-all group"
              >
                <div className="flex flex-col items-start gap-1">
                  <span className="text-slate-800 group-hover:text-primary-700">Mapear para variável existente</span>
                  <span className="text-xs text-slate-500 font-normal">Substituir por uma variável do sistema</span>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-primary-500 transition-colors" />
              </button>
              
              <button
                onClick={() => setMode("custom")}
                className="w-full flex items-center justify-between p-4 text-sm font-medium rounded-xl border border-slate-200 bg-white hover:border-primary-300 hover:shadow-md transition-all group"
              >
                <div className="flex flex-col items-start gap-1">
                  <span className="text-slate-800 group-hover:text-primary-700">Criar variável customizada</span>
                  <span className="text-xs text-slate-500 font-normal">Criar uma nova variável para este texto</span>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-primary-500 transition-colors" />
              </button>
            </div>
          </div>
        )}

        {/* Existing variable selection */}
        {mode === "existing" && (
          <div className="flex flex-col flex-1 min-h-0 bg-slate-50/50">
            <div className="px-5 py-3 bg-white border-b border-slate-100">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Buscar variável..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-100 focus:border-primary-300 transition-colors"
                  autoFocus
                />
              </div>
            </div>
            <ScrollArea className="flex-1 min-h-0">
              <div className="py-3">
                {CATEGORIES.map(cat => {
                  const vars = CONTRACT_VARIABLES.filter(v => {
                    if (!search) return v.category === cat;
                    return v.category === cat && (
                      v.key.toLowerCase().includes(searchLower) || v.label.toLowerCase().includes(searchLower)
                    );
                  });
                  if (vars.length === 0) return null;
                  return (
                    <div key={cat} className="mb-4 last:mb-0">
                      <div className="px-5 pb-2">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">{cat}</span>
                      </div>
                      <div className="px-3 space-y-1">
                        {vars.map(v => (
                          <button
                            key={v.key}
                            onClick={() => handleSelectExisting(v.key)}
                            className="w-full flex items-center justify-between px-3 py-2.5 bg-white hover:bg-primary-50 shadow-sm hover:shadow-md border border-slate-200 hover:border-primary-200 transition-all text-left rounded-xl group"
                          >
                            <div className="flex flex-col gap-1 min-w-0">
                              <span className="font-mono text-xs text-primary-700 font-semibold group-hover:text-primary-800">{`{{${v.key}}}`}</span>
                              <span className="text-xs text-slate-500 truncate group-hover:text-slate-600">{v.label}</span>
                            </div>
                            <div className="opacity-0 group-hover:opacity-100 px-2 py-1 bg-white border border-slate-200 rounded text-[10px] font-semibold text-slate-500 shadow-sm transition-opacity ml-2 shrink-0">
                              Selecionar
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          </div>
        )}

        {/* Custom variable */}
        {mode === "custom" && (
          <div className="p-5 space-y-6 bg-white flex-1">
            <div>
              <label className="text-sm font-semibold text-slate-700 mb-2 block">
                Nome da variável
              </label>
              <p className="text-xs text-slate-500 mb-3">
                Escolha um nome único sem espaços ou caracteres especiais.
              </p>
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus-within:ring-2 focus-within:ring-primary-100 focus-within:border-primary-300 transition-colors shadow-inner">
                <span className="text-sm text-slate-400 font-mono font-bold">{"{{"}</span>
                <input
                  type="text"
                  value={customKey}
                  onChange={(e) => setCustomKey(e.target.value.replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase())}
                  className="flex-1 bg-transparent text-sm font-mono text-slate-700 focus:outline-none placeholder:text-slate-300"
                  placeholder="nome_variavel"
                  autoFocus
                />
                <span className="text-sm text-slate-400 font-mono font-bold">{"}}"}</span>
              </div>
            </div>
            <div className="flex gap-3 pt-4 border-t border-slate-100 mt-auto">
              <button
                onClick={() => setMode("choose")}
                className="px-4 py-2.5 text-sm font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors flex-1"
              >
                Cancelar
              </button>
              <button
                onClick={handleCreateCustom}
                className="px-4 py-2.5 text-sm font-medium bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors shadow-sm flex-1"
              >
                Criar Variável
              </button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
