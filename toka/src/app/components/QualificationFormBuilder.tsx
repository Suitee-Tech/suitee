import { useState, useCallback, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { leadService, QualField } from "../services/lead.service";
import {
  ListPlus,
  Plus,
  Trash2,
  GripVertical,
  Settings,
  Eye,
  EyeOff,
  Copy,
  ArrowUp,
  ArrowDown,
  Type,
  Hash,
  DollarSign,
  CalendarDays,
  Phone,
  Mail,
  List,
  ToggleLeft,
  AlignLeft,
  X,
  AlertCircle,
  Save,
  RotateCcw,
  FileText,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";

// ─── Types ──────────────────────────────────────────────────────
// Use types from lead.service.ts

type FieldType =
  | "text"
  | "textarea"
  | "select"
  | "multiselect"
  | "currency"
  | "number"
  | "date"
  | "phone"
  | "email"
  | "boolean";

const FIELD_TYPE_META: Record<
  FieldType,
  { label: string; icon: React.ComponentType<any>; color: string }
> = {
  text: { label: "Texto Curto", icon: Type, color: "text-primary-600 bg-primary-50" },
  textarea: { label: "Texto Longo", icon: AlignLeft, color: "text-violet-600 bg-violet-50" },
  select: { label: "Lista (Seleção Unica)", icon: List, color: "text-emerald-600 bg-emerald-50" },
  multiselect: { label: "Lista (Multipla Escolha)", icon: List, color: "text-teal-600 bg-teal-50" },
  currency: { label: "Moeda (R$)", icon: DollarSign, color: "text-amber-600 bg-amber-50" },
  number: { label: "Numero", icon: Hash, color: "text-sky-600 bg-sky-50" },
  date: { label: "Data", icon: CalendarDays, color: "text-rose-600 bg-rose-50" },
  phone: { label: "Telefone", icon: Phone, color: "text-emerald-600 bg-emerald-50" },
  email: { label: "E-mail", icon: Mail, color: "text-blue-600 bg-blue-50" },
  boolean: { label: "Sim / Nao", icon: ToggleLeft, color: "text-orange-600 bg-orange-50" },
};

const DEFAULT_FIELDS: QualField[] = [
  {
    id: "qf-1",
    label: "Tipo de Negocio",
    type: "select",
    required: true,
    active: true,
    options: ["Compra", "Locacao", "Investimento"],
    placeholder: "Selecione...",
    helpText: "Define o roteamento por especialidade do corretor",
    conditionalOn: null,
    conditionalValue: null,
  },
  {
    id: "qf-2",
    label: "Categoria de Imovel",
    type: "select",
    required: true,
    active: true,
    options: ["Residencial", "Comercial", "Lancamento", "Terreno", "Rural"],
    placeholder: "Selecione...",
    helpText: "Filtra corretores pela categoria de atuacao",
    conditionalOn: null,
    conditionalValue: null,
  },
  {
    id: "qf-3",
    label: "Regiao de Interesse",
    type: "text",
    required: true,
    active: true,
    options: [],
    placeholder: "Ex: Zona Sul, Alphaville...",
    helpText: "Bairros ou regioes de interesse do lead",
    conditionalOn: null,
    conditionalValue: null,
  },
  {
    id: "qf-4",
    label: "Orcamento Estimado",
    type: "currency",
    required: false,
    active: true,
    options: [],
    placeholder: "R$ 0,00",
    helpText: "Valor maximo que o lead pretende investir",
    conditionalOn: "qf-1",
    conditionalValue: "Compra",
  },
  {
    id: "qf-5",
    label: "Urgencia na Mudanca",
    type: "select",
    required: false,
    active: true,
    options: ["Imediato", "Ate 3 meses", "6 meses", "Sem pressa"],
    placeholder: "Selecione...",
    helpText: "",
    conditionalOn: null,
    conditionalValue: null,
  },
];

let fieldCounter = 6;
const genId = () => `qf-${fieldCounter++}`;

// ─── Component ──────────────────────────────────────────────────
export function QualificationFormBuilder() {
  const [fields, setFields] = useState<QualField[]>(DEFAULT_FIELDS);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [addingField, setAddingField] = useState(false);
  const [newFieldType, setNewFieldType] = useState<FieldType>("text");
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async () => {
    try {
      const config = await leadService.getRouletteConfig();
      if (config && config.qualFields && config.qualFields.length > 0) {
        setFields(config.qualFields as unknown as QualField[]);
      }
    } catch (error) {
      console.error("Error loading qual form config:", error);
      toast.error("Erro ao carregar formulario");
    }
  };

  const markDirty = () => setDirty(true);

  // ── Field CRUD ──
  const addField = () => {
    if (!newFieldLabel.trim()) {
      toast.error("Informe o nome do campo");
      return;
    }
    const newField: QualField = {
      id: genId(),
      label: newFieldLabel.trim(),
      type: newFieldType,
      required: false,
      active: true,
      options: newFieldType === "select" || newFieldType === "multiselect" ? ["Opcao 1"] : [],
      placeholder: "",
      helpText: "",
      conditionalOn: null,
      conditionalValue: null,
    };
    setFields((prev) => [...prev, newField]);
    setNewFieldLabel("");
    setNewFieldType("text");
    setAddingField(false);
    setExpandedId(newField.id);
    markDirty();
    toast.success(`Campo "${newField.label}" adicionado`);
  };

  const duplicateField = (id: string) => {
    const original = fields.find((f) => f.id === id);
    if (!original) return;
    const dup: QualField = { ...original, id: genId(), label: `${original.label} (Copia)` };
    const idx = fields.findIndex((f) => f.id === id);
    const next = [...fields];
    next.splice(idx + 1, 0, dup);
    setFields(next);
    markDirty();
    toast.success(`Campo duplicado`);
  };

  const removeField = (id: string) => {
    const removed = fields.find((f) => f.id === id);
    setFields((prev) => prev.filter((f) => f.id !== id));
    // Also clear any conditional references to this field
    setFields((prev) =>
      prev.map((f) => (f.conditionalOn === id ? { ...f, conditionalOn: null, conditionalValue: null } : f))
    );
    markDirty();
    if (removed) toast.success(`Campo "${removed.label}" removido`);
  };

  const updateField = useCallback(
    (id: string, patch: Partial<QualField>) => {
      setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
      markDirty();
    },
    []
  );

  const moveField = (id: string, dir: -1 | 1) => {
    setFields((prev) => {
      const idx = prev.findIndex((f) => f.id === id);
      if (idx < 0) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
    markDirty();
  };

  const handleSave = async () => {
    const requiredEmpty = fields.filter((f) => f.active && f.required && !f.label.trim());
    if (requiredEmpty.length > 0) {
      toast.error("Campos obrigatorios precisam de um nome");
      return;
    }
    
    try {
      await leadService.updateRouletteConfig({ qualFields: fields as any[] });
      setDirty(false);
      toast.success("Formulario de qualificacao salvo com sucesso", {
        description: `${fields.filter((f) => f.active).length} campos ativos, ${fields.filter((f) => f.required).length} obrigatorios`,
      });
    } catch (error) {
      console.error("Error saving qual form config:", error);
      toast.error("Erro ao salvar formulario");
    }
  };

  const handleReset = () => {
    setFields(DEFAULT_FIELDS);
    setDirty(true);
    setExpandedId(null);
    toast.info("Formulario restaurado para o padrao (nao salvo)");
  };

  // ── Manage options for list fields ──
  const addOption = (fieldId: string) => {
    setFields((prev) =>
      prev.map((f) =>
        f.id === fieldId ? { ...f, options: [...f.options, `Opcao ${f.options.length + 1}`] } : f
      )
    );
    markDirty();
  };

  const updateOption = (fieldId: string, idx: number, value: string) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== fieldId) return f;
        const opts = [...f.options];
        opts[idx] = value;
        return { ...f, options: opts };
      })
    );
    markDirty();
  };

  const removeOption = (fieldId: string, idx: number) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== fieldId) return f;
        const opts = f.options.filter((_, i) => i !== idx);
        return { ...f, options: opts };
      })
    );
    markDirty();
  };

  const selectFields = fields.filter((f) => (f.type === "select" || f.type === "multiselect") && f.active);

  // ─── Render ──
  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-2">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <ListPlus className="w-5 h-5 text-primary-600" /> Formulario de Qualificacao
            </h3>
            <p className="text-sm text-slate-500 mt-1">
              Defina campos obrigatorios que devem ser preenchidos antes do lead entrar na roleta.
              Arraste para reordenar, configure opcoes de lista e regras condicionais.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              onClick={() => setPreviewMode(!previewMode)}
              className={clsx(
                "flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-xl transition-colors border",
                previewMode
                  ? "bg-primary-50 border-primary-200 text-primary-700"
                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
              )}
            >
              {previewMode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              {previewMode ? "Editar" : "Preview"}
            </button>
          </div>
        </div>

        {/* Stats bar */}
        <div className="flex items-center gap-4 mt-4 pt-4 border-t border-slate-100">
          <span className="text-xs text-slate-500">
            <span className="font-bold text-slate-700">{fields.filter((f) => f.active).length}</span> campos ativos
          </span>
          <span className="text-slate-200">|</span>
          <span className="text-xs text-slate-500">
            <span className="font-bold text-rose-600">{fields.filter((f) => f.required && f.active).length}</span> obrigatorios
          </span>
          <span className="text-slate-200">|</span>
          <span className="text-xs text-slate-500">
            <span className="font-bold text-amber-600">{fields.filter((f) => f.conditionalOn && f.active).length}</span> condicionais
          </span>
          {dirty && (
            <span className="ml-auto flex items-center gap-1.5 text-xs font-bold text-amber-600 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200">
              <AlertCircle className="w-3 h-3" /> Alteracoes nao salvas
            </span>
          )}
        </div>
      </div>

      {/* Preview Mode */}
      <AnimatePresence mode="wait">
        {previewMode ? (
          <motion.div
            key="preview"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6"
          >
            <div className="flex items-center gap-2 mb-6">
              <FileText className="w-5 h-5 text-primary-600" />
              <h3 className="text-base font-bold text-slate-900">Preview do Formulario</h3>
              <span className="text-xs bg-primary-50 text-primary-600 font-bold px-2 py-0.5 rounded-full border border-primary-200">
                Como o recepcionista vera
              </span>
            </div>
            <div className="space-y-5 max-w-lg">
              {fields
                .filter((f) => f.active)
                .map((field) => {
                  const condLabel = field.conditionalOn
                    ? fields.find((f) => f.id === field.conditionalOn)?.label
                    : null;
                  return (
                    <div key={field.id}>
                      {condLabel && (
                        <p className="text-[10px] font-bold text-amber-600 mb-1 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" /> Visivel apenas quando "{condLabel}" = "{field.conditionalValue}"
                        </p>
                      )}
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">
                        {field.label}
                        {field.required && <span className="text-rose-500 ml-1">*</span>}
                      </label>
                      {field.helpText && (
                        <p className="text-xs text-slate-400 mb-2">{field.helpText}</p>
                      )}
                      {field.type === "select" || field.type === "multiselect" ? (
                        <select className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none">
                          <option value="">{field.placeholder || "Selecione..."}</option>
                          {field.options.map((opt, i) => (
                            <option key={i}>{opt}</option>
                          ))}
                        </select>
                      ) : field.type === "textarea" ? (
                        <textarea
                          rows={3}
                          placeholder={field.placeholder}
                          className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"
                        />
                      ) : field.type === "boolean" ? (
                        <div className="flex items-center gap-4">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input type="radio" name={field.id} className="text-primary-600" />
                            <span className="text-sm text-slate-700">Sim</span>
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input type="radio" name={field.id} className="text-primary-600" />
                            <span className="text-sm text-slate-700">Nao</span>
                          </label>
                        </div>
                      ) : (
                        <input
                          type={
                            field.type === "currency" || field.type === "number"
                              ? "number"
                              : field.type === "date"
                                ? "date"
                                : field.type === "phone"
                                  ? "tel"
                                  : field.type === "email"
                                    ? "email"
                                    : "text"
                          }
                          placeholder={field.placeholder}
                          className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                        />
                      )}
                    </div>
                  );
                })}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="editor"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-3"
          >
            {/* Field List */}
            {fields.map((field, index) => {
              const fieldType = (field.type in FIELD_TYPE_META ? field.type : "text") as FieldType;
              const meta = FIELD_TYPE_META[fieldType];
              const Icon = meta.icon;
              const isExpanded = expandedId === field.id;
              const condLabel = field.conditionalOn
                ? fields.find((f) => f.id === field.conditionalOn)?.label
                : null;

              return (
                <motion.div
                  key={field.id}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: field.active ? 1 : 0.55, y: 0 }}
                  className={clsx(
                    "bg-white rounded-2xl border shadow-sm overflow-hidden transition-colors",
                    isExpanded ? "border-primary-300 ring-2 ring-primary-600/10" : "border-slate-200"
                  )}
                >
                  {/* Field Header Row */}
                  <div className="flex items-center gap-3 px-4 py-3.5">
                    {/* Grip + Order */}
                    <div className="flex flex-col items-center gap-0.5 flex-shrink-0">
                      <button
                        onClick={() => moveField(field.id, -1)}
                        disabled={index === 0}
                        className="p-0.5 text-slate-300 hover:text-slate-600 disabled:opacity-30 transition-colors"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <GripVertical className="w-4 h-4 text-slate-300" />
                      <button
                        onClick={() => moveField(field.id, 1)}
                        disabled={index === fields.length - 1}
                        className="p-0.5 text-slate-300 hover:text-slate-600 disabled:opacity-30 transition-colors"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Type Icon */}
                    <div className={clsx("w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0", meta.color)}>
                      <Icon className="w-4 h-4" />
                    </div>

                    {/* Label + Type */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 truncate">{field.label}</span>
                        {field.required && (
                          <span className="px-1.5 py-0.5 text-[9px] font-bold text-rose-600 bg-rose-50 rounded border border-rose-200 uppercase">
                            Obrigatorio
                          </span>
                        )}
                        {condLabel && (
                          <span className="px-1.5 py-0.5 text-[9px] font-bold text-amber-600 bg-amber-50 rounded border border-amber-200">
                            Condicional
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400 font-medium">{meta.label}</span>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        onClick={() => updateField(field.id, { active: !field.active })}
                        className={clsx(
                          "p-1.5 rounded-lg transition-colors",
                          field.active ? "text-emerald-600 hover:bg-emerald-50" : "text-slate-400 hover:bg-slate-100"
                        )}
                        title={field.active ? "Desativar campo" : "Ativar campo"}
                      >
                        {field.active ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      </button>
                      <button
                        onClick={() => duplicateField(field.id)}
                        className="p-1.5 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors"
                        title="Duplicar campo"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => removeField(field.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                        title="Remover campo"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setExpandedId(isExpanded ? null : field.id)}
                        className={clsx(
                          "p-1.5 rounded-lg transition-colors",
                          isExpanded ? "bg-primary-50 text-primary-600" : "text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                        )}
                      >
                        <Settings className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Expanded Config Panel */}
                  <AnimatePresence>
                    {isExpanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <div className="px-5 pb-5 pt-2 border-t border-slate-100 bg-slate-50/50">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
                            {/* Label */}
                            <div>
                              <label className="block text-xs font-bold text-slate-700 mb-1.5">Nome do Campo</label>
                              <input
                                type="text"
                                value={field.label}
                                onChange={(e) => updateField(field.id, { label: e.target.value })}
                                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                              />
                            </div>

                            {/* Type */}
                            <div>
                              <label className="block text-xs font-bold text-slate-700 mb-1.5">Tipo do Campo</label>
                              <select
                                value={field.type}
                                onChange={(e) => {
                                  const newType = e.target.value as FieldType;
                                  const patch: Partial<QualField> = { type: newType };
                                  if ((newType === "select" || newType === "multiselect") && field.options.length === 0) {
                                    patch.options = ["Opcao 1"];
                                  }
                                  updateField(field.id, patch);
                                }}
                                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                              >
                                {Object.entries(FIELD_TYPE_META).map(([key, val]) => (
                                  <option key={key} value={key}>
                                    {val.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {/* Placeholder */}
                            <div>
                              <label className="block text-xs font-bold text-slate-700 mb-1.5">Placeholder</label>
                              <input
                                type="text"
                                value={field.placeholder}
                                onChange={(e) => updateField(field.id, { placeholder: e.target.value })}
                                placeholder="Texto de exemplo..."
                                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                              />
                            </div>

                            {/* Help Text */}
                            <div>
                              <label className="block text-xs font-bold text-slate-700 mb-1.5">Texto de Ajuda</label>
                              <input
                                type="text"
                                value={field.helpText}
                                onChange={(e) => updateField(field.id, { helpText: e.target.value })}
                                placeholder="Dica para o preenchimento..."
                                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                              />
                            </div>
                          </div>

                          {/* Required toggle */}
                          <div className="flex items-center gap-6 mb-5">
                            <label className="flex items-center gap-2.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={field.required}
                                onChange={(e) => updateField(field.id, { required: e.target.checked })}
                                className="rounded border-slate-300 text-primary-600 focus:ring-primary-600"
                              />
                              <span className="text-sm font-bold text-slate-700">Campo obrigatorio</span>
                            </label>
                            <label className="flex items-center gap-2.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={field.active}
                                onChange={(e) => updateField(field.id, { active: e.target.checked })}
                                className="rounded border-slate-300 text-primary-600 focus:ring-primary-600"
                              />
                              <span className="text-sm font-bold text-slate-700">Campo ativo</span>
                            </label>
                          </div>

                          {/* Options Editor (for select/multiselect) */}
                          {(field.type === "select" || field.type === "multiselect") && (
                            <div className="mb-5">
                              <label className="block text-xs font-bold text-slate-700 mb-2">
                                Opcoes da Lista ({field.options.length})
                              </label>
                              <div className="space-y-2">
                                {field.options.map((opt, oi) => (
                                  <div key={oi} className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-400 w-5 text-right">{oi + 1}.</span>
                                    <input
                                      type="text"
                                      value={opt}
                                      onChange={(e) => updateOption(field.id, oi, e.target.value)}
                                      className="flex-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                                    />
                                    <button
                                      onClick={() => removeOption(field.id, oi)}
                                      disabled={field.options.length <= 1}
                                      className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 transition-colors"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ))}
                                <button
                                  onClick={() => addOption(field.id)}
                                  className="flex items-center gap-1.5 text-xs font-bold text-primary-600 hover:text-primary-700 mt-1"
                                >
                                  <Plus className="w-3.5 h-3.5" /> Adicionar opcao
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Conditional Logic */}
                          <div className="p-4 bg-amber-50/50 border border-amber-200/60 rounded-xl">
                            <label className="flex items-center gap-2.5 cursor-pointer mb-3">
                              <input
                                type="checkbox"
                                checked={!!field.conditionalOn}
                                onChange={(e) => {
                                  if (!e.target.checked) {
                                    updateField(field.id, { conditionalOn: null, conditionalValue: null });
                                  } else {
                                    const first = selectFields.find((sf) => sf.id !== field.id);
                                    updateField(field.id, {
                                      conditionalOn: first?.id || null,
                                      conditionalValue: first?.options[0] || null,
                                    });
                                  }
                                }}
                                className="rounded border-amber-300 text-amber-600 focus:ring-amber-600"
                              />
                              <span className="text-sm font-bold text-amber-800">Exibicao condicional</span>
                              <span className="text-[10px] text-amber-600 bg-amber-100 px-1.5 py-0.5 rounded">
                                Mostrar campo apenas quando...
                              </span>
                            </label>

                            {field.conditionalOn && (
                              <div className="grid grid-cols-2 gap-3 mt-2">
                                <div>
                                  <label className="block text-[10px] font-bold text-amber-700 mb-1">Campo Pai</label>
                                  <select
                                    value={field.conditionalOn}
                                    onChange={(e) => {
                                      const parent = selectFields.find((sf) => sf.id === e.target.value);
                                      updateField(field.id, {
                                        conditionalOn: e.target.value,
                                        conditionalValue: parent?.options[0] || null,
                                      });
                                    }}
                                    className="w-full px-3 py-1.5 bg-white border border-amber-200 rounded-lg text-xs focus:ring-2 focus:ring-amber-600/20 focus:border-amber-600 outline-none"
                                  >
                                    {selectFields
                                      .filter((sf) => sf.id !== field.id)
                                      .map((sf) => (
                                        <option key={sf.id} value={sf.id}>
                                          {sf.label}
                                        </option>
                                      ))}
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-amber-700 mb-1">Valor Igual a</label>
                                  <select
                                    value={field.conditionalValue || ""}
                                    onChange={(e) => updateField(field.id, { conditionalValue: e.target.value })}
                                    className="w-full px-3 py-1.5 bg-white border border-amber-200 rounded-lg text-xs focus:ring-2 focus:ring-amber-600/20 focus:border-amber-600 outline-none"
                                  >
                                    {(selectFields.find((sf) => sf.id === field.conditionalOn)?.options || []).map(
                                      (opt, i) => (
                                        <option key={i} value={opt}>
                                          {opt}
                                        </option>
                                      )
                                    )}
                                  </select>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })}

            {/* Add New Field */}
            <AnimatePresence>
              {addingField ? (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="bg-white rounded-2xl border-2 border-primary-200 shadow-sm p-5"
                >
                  <h4 className="text-sm font-bold text-slate-900 mb-4 flex items-center gap-2">
                    <Plus className="w-4 h-4 text-primary-600" /> Novo Campo
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">Nome do Campo</label>
                      <input
                        type="text"
                        value={newFieldLabel}
                        onChange={(e) => setNewFieldLabel(e.target.value)}
                        placeholder="Ex: Tem animal de estimacao?"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                        autoFocus
                        onKeyDown={(e) => e.key === "Enter" && addField()}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">Tipo</label>
                      <select
                        value={newFieldType}
                        onChange={(e) => setNewFieldType(e.target.value as FieldType)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                      >
                        {Object.entries(FIELD_TYPE_META).map(([key, val]) => (
                          <option key={key} value={key}>
                            {val.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Quick type selection chips */}
                  <div className="flex flex-wrap gap-2 mb-4">
                    {(Object.entries(FIELD_TYPE_META) as [FieldType, typeof FIELD_TYPE_META[FieldType]][]).map(
                      ([key, val]) => {
                        const TypeIcon = val.icon;
                        return (
                          <button
                            key={key}
                            onClick={() => setNewFieldType(key)}
                            className={clsx(
                              "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors",
                              newFieldType === key
                                ? "border-primary-300 bg-primary-50 text-primary-700"
                                : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"
                            )}
                          >
                            <TypeIcon className="w-3 h-3" /> {val.label}
                          </button>
                        );
                      }
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      onClick={() => {
                        setAddingField(false);
                        setNewFieldLabel("");
                      }}
                      className="px-4 py-2 text-sm font-bold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors"
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={addField}
                      className="flex items-center gap-2 px-5 py-2 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm"
                    >
                      <Plus className="w-4 h-4" /> Adicionar
                    </button>
                  </div>
                </motion.div>
              ) : (
                <motion.button
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  onClick={() => setAddingField(true)}
                  className="w-full py-4 border-2 border-dashed border-slate-200 rounded-2xl text-sm font-bold text-slate-500 hover:text-primary-600 hover:border-primary-300 hover:bg-primary-50/50 transition-all flex items-center justify-center gap-2"
                >
                  <Plus className="w-4 h-4" /> Adicionar Campo Personalizado
                </motion.button>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Footer Actions */}
      <div className="flex items-center justify-between">
        <button
          onClick={handleReset}
          className="flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors"
        >
          <RotateCcw className="w-4 h-4" /> Restaurar Padrao
        </button>
        <button
          onClick={handleSave}
          className={clsx(
            "flex items-center gap-2 px-6 py-2.5 text-sm font-bold rounded-xl transition-colors shadow-sm",
            dirty
              ? "bg-primary-600 text-white hover:bg-primary-700"
              : "bg-slate-100 text-slate-400 border border-slate-200"
          )}
        >
          <Save className="w-4 h-4" /> Salvar Formulario
        </button>
      </div>
    </div>
  );
}
