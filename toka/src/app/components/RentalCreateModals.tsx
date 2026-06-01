export { NovaCobrancaModal, NovoRepasseModal } from "../../shared/components/RentalCreateModals";

import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
 X,
 Plus,
 DollarSign,
 Receipt,
 FileText,
 AlertCircle,
 CheckCircle2,
 Banknote,
 ChevronDown,
 Building2,
 Droplet,
 Zap,
 Flame,
 ShieldCheck,
 ArrowUpRight,
 Percent,
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { usePropertiesContext } from "../context/PropertiesContext";
import { Contract } from "../types";
import { ExpandableSidePanel } from "./ExpandableSidePanel";
import { formatMoneyBR, parseMoneyBR } from "../utils/format";
import { buildContractIssues, showContractIssueToasts, type ContractIssue } from "../utils/contractIssues";
import { useCreateChargeMutation, useCreateTransferMutation } from "../hooks/useContracts";

// ContractIssuesBanner renders the pre-condition gaps for a contract with
// per-issue navigation CTAs. Shared by both modals in this file so the
// Nova Cobrança and Novo Repasse flows speak with one voice when refs
// are missing.
function ContractIssuesBanner({ issues }: { issues: ContractIssue[] }) {
 if (issues.length === 0) return null;
 return (
 <div className="p-4 rounded-xl border border-status-critical/30 bg-status-critical-soft text-sm text-status-critical">
 <div className="flex items-start gap-2 mb-2">
 <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
 <p className="font-bold">Contrato incompleto — resolva antes de emitir:</p>
 </div>
 <ul className="space-y-2 ml-6">
 {issues.map((issue) => (
 <li key={issue.ref} className="flex items-center justify-between gap-3">
 <span>{issue.message}</span>
 <button
 type="button"
 onClick={issue.onCtaClick}
 className="inline-flex items-center gap-1 font-bold underline hover:no-underline whitespace-nowrap"
 >
 {issue.ctaLabel}
 <ArrowUpRight className="w-3 h-3" />
 </button>
 </li>
 ))}
 </ul>
 </div>
 );
}

// --- Types ---
interface ChargeFormData {
 description: string;
 category: string;
 value: string;
 dueDay: string;
 dueMonth: string;
 dueYear: string;
 recurrence: string;
 installments: string;
 notes: string;
}

interface RepasseFormData {
 month: string;
 year: string;
 grossValue: string;
 adminFeePct: string;
 utilityDeductions: string;
 maintenanceDeductions: string;
 notes: string;
}

const CHARGE_CATEGORIES = [
 { value: "Aluguel", label: "Aluguel", icon: <Building2 className="w-4 h-4" /> },
 { value: "Condominio", label: "Condominio", icon: <Building2 className="w-4 h-4" /> },
 { value: "IPTU", label: "IPTU", icon: <Receipt className="w-4 h-4" /> },
 { value: "Agua", label: "Agua", icon: <Droplet className="w-4 h-4" /> },
 { value: "Energia", label: "Energia", icon: <Zap className="w-4 h-4" /> },
 { value: "Gas", label: "Gas", icon: <Flame className="w-4 h-4" /> },
 { value: "Seguro", label: "Seguro Incendio", icon: <ShieldCheck className="w-4 h-4" /> },
 { value: "Multa", label: "Multa / Encargo", icon: <AlertCircle className="w-4 h-4" /> },
 { value: "Outros", label: "Outros", icon: <FileText className="w-4 h-4" /> },
];

