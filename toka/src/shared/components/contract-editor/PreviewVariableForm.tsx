import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle, FileText } from "lucide-react";
import { Button } from "../../ui/button";
import { getVariableByKey } from "../../contracts/contractVariables";

const PLACEHOLDER = "______________________";

interface PreviewVariableFormProps {
  templateVariables: string[];
  autoFilledData: Record<string, any>;
  onConfirm: (finalData: Record<string, any>) => void;
  onCancel: () => void;
}

export function PreviewVariableForm({ templateVariables, autoFilledData, onConfirm, onCancel }: PreviewVariableFormProps) {
  const [formData, setFormData] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const key of templateVariables) {
      initial[key] = typeof autoFilledData[key] === "string" ? autoFilledData[key] : "";
    }
    return initial;
  });

  const { filledCount, missingCount, groupedVars } = useMemo(() => {
    let filled = 0;
    let missing = 0;
    const grouped: Record<string, { key: string; label: string; isFilled: boolean }[]> = {};

    for (const key of templateVariables) {
      const systemVar = getVariableByKey(key);
      const category = systemVar?.category || "Outros";
      const value = autoFilledData[key];
      const isFilled = Array.isArray(value) ? value.length > 0 : value && value !== PLACEHOLDER;

      if (isFilled) filled++;
      else missing++;

      if (!grouped[category]) grouped[category] = [];
      grouped[category].push({
        key,
        label: systemVar?.label || key,
        isFilled,
      });
    }

    return { filledCount: filled, missingCount: missing, groupedVars: grouped };
  }, [templateVariables, autoFilledData]);

  const handleChange = (key: string, value: string) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = () => {
    const finalData: Record<string, any> = {};
    for (const key of templateVariables) {
      const autoValue = autoFilledData[key];
      if (Array.isArray(autoValue) || (autoValue && typeof autoValue === "object")) {
        finalData[key] = autoValue;
        continue;
      }
      const val = formData[key]?.trim();
      finalData[key] = val || autoValue || PLACEHOLDER;
    }
    onConfirm(finalData);
  };

  return (
    <div className="flex flex-col bg-card rounded-xl overflow-hidden max-h-[70vh]">
      <div className="px-5 py-4 border-b border-border bg-card">
        <div className="flex items-center gap-2.5 mb-1.5">
          <div className="w-9 h-9 rounded-xl bg-primary-50 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5 text-primary-600" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-foreground">Preencher Variáveis do Contrato</h3>
            <p className="text-xs text-muted-foreground mt-0.5">Revise e preencha os campos antes de gerar o preview.</p>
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

      <div className="flex-1 overflow-y-auto min-h-0 custom-scrollbar">
        <div className="px-5 py-4 space-y-5">
          {Object.entries(groupedVars).map(([category, vars]) => (
            <div key={category}>
              <h4 className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-3">{category}</h4>
              <div className="space-y-3">
                {vars.map(({ key, label }) => {
                  const currentValue = formData[key] || "";
                  const autoValue = autoFilledData[key] || "";
                  const isNonScalar = Array.isArray(autoValue) || (autoValue && typeof autoValue === "object");
                  const isPlaceholder = !isNonScalar && (autoValue === PLACEHOLDER || !autoValue);

                  return (
                    <div key={key} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-foreground">{label}</label>
                        <code className="text-[10px] font-mono text-muted-foreground">{`{{${key}}}`}</code>
                      </div>
                      {isNonScalar ? (
                        <div className="w-full px-3 py-2 text-sm border rounded-lg border-border bg-muted text-foreground flex items-center justify-between">
                          <span className="text-xs font-semibold text-muted-foreground">
                            {Array.isArray(autoValue) ? `Lista (${autoValue.length})` : "Objeto"}
                          </span>
                          <span className="text-[10px] font-semibold text-muted-foreground bg-card px-1.5 py-0.5 rounded border border-border">
                            Auto
                          </span>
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

      <div className="px-5 py-3 border-t border-border bg-card flex items-center justify-between">
        <Button variant="outline" onClick={onCancel}>
          Cancelar
        </Button>
        <Button onClick={handleSubmit}>Gerar Preview</Button>
      </div>
    </div>
  );
}
