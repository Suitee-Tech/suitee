import { useState, useMemo } from "react";
import { RefreshCw, Search, CheckCircle, AlertTriangle, FileCode2 } from "lucide-react";
import { CONTRACT_VARIABLES } from "../../data/contractVariables";
import { VariableChip } from "./VariableChip";
import { VariableDetectionState } from "../../hooks/useVariableDetection";
import { cn } from "../ui/utils";
import { ScrollArea } from "../ui/scroll-area";

type Tab = "sistema" | "documento";

const CATEGORIES = ["Pessoas", "Imóvel", "Negócio", "Data"] as const;

interface VariableSidebarProps {
  detection: VariableDetectionState;
  onTriggerScan: () => void;
  onInsertVariable: (key: string) => void;
  onMapVariable: (key: string) => void;
  onRemapVariable: (key: string) => void;
}

export function VariableSidebar({
  detection,
  onTriggerScan,
  onInsertVariable,
  onMapVariable,
  onRemapVariable,
}: VariableSidebarProps) {
  const [activeTab, setActiveTab] = useState<Tab>("sistema");
  const [search, setSearch] = useState("");

  const searchLower = search.toLowerCase();

  const filteredSystemVars = useMemo(() => {
    if (!search) return CONTRACT_VARIABLES;
    return CONTRACT_VARIABLES.filter(
      v => v.key.toLowerCase().includes(searchLower) || v.label.toLowerCase().includes(searchLower)
    );
  }, [search, searchLower]);

  const documentIdentifiedKeys = new Set(detection.identifiedVars.map(v => v.key));

  const filteredUnidentified = useMemo(() => {
    if (!search) return detection.unidentifiedKeys;
    return detection.unidentifiedKeys.filter(k => k.toLowerCase().includes(searchLower));
  }, [search, searchLower, detection.unidentifiedKeys]);

  const filteredIdentified = useMemo(() => {
    if (!search) return detection.identifiedVars;
    return detection.identifiedVars.filter(
      v => v.key.toLowerCase().includes(searchLower) || v.label.toLowerCase().includes(searchLower)
    );
  }, [search, searchLower, detection.identifiedVars]);

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      {/* Header - Sticky */}
      <div className="px-4 pt-5 pb-4 border-b border-slate-200 bg-white z-10 shadow-sm relative">
        <div className="flex items-center justify-between mb-4">
          <h4 className="font-bold text-sm text-slate-900">Variáveis</h4>
          <button
            onClick={onTriggerScan}
            className={cn(
              "p-1.5 rounded-md hover:bg-slate-100 transition-colors text-slate-400 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-primary-100",
              detection.isScanning && "animate-spin text-primary-600"
            )}
            title="Re-scan variáveis"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {/* Stats */}
        <div className="flex items-center gap-2 flex-wrap mb-5">
          {detection.identifiedVars.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50/80 border border-emerald-200/60 px-2.5 py-1 rounded-md shadow-sm">
              <CheckCircle className="w-3.5 h-3.5" />
              {detection.identifiedVars.length} identificadas
            </span>
          )}
          {detection.unidentifiedKeys.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 bg-amber-50/80 border border-amber-200/60 px-2.5 py-1 rounded-md shadow-sm">
              <AlertTriangle className="w-3.5 h-3.5" />
              {detection.unidentifiedKeys.length} pendentes
            </span>
          )}
          {detection.allFoundKeys.length === 0 && (
            <span className="text-xs font-medium text-slate-400">Nenhuma variável detectada</span>
          )}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Buscar variável..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-100 focus:border-primary-300 transition-all hover:border-slate-300"
          />
        </div>

        {/* Tabs */}
        <div className="flex mt-4 bg-slate-100/80 rounded-lg p-1 gap-1 border border-slate-200/50">
          <button
            onClick={() => setActiveTab("sistema")}
            className={cn(
              "flex-1 text-[11px] font-bold uppercase tracking-wider py-2 rounded-md transition-all",
              activeTab === "sistema"
                ? "bg-white text-primary-700 shadow-sm ring-1 ring-black/5"
                : "text-slate-500 hover:text-slate-700 hover:bg-slate-200/50"
            )}
          >
            Sistema
          </button>
          <button
            onClick={() => setActiveTab("documento")}
            className={cn(
              "flex-1 text-[11px] font-bold uppercase tracking-wider py-2 rounded-md transition-all inline-flex items-center justify-center gap-1.5",
              activeTab === "documento"
                ? "bg-white text-primary-700 shadow-sm ring-1 ring-black/5"
                : "text-slate-500 hover:text-slate-700 hover:bg-slate-200/50"
            )}
          >
            No Documento
            {detection.allFoundKeys.length > 0 && (
              <span className={cn(
                "text-[10px] font-bold min-w-[18px] h-[18px] rounded-full inline-flex items-center justify-center transition-colors",
                activeTab === "documento"
                  ? "bg-primary-100 text-primary-700"
                  : "bg-slate-200 text-slate-600"
              )}>
                {detection.allFoundKeys.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <ScrollArea className="flex-1 min-h-0">
        <div className="px-5 py-4 space-y-6">
          {activeTab === "sistema" && (
            <>
              <p className="text-xs text-slate-500 leading-relaxed bg-slate-50 border border-slate-100 rounded-lg p-3">
                Clique para copiar ou arraste as variáveis para o documento.
              </p>
              <div className="space-y-5">
                {CATEGORIES.map(cat => {
                  const vars = filteredSystemVars.filter(v => v.category === cat);
                  if (vars.length === 0) return null;
                  return (
                    <div key={cat} className="space-y-2.5">
                      <h5 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-2">
                        {cat}
                        <div className="h-px bg-slate-100 flex-1" />
                      </h5>
                      <div className="flex flex-wrap gap-2">
                        {vars.map(v => (
                          <VariableChip
                            key={v.key}
                            variableKey={v.key}
                            label={v.label}
                            description={v.description}
                            status="system"
                            category={v.category}
                            inDocument={documentIdentifiedKeys.has(v.key)}
                            onInsert={onInsertVariable}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {activeTab === "documento" && (
            <div className="space-y-6">
              {/* Identified */}
              {filteredIdentified.length > 0 && (
                <div className="space-y-2.5">
                  <h5 className="text-[11px] font-bold text-emerald-600 uppercase tracking-wider flex items-center gap-1.5">
                    <CheckCircle className="w-3.5 h-3.5" />
                    Identificadas ({filteredIdentified.length})
                    <div className="h-px bg-emerald-100 flex-1 ml-1" />
                  </h5>
                  <div className="flex flex-wrap gap-2">
                    {filteredIdentified.map(v => (
                      <VariableChip
                        key={v.key}
                        variableKey={v.key}
                        label={v.label}
                        description={v.description}
                        status="identified"
                        category={v.category}
                        onRemap={onRemapVariable}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Unidentified */}
              {filteredUnidentified.length > 0 && (
                <div className="space-y-2.5">
                  <h5 className="text-[11px] font-bold text-amber-600 uppercase tracking-wider flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Não Identificadas ({filteredUnidentified.length})
                    <div className="h-px bg-amber-100 flex-1 ml-1" />
                  </h5>
                  <div className="flex flex-wrap gap-2">
                    {filteredUnidentified.map(key => (
                      <VariableChip
                        key={key}
                        variableKey={key}
                        label={key}
                        status="unidentified"
                        onMap={onMapVariable}
                      />
                    ))}
                  </div>
                </div>
              )}

              {detection.allFoundKeys.length === 0 && (
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <div className="w-12 h-12 rounded-full bg-slate-50 border border-slate-100 flex items-center justify-center mb-4">
                    <FileCode2 className="w-6 h-6 text-slate-300" />
                  </div>
                  <p className="text-sm font-medium text-slate-600">Nenhuma variável detectada</p>
                  <p className="text-xs text-slate-400 mt-1.5 max-w-[200px] leading-relaxed">
                    Use o formato <code className="px-1 py-0.5 bg-slate-100 rounded text-slate-500 font-mono">{"{{nome_variavel}}"}</code> no texto do documento.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
