import { useState, useMemo } from "react";
import { CheckCircle, AlertTriangle, FileText } from "lucide-react";
import { CONTRACT_VARIABLES, getVariableByKey } from "../../data/contractVariables";
import { Badge } from "../ui/badge";

const PLACEHOLDER = "______________________";
const CATEGORIES = ["Pessoas", "Imóvel", "Negócio", "Data"] as const;

interface PreviewVariableFormProps {
  templateVariables: string[];
  autoFilledData: Record<string, string>;
  onConfirm: (finalData: Record<string, string>) => void;
  onCancel: () => void;
}

export function PreviewVariableForm({
  templateVariables,
  autoFilledData,
  onConfirm,
  onCancel,
}: PreviewVariableFormProps) {
  const [formData, setFormData] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const key of templateVariables) {
      initial[key] = autoFilledData[key] || "";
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
      const isFilled = !!value && value !== PLACEHOLDER;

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
    setFormData(prev => ({ ...prev, [key]: value }));
  };

  const handleSubmit = () => {
    const finalData: Record<string, string> = {};
    for (const key of templateVariables) {
      const val = formData[key]?.trim();
      finalData[key] = val || autoFilledData[key] || PLACEHOLDER;
    }
    onConfirm(finalData);
  };

  return (
    <div className="flex flex-col h-full max-h-[70vh]">
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 bg-white">
        <div className="flex items-center gap-2 mb-2">
          <FileText className="w-5 h-5 text-indigo-600" />
          <h3 className="text-base font-semibold text-slate-900">Preencher Variáveis do Contrato</h3>
        </div>
        <p className="text-xs text-slate-500">
          Revise e preencha os campos antes de gerar o preview do contrato.
        </p>
        <div className="flex items-center gap-3 mt-3">
          <div className="flex items-center gap-1 text-xs text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
            <CheckCircle className="w-3 h-3" />
            <span>{filledCount} preenchidas</span>
          </div>
          {missingCount > 0 && (
            <div className="flex items-center gap-1 text-xs text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full">
              <AlertTriangle className="w-3 h-3" />
              <span>{missingCount} pendentes</span>
            </div>
          )}
        </div>
      </div>

      {/* Form */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        {Object.entries(groupedVars).map(([category, vars]) => (
          <div key={category}>
            <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">
              {category}
            </h4>
            <div className="space-y-3">
              {vars.map(({ key, label, isFilled }) => {
                const currentValue = formData[key] || "";
                const autoValue = autoFilledData[key] || "";
                const isPlaceholder = autoValue === PLACEHOLDER || !autoValue;

                return (
                  <div key={key} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-700">
                        {label}
                      </label>
                      <code className="text-[10px] font-mono text-slate-400">{`{{${key}}}`}</code>
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        value={currentValue}
                        onChange={(e) => handleChange(key, e.target.value)}
                        placeholder={isPlaceholder ? "Preencher valor..." : undefined}
                        className={`w-full px-3 py-1.5 text-sm border rounded-md transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-300 ${
                          isPlaceholder
                            ? "border-amber-200 bg-amber-50/50 placeholder:text-amber-400"
                            : "border-slate-200 bg-white"
                        }`}
                      />
                      {!isPlaceholder && !currentValue && (
                        <Badge variant="secondary" className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] px-1.5 py-0">
                          Auto
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div className="px-5 py-3 border-t border-slate-200 bg-white flex items-center justify-between">
        <button
          onClick={onCancel}
          className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
        >
          Cancelar
        </button>
        <button
          onClick={handleSubmit}
          className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
        >
          Gerar Preview
        </button>
      </div>
    </div>
  );
}
