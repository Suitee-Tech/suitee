import { useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "../ui/sheet";
import { CONTRACT_VARIABLES } from "../../data/contractVariables";
import { CheckCircle, ArrowRight, Search, FileCode2 } from "lucide-react";
import { ScrollArea } from "../ui/scroll-area";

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

  const searchLower = search.toLowerCase();

  const handleSelect = (newKey: string) => {
    onSelect(variableKey, newKey);
    onOpenChange(false);
    setSearch("");
  };

  return (
    <Sheet open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) setSearch(""); }}>
      <SheetContent side="right" className="p-0 gap-0 overflow-hidden !bg-white sm:max-w-[400px] w-full flex flex-col">
        <SheetHeader className="px-5 pt-5 pb-3">
          <SheetTitle className="text-base font-semibold text-slate-900 pr-6">
            {mode === "map" ? "Mapear variável" : "Alterar variável"}
          </SheetTitle>
          <SheetDescription asChild>
            <div className="flex items-center gap-2 mt-2">
              <code className="px-2 py-1 bg-amber-50 border border-amber-200 rounded-md text-amber-700 font-mono text-xs font-semibold">
                {`{{${variableKey}}}`}
              </code>
              <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-xs text-slate-500">Selecione a variável do sistema</span>
            </div>
          </SheetDescription>
        </SheetHeader>

        {/* Search */}
        <div className="px-5 pb-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Buscar variável..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-100 focus:border-primary-300 transition-colors"
              autoFocus
            />
          </div>
        </div>

        {/* Variable List */}
        <div className="border-t border-slate-100 flex-1 min-h-0 flex flex-col bg-slate-50/50">
          <ScrollArea className="flex-1 min-h-0">
            <div className="py-2">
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
                  <div key={cat}>
                    <div className="px-5 pt-3 pb-2">
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">{cat}</span>
                    </div>
                    {vars.map(v => (
                      <button
                        key={v.key}
                        onClick={() => handleSelect(v.key)}
                        className="w-full flex items-center justify-between px-5 py-2.5 hover:bg-white hover:shadow-sm border border-transparent hover:border-slate-200 transition-all text-left mb-1 rounded-lg mx-2 w-[calc(100%-16px)]"
                      >
                        <div className="flex flex-col gap-1 min-w-0">
                          <span className="font-mono text-xs text-primary-600 font-medium">{`{{${v.key}}}`}</span>
                          <span className="text-xs text-slate-500 truncate">{v.label}</span>
                        </div>
                        {v.key === variableKey && (
                          <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0 ml-2" />
                        )}
                      </button>
                    ))}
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
      </SheetContent>
    </Sheet>
  );
}
