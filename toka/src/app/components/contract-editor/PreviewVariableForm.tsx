import { useState, useMemo } from "react";
import { CheckCircle, AlertTriangle, FileText } from "lucide-react";
import { getVariableByKey } from "../../data/contractVariables";
import { ScrollArea } from "../ui/scroll-area";

const PLACEHOLDER = "______________________";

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
    <div className="flex flex-col bg-white rounded-xl overflow-hidden max-h-[70vh]">
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-100 bg-white">
        <div className="flex items-center gap-2.5 mb-1.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5 text-indigo-600" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Preencher Variáveis do Contrato</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Revise e preencha os campos antes de gerar o preview.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 mt-3">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
            <CheckCircle className="w-3 h-3" />
            {filledCount} preenchidas
          </span>
          {missingCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
              <AlertTriangle className="w-3 h-3" />
              {missingCount} pendentes
            </span>
          )}
        </div>
      </div>

      {/* Form */}
      <ScrollArea className="flex-1 min-h-0">
        <div className="px-5 py-4 space-y-5">
          {Object.entries(groupedVars).map(([category, vars]) => (
            <div key={category}>
              <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-3">
                {category}
              </h4>
              <div className="space-y-3">
                {vars.map(({ key, label, isFilled }) => {
                  const currentValue = formData[key] || "";
                  const autoValue = autoFilledData[key] || "";
                  const isPlaceholder = autoValue === PLACEHOLDER || !autoValue;

                  return (
                    <div key={key} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-slate-700">{label}</label>
                        <code className="text-[10px] font-mono text-slate-400">{`{{${key}}}`}</code>
                      </div>
                      <div className="relative">
                        <input
                          type="text"
                          value={currentValue}
                          onChange={(e) => handleChange(key, e.target.value)}
                          placeholder={isPlaceholder ? "Preencher valor..." : undefined}
                          className={`w-full px-3 py-2 text-sm border rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-100 focus:border-indigo-300 ${
                            isPlaceholder
                              ? "border-amber-200 bg-amber-50 placeholder:text-amber-400 text-amber-900"
                              : "border-slate-200 bg-white text-slate-700"
                          }`}
                        />
                        {!isPlaceholder && !currentValue && (
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                            Auto
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </ScrollArea>

      {/* Footer */}
      <div className="px-5 py-3 border-t border-slate-100 bg-white flex items-center justify-between">
        <button
          onClick={onCancel}
          className="px-4 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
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
