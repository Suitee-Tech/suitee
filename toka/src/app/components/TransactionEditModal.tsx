import { useState, useEffect } from "react";
import {
  X,
  DollarSign,
  Calendar,
  FileText,
  CheckCircle2,
  Save,
  AlertCircle,
  Clock,
  Pencil,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { clsx } from "clsx";
import { useCRM, Transaction } from "../context/CRMContext";
import { toast } from "sonner";
import { ExpandableSidePanel } from "./ExpandableSidePanel";

const CATEGORIES = [
  "Aluguel",
  "Condominio",
  "IPTU",
  "Energia",
  "Agua",
  "Gas",
  "Seguro",
  "Multa",
  "Outros",
];

const PAYMENT_METHODS = [
  "PIX",
  "Boleto",
  "Transferencia",
  "Debito Automatico",
  "Cartao de Credito",
  "Dinheiro",
];

const STATUS_OPTIONS: { value: Transaction["status"]; label: string; color: string; icon: typeof Clock }[] = [
  { value: "Pendente", label: "Pendente", color: "bg-amber-50 text-amber-700 border-amber-200", icon: Clock },
  { value: "Pago", label: "Pago / Concluido", color: "bg-emerald-50 text-emerald-700 border-emerald-200", icon: CheckCircle2 },
  { value: "Em Atraso", label: "Em Atraso", color: "bg-rose-50 text-rose-700 border-rose-200", icon: AlertCircle },
];

interface TransactionEditModalProps {
  transaction: Transaction | null;
  mode: "cobranca" | "repasse";
  onClose: () => void;
}

export function TransactionEditModal({ transaction, mode, onClose }: TransactionEditModalProps) {
  const { updateTransaction, contracts } = useCRM();

  const [description, setDescription] = useState("");
  const [value, setValue] = useState("");
  const [status, setStatus] = useState<Transaction["status"]>("Pendente");
  const [date, setDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentDate, setPaymentDate] = useState("");
  const [category, setCategory] = useState("");
  const [month, setMonth] = useState("");
  const [adminFee, setAdminFee] = useState("");
  const [maintenanceDeductions, setMaintenanceDeductions] = useState("");
  const [utilityDeductions, setUtilityDeductions] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (transaction) {
      setDescription(transaction.description || "");
      setValue(String(Math.abs(transaction.value)));
      setStatus(transaction.status);
      setDate(transaction.date || "");
      setDueDate(transaction.dueDate || "");
      setPaymentMethod(transaction.paymentMethod || "");
      setPaymentDate(transaction.paymentDate || "");
      setCategory(transaction.category || "");
      setMonth(transaction.month || "");
      setAdminFee(String(transaction.adminFee || ""));
      setMaintenanceDeductions(String(transaction.maintenanceDeductions || ""));
      setUtilityDeductions(String(transaction.utilityDeductions || ""));
    }
  }, [transaction]);

  if (!transaction) return null;

  const contract = contracts.find(c => c.id === transaction.contractId);

  const formatCurrency = (val: number) => {
    if (isNaN(val) || val == null) return "R$ 0,00";
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Math.abs(val));
  };

  const handleSave = () => {
    setSaving(true);

    const parsedValue = parseFloat(value) || 0;

    const updates: Partial<Transaction> = {
      description,
      value: mode === "repasse" ? parsedValue : parsedValue,
      status,
      date,
    };

    if (mode === "cobranca") {
      updates.dueDate = dueDate || undefined;
      updates.paymentMethod = status === "Pago" ? (paymentMethod || null) : null;
      updates.paymentDate = status === "Pago" ? (paymentDate || null) : null;
      updates.category = category || undefined;
    }

    if (mode === "repasse") {
      updates.month = month || undefined;
      updates.adminFee = parseFloat(adminFee) || undefined;
      updates.maintenanceDeductions = parseFloat(maintenanceDeductions) || undefined;
      updates.utilityDeductions = parseFloat(utilityDeductions) || undefined;

      const gross = transaction.grossValue || parsedValue;
      const fee = parseFloat(adminFee) || 0;
      const maint = parseFloat(maintenanceDeductions) || 0;
      const util = parseFloat(utilityDeductions) || 0;
      updates.value = gross - fee - maint - util;
      updates.grossValue = gross;
    }

    updateTransaction(transaction.id, updates);

    setTimeout(() => {
      setSaving(false);
      onClose();
      toast.success('Transacao atualizada', {
        description: `${transaction.id} editado com sucesso.`,
      });
    }, 300);
  };

  const grossValue = transaction.grossValue || Math.abs(transaction.value);
  const computedNet = mode === "repasse"
    ? grossValue - (parseFloat(adminFee) || 0) - (parseFloat(maintenanceDeductions) || 0) - (parseFloat(utilityDeductions) || 0)
    : parseFloat(value) || 0;

  return (
    <ExpandableSidePanel
      open={true}
      onClose={onClose}
      defaultSize="xl"
      expandedSize="full"
      renderHeader={({ expandButton, closeButton }) => (
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-white flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className={clsx(
              "p-2.5 rounded-xl",
              mode === "cobranca" ? "bg-primary-50" : "bg-emerald-50"
            )}>
              <Pencil className={clsx("w-5 h-5", mode === "cobranca" ? "text-primary-600" : "text-emerald-600")} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Editar {mode === "cobranca" ? "Cobranca" : "Repasse"}
              </h2>
              <p className="text-xs text-slate-500">
                {transaction.id} {contract ? `- ${contract.client}` : ""}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {expandButton}
            {closeButton}
          </div>
        </div>
      )}
    >
          {/* Content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Contract Info Bar */}
            {contract && (
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 flex items-center gap-4">
                <FileText className="w-5 h-5 text-slate-400" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">{contract.property_title}</p>
                  <p className="text-xs text-slate-500">
                    {contract.id} - {contract.type === "locacao" ? "Locacao" : "Venda"} - {contract.client}
                  </p>
                </div>
              </div>
            )}

            {/* Status Selection */}
            <div>
              <label className="block text-sm font-bold text-slate-900 mb-2">Status</label>
              <div className="flex gap-2">
                {STATUS_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => setStatus(opt.value)}
                    className={clsx(
                      "flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold border transition-all",
                      status === opt.value
                        ? `${opt.color} ring-2 ring-offset-1 ${opt.value === "Pendente" ? "ring-amber-300" : opt.value === "Pago" ? "ring-emerald-300" : "ring-rose-300"}`
                        : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                    )}
                  >
                    <opt.icon className="w-3.5 h-3.5" />
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Description */}
            <div>
              <label className="block text-sm font-bold text-slate-900 mb-1.5">Descricao</label>
              <input
                type="text"
                value={description}
                onChange={e => setDescription(e.target.value)}
                className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
              />
            </div>

            {mode === "cobranca" && (
              <>
                {/* Category */}
                <div>
                  <label className="block text-sm font-bold text-slate-900 mb-2">Categoria</label>
                  <div className="flex flex-wrap gap-2">
                    {CATEGORIES.map(cat => (
                      <button
                        key={cat}
                        onClick={() => setCategory(cat)}
                        className={clsx(
                          "px-3 py-1.5 rounded-lg text-xs font-bold border transition-all",
                          category === cat
                            ? "bg-primary-50 border-primary-300 text-primary-700 ring-2 ring-primary-600/20"
                            : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
                        )}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Value + Due Date */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold text-slate-900 mb-1.5">Valor (R$)</label>
                    <div className="relative">
                      <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        type="number"
                        value={value}
                        onChange={e => setValue(e.target.value)}
                        className="w-full pl-9 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-slate-900 mb-1.5">Vencimento</label>
                    <div className="relative">
                      <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        type="text"
                        value={dueDate}
                        onChange={e => setDueDate(e.target.value)}
                        placeholder="dd/mm/aaaa"
                        className="w-full pl-9 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                      />
                    </div>
                  </div>
                </div>

                {/* Date */}
                <div>
                  <label className="block text-sm font-bold text-slate-900 mb-1.5">Data de Referencia</label>
                  <input
                    type="date"
                    value={date}
                    onChange={e => setDate(e.target.value)}
                    className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                  />
                </div>

                {/* Payment Info (visible when Pago) */}
                {status === "Pago" && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    className="space-y-4 bg-emerald-50/50 rounded-xl p-4 border border-emerald-100"
                  >
                    <p className="text-xs font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Dados do Pagamento
                    </p>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Metodo de Pagamento</label>
                        <select
                          value={paymentMethod}
                          onChange={e => setPaymentMethod(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
                        >
                          <option value="">Selecione</option>
                          {PAYMENT_METHODS.map(m => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Data do Pagamento</label>
                        <input
                          type="text"
                          value={paymentDate}
                          onChange={e => setPaymentDate(e.target.value)}
                          placeholder="dd/mm/aaaa"
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
                        />
                      </div>
                    </div>
                  </motion.div>
                )}
              </>
            )}

            {mode === "repasse" && (
              <>
                {/* Month Reference */}
                <div>
                  <label className="block text-sm font-bold text-slate-900 mb-1.5">Referencia (Mes/Ano)</label>
                  <input
                    type="text"
                    value={month}
                    onChange={e => setMonth(e.target.value)}
                    placeholder="Marco/2026"
                    className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                  />
                </div>

                {/* Gross Value */}
                <div>
                  <label className="block text-sm font-bold text-slate-900 mb-1.5">Valor Bruto (Aluguel)</label>
                  <input
                    type="text"
                    disabled
                    value={formatCurrency(grossValue)}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-700"
                  />
                </div>

                {/* Deductions */}
                <div className="space-y-3">
                  <p className="text-sm font-bold text-slate-900">Deducoes</p>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Taxa Admin. (R$)</label>
                      <input
                        type="number"
                        value={adminFee}
                        onChange={e => setAdminFee(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Manutencao (R$)</label>
                      <input
                        type="number"
                        value={maintenanceDeductions}
                        onChange={e => setMaintenanceDeductions(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Consumo (R$)</label>
                      <input
                        type="number"
                        value={utilityDeductions}
                        onChange={e => setUtilityDeductions(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
                      />
                    </div>
                  </div>
                </div>

                {/* Net Value Summary */}
                <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 space-y-3">
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">Valor Bruto</span>
                    <span className="font-bold text-slate-800">{formatCurrency(grossValue)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">(-) Taxa Administrativa</span>
                    <span className="font-bold text-rose-500">-{formatCurrency(parseFloat(adminFee) || 0)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">(-) Manutencao</span>
                    <span className="font-bold text-rose-500">-{formatCurrency(parseFloat(maintenanceDeductions) || 0)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">(-) Consumo</span>
                    <span className="font-bold text-rose-500">-{formatCurrency(parseFloat(utilityDeductions) || 0)}</span>
                  </div>
                  <div className="h-px bg-slate-200 w-full" />
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-slate-900">Valor Liquido</span>
                    <span className="font-bold text-emerald-600 text-xl">{formatCurrency(computedNet)}</span>
                  </div>
                </div>

                {/* Date */}
                <div>
                  <label className="block text-sm font-bold text-slate-900 mb-1.5">Data do Repasse</label>
                  <input
                    type="date"
                    value={date}
                    onChange={e => setDate(e.target.value)}
                    className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                  />
                </div>

                {/* Payment Info (visible when Pago) */}
                {status === "Pago" && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    className="space-y-3 bg-emerald-50/50 rounded-xl p-4 border border-emerald-100"
                  >
                    <p className="text-xs font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Dados do Pagamento
                    </p>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Metodo</label>
                        <select
                          value={paymentMethod}
                          onChange={e => setPaymentMethod(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
                        >
                          <option value="">Selecione</option>
                          {PAYMENT_METHODS.map(m => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Data Pgto</label>
                        <input
                          type="text"
                          value={paymentDate}
                          onChange={e => setPaymentDate(e.target.value)}
                          placeholder="dd/mm/aaaa"
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
                        />
                      </div>
                    </div>
                  </motion.div>
                )}
              </>
            )}
          </div>

          {/* Footer */}
          <div className="bg-white px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-3 flex-shrink-0">
            <button
              onClick={onClose}
              className="px-5 py-2.5 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors"
            >
              Cancelar
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className={clsx(
                "flex items-center gap-2 px-6 py-2.5 text-sm font-bold rounded-xl transition-all shadow-sm",
                saving
                  ? "bg-slate-200 text-slate-400 cursor-wait"
                  : "bg-primary-600 text-white hover:bg-primary-700"
              )}
            >
              <Save className="w-4 h-4" />
              {saving ? "Salvando..." : "Salvar Alteracoes"}
            </button>
          </div>
    </ExpandableSidePanel>
  );
}