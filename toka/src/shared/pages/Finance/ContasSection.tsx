import type { Dispatch, SetStateAction } from "react";
import {
 CheckCircle2,
 DollarSign,
 Download,
 Hand,
 Search,
 Zap,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { clsx } from "clsx";

import { ContractStatus, type Contract } from "../../contracts/types";
import type { ExportConfig } from "../../components/ExportReportModal";
import { EmptyState } from "../../ui/EmptyState";
import { Button } from "../../ui/button";
import type { FilterAction } from "./state";
import { formatCurrency } from "./presentation";

type ContasSectionProps = {
 contracts: Contract[];
 focusMode: boolean;
 contasSearch: string;
 filtersDispatch: Dispatch<FilterAction>;
 setExportConfig: Dispatch<SetStateAction<ExportConfig | null>>;
};

export function ContasSection({
 contracts,
 focusMode,
 contasSearch,
 filtersDispatch,
 setExportConfig,
}: ContasSectionProps) {
 // Generate utilities from active rental contracts
 const activeRentals = contracts.filter(c => c.type === 'locacao' && c.status === ContractStatus.ACTIVE);

 // Create a deterministic array of utilities based on active rentals
 const dynamicContas = activeRentals.flatMap((c, idx) => {
 const baseValue = c.value || 0;
 const utilities = [];

 // Água
 utilities.push({ id: `${c.id}-agua`, imovel: c.property_title, inquilino: c.client, tipo: 'Água', valor: Math.max(80, Math.round(baseValue * 0.05)), status: 'Automático' });
 // Luz
 utilities.push({ id: `${c.id}-luz`, imovel: c.property_title, inquilino: c.client, tipo: 'Luz', valor: Math.max(150, Math.round(baseValue * 0.08)), status: 'Automático' });
 // Condomínio
 utilities.push({ id: `${c.id}-condominio`, imovel: c.property_title, inquilino: c.client, tipo: 'Condomínio', valor: Math.max(300, Math.round(baseValue * 0.25)), status: 'Manual' });

 // IPTU (some)
 if (idx % 2 === 0) {
 utilities.push({ id: `${c.id}-iptu`, imovel: c.property_title, inquilino: c.client, tipo: 'IPTU', valor: Math.max(100, Math.round(baseValue * 0.1)), status: 'Manual' });
 }

 return utilities;
 });

 const totalEstimado = dynamicContas.reduce((acc, curr) => acc + curr.valor, 0);
 const countAutomaticas = dynamicContas.filter(c => c.status === 'Automático').length;
 const countManuais = dynamicContas.filter(c => c.status === 'Manual').length;
 const valorAutomatico = dynamicContas.filter(c => c.status === 'Automático').reduce((acc, curr) => acc + curr.valor, 0);

 const dynamicStatsContas = [
 { label: "Total Estimado", value: formatCurrency(totalEstimado), icon: DollarSign, colorClass: "text-primary-600", bgClass: "bg-primary-50" },
 { label: "Automáticas", value: countAutomaticas.toString(), icon: Zap, colorClass: "text-primary-600", bgClass: "bg-primary-50" },
 { label: "Manuais", value: countManuais.toString(), icon: Hand, colorClass: "text-muted-foreground", bgClass: "bg-muted" },
 { label: "Valor Automático", value: formatCurrency(valorAutomatico), icon: CheckCircle2, colorClass: "text-status-ok", bgClass: "bg-status-ok-soft" },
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
 <div className="bg-sky-50/50 border border-sky-200 rounded-2xl p-5">
 <div className="flex items-start gap-4">
 <div className="p-2.5 bg-sky-100 rounded-xl shrink-0">
 <Zap className="w-5 h-5 text-status-info" />
 </div>
 <div>
 <h3 className="text-base font-bold text-foreground mb-1">Contas de Consumo</h3>
 <p className="text-sm text-muted-foreground">
 Visualize as despesas vinculadas a imóveis locados (água, luz, IPTU, condomínio).<br/>
 Aqui você acompanha quais contas são pagas automaticamente e quais requerem pagamento manual.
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
 <div className="flex items-center gap-3">
 <h2 className="text-2xl font-bold text-foreground">Gestão de Contas</h2>
 <span className="px-2.5 py-0.5 bg-muted text-muted-foreground text-xs font-bold rounded-full border border-border">{dynamicContas.length} contas configuradas</span>
 </div>
 <p className="text-sm text-muted-foreground mt-1">Gerencie pagamentos realizados e contas configuradas dos contratos de locação</p>
 </div>
 <Button
 variant="outline"
 onClick={() => {
 const filteredContas = dynamicContas.filter(item => {
 if (!contasSearch) return true;
 const q = contasSearch.toLowerCase();
 return item.imovel?.toLowerCase().includes(q) || item.inquilino?.toLowerCase().includes(q) || item.tipo?.toLowerCase().includes(q);
 });
 setExportConfig({
 title: "Relatorio de Contas de Consumo",
 subtitle: "Contas configuradas por imovel - suitee",
 filterDescription: contasSearch ? `Busca: "${contasSearch}"` : undefined,
 columns: [
 { key: 'imovel', label: 'Imovel' },
 { key: 'inquilino', label: 'Inquilino' },
 { key: 'tipo', label: 'Tipo de Conta' },
 { key: 'valor', label: 'Valor Estimado', align: 'right', format: (v: number) => formatCurrency(v) },
 { key: 'status', label: 'Status' },
 ],
 data: filteredContas,
 summaryRows: [
 { label: 'Total Estimado', value: formatCurrency(filteredContas.reduce((a, c) => a + c.valor, 0)) },
 { label: 'Automaticas', value: String(filteredContas.filter(c => c.status === 'Automático').length) },
 { label: 'Manuais', value: String(filteredContas.filter(c => c.status === 'Manual').length) },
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
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-6">
 {dynamicStatsContas.map((stat, idx) => (
 <div key={idx} className="bg-card p-6 rounded-2xl border border-border shadow-sm flex items-center gap-4 hover:border-primary-200 transition-colors">
 <div className={clsx("w-12 h-12 rounded-xl flex items-center justify-center border border-border", stat.bgClass)}>
 <stat.icon className={clsx("w-6 h-6", stat.colorClass)} />
 </div>
 <div>
 <p className="text-xs font-medium text-muted-foreground mb-1">{stat.label}</p>
 <h3 className="text-2xl font-bold text-foreground">{stat.value}</h3>
 </div>
 </div>
 ))}
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="p-5 border-b border-border flex flex-col sm:flex-row justify-between sm:items-center gap-4">
 <h3 className="text-lg font-bold text-foreground">Contas Configuradas por Imóvel</h3>
 <div className="relative max-w-xs w-full">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={contasSearch}
 onChange={e => filtersDispatch({ type: 'SET_TAB_SEARCH', tab: 'contas', search: e.target.value })}
 placeholder="Buscar por imovel, inquilino ou tipo..."
 className="w-full pl-9 pr-4 py-2 border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 bg-muted/50"
 />
 </div>
 </div>

 <div className="flex bg-muted border-b border-border">
 <button className="flex-1 py-3 text-sm font-medium text-muted-foreground hover:text-foreground border-b-2 border-transparent">Todas ({dynamicContas.length})</button>
 <button className="flex-1 py-3 text-sm font-bold text-primary-600 border-b-2 border-primary-600">Automaticas ({countAutomaticas})</button>
 <button className="flex-1 py-3 text-sm font-medium text-muted-foreground hover:text-foreground border-b-2 border-transparent">Manuais ({countManuais})</button>
 </div>

 <div className="overflow-x-auto">
 <table className="w-full text-left border-collapse">
 <thead>
 <tr className="border-b border-border text-muted-foreground text-xs font-medium tracking-wide">
 <th className="px-6 py-4">Imóvel</th>
 <th className="px-6 py-4">Inquilino</th>
 <th className="px-6 py-4">Tipo de Conta</th>
 <th className="px-6 py-4">Valor Estimado</th>
 <th className="px-6 py-4">Status</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-border">
 {dynamicContas.filter(item => {
 if (!contasSearch) return true;
 const q = contasSearch.toLowerCase();
 return item.imovel?.toLowerCase().includes(q) || item.inquilino?.toLowerCase().includes(q) || item.tipo?.toLowerCase().includes(q);
 }).map((item) => (
 <tr key={item.id} className="hover:bg-muted/50 transition-colors">
 <td className="px-6 py-4 text-sm font-medium text-foreground">{item.imovel}</td>
 <td className="px-6 py-4 text-sm text-muted-foreground">{item.inquilino}</td>
 <td className="px-6 py-4">
 <span className={clsx(
 "px-2.5 py-1 text-xs font-medium rounded-full border",
 item.tipo === 'Água' ? "bg-primary-50 text-primary-600 border-primary-100" :
 item.tipo === 'Luz' ? "bg-status-warning-soft text-status-warning border-status-warning/20" :
 item.tipo === 'Internet' ? "bg-primary-50 text-primary-600 border-primary-100" :
 item.tipo === 'Condomínio' ? "bg-status-ok-soft text-status-ok border-status-ok/20" :
 "bg-status-critical-soft text-status-critical border-status-critical/20"
 )}>
 {item.tipo}
 </span>
 </td>
 <td className="px-6 py-4 text-sm font-bold text-foreground">{formatCurrency(item.valor)}</td>
 <td className="px-6 py-4">
 {item.status === 'Automático' ? (
 <div className="flex items-center gap-2">
 <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold text-primary-900 bg-primary-50 border border-primary-200 rounded-lg">
 <Zap className="w-3.5 h-3.5" /> Pagamento Automático
 </span>
 <span className="inline-flex items-center px-2 py-1 text-micro font-bold text-white bg-primary-500 rounded-md">
 Automático
 </span>
 </div>
 ) : (
 <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-muted-foreground bg-muted border border-border rounded-lg">
 <Hand className="w-3.5 h-3.5" /> Manual
 </span>
 )}
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 {dynamicContas.length === 0 && (
 <EmptyState
 icon={Search}
 message="Nenhuma conta configurada. Você não possui contratos de locação ativos."
 className="border-none bg-transparent my-6"
 />
 )}
 </div>
 </div>
 </div>
 );
}
