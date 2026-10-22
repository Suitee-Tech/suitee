import { useState, useMemo } from "react";
import { RefreshCw, Search, CheckCircle, AlertTriangle, FileCode2 } from "lucide-react";

import { CONTRACT_VARIABLE_CATEGORIES, CONTRACT_VARIABLES } from "../../contracts/contractVariables";
import { VariableChip } from "./VariableChip";
import { AdvancedDateVariableBuilder } from "./AdvancedDateVariableBuilder";
import type { VariableDetectionState } from "../../hooks/useVariableDetection";
import { cn } from "../../ui/utils";
import { ScrollArea } from "../../ui/scroll-area";
import { Button } from "../../ui/button";

type Tab = "sistema" | "documento";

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
      (v) =>
        v.key.toLowerCase().includes(searchLower) ||
        v.label.toLowerCase().includes(searchLower) ||
        v.description?.toLowerCase().includes(searchLower),
    );
  }, [search, searchLower]);

  const documentIdentifiedKeys = new Set(detection.identifiedVars.map((v) => v.key));

  const filteredUnidentified = useMemo(() => {
    if (!search) return detection.unidentifiedKeys;
    return detection.unidentifiedKeys.filter((k) => k.toLowerCase().includes(searchLower));
  }, [search, searchLower, detection.unidentifiedKeys]);

  const filteredIdentified = useMemo(() => {
    if (!search) return detection.identifiedVars;
    return detection.identifiedVars.filter(
      (v) =>
        v.key.toLowerCase().includes(searchLower) ||
        v.label.toLowerCase().includes(searchLower) ||
        v.description?.toLowerCase().includes(searchLower),
    );
  }, [search, searchLower, detection.identifiedVars]);

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      <div className="px-4 pt-5 pb-4 border-b border-border bg-card z-10 shadow-sm relative">
        <div className="flex items-center justify-between mb-4">
          <h4 className="font-bold text-sm text-foreground">Variáveis</h4>
          <Button
            variant="ghost"
            size="icon"
            onClick={onTriggerScan}
            className={cn(
              "size-8 text-muted-foreground",
              detection.isScanning && "animate-spin text-primary-600",
            )}
            title="Re-scan variáveis"
            aria-label="Reexaminar variáveis do documento"
          >
            <RefreshCw className="w-4 h-4" />
          </Button>
        </div>

        <div className="flex items-center gap-2 flex-wrap mb-5">
          {detection.identifiedVars.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-status-ok bg-status-ok-soft/80 border border-status-ok/60 px-2.5 py-1 rounded-md shadow-sm">
              <CheckCircle className="w-3.5 h-3.5" />
              {detection.identifiedVars.length} identificadas
            </span>
          )}
          {detection.unidentifiedKeys.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-status-warning bg-status-warning-soft/80 border border-status-warning/60 px-2.5 py-1 rounded-md shadow-sm">
              <AlertTriangle className="w-3.5 h-3.5" />
              {detection.unidentifiedKeys.length} pendentes
            </span>
          )}
          {detection.allFoundKeys.length === 0 && (
            <span className="text-xs font-medium text-muted-foreground">
              Nenhuma variável detectada
            </span>
          )}
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            placeholder="Buscar variável..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-muted border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary-100 focus:border-primary-300 transition-all hover:border-border"
          />
        </div>

        <div className="flex mt-4 bg-muted/80 rounded-lg p-1 gap-1 border border-border/50">
          <button
            type="button"
            onClick={() => setActiveTab("sistema")}
            className={cn(
              "flex-1 text-[11px] font-bold uppercase tracking-wider py-2 rounded-md transition-all",
              activeTab === "sistema"
                ? "bg-card text-primary-700 shadow-sm ring-1 ring-black/5"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
            )}
          >
            Sistema
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("documento")}
            className={cn(
              "flex-1 text-[11px] font-bold uppercase tracking-wider py-2 rounded-md transition-all inline-flex items-center justify-center gap-1.5",
              activeTab === "documento"
                ? "bg-card text-primary-700 shadow-sm ring-1 ring-black/5"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
            )}
          >
            No Documento
            {detection.allFoundKeys.length > 0 && (
              <span
                className={cn(
                  "text-caption font-bold min-w-[18px] h-[18px] rounded-full inline-flex items-center justify-center transition-colors",
                  activeTab === "documento"
                    ? "bg-primary-100 text-primary-700"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {detection.allFoundKeys.length}
              </span>
            )}
          </button>
        </div>
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="px-5 py-4 space-y-6">
          {activeTab === "sistema" && (
            <>
              <p className="text-xs text-muted-foreground leading-relaxed bg-muted border border-border rounded-lg p-3">
                As variáveis usam nomes em inglês. Clique para copiar o código completo ou arraste para o documento.
              </p>
              <details className="rounded-xl border border-primary-200 bg-primary-50/30">
                <summary className="cursor-pointer px-3 py-3 text-sm font-semibold text-foreground">
                  Calcular data ou vencimento
                  <code className="mt-1 block break-all text-[11px] font-normal text-primary-700">{'{{current_date_plus_30_days}}'}</code>
                </summary>
                <div className="px-2 pb-2"><AdvancedDateVariableBuilder onSelect={onInsertVariable} /></div>
              </details>
              <div className="space-y-5">
                {filteredSystemVars.length === 0 && <p className="text-xs text-muted-foreground">Nenhuma variável encontrada. Busque pelo código em inglês ou pela descrição.</p>}
                {CONTRACT_VARIABLE_CATEGORIES.map((cat) => {
                  const vars = filteredSystemVars.filter((v) => v.category === cat);
                  if (vars.length === 0) return null;
                  return (
                    <div key={cat} className="space-y-2.5">
                      <h5 className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                        {cat}
                        <div className="h-px bg-muted flex-1" />
                      </h5>
                      <div className="flex flex-wrap gap-2">
                        {vars.map((v) => (
                          <VariableChip
                            key={v.key}
                            variableKey={v.key}
                            label={v.label}
                            description={v.description}
                            status="system"
                            category={v.category}
                            variable={v}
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
              {filteredIdentified.length > 0 && (
                <div className="space-y-2.5">
                  <h5 className="text-[11px] font-bold text-status-ok uppercase tracking-wider flex items-center gap-1.5">
                    <CheckCircle className="w-3.5 h-3.5" />
                    Identificadas ({filteredIdentified.length})
                    <div className="h-px bg-status-ok-soft flex-1 ml-1" />
                  </h5>
                  <div className="flex flex-wrap gap-2">
                    {filteredIdentified.map((v) => (
                      <VariableChip
                        key={v.key}
                        variableKey={v.key}
                        label={v.label}
                        description={v.description}
                        status="identified"
                        category={v.category}
                        variable={v}
                        onRemap={onRemapVariable}
                      />
                    ))}
                  </div>
                </div>
              )}

              {filteredUnidentified.length > 0 && (
                <div className="space-y-2.5">
                  <h5 className="text-[11px] font-bold text-status-warning uppercase tracking-wider flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Não Identificadas ({filteredUnidentified.length})
                    <div className="h-px bg-status-warning-soft flex-1 ml-1" />
                  </h5>
                  <div className="flex flex-wrap gap-2">
                    {filteredUnidentified.map((key) => (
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
                  <div className="w-12 h-12 rounded-full bg-muted border border-border flex items-center justify-center mb-4">
                    <FileCode2 className="w-6 h-6 text-muted-foreground/60" />
                  </div>
                  <p className="text-sm font-medium text-muted-foreground">
                    Nenhuma variável detectada
                  </p>
                  <p className="text-xs text-muted-foreground mt-1.5 max-w-[200px] leading-relaxed">
                    Use o formato{" "}
                    <code className="px-1 py-0.5 bg-muted rounded text-muted-foreground font-mono">
                      {"{{variable_name}}"}
                    </code>{" "}
                    no texto do documento.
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
