import type { Dispatch, SetStateAction } from "react";
import {
 AlertCircle,
 Check,
 CheckCircle2,
 ChevronDown,
 Clock,
 Download,
 Filter,
 Search,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { clsx } from "clsx";
import { toast } from "sonner";

import type { Contract } from "../../contracts/types";
import type { Transaction } from "../../types/transaction";
import type { ExportConfig } from "../../components/ExportReportModal";
import { EmptyState } from "../../ui/EmptyState";
import { Button } from "../../ui/button";
import type { FilterAction } from "./state";
import { formatCurrency } from "./presentation";
import { formatISODateBR } from "../../utils/format";
import type { FinanceConfirmOptions } from "./sectionTypes";

type ConciliacaoSectionProps = {
 contracts: Contract[];
 transactions: Transaction[];
 focusMode: boolean;
 conciliacaoSearch: string;
 conciliacaoStatusFilter: string;
 conciliacaoStatusOpen: boolean;
 filtersDispatch: Dispatch<FilterAction>;
 updateTransaction: (id: string, updates: Partial<Transaction>) => Promise<boolean>;
 setExportConfig: Dispatch<SetStateAction<ExportConfig | null>>;
 openConfirm: (options: FinanceConfirmOptions) => void;
 closeConfirm: () => void;
};

export function ConciliacaoSection({
 contracts,
 transactions,
 focusMode,
 conciliacaoSearch,
 conciliacaoStatusFilter,
 conciliacaoStatusOpen,
 filtersDispatch,
 updateTransaction,
 setExportConfig,
 openConfirm,
 closeConfirm,
}: ConciliacaoSectionProps) {
 // Map all transactions to conciliation items
 const conciliacaoItems = transactions.map(tx => {
 const contract = contracts.find(c => c.id === tx.contractId);
 const isCredit = tx.type === 'receita';
 const isDebit = tx.type === 'despesa' || tx.type === 'repasse' || tx.type === 'comissao';
 const valor = isDebit ? -Math.abs(tx.value) : Math.abs(tx.value);

 // Determine conciliation status based on transaction status
 let concStatus: 'Conciliado' | 'Pendente' | 'Divergência' = 'Pendente';
 let subdesc: string | undefined;
 let isAlert = false;

 if (tx.status === 'Pago') {
 concStatus = 'Conciliado';
 subdesc = tx.paymentDate ? `Conciliado em: ${tx.paymentDate}` : `Conciliado em: ${tx.date}`;
 } else if (tx.status === 'Em Atraso') {
 concStatus = 'Divergência';
 subdesc = `Vencimento original: ${tx.dueDate || tx.date}`;
 isAlert = true;
 }

 return {
 id: tx.id,
 data: tx.date,
 tipo: isCredit ? 'Crédito' as const : 'Débito' as const,
 desc: `${tx.description} - ${tx.contractId}${contract ? ` - ${contract.client}` : ''}`,
 subdesc,
 isAlert,
 contrato: tx.contractId,
 valor,
 status: concStatus,
 };
 }).sort((a, b) => b.data.localeCompare(a.data));

 const totalItems = conciliacaoItems.length;
 const conciliados = conciliacaoItems.filter(i => i.status === 'Conciliado');
 const pendentes = conciliacaoItems.filter(i => i.status === 'Pendente');
 const divergencias = conciliacaoItems.filter(i => i.status === 'Divergência');
 const pctConciliado = totalItems > 0 ? Math.round((conciliados.length / totalItems) * 100) : 0;

 const totalCreditos = conciliacaoItems.filter(i => i.valor >= 0).reduce((acc, i) => acc + i.valor, 0);
 const totalDebitos = conciliacaoItems.filter(i => i.valor < 0).reduce((acc, i) => acc + Math.abs(i.valor), 0);

 const dynamicStatsConciliacao = [
 { label: "Total de Movimentações", value: totalItems.toString(), highlight: "", color: "" },
 { label: "Conciliadas", value: conciliados.length.toString(), highlight: `(${pctConciliado}%)`, color: "text-status-ok" },
 { label: "Pendentes", value: pendentes.length.toString(), highlight: "", color: "text-status-warning" },
 { label: "Divergências", value: divergencias.length.toString(), highlight: "", color: "text-status-critical" },
 ];

 return (
 <div className="space-y-6 animate-in fade-in duration-300">
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0, marginBottom: 0 }}
 animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
 exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 {/* Tab Flow Description */}
 <div className="bg-status-ok-soft/50 border border-status-ok/30 rounded-2xl p-5">
 <div className="flex items-start gap-4">
 <div className="p-2.5 bg-status-ok-soft rounded-xl shrink-0">
 <CheckCircle2 className="w-5 h-5 text-status-ok" />
 </div>
 <div>
 <h3 className="text-base font-bold text-foreground mb-1">Conciliação Bancária</h3>
 <p className="text-sm text-muted-foreground">
 Cruze as informações de cobranças pagas e repasses efetivados com o extrato da conta.<br/>
 Identifique divergências (como pagamentos em atraso ou diferenças de valor) e marque como conciliado.
 </p>
 </div>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
 <div>
 <h2 className="text-2xl font-bold text-foreground">Conciliação Bancária</h2>
 <p className="text-sm text-muted-foreground mt-1">Cruze informações financeiras com o extrato para resolver pendências</p>
 </div>
 <Button
 variant="outline"
 onClick={() => {
 const filteredConciliacao = conciliacaoItems.filter(item => {
 const matchesSearch = !conciliacaoSearch ||
 item.desc.toLowerCase().includes(conciliacaoSearch.toLowerCase()) ||
 item.contrato.toLowerCase().includes(conciliacaoSearch.toLowerCase());
 const matchesStatus = conciliacaoStatusFilter === 'Todos' || item.status === conciliacaoStatusFilter;
 return matchesSearch && matchesStatus;
 });
 setExportConfig({
 title: "Relatório de Conciliação Bancária",
 subtitle: "Movimentações conciliadas e pendentes — Suíte",
 filterDescription: [conciliacaoSearch && `Busca: "${conciliacaoSearch}"`, conciliacaoStatusFilter !== 'Todos' && `Status: ${conciliacaoStatusFilter}`].filter(Boolean).join(' | ') || undefined,
 columns: [
 { key: 'data', label: 'Data' },
 { key: 'tipo', label: 'Tipo' },
 { key: 'desc', label: 'Descrição' },
 { key: 'contrato', label: 'Contrato' },
 { key: 'valor', label: 'Valor (R$)', align: 'right', format: (v: number) => v >= 0 ? formatCurrency(v) : `-${formatCurrency(v)}` },
 { key: 'status', label: 'Status' },
 ],
 data: filteredConciliacao,
 dateKey: 'data',
 summaryRows: [
 { label: 'Movimentações', value: String(filteredConciliacao.length) },
 { label: 'Conciliadas', value: String(filteredConciliacao.filter(i => i.status === 'Conciliado').length), color: '#059669' },
 { label: 'Pendentes', value: String(filteredConciliacao.filter(i => i.status === 'Pendente').length), color: '#d97706' },
 { label: 'Divergências', value: String(filteredConciliacao.filter(i => i.status === 'Divergência').length), color: '#e11d48' },
 ],
 recalcSummary: (d) => [
 { label: 'Movimentações', value: String(d.length) },
 { label: 'Conciliadas', value: String(d.filter((i: any) => i.status === 'Conciliado').length), color: '#059669' },
 { label: 'Pendentes', value: String(d.filter((i: any) => i.status === 'Pendente').length), color: '#d97706' },
 { label: 'Divergências', value: String(d.filter((i: any) => i.status === 'Divergência').length), color: '#e11d48' },
 ],
 });
 }}
 >
 <Download className="w-4 h-4" /> Exportar
 </Button>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0, marginBottom: 0 }}
 animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
 exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="grid grid-cols-1 sm:grid-cols-4 gap-6">
 {dynamicStatsConciliacao.map((stat, idx) => (
 <div key={idx} className="bg-card p-6 rounded-2xl border border-border shadow-sm min-w-0">
 <p className="text-sm font-medium text-muted-foreground mb-2 truncate">{stat.label}</p>
 <div className="flex items-baseline gap-2 min-w-0">
 <h3 className={clsx("text-3xl font-bold leading-tight break-words", stat.color || "text-foreground")}>{stat.value}</h3>
 {stat.highlight && <span className={clsx("text-sm font-medium whitespace-nowrap", stat.color)}>{stat.highlight}</span>}
 </div>
 </div>
 ))}
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="p-5 border-b border-border space-y-4">
 <h3 className="text-lg font-bold text-foreground">Movimentações</h3>

 <div className="flex flex-wrap gap-4">
 <div className="relative flex-1 min-w-[200px]">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={conciliacaoSearch}
 onChange={e => filtersDispatch({ type: 'SET_TAB_SEARCH', tab: 'conciliacao', search: e.target.value })}
 placeholder="Buscar descrição, contrato..."
 className="w-full pl-9 pr-4 py-2 border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 bg-muted/50"
 />
 </div>
 <div className="flex items-center gap-3 relative">
 <Button
 variant="outline"
 size="sm"
 onClick={() => filtersDispatch({ type: 'TOGGLE_TAB_STATUS_OPEN', tab: 'conciliacao' })}
 className="font-medium"
 >
 <Filter className="w-4 h-4 text-muted-foreground" /> {conciliacaoStatusFilter} <ChevronDown className="w-4 h-4" />
 </Button>
 {conciliacaoStatusOpen && (
 <div className="absolute top-full right-0 mt-1 bg-card border border-border rounded-xl shadow-lg z-20 min-w-40 py-1">
 {['Todos', 'Conciliado', 'Pendente', 'Divergência'].map(s => (
 <Button
 key={s}
 variant="ghost"
 size="sm"
 onClick={() => filtersDispatch({ type: 'SET_TAB_STATUS', tab: 'conciliacao', status: s })}
 className={clsx("w-full justify-start font-normal", conciliacaoStatusFilter === s ? "font-bold text-primary-600 bg-primary-50" : "text-foreground")}
 >
 {s}
 </Button>
 ))}
 </div>
 )}
 </div>
 </div>
 </div>

 <div className="overflow-x-auto">
 <table className="w-full text-left border-collapse">
 <thead>
 <tr className="border-b border-border text-muted-foreground text-xs font-medium tracking-wide bg-muted/50">
 <th className="px-6 py-4">Data</th>
 <th className="px-6 py-4">Tipo</th>
 <th className="px-6 py-4">Descrição</th>
 <th className="px-6 py-4">Contrato</th>
 <th className="px-6 py-4">Valor</th>
 <th className="px-6 py-4">Status</th>
 <th className="px-6 py-4 text-right">Ações</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-border">
 {conciliacaoItems.filter(item => {
 const matchesSearch = !conciliacaoSearch ||
 item.desc.toLowerCase().includes(conciliacaoSearch.toLowerCase()) ||
 item.contrato.toLowerCase().includes(conciliacaoSearch.toLowerCase());
 const matchesStatus = conciliacaoStatusFilter === 'Todos' || item.status === conciliacaoStatusFilter;
 return matchesSearch && matchesStatus;
 }).map((item) => (
 <tr key={item.id} className="hover:bg-muted/50 transition-colors">
 <td className="px-6 py-4 text-sm font-medium text-foreground">{item.data}</td>
 <td className="px-6 py-4">
 <span className={clsx(
 "px-2.5 py-1 text-micro font-bold uppercase tracking-wider rounded-md border",
 item.tipo === 'Crédito' ? "bg-status-ok-soft text-status-ok border-status-ok/20" : "bg-status-critical-soft text-status-critical border-status-critical/20"
 )}>
 {item.tipo}
 </span>
 </td>
 <td className="px-6 py-4">
 <p className="text-sm font-medium text-foreground">{item.desc}</p>
 {item.subdesc && (
 <p className={clsx("text-xs mt-0.5", item.isAlert ? "text-status-critical font-medium" : "text-muted-foreground")}>
 {item.subdesc}
 </p>
 )}
 </td>
 <td className="px-6 py-4">
 <span className="px-2.5 py-1 bg-muted border border-border text-muted-foreground text-micro font-bold rounded-md">
 {item.contrato}
 </span>
 </td>
 <td className="px-6 py-4">
 <span className={clsx("text-sm font-bold", item.valor >= 0 ? "text-status-ok" : "text-status-critical")}>
 {item.valor >= 0 ? formatCurrency(item.valor) : `-${formatCurrency(item.valor)}`}
 </span>
 </td>
 <td className="px-6 py-4">
 {item.status === 'Conciliado' && (
 <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-status-ok bg-status-ok-soft border border-status-ok/30 rounded-full">
 <CheckCircle2 className="w-3.5 h-3.5" /> Conciliado
 </span>
 )}
 {item.status === 'Pendente' && (
 <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-status-warning bg-status-warning-soft border border-status-warning/30 rounded-full">
 <Clock className="w-3.5 h-3.5" /> Pendente
 </span>
 )}
 {item.status === 'Divergência' && (
 <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-status-critical bg-status-critical-soft border border-status-critical/30 rounded-full">
 <AlertCircle className="w-3.5 h-3.5" /> Divergência
 </span>
 )}
 </td>
 <td className="px-6 py-4 text-right">
 {item.status === 'Conciliado' && <Check className="w-5 h-5 text-status-ok ml-auto" />}
 {item.status === 'Pendente' && (
 <Button
 variant="ghost"
 size="sm"
 className="text-muted-foreground hover:text-primary-600 ml-auto"
 onClick={() => {
 openConfirm({
 title: 'Confirmar Conciliação',
 description: `Deseja conciliar a movimentação "${item.desc}" (${item.valor >= 0 ? formatCurrency(item.valor) : `-${formatCurrency(item.valor)}`})?`,
 confirmLabel: 'Conciliar',
 variant: 'default',
 doubleConfirm: false,
 input: {
  label: 'Referência da conciliação',
  placeholder: 'ex.: nº do extrato/ID',
  required: true,
  minLength: 3,
 },
 onConfirm: async (value) => {
  // Conciliação legada com referência ancorada (FIN-E2E-35): exigimos a
  // referência da movimentação antes de marcar como pago — sem ela o fluxo
  // não é auditável. O caminho moderno com referência persistida é o
  // /reconcile das Contas Administradas.
  const reference = (value ?? "").trim();
  if (reference.length < 3) {
   toast.error("Informe uma referência de conciliação (mínimo 3 caracteres).");
   return;
  }
  await updateTransaction(item.id, { status: 'Pago' });
  closeConfirm();
  toast.success('Conta conciliada', {
   description: `${item.id} marcado como pago (ref.: ${reference}).`,
   action: {
    label: 'Desfazer',
    onClick: () => {
     updateTransaction(item.id, { status: 'Pendente' });
     toast.info('Conciliação revertida para Pendente');
    },
   },
  });
 },
 });
 }}
 >
 <CheckCircle2 className="w-4 h-4" /> Conciliar
 </Button>
 )}
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 {conciliacaoItems.length === 0 && (
 <EmptyState
 icon={Search}
 message="Nenhuma movimentação para conciliar."
 className="border-none bg-transparent my-6"
 />
 )}
 </div>

 <div className="p-6 border-t border-border bg-muted/80 flex items-center justify-between">
 <div>
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">Total de Créditos</p>
 <p className="text-xl font-bold text-status-ok">{formatCurrency(totalCreditos)}</p>
 </div>
 <div className="text-right">
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">Total de Débitos</p>
 <p className="text-xl font-bold text-status-critical">{formatCurrency(totalDebitos)}</p>
 </div>
 </div>
 </div>
 </div>
 );
}
