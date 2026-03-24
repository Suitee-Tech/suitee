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
    <div className="w-72 flex-shrink-0 flex flex-col h-full bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-4 pt-4 pb-3 border-b border-slate-100">
        <div className="flex items-center justify-between mb-3">
          <h4 className="font-semibold text-sm text-slate-800">Variáveis</h4>
          <button
            onClick={onTriggerScan}
            className={cn(
              "p-1.5 rounded-md hover:bg-slate-100 transition-colors text-slate-400 hover:text-slate-600",
              detection.isScanning && "animate-spin text-indigo-500"
            )}
            title="Re-scan variáveis"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Stats */}
        <div className="flex items-center gap-2 flex-wrap mb-3">
          {detection.identifiedVars.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
              <CheckCircle className="w-3 h-3" />
              {detection.identifiedVars.length} identificadas
            </span>
          )}
          {detection.unidentifiedKeys.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
              <AlertTriangle className="w-3 h-3" />
              {detection.unidentifiedKeys.length} pendentes
            </span>
          )}
          {detection.allFoundKeys.length === 0 && (
            <span className="text-[11px] text-slate-400">Nenhuma variável detectada</span>
          )}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Buscar variável..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 focus:border-indigo-300 transition-colors"
          />
        </div>

        {/* Tabs */}
        <div className="flex mt-3 bg-slate-100 rounded-lg p-0.5 gap-0.5">
          <button
            onClick={() => setActiveTab("sistema")}
            className={cn(
              "flex-1 text-[11px] font-semibold py-1.5 rounded-md transition-all",
              activeTab === "sistema"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700"
            )}
          >
            Sistema
          </button>
          <button
            onClick={() => setActiveTab("documento")}
            className={cn(
              "flex-1 text-[11px] font-semibold py-1.5 rounded-md transition-all inline-flex items-center justify-center gap-1",
              activeTab === "documento"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700"
            )}
          >
            No Documento
            {detection.allFoundKeys.length > 0 && (
              <span className={cn(
                "text-[10px] font-bold min-w-[18px] h-[18px] rounded-full inline-flex items-center justify-center",
                activeTab === "documento"
                  ? "bg-indigo-100 text-indigo-700"
                  : "bg-slate-200 text-slate-600"
              )}>
                {detection.allFoundKeys.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <ScrollArea className="flex-1">
        <div className="px-4 py-3 space-y-4">
          {activeTab === "sistema" && (
            <>
              <p className="text-[10px] text-slate-400 leading-relaxed">
                Clique para copiar ou arraste para um campo de texto.
              </p>
              {CATEGORIES.map(cat => {
                const vars = filteredSystemVars.filter(v => v.category === cat);
                if (vars.length === 0) return null;
                return (
                  <div key={cat}>
                    <h5 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                      {cat}
                    </h5>
                    <div className="flex flex-wrap gap-1.5">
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
            </>
          )}

          {activeTab === "documento" && (
            <>
              {/* Identified */}
              {filteredIdentified.length > 0 && (
                <div>
                  <h5 className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider mb-2 flex items-center gap-1">
                    <CheckCircle className="w-3 h-3" />
                    Identificadas ({filteredIdentified.length})
                  </h5>
                  <div className="flex flex-wrap gap-1.5">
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
                <div>
                  <h5 className="text-[10px] font-bold text-amber-600 uppercase tracking-wider mb-2 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    Não Identificadas ({filteredUnidentified.length})
                  </h5>
                  <div className="flex flex-wrap gap-1.5">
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
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center mb-3">
                    <FileCode2 className="w-5 h-5 text-slate-400" />
                  </div>
                  <p className="text-xs font-medium text-slate-500">Nenhuma variável detectada</p>
                  <p className="text-[10px] text-slate-400 mt-1 max-w-[180px] leading-relaxed">
                    Use o formato {"{{nome_variavel}}"} no texto do documento.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
