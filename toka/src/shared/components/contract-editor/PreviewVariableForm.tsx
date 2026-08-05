import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle, FileText, Users, Hash, Type, List } from "lucide-react";
import { Button } from "../../ui/button";
import { getVariableByKey } from "../../contracts/contractVariables";
import { classifyAllVariables, type VariableMeta } from "../../utils/docx";

const PLACEHOLDER = "______________________";

interface PreviewVariableFormProps {
  templateVariables: string[];
  autoFilledData: Record<string, any>;
  onConfirm: (finalData: Record<string, any>) => void;
  onCancel: () => void;
}

function TypeIcon({ type }: { type: VariableMeta['type'] }) {
  const cls = "w-3 h-3 text-muted-foreground shrink-0";
  switch (type) {
    case 'object':
      return <Users className={cls} />;
    case 'array':
      return <List className={cls} />;
    case 'number':
      return <Hash className={cls} />;
    default:
      return <Type className={cls} />;
  }
}

function TypeBadge({ type }: { type: VariableMeta['type'] }) {
  const label: Record<string, string> = {
    string: 'Texto',
    number: 'Número',
    boolean: 'Sim/Não',
    object: 'Objeto',
    array: 'Lista',
    null: 'Vazio',
  };
  return (
    <span className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground bg-muted px-1.5 py-0.5 rounded border border-border">
      {label[type] || type}
    </span>
  );
}

