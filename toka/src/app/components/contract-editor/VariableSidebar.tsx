import { useState, useMemo } from "react";
import { RefreshCw, Search, CheckCircle, AlertTriangle } from "lucide-react";
import { CONTRACT_VARIABLES, ContractVariable } from "../../data/contractVariables";
import { VariableChip } from "./VariableChip";
import { VariableDetectionState } from "../../hooks/useVariableDetection";
import { cn } from "../ui/utils";
import { Badge } from "../ui/badge";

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
    <div className="w-64 flex-shrink-0 flex flex-col gap-3 overflow-y-auto h-full pr-2">
      <div className="bg-white p-4 rounded-lg shadow-sm border border-slate-200 flex flex-col gap-3" style={{ backgroundColor: 'white' }}>
        {/* Header */}
        <div className="flex items-center justify-between">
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
        <div className="flex items-center gap-2 flex-wrap">
          {detection.identifiedVars.length > 0 && (
            <div className="flex items-center gap-1 text-xs text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
              <CheckCircle className="w-3 h-3" />
              <span>{detection.identifiedVars.length} identificadas</span>
            </div>
          )}
          {detection.unidentifiedKeys.length > 0 && (
            <div className="flex items-center gap-1 text-xs text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full">
              <AlertTriangle className="w-3 h-3" />
              <span>{detection.unidentifiedKeys.length} não identificadas</span>
            </div>
          )}
          {detection.allFoundKeys.length === 0 && (
            <span className="text-xs text-slate-400">Nenhuma variável no documento</span>
          )}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar variável..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-md text-xs focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-300 transition-colors"
          />
        </div>

        {/* Tabs */}
        <div className="flex bg-slate-100 rounded-md p-0.5">
          <button
            onClick={() => setActiveTab("sistema")}
            className={cn(
              "flex-1 text-xs font-medium py-1.5 rounded transition-colors",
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
              "flex-1 text-xs font-medium py-1.5 rounded transition-colors relative",
              activeTab === "documento"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700"
            )}
          >
            No Documento
            {detection.allFoundKeys.length > 0 && (
              <Badge variant="secondary" className="ml-1 text-[10px] px-1 py-0 h-4 min-w-4 justify-center">
                {detection.allFoundKeys.length}
              </Badge>
            )}
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex flex-col gap-3 max-h-[calc(100vh-380px)] overflow-y-auto">
          {activeTab === "sistema" && (
            <>
              <p className="text-[10px] text-slate-400">
                Clique para copiar. Arraste para inserir.
              </p>
              {CATEGORIES.map(cat => {
                const vars = filteredSystemVars.filter(v => v.category === cat);
                if (vars.length === 0) return null;
                return (
                  <div key={cat}>
                    <h5 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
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
                  <h5 className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider mb-1.5 flex items-center gap-1">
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
                  <h5 className="text-[10px] font-bold text-amber-600 uppercase tracking-wider mb-1.5 flex items-center gap-1">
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
                <div className="text-center py-6 text-slate-400">
                  <p className="text-xs">Nenhuma variável encontrada no documento.</p>
                  <p className="text-[10px] mt-1">
                    Use o formato {"{{nome_variavel}}"} no texto.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
