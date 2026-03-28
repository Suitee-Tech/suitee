import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "../ui/dialog";
import { CONTRACT_VARIABLES } from "../../data/contractVariables";
import { CheckCircle, ArrowRight, Search } from "lucide-react";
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
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) setSearch(""); }}>
      <DialogContent className="sm:max-w-md p-0 gap-0 overflow-hidden !bg-white">
        <DialogHeader className="px-5 pt-5 pb-3">
          <DialogTitle className="text-base font-semibold text-slate-900">
            {mode === "map" ? "Mapear variável" : "Alterar variável"}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="flex items-center gap-2 mt-2">
              <code className="px-2 py-1 bg-amber-50 border border-amber-200 rounded-md text-amber-700 font-mono text-xs font-semibold">
                {`{{${variableKey}}}`}
              </code>
              <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-xs text-slate-500">Selecione a variável do sistema</span>
            </div>
          </DialogDescription>
        </DialogHeader>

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
        <div className="border-t border-slate-100">
          <ScrollArea className="max-h-[300px]">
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
                    <div className="px-5 py-1.5">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{cat}</span>
                    </div>
                    {vars.map(v => (
                      <button
                        key={v.key}
                        onClick={() => handleSelect(v.key)}
                        className="w-full flex items-center justify-between px-5 py-2 hover:bg-primary-50 transition-colors text-left"
                      >
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <span className="font-mono text-xs text-primary-600 font-medium">{`{{${v.key}}}`}</span>
                          <span className="text-[11px] text-slate-500 truncate">{v.label}</span>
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
                <div className="py-8 text-center text-sm text-slate-400">
                  Nenhuma variável encontrada.
                </div>
              )}
            </div>
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  );
}