export function PreviewVariableForm({ templateVariables, autoFilledData, onConfirm, onCancel }: PreviewVariableFormProps) {
  // Classifica todas as variáveis uma vez (estável pois autoFilledData vem do buildContractVariableData)
  const varMeta = useMemo(() => classifyAllVariables(autoFilledData), [autoFilledData]);

  const [formData, setFormData] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const key of templateVariables) {
      const meta = varMeta[key];
      if (meta?.type === 'string' || meta?.type === 'number') {
        initial[key] = String(autoFilledData[key] ?? '');
      } else {
        initial[key] = '';
      }
    }
    return initial;
  });

  const { filledCount, missingCount, groupedVars } = useMemo(() => {
    let filled = 0;
    let missing = 0;
    const grouped: Record<string, { key: string; label: string; isFilled: boolean; meta: VariableMeta | undefined }[]> = {};

    for (const key of templateVariables) {
      const systemVar = getVariableByKey(key);
      const category = systemVar?.category || "Outros";
      const meta = varMeta[key];
      const value = autoFilledData[key];

      // Considera preenchido se: array tem itens, objeto tem name, string não é placeholder
      let isFilled: boolean;
      if (meta?.type === 'array') {
        isFilled = Array.isArray(value) && value.length > 0;
      } else if (meta?.type === 'object') {
        isFilled = !!(value?.name);
      } else if (meta?.type === 'null') {
        isFilled = false;
      } else {
        isFilled = value && value !== PLACEHOLDER;
      }

      if (isFilled) filled++;
      else missing++;

      if (!grouped[category]) grouped[category] = [];
      grouped[category].push({
        key,
        label: systemVar?.label || key,
        isFilled,
        meta,
      });
    }

    return { filledCount: filled, missingCount: missing, groupedVars: grouped };
  }, [templateVariables, autoFilledData, varMeta]);

  const handleChange = (key: string, value: string) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = () => {
    const finalData: Record<string, any> = {};
    for (const key of templateVariables) {
      const meta = varMeta[key];
      const autoValue = autoFilledData[key];

      // Objetos e arrays: preserva o valor original (preenchido pelo sistema)
      if (meta?.type === 'object' || meta?.type === 'array') {
        finalData[key] = autoValue;
        continue;
      }

      // Strings e números: permite override do usuário
      const val = formData[key]?.trim();
      if (val) {
        // Tenta preservar o tipo original (número → número)
        finalData[key] = meta?.type === 'number' && !isNaN(Number(val)) ? Number(val) : val;
      } else {
        finalData[key] = autoValue || PLACEHOLDER;
      }
    }
    onConfirm(finalData);
  };

  return (
    <div className="flex flex-col bg-card rounded-xl overflow-hidden max-h-[70vh]">
      {/* Cabeçalho */}
      <div className="px-5 py-4 border-b border-border bg-card">
        <div className="flex items-center gap-2.5 mb-1.5">
          <div className="w-9 h-9 rounded-xl bg-primary-50 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5 text-primary-600" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-foreground">Preencher Variáveis do Contrato</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Revise e preencha os campos antes de gerar o preview.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 mt-3">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-status-ok bg-status-ok-soft border border-status-ok/30 px-2 py-0.5 rounded-full">
            <CheckCircle className="w-3 h-3" />
            {filledCount} preenchidas
          </span>
          {missingCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-status-warning bg-status-warning-soft border border-status-warning/30 px-2 py-0.5 rounded-full">
              <AlertTriangle className="w-3 h-3" />
              {missingCount} pendentes
            </span>
          )}
        </div>
      </div>

      {/* Lista de variáveis */}
      <div className="flex-1 overflow-y-auto min-h-0 custom-scrollbar">
        <div className="px-5 py-4 space-y-5">
          {Object.entries(groupedVars).map(([category, vars]) => (
            <div key={category}>
              <h4 className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-3">
                {category}
              </h4>
              <div className="space-y-3">
                {vars.map(({ key, label, isFilled, meta }) => {
                  const currentValue = formData[key] || "";
                  const isNonScalar = meta?.type === 'object' || meta?.type === 'array';
                  const isNull = meta?.type === 'null';
                  const isPlaceholder = !isNonScalar && !isNull && (autoFilledData[key] === PLACEHOLDER || !autoFilledData[key]);

                  return (
                    <div key={key} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-foreground flex items-center gap-1.5">
                          {label}
                          {meta && <TypeBadge type={meta.type} />}
                        </label>
                        <code className="text-[10px] font-mono text-muted-foreground">{`{{${key}}}`}</code>
                      </div>

                      {isNonScalar ? (
                        <div className="w-full px-3 py-2 text-sm border rounded-lg border-border bg-muted/50 flex items-center gap-2">
                          <TypeIcon type={meta!.type} />
                          <span className="text-xs text-foreground flex-1 truncate">
                            {meta!.preview || (meta!.type === 'array' ? 'Vazio' : 'Objeto')}
                          </span>
                          <span className="text-[10px] font-semibold text-muted-foreground bg-card px-1.5 py-0.5 rounded border border-border shrink-0">
                            Auto
                          </span>
                        </div>
                      ) : isNull ? (
                        <div className="w-full px-3 py-2 text-sm border rounded-lg border-border bg-muted/30 text-muted-foreground flex items-center gap-2">
                          <TypeIcon type="null" />
                          <span className="text-xs">Sem dados disponíveis</span>
                        </div>
                      ) : (
                        <div className="relative">
                          <input
                            type="text"
                            value={currentValue}
                            onChange={(e) => handleChange(key, e.target.value)}
                            placeholder={isPlaceholder ? "Preencher valor..." : undefined}
                            className={`w-full px-3 py-2 text-sm border rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-primary-100 focus:border-primary-300 ${
                              isPlaceholder
                                ? "border-status-warning/30 bg-status-warning-soft placeholder:text-status-warning text-status-warning"
                                : "border-border bg-card text-foreground"
                            }`}
                          />
                          {!isPlaceholder && !currentValue && (
                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                              Auto
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Rodapé */}
      <div className="px-5 py-3 border-t border-border bg-card flex items-center justify-between">
        <Button variant="outline" onClick={onCancel}>
          Cancelar
        </Button>
        <Button onClick={handleSubmit}>Gerar Preview</Button>
      </div>
    </div>
  );
}
