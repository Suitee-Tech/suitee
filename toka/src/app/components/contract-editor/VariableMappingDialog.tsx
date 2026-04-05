import { useState, useEffect } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "../ui/sheet";
import { CONTRACT_VARIABLES } from "../../data/contractVariables";
import { CheckCircle, ArrowRight, Search, FileCode2, ChevronLeft, Type } from "lucide-react";
import { ScrollArea } from "../ui/scroll-area";
import { toast } from "sonner";

const CATEGORIES = ["Pessoas", "Imóvel", "Negócio", "Data"] as const;

interface VariableMappingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  variableKey: string;
  mode: "map" | "remap";
  mappingTarget?: { key: string; mode: "map" | "remap"; isSingleReplace?: boolean };
  onSelect: (oldKey: string, newKey: string, isSingleReplace?: boolean) => void;
}

export function VariableMappingDialog({
  open,
  onOpenChange,
  variableKey,
  mode,
  mappingTarget,
  onSelect,
}: VariableMappingDialogProps) {
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"choose" | "existing" | "custom">("choose");
  const [customKey, setCustomKey] = useState("");

  const searchLower = search.toLowerCase();

  // Reset state when opening/closing or when variableKey changes
  useEffect(() => {
    if (open) {
      setView("choose");
      setSearch("");
      setCustomKey(variableKey.replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase());
    }
  }, [open, variableKey]);

  const handleSelect = (newKey: string) => {
    onSelect(variableKey, newKey, mappingTarget?.isSingleReplace);
    onOpenChange(false);
    setSearch("");
  };

  const handleCreateCustom = () => {
    if (!customKey.trim()) {
      toast.error("Nome da variável é obrigatório");
      return;
    }
    onSelect(variableKey, customKey.trim(), mappingTarget?.isSingleReplace);
    onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) setSearch(""); }}>
      <SheetContent side="right" className="p-0 gap-0 overflow-hidden !bg-white sm:max-w-[400px] w-full flex flex-col">
        <SheetHeader className="px-5 pt-5 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            {view !== "choose" && (
              <button onClick={() => setView("choose")} className="p-1.5 hover:bg-slate-100 rounded-md transition-colors text-slate-400 -ml-1.5">
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            <SheetTitle className="text-base font-semibold text-slate-900 pr-6">
              {view === "choose" 
                ? (mode === "map" ? "Variável Pendente" : "Alterar variável")
                : view === "existing" 
                  ? "Mapear para Existente" 
                  : "Criar Customizada"}
            </SheetTitle>
          </div>
          {view === "choose" && (
            <SheetDescription asChild>
              <div className="flex items-center gap-2 mt-2">
                <span className="text-xs text-slate-500">Variável no documento:</span>
                <code className="px-2 py-1 bg-amber-50 border border-amber-200 rounded-md text-amber-700 font-mono text-xs font-semibold">
                  {`{{${variableKey}}}`}
                </code>
              </div>
            </SheetDescription>
          )}
        </SheetHeader>

        {/* Choose View */}
        {view === "choose" && (
          <div className="flex flex-col flex-1 p-5 space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">O que deseja fazer?</p>
              
              <button
                onClick={() => setView("existing")}
                className="w-full flex items-center justify-between p-4 text-sm font-medium rounded-xl border border-slate-200 bg-white hover:border-primary-300 hover:shadow-md transition-all group"
              >
                <div className="flex flex-col items-start gap-1">
                  <span className="text-slate-800 group-hover:text-primary-700">
                    {mode === "map" ? "Mapear para variável do sistema" : "Trocar por variável do sistema"}
                  </span>
                  <span className="text-xs text-slate-500 font-normal">
                    {mode === "map" ? "Vincular a uma variável existente" : "Substituir por outra existente"}
                  </span>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-primary-500 transition-colors" />
              </button>
              
              <button
                onClick={() => setView("custom")}
                className="w-full flex items-center justify-between p-4 text-sm font-medium rounded-xl border border-slate-200 bg-white hover:border-primary-300 hover:shadow-md transition-all group"
              >
                <div className="flex flex-col items-start gap-1">
                  <span className="text-slate-800 group-hover:text-primary-700">Manter como customizada</span>
                  <span className="text-xs text-slate-500 font-normal">Registrar esta variável no sistema</span>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-primary-500 transition-colors" />
              </button>
            </div>
          </div>
        )}

        {/* Existing View */}
        {view === "existing" && (
          <div className="border-t border-slate-100 flex-1 min-h-0 flex flex-col bg-slate-50/50">
            {/* Search */}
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
                      v.key.toLowerCase().includes(searchLower) ||
                      v.label.toLowerCase().includes(searchLower)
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
                            onClick={() => handleSelect(v.key)}
                            className="w-full flex items-center justify-between px-3 py-2.5 bg-white hover:bg-primary-50 shadow-sm hover:shadow-md border border-slate-200 hover:border-primary-200 transition-all text-left rounded-xl group"
                          >
                            <div className="flex flex-col gap-1 min-w-0">
                              <span className="font-mono text-xs text-primary-700 font-semibold group-hover:text-primary-800">{`{{${v.key}}}`}</span>
                              <span className="text-xs text-slate-500 truncate group-hover:text-slate-600">{v.label}</span>
                            </div>
                            {v.key === variableKey ? (
                              <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0 ml-2" />
                            ) : (
                              <div className="opacity-0 group-hover:opacity-100 px-2 py-1 bg-white border border-slate-200 rounded text-[10px] font-semibold text-slate-500 shadow-sm transition-opacity ml-2 shrink-0">
                                Selecionar
                              </div>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {search && CONTRACT_VARIABLES.filter(v =>
                  v.key.toLowerCase().includes(searchLower) || v.label.toLowerCase().includes(searchLower)
                ).length === 0 && (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mb-4">
                      <FileCode2 className="w-6 h-6 text-slate-400" />
                    </div>
                    <p className="text-sm font-medium text-slate-600">Nenhuma variável encontrada</p>
                    <p className="text-xs text-slate-400 mt-1 max-w-[200px] leading-relaxed">
                      Tente buscar por outros termos ou verifique a ortografia.
                    </p>
                  </div>
                )}
              </div>
            </ScrollArea>
          </div>
        )}

        {/* Custom View */}
        {view === "custom" && (
          <div className="p-5 space-y-6 bg-white flex-1">
            <div>
              <label className="text-sm font-semibold text-slate-700 mb-2 block">
                Nome da variável
              </label>
              <p className="text-xs text-slate-500 mb-3">
                Você pode manter o nome original ou alterá-lo para registrar no sistema.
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
                onClick={() => setView("choose")}
                className="px-4 py-2.5 text-sm font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors flex-1"
              >
                Voltar
              </button>
              <button
                onClick={handleCreateCustom}
                className="px-4 py-2.5 text-sm font-medium bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors shadow-sm flex-1"
              >
                Confirmar
              </button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