const MONTHS = [
 "Janeiro", "Fevereiro", "Marco", "Abril", "Maio", "Junho",
 "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

const RECURRENCE_OPTIONS = [
 { value: "unica", label: "Cobranca Unica" },
 { value: "mensal", label: "Mensal (Recorrente)" },
 { value: "parcelada", label: "Parcelada" },
];

// ========================
// Nova Cobranca Modal
// ========================
interface NovaCobrancaModalProps {
 contract: Contract;
 onClose: () => void;
}

function NovaCobrancaModalApp({ contract, onClose }: NovaCobrancaModalProps) {
 const { properties } = usePropertiesContext();
 const navigate = useNavigate();
 const createChargeMutation = useCreateChargeMutation();
 const [step, setStep] = useState<1 | 2>(1);
 const [submitted, setSubmitted] = useState(false);

 // Resolve the property's owner so the charge has a valid owner_id; we
 // intentionally do not fall back to bogus "owner_123" strings — if we can't
 // resolve the owner the backend will reject the charge and surface a clear
 // error to the user.
 const resolvedProperty = contract.property_id
   ? properties.find((p) => p.id === contract.property_id)
   : undefined;
 const resolvedOwnerId = resolvedProperty?.ownerId
   ?? resolvedProperty?.owners?.[0]?.id
   ?? "";

 const issues = useMemo(
 () => buildContractIssues(contract, resolvedProperty, navigate),
 [contract, resolvedProperty, navigate],
 );
 const [form, setForm] = useState<ChargeFormData>({
 description: "",
 category: "Aluguel",
 value: String(contract.value),
 dueDay: "10",
 dueMonth: MONTHS[new Date().getMonth()],
 dueYear: "2026",
 recurrence: "unica",
 installments: "1",
 notes: "",
 });
 const [errors, setErrors] = useState<Partial<Record<keyof ChargeFormData, string>>>({});

 const formatCurrency = (val: number) => formatMoneyBR(val, { withSymbol: true, fractionDigits: 2 });
 const parseCurrencyValue = (val: string): number => parseMoneyBR(val) ?? 0;

 const updateField = (field: keyof ChargeFormData, value: string) => {
 setForm((prev) => ({ ...prev, [field]: value }));
 if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
 };

 const validateStep1 = (): boolean => {
 const newErrors: Partial<Record<keyof ChargeFormData, string>> = {};
 if (!form.description.trim()) newErrors.description = "Descricao obrigatoria";
 if (!form.category) newErrors.category = "Selecione uma categoria";
 const val = parseCurrencyValue(form.value);
 if (val <= 0) newErrors.value = "Valor deve ser maior que zero";
 setErrors(newErrors);
 return Object.keys(newErrors).length === 0;
 };

 const validateStep2 = (): boolean => {
 const newErrors: Partial<Record<keyof ChargeFormData, string>> = {};
 const day = parseInt(form.dueDay);
 if (isNaN(day) || day < 1 || day > 31) newErrors.dueDay = "Dia invalido";
 if (form.recurrence === "parcelada") {
 const inst = parseInt(form.installments);
 if (isNaN(inst) || inst < 2 || inst > 60)
 newErrors.installments = "Parcelas entre 2 e 60";
 }
 setErrors(newErrors);
 return Object.keys(newErrors).length === 0;
 };

 const mapCategoryToType = (category: string) => {
 switch (category) {
 case "Aluguel": return "RENT";
 case "Condominio": return "CONDOMINIO";
 case "IPTU": return "IPTU";
 case "Agua":
 case "Energia":
 case "Gas": return "UTILITY";
 default: return "OTHER";
 }
 };

 const handleSubmit = async () => {
 if (!validateStep2()) return;

 if (issues.length > 0) {
 showContractIssueToasts(issues);
 return;
 }

 const value = parseCurrencyValue(form.value);
 const monthIndex = MONTHS.indexOf(form.dueMonth);
 const dueDay = form.dueDay.padStart(2, "0");
 const count = form.recurrence === "parcelada" ? parseInt(form.installments) : 1;

 for (let i = 0; i < count; i++) {
 const currentMonthIndex = (monthIndex + i) % 12;
 const yearOffset = Math.floor((monthIndex + i) / 12);
 const currentYear = parseInt(form.dueYear) + yearOffset;
 const currentMonthNum = String(currentMonthIndex + 1).padStart(2, "0");
 const currentMonthLabel = MONTHS[currentMonthIndex];
 const installmentSuffix = count > 1 ? ` (${i + 1}/${count})` : "";

 const isoDate = `${currentYear}-${currentMonthNum}-${dueDay}T00:00:00Z`;

 await createChargeMutation.mutateAsync({
 contract_id: contract.id,
 // buildContractIssues above guarantees customer_id, property_id, and the
 // resolved owner are present — the ! satisfies TS without runtime cost.
 tenant_party_id: contract.customer_id!,
 owner_id: resolvedOwnerId,
 property_id: contract.property_id!,
 type: mapCategoryToType(form.category),
 description: `${form.description || 'Cobrança'} - ${currentMonthLabel}/${currentYear}${installmentSuffix}`,
 reference_month: `${currentYear}-${currentMonthNum}`,
 amount: form.recurrence === "parcelada" ? Math.round((value / count) * 100) / 100 : value,
 due_date: isoDate,
 discount: 0,
 });
 }

 setSubmitted(true);
 setTimeout(() => onClose(), 1800);
 };

 const previewValue = parseCurrencyValue(form.value);
 const installmentCount =
 form.recurrence === "parcelada" ? parseInt(form.installments) || 1 : 1;
 const perInstallment =
 installmentCount > 1 ? Math.round((previewValue / installmentCount) * 100) / 100 : previewValue;

 // --- Success Screen ---
 if (submitted) {
 return (
 <AnimatePresence>
 <div className="fixed inset-0 z-50 flex justify-end">
 <motion.div
 initial={{ opacity: 0 }}
 animate={{ opacity: 1 }}
 exit={{ opacity: 0 }}
 className="absolute inset-0 bg-foreground/20 backdrop-blur-sm"
 />
 <motion.div
 initial={{ x: "100%", opacity: 0.5 }}
 animate={{ x: 0, opacity: 1 }}
 exit={{ x: "100%", opacity: 0.5 }}
 transition={{ type: "spring", bounce: 0, duration: 0.4 }}
 className="relative w-full max-w-xl bg-card h-full shadow-2xl flex flex-col items-center justify-center"
 >
 <motion.div
 initial={{ scale: 0 }}
 animate={{ scale: 1 }}
 transition={{ type: "spring", bounce: 0.4, delay: 0.2 }}
 className="w-20 h-20 rounded-full bg-status-ok-soft flex items-center justify-center mb-6"
 >
 <CheckCircle2 className="w-10 h-10 text-status-ok" />
 </motion.div>
 <motion.h2
 initial={{ opacity: 0, y: 10 }}
 animate={{ opacity: 1, y: 0 }}
 transition={{ delay: 0.35 }}
 className="text-xl font-bold text-foreground mb-2"
 >
 {installmentCount > 1
 ? `${installmentCount} cobrancas criadas`
 : "Cobranca criada"}
 </motion.h2>
 <motion.p
 initial={{ opacity: 0, y: 10 }}
 animate={{ opacity: 1, y: 0 }}
 transition={{ delay: 0.45 }}
 className="text-sm text-muted-foreground text-center max-w-xs"
 >
 {form.description} - {formatCurrency(previewValue)}
 {installmentCount > 1
 ? ` em ${installmentCount}x de ${formatCurrency(perInstallment)}`
 : ""}
 </motion.p>
 </motion.div>
 </div>
 </AnimatePresence>
 );
 }

 return (
 <ExpandableSidePanel
 open={true}
 onClose={onClose}
 defaultSize="xl"
 expandedSize="full"
 bgClass="bg-muted"
 renderHeader={({ expandButton, closeButton }) => (
 <div className="bg-card px-6 py-4 border-b border-border flex items-center justify-between z-10 flex-shrink-0">
 <div className="flex items-center gap-3">
 <div className="p-2 bg-primary-50 text-primary-700 rounded-lg">
 <Plus className="w-5 h-5" />
 </div>
 <div>
 <h2 className="text-lg font-bold text-foreground">Nova Cobranca</h2>
 <p className="text-sm text-muted-foreground">
 {contract.id} - {contract.client}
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
 {/* Steps Indicator */}
 <div className="px-6 py-3 bg-card border-b border-border">
 <div className="flex items-center gap-2">
 <div className="flex items-center gap-2">
 <div
 className={clsx(
 "w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-colors",
 step >= 1
 ? "bg-primary-600 text-white"
 : "bg-muted text-muted-foreground"
 )}
 >
 1
 </div>
 <span
 className={clsx(
 "text-xs font-medium",
 step >= 1 ? "text-foreground" : "text-muted-foreground"
 )}
 >
 Dados da Cobranca
 </span>
 </div>
 <div className="flex-1 h-px bg-muted mx-2" />
 <div className="flex items-center gap-2">
 <div
 className={clsx(
 "w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-colors",
 step >= 2
 ? "bg-primary-600 text-white"
 : "bg-muted text-muted-foreground"
 )}
 >
 2
 </div>
 <span
 className={clsx(
 "text-xs font-medium",
 step >= 2 ? "text-foreground" : "text-muted-foreground"
 )}
 >
 Vencimento e Recorrencia
 </span>
 </div>
 </div>
 </div>

 {/* Form Content */}
 <div className="flex-1 overflow-y-auto p-6">
 {step === 1 && (
 <motion.div
 initial={{ opacity: 0, x: 20 }}
 animate={{ opacity: 1, x: 0 }}
 transition={{ duration: 0.2 }}
 className="space-y-6"
 >
 <ContractIssuesBanner issues={issues} />
 {/* Contract Info Card */}
 <div className="bg-card p-4 rounded-xl border border-border shadow-sm">
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <div>
 <p className="text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Contrato
 </p>
 <p className="text-sm font-bold text-foreground">{contract.id}</p>
 </div>
 <div>
 <p className="text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Inquilino
 </p>
 <p className="text-sm font-bold text-foreground">{contract.client}</p>
 </div>
 <div>
 <p className="text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Imovel
 </p>
 <p className="text-sm font-bold text-foreground truncate">
 {contract.property_title}
 </p>
 </div>
 <div>
 <p className="text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Aluguel Vigente
 </p>
 <p className="text-sm font-bold text-primary-600">
 {formatCurrency(contract.value || 0)}
 </p>
 </div>
 </div>
 </div>

 {/* Category Selection */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-3">
 Categoria da Cobranca *
 </label>
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
 {CHARGE_CATEGORIES.map((cat) => (
 <button
 key={cat.value}
 type="button"
 onClick={() => {
 updateField("category", cat.value);
 if (!form.description && cat.value !== "Outros") {
 updateField("description", cat.label);
 }
 if (cat.value === "Aluguel") {
 updateField("value", String(contract.value));
 }
 }}
 className={clsx(
 "flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-medium transition-all",
 form.category === cat.value
 ? "bg-primary-50 border-primary-300 text-primary-700 ring-2 ring-primary-600/20"
 : "bg-card border-border text-muted-foreground hover:border-border hover:bg-muted"
 )}
 >
 <span
 className={clsx(
 form.category === cat.value
 ? "text-primary-600"
 : "text-muted-foreground"
 )}
 >
 {cat.icon}
 </span>
 {cat.label}
 </button>
 ))}
 </div>
 {errors.category && (
 <p className="text-xs text-status-critical mt-1 flex items-center gap-1">
 <AlertCircle className="w-3 h-3" /> {errors.category}
 </p>
 )}
 </div>

 {/* Description */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">
 Descricao *
 </label>
 <input
 type="text"
 value={form.description}
 onChange={(e) => updateField("description", e.target.value)}
 placeholder="Ex: Aluguel, Condominio, IPTU..."
 className={clsx(
 "w-full px-4 py-2.5 bg-card border rounded-xl text-sm outline-none transition-all",
 errors.description
 ? "border-status-critical/40 focus:ring-2 focus:ring-red-600/20 focus:border-status-critical"
 : "border-border focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 )}
 />
 {errors.description && (
 <p className="text-xs text-status-critical mt-1 flex items-center gap-1">
 <AlertCircle className="w-3 h-3" /> {errors.description}
 </p>
 )}
 </div>

 {/* Value */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">
 Valor (R$) *
 </label>
 <div className="relative">
 <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={form.value ? formatMoneyBR(parseCurrencyValue(form.value), { withSymbol: false, fractionDigits: 2 }) : ""}
 onChange={(e) => {
  const parsed = parseMoneyBR(e.target.value);
  updateField("value", parsed === null ? "" : String(parsed));
 }}
 placeholder="0,00"
 className={clsx(
 "w-full pl-10 pr-4 py-2.5 bg-card border rounded-xl text-sm outline-none transition-all",
 errors.value
 ? "border-status-critical/40 focus:ring-2 focus:ring-red-600/20 focus:border-status-critical"
 : "border-border focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 )}
 />
 </div>
 {errors.value && (
 <p className="text-xs text-status-critical mt-1 flex items-center gap-1">
 <AlertCircle className="w-3 h-3" /> {errors.value}
 </p>
 )}
 {form.category === "Aluguel" && (
 <p className="text-micro text-muted-foreground mt-1">
 Valor do aluguel vigente: {formatCurrency(contract.value || 0)}
 </p>
 )}
 </div>

 {/* Notes */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">
 Observacoes{" "}
 <span className="text-muted-foreground font-normal">(opcional)</span>
 </label>
 <textarea
 value={form.notes}
 onChange={(e) => updateField("notes", e.target.value)}
 rows={3}
 placeholder="Informacoes adicionais sobre esta cobranca..."
 className="w-full px-4 py-3 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none transition-all"
 />
 </div>
 </motion.div>
 )}

 {step === 2 && (
 <motion.div
 initial={{ opacity: 0, x: 20 }}
 animate={{ opacity: 1, x: 0 }}
 transition={{ duration: 0.2 }}
 className="space-y-6"
 >
 {/* Due Date */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-3">
 Data de Vencimento *
 </label>
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
 <div>
 <label className="block text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Dia
 </label>
 <input
 type="number"
 min="1"
 max="31"
 value={form.dueDay}
 onChange={(e) => updateField("dueDay", e.target.value)}
 className={clsx(
 "w-full px-3 py-2.5 bg-card border rounded-xl text-sm text-center outline-none transition-all",
 errors.dueDay
 ? "border-status-critical/40 focus:ring-2 focus:ring-red-600/20"
 : "border-border focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 )}
 />
 {errors.dueDay && (
 <p className="text-micro text-status-critical mt-0.5">{errors.dueDay}</p>
 )}
 </div>
 <div>
 <label className="block text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Mes
 </label>
 <div className="relative">
 <select
 value={form.dueMonth}
 onChange={(e) => updateField("dueMonth", e.target.value)}
 className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none appearance-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 >
 {MONTHS.map((m) => (
 <option key={m} value={m}>
 {m}
 </option>
 ))}
 </select>
 <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>
 <div>
 <label className="block text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Ano
 </label>
 <div className="relative">
 <select
 value={form.dueYear}
 onChange={(e) => updateField("dueYear", e.target.value)}
 className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm outline-none appearance-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 >
 <option value="2025">2025</option>
 <option value="2026">2026</option>
 <option value="2027">2027</option>
 <option value="2028">2028</option>
 </select>
 <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>
 </div>
 </div>

 {/* Recurrence */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-3">
 Tipo de Recorrencia
 </label>
 <div className="space-y-2">
 {RECURRENCE_OPTIONS.map((opt) => (
 <button
 key={opt.value}
 type="button"
 onClick={() => updateField("recurrence", opt.value)}
 className={clsx(
 "w-full flex items-center gap-3 px-4 py-3 rounded-xl border text-sm font-medium transition-all text-left",
 form.recurrence === opt.value
 ? "bg-primary-50 border-primary-300 text-primary-700 ring-2 ring-primary-600/20"
 : "bg-card border-border text-muted-foreground hover:border-border"
 )}
 >
 <div
 className={clsx(
 "w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all",
 form.recurrence === opt.value
 ? "border-primary-600"
 : "border-border"
 )}
 >
 {form.recurrence === opt.value && (
 <div className="w-2 h-2 rounded-full bg-primary-600" />
 )}
 </div>
 {opt.label}
 </button>
 ))}
 </div>
 </div>

 {/* Installments (only for parcelada) */}
 {form.recurrence === "parcelada" && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0 }}
 >
 <label className="block text-sm font-bold text-foreground mb-1.5">
 Numero de Parcelas *
 </label>
 <input
 type="number"
 min="2"
 max="60"
 value={form.installments}
 onChange={(e) => updateField("installments", e.target.value)}
 className={clsx(
 "w-full px-4 py-2.5 bg-card border rounded-xl text-sm outline-none transition-all",
 errors.installments
 ? "border-status-critical/40 focus:ring-2 focus:ring-red-600/20"
 : "border-border focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 )}
 />
 {errors.installments && (
 <p className="text-xs text-status-critical mt-1 flex items-center gap-1">
 <AlertCircle className="w-3 h-3" /> {errors.installments}
 </p>
 )}
 </motion.div>
 )}

 {/* Preview Card */}
 <div className="bg-card p-5 rounded-xl border border-border shadow-sm">
 <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">
 Resumo da Cobranca
 </h4>
 <div className="space-y-2.5">
 <div className="flex justify-between items-center">
 <span className="text-sm text-muted-foreground">Descricao</span>
 <span className="text-sm font-bold text-foreground">
 {form.description || "-"}
 </span>
 </div>
 <div className="flex justify-between items-center">
 <span className="text-sm text-muted-foreground">Categoria</span>
 <span className="text-xs font-medium text-foreground bg-muted px-2 py-0.5 rounded">
 {form.category}
 </span>
 </div>
 <div className="flex justify-between items-center">
 <span className="text-sm text-muted-foreground">Valor Total</span>
 <span className="text-sm font-bold text-foreground">
 {formatCurrency(previewValue)}
 </span>
 </div>
 {form.recurrence === "parcelada" && installmentCount > 1 && (
 <div className="flex justify-between items-center">
 <span className="text-sm text-muted-foreground">Valor por Parcela</span>
 <span className="text-sm font-bold text-primary-600">
 {installmentCount}x de {formatCurrency(perInstallment)}
 </span>
 </div>
 )}
 <div className="flex justify-between items-center">
 <span className="text-sm text-muted-foreground">1o Vencimento</span>
 <span className="text-sm font-bold text-foreground">
 {form.dueDay.padStart(2, "0")}/{form.dueMonth}/{form.dueYear}
 </span>
 </div>
 <div className="flex justify-between items-center">
 <span className="text-sm text-muted-foreground">
 {form.recurrence === "parcelada"
 ? "Cobrancas a criar"
 : "Tipo"}
 </span>
 <span className="text-sm font-bold text-foreground">
 {form.recurrence === "parcelada"
 ? `${installmentCount} parcelas`
 : form.recurrence === "mensal"
 ? "Recorrente"
 : "Unica"}
 </span>
 </div>
 <div className="border-t border-border pt-2 flex justify-between items-center">
 <span className="text-sm font-bold text-foreground">Contrato</span>
 <span className="text-sm font-bold text-foreground">{contract.id}</span>
 </div>
 </div>
 </div>
 </motion.div>
 )}
 </div>

 {/* Footer */}
 <div className="bg-card px-6 py-4 border-t border-border flex items-center gap-3">
 {step === 2 && (
 <button
 onClick={() => setStep(1)}
 className="px-5 py-2.5 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors"
 >
 Voltar
 </button>
 )}
 <button
 onClick={onClose}
 className="px-5 py-2.5 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors ml-auto"
 >
 Cancelar
 </button>
 {step === 1 ? (
 <button
 onClick={() => {
 if (validateStep1()) setStep(2);
 }}
 disabled={issues.length > 0}
 className="px-6 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
 >
 Proximo
 <ArrowUpRight className="w-4 h-4" />
 </button>
 ) : (
 <button
 onClick={handleSubmit}
 disabled={issues.length > 0}
 className="px-6 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
 >
 <Plus className="w-4 h-4" />
 Criar Cobranca
 </button>
 )}
 </div>
 </ExpandableSidePanel>
 );
}

// ========================
// Novo Repasse Modal
// ========================
interface NovoRepasseModalProps {
 contract: Contract;
 onClose: () => void;
}

function NovoRepasseModalApp({ contract, onClose }: NovoRepasseModalProps) {
 const { properties } = usePropertiesContext();
 const navigate = useNavigate();
 const createTransferMutation = useCreateTransferMutation();
 const [submitted, setSubmitted] = useState(false);
 const [form, setForm] = useState<RepasseFormData>({
 month: MONTHS[new Date().getMonth()],
 year: String(new Date().getFullYear()),
 grossValue: String(contract.value),
 adminFeePct: "8",
 utilityDeductions: "0",
 maintenanceDeductions: "0",
 notes: "",
 });
 const [errors, setErrors] = useState<Partial<Record<keyof RepasseFormData, string>>>({});

 const resolvedProperty = contract.property_id
   ? properties.find((p) => p.id === contract.property_id)
   : undefined;
 const resolvedOwnerId = resolvedProperty?.ownerId
   ?? resolvedProperty?.owners?.[0]?.id
   ?? "";

 const issues = useMemo(
 () => buildContractIssues(contract, resolvedProperty, navigate),
 [contract, resolvedProperty, navigate],
 );

 const formatCurrency = (val: number) => formatMoneyBR(val, { withSymbol: true, fractionDigits: 2 });
 const parsePct = (val: string): number => {
  const cleaned = (val || "").replace(/[^\d.,-]/g, "").replace(",", ".");
  return Number.parseFloat(cleaned) || 0;
 };
 const parseMoney = (val: string): number => parseMoneyBR(val) ?? 0;

 const updateField = (field: keyof RepasseFormData, value: string) => {
 setForm((prev) => ({ ...prev, [field]: value }));
 if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
 };

 const grossValue = parseMoney(form.grossValue);
 const adminFeePct = parsePct(form.adminFeePct);
 const adminFeeValue = Math.round((grossValue * adminFeePct) / 100 * 100) / 100;
 const utilityDed = parseMoney(form.utilityDeductions);
 const maintenanceDed = parseMoney(form.maintenanceDeductions);
 const netValue = grossValue - adminFeeValue - utilityDed - maintenanceDed;

 const validate = (): boolean => {
 const newErrors: Partial<Record<keyof RepasseFormData, string>> = {};
 if (grossValue <= 0) newErrors.grossValue = "Valor deve ser maior que zero";
 if (adminFeePct < 0 || adminFeePct > 100) newErrors.adminFeePct = "Percentual invalido";
 if (netValue < 0) newErrors.utilityDeductions = "Deducoes excedem o valor bruto";
 setErrors(newErrors);
 return Object.keys(newErrors).length === 0;
 };

 const handleSubmit = async () => {
 if (!validate()) return;

 if (issues.length > 0) {
 showContractIssueToasts(issues);
 return;
 }

 const monthIndex = MONTHS.indexOf(form.month);
 const monthNum = String(monthIndex + 1).padStart(2, "0");
 const monthLabel = `${form.year}-${monthNum}`;

 try {
 await createTransferMutation.mutateAsync({
 contract_id: contract.id,
 owner_id: resolvedOwnerId,
 // buildContractIssues above guarantees property_id is present — the !
 // satisfies TS without runtime cost.
 property_id: contract.property_id!,
 reference_month: monthLabel,
 gross_rent: grossValue,
 admin_fee_percent: adminFeePct,
 maintenance_deductions: maintenanceDed,
 other_deductions: utilityDed,
 notes: form.notes || undefined,
 });
 setSubmitted(true);
 setTimeout(() => onClose(), 1800);
 } catch {
 // Toast already shown by mutation onError
 }
 };

 // --- Success Screen ---
 if (submitted) {
 return (
 <AnimatePresence>
 <div className="fixed inset-0 z-50 flex justify-end">
 <motion.div
 initial={{ opacity: 0 }}
 animate={{ opacity: 1 }}
 exit={{ opacity: 0 }}
 className="absolute inset-0 bg-foreground/20 backdrop-blur-sm"
 />
 <motion.div
 initial={{ x: "100%", opacity: 0.5 }}
 animate={{ x: 0, opacity: 1 }}
 exit={{ x: "100%", opacity: 0.5 }}
 transition={{ type: "spring", bounce: 0, duration: 0.4 }}
 className="relative w-full max-w-xl bg-card h-full shadow-2xl flex flex-col items-center justify-center"
 >
 <motion.div
 initial={{ scale: 0 }}
 animate={{ scale: 1 }}
 transition={{ type: "spring", bounce: 0.4, delay: 0.2 }}
 className="w-20 h-20 rounded-full bg-status-ok-soft flex items-center justify-center mb-6"
 >
 <CheckCircle2 className="w-10 h-10 text-status-ok" />
 </motion.div>
 <motion.h2
 initial={{ opacity: 0, y: 10 }}
 animate={{ opacity: 1, y: 0 }}
 transition={{ delay: 0.35 }}
 className="text-xl font-bold text-foreground mb-2"
 >
 Repasse criado
 </motion.h2>
 <motion.p
 initial={{ opacity: 0, y: 10 }}
 animate={{ opacity: 1, y: 0 }}
 transition={{ delay: 0.45 }}
 className="text-sm text-muted-foreground text-center max-w-xs"
 >
 {form.month}/{form.year} - Valor liquido:{" "}
 {formatCurrency(netValue)}
 </motion.p>
 </motion.div>
 </div>
 </AnimatePresence>
 );
 }

 return (
 <ExpandableSidePanel
 open={true}
 onClose={onClose}
 defaultSize="xl"
 expandedSize="full"
 bgClass="bg-muted"
 renderHeader={({ expandButton, closeButton }) => (
 <div className="bg-card px-6 py-4 border-b border-border flex items-center justify-between z-10 flex-shrink-0">
 <div className="flex items-center gap-3">
 <div className="p-2 bg-status-ok-soft text-status-ok rounded-lg">
 <Banknote className="w-5 h-5" />
 </div>
 <div>
 <h2 className="text-lg font-bold text-foreground">Novo Repasse</h2>
 <p className="text-sm text-muted-foreground">
 {contract.id} - Proprietario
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
 {/* Form Content */}
 <div className="flex-1 overflow-y-auto p-6 space-y-6">
 <ContractIssuesBanner issues={issues} />
 {/* Contract Info */}
 <div className="bg-card p-4 rounded-xl border border-border shadow-sm">
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <div>
 <p className="text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Contrato
 </p>
 <p className="text-sm font-bold text-foreground">{contract.id}</p>
 </div>
 <div>
 <p className="text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Imovel
 </p>
 <p className="text-sm font-bold text-foreground truncate">
 {contract.property_title}
 </p>
 </div>
 <div>
 <p className="text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Inquilino
 </p>
 <p className="text-sm font-bold text-foreground">{contract.client}</p>
 </div>
 <div>
 <p className="text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Aluguel Vigente
 </p>
 <p className="text-sm font-bold text-primary-600">
 {formatCurrency(contract.value || 0)}
 </p>
 </div>
 </div>
 </div>

 {/* Competencia */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-3">
 Competencia *
 </label>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
 <div>
 <label className="block text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Mes
 </label>
 <div className="relative">
 <select
 value={form.month}
 onChange={(e) => updateField("month", e.target.value)}
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm outline-none appearance-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 >
 {MONTHS.map((m) => (
 <option key={m} value={m}>
 {m}
 </option>
 ))}
 </select>
 <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>
 <div>
 <label className="block text-micro font-medium text-muted-foreground uppercase tracking-wider mb-1">
 Ano
 </label>
 <div className="relative">
 <select
 value={form.year}
 onChange={(e) => updateField("year", e.target.value)}
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm outline-none appearance-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 >
 <option value="2025">2025</option>
 <option value="2026">2026</option>
 <option value="2027">2027</option>
 </select>
 <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>
 </div>
 </div>

 {/* Valores */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-3">
 Valores e Deducoes
 </label>
 <div className="space-y-4">
 {/* Gross Value */}
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">
 Valor Bruto do Aluguel (R$) *
 </label>
 <div className="relative">
 <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={form.grossValue ? formatMoneyBR(parseMoney(form.grossValue), { withSymbol: false, fractionDigits: 2 }) : ""}
 onChange={(e) => {
  const parsed = parseMoneyBR(e.target.value);
  updateField("grossValue", parsed === null ? "" : String(parsed));
 }}
 className={clsx(
 "w-full pl-10 pr-4 py-2.5 bg-card border rounded-xl text-sm outline-none transition-all",
 errors.grossValue
 ? "border-status-critical/40"
 : "border-border focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 )}
 />
 </div>
 {errors.grossValue && (
 <p className="text-xs text-status-critical mt-1 flex items-center gap-1">
 <AlertCircle className="w-3 h-3" /> {errors.grossValue}
 </p>
 )}
 </div>

 {/* Admin Fee */}
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">
 Taxa de Administracao (%)
 </label>
 <div className="relative">
 <Percent className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={form.adminFeePct}
 onChange={(e) => updateField("adminFeePct", e.target.value)}
 className={clsx(
 "w-full pl-10 pr-4 py-2.5 bg-card border rounded-xl text-sm outline-none transition-all",
 errors.adminFeePct
 ? "border-status-critical/40"
 : "border-border focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 )}
 />
 </div>
 <p className="text-micro text-muted-foreground mt-1">
 Equivale a {formatCurrency(adminFeeValue)}
 </p>
 </div>

 {/* Utility Deductions */}
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">
 Deducoes de Contas (R$)
 </label>
 <div className="relative">
 <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={form.utilityDeductions ? formatMoneyBR(parseMoney(form.utilityDeductions), { withSymbol: false, fractionDigits: 2 }) : ""}
 onChange={(e) => {
  const parsed = parseMoneyBR(e.target.value);
  updateField("utilityDeductions", parsed === null ? "" : String(parsed));
 }}
 placeholder="0"
 className="w-full pl-10 pr-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 </div>
 <p className="text-micro text-muted-foreground mt-1">
 IPTU, condominio e outras contas do proprietario
 </p>
 </div>

 {/* Maintenance Deductions */}
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">
 Deducoes de Manutencao (R$)
 </label>
 <div className="relative">
 <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={form.maintenanceDeductions ? formatMoneyBR(parseMoney(form.maintenanceDeductions), { withSymbol: false, fractionDigits: 2 }) : ""}
 onChange={(e) => {
  const parsed = parseMoneyBR(e.target.value);
  updateField("maintenanceDeductions", parsed === null ? "" : String(parsed));
 }}
 placeholder="0"
 className="w-full pl-10 pr-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 </div>
 <p className="text-micro text-muted-foreground mt-1">
 Ordens de servico e reparos aprovados
 </p>
 </div>
 {errors.utilityDeductions && (
 <p className="text-xs text-status-critical flex items-center gap-1">
 <AlertCircle className="w-3 h-3" /> {errors.utilityDeductions}
 </p>
 )}
 </div>
 </div>

 {/* Notes */}
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">
 Observacoes{" "}
 <span className="text-muted-foreground font-normal">(opcional)</span>
 </label>
 <textarea
 value={form.notes}
 onChange={(e) => updateField("notes", e.target.value)}
 rows={3}
 placeholder="Informacoes adicionais sobre este repasse..."
 className="w-full px-4 py-3 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none transition-all"
 />
 </div>

 {/* Demonstrativo Preview */}
 <div className="bg-card p-5 rounded-xl border border-border shadow-sm">
 <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-4">
 Demonstrativo do Repasse
 </h4>
 <div className="space-y-2.5">
 <div className="flex justify-between items-center py-1">
 <span className="text-sm text-muted-foreground">Aluguel Bruto</span>
 <span className="text-sm font-bold text-foreground">
 {formatCurrency(grossValue)}
 </span>
 </div>
 <div className="flex justify-between items-center py-1 text-status-critical">
 <span className="text-sm">
 (-) Taxa de Administracao ({form.adminFeePct}%)
 </span>
 <span className="text-sm font-bold">
 -{formatCurrency(adminFeeValue)}
 </span>
 </div>
 {utilityDed > 0 && (
 <div className="flex justify-between items-center py-1 text-status-critical">
 <span className="text-sm">(-) Deducoes de contas</span>
 <span className="text-sm font-bold">
 -{formatCurrency(utilityDed)}
 </span>
 </div>
 )}
 {maintenanceDed > 0 && (
 <div className="flex justify-between items-center py-1 text-status-critical">
 <span className="text-sm">(-) Manutencoes</span>
 <span className="text-sm font-bold">
 -{formatCurrency(maintenanceDed)}
 </span>
 </div>
 )}
 <div className="border-t-2 border-border pt-3 flex justify-between items-center">
 <span className="text-base font-bold text-foreground">
 Valor Liquido
 </span>
 <span
 className={clsx(
 "text-xl font-bold",
 netValue >= 0 ? "text-status-ok" : "text-status-critical"
 )}
 >
 {formatCurrency(netValue)}
 </span>
 </div>
 </div>
 </div>
 </div>

 {/* Footer */}
 <div className="bg-card px-6 py-4 border-t border-border flex items-center justify-end gap-3">
 <button
 onClick={onClose}
 className="px-5 py-2.5 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors"
 >
 Cancelar
 </button>
 <button
 onClick={handleSubmit}
 disabled={issues.length > 0}
 className="px-6 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
 >
 <Banknote className="w-4 h-4" />
 Criar Repasse
 </button>
 </div>
 </ExpandableSidePanel>
 );
}

void NovaCobrancaModalApp;
void NovoRepasseModalApp;
