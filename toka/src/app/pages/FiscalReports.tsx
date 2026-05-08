import { useState, useEffect, useCallback } from "react";
import {
 FileText,
 Receipt,
 DollarSign,
 AlertCircle,
 Calendar,
 History,
 Download,
 CheckCircle2,
 FileCode,
 ArrowRight,
 Loader2,
 RefreshCw,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import {
 fiscalService,
 type FiscalDeadlineDTO,
 type FiscalReportHistoryDTO,
 type DimobReportDTO,
} from "../services/fiscal.service";

const currentYear = new Date().getFullYear();

const DEADLINE_STYLE: Record<FiscalDeadlineDTO["status"], { bg: string; badge: string; badgeText: string; icon: string }> = {
 UPCOMING: { bg: "bg-primary-50/50 border-primary-100", badge: "bg-primary-100 text-primary-700", badgeText: "Futuro", icon: "text-primary-500" },
 DUE_SOON: { bg: "bg-status-critical-soft border-status-critical/20", badge: "bg-rose-600 text-white", badgeText: "Próximo", icon: "text-status-critical" },
 OVERDUE: { bg: "bg-status-critical-soft border-status-critical/30", badge: "bg-status-critical/90 text-white", badgeText: "Atrasado", icon: "text-status-critical" },
 COMPLETED: { bg: "bg-status-ok-soft/50 border-status-ok/20", badge: "bg-status-ok-soft text-status-ok", badgeText: "Concluído", icon: "text-status-ok" },
};

const REPORT_TAG_COLORS: Record<string, string> = {
 DIMOB: "bg-primary-50 text-primary-700 border-primary-200",
 NFSE: "bg-status-ok-soft text-status-ok border-status-ok/30",
 INFORME: "bg-status-warning-soft text-status-warning border-status-warning/30",
};

const REPORT_TAG_LABELS: Record<string, string> = {
 DIMOB: "DIMOB",
 NFSE: "NFS-e",
 INFORME: "Informe",
};

function formatDate(iso: string): string {
 return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
}

import { Can } from "../../lib/permissions/Can";

export function FiscalReports() {
 const [deadlines, setDeadlines] = useState<FiscalDeadlineDTO[]>([]);
 const [reportHistory, setReportHistory] = useState<FiscalReportHistoryDTO[]>([]);
 const [dimobStatus, setDimobStatus] = useState<DimobReportDTO | null>(null);
 const [loading, setLoading] = useState(true);
 const [generatingDimob, setGeneratingDimob] = useState(false);
 const [generatingInformes, setGeneratingInformes] = useState(false);

 const fetchData = useCallback(async () => {
 setLoading(true);
 try {
 const [calendarRes, historyRes, dimobRes] = await Promise.allSettled([
 fiscalService.getCalendar(currentYear),
 fiscalService.getReportHistory({ limit: 10 }),
 fiscalService.getDimobStatus(currentYear),
 ]);

 if (calendarRes.status === "fulfilled") setDeadlines(calendarRes.value.data);
 if (historyRes.status === "fulfilled") setReportHistory(historyRes.value.data);
 if (dimobRes.status === "fulfilled") setDimobStatus(dimobRes.value.data);
 } catch {
 toast.error("Erro ao carregar dados fiscais.");
 } finally {
 setLoading(false);
 }
 }, []);

 useEffect(() => { fetchData(); }, [fetchData]);

 const handleGenerateDimob = async () => {
 setGeneratingDimob(true);
 try {
 const res = await fiscalService.generateDimob(currentYear);
 setDimobStatus(res.data);
 toast.success("DIMOB gerada com sucesso!");
 fetchData();
 } catch {
 toast.error("Erro ao gerar DIMOB.");
 } finally {
 setGeneratingDimob(false);
 }
 };

 const handleGenerateInformes = async () => {
 setGeneratingInformes(true);
 try {
 await fiscalService.generateInformes(currentYear);
 toast.success("Informes de rendimentos gerados!");
 fetchData();
 } catch {
 toast.error("Erro ao gerar informes.");
 } finally {
 setGeneratingInformes(false);
 }
 };

 const handleDownloadReport = async (report: FiscalReportHistoryDTO) => {
 if (report.file_url) {
 window.open(report.file_url, "_blank");
 return;
 }
 try {
 const blob = await fiscalService.downloadReport(report.id);
 const url = URL.createObjectURL(blob as Blob);
 const a = document.createElement("a");
 a.href = url;
 a.download = report.name;
 a.click();
 URL.revokeObjectURL(url);
 } catch {
 toast.error("Erro ao baixar relatório.");
 }
 };

 const hasDueSoonDeadline = deadlines.some((d) => d.status === "DUE_SOON" || d.status === "OVERDUE");

 const dimobLabel = dimobStatus?.status === "READY" ? "Disponível" : dimobStatus?.status === "GENERATING" ? "Gerando..." : "Disponível";

 return (
 <div className="flex flex-col h-full bg-muted/50 font-sans overflow-hidden">
 {/* Header */}
 <div className="flex-none px-6 lg:px-8 py-6 border-b border-border bg-card sticky top-0 z-10">
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
 <div>
 <div className="flex items-center gap-3 mb-1">
 <h1 className="text-3xl font-bold text-foreground dark:text-white tracking-tight">Fiscal</h1>
 <span className="px-2.5 py-1 bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 text-xs font-bold rounded-full border border-primary-100 dark:border-primary-800">
 Ano {currentYear}
 </span>
 </div>
 <p className="text-sm text-muted-foreground dark:text-muted-foreground">
 Declarações fiscais obrigatórias, notas fiscais de serviço e informes de rendimentos
 </p>
 </div>
 <button
 onClick={fetchData}
 disabled={loading}
 className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-muted-foreground bg-card border border-border rounded-xl hover:bg-muted dark:hover:bg-slate-600 transition-colors"
 >
 <RefreshCw className={clsx("w-4 h-4", loading && "animate-spin")} />
 Atualizar
 </button>
 </div>
 </div>

 <div className="flex-1 overflow-y-auto p-6 lg:p-8 space-y-8">
 {/* Loading State */}
 {loading && (
 <div className="flex items-center justify-center py-20">
 <Loader2 className="w-8 h-8 text-primary-500 animate-spin" />
 </div>
 )}

 {!loading && (
 <>
 {/* Alert Banner */}
 {hasDueSoonDeadline && (
 <div className="bg-status-warning-soft dark:bg-amber-900/20 border border-status-warning/30 dark:border-amber-800 rounded-xl p-4 flex items-start gap-3">
 <AlertCircle className="w-5 h-5 text-status-warning dark:text-amber-400 flex-shrink-0 mt-0.5" />
 <p className="text-sm text-status-warning dark:text-amber-200 font-medium">
 <span className="font-bold">Atenção:</span> Existem obrigações fiscais com prazo próximo. Verifique o calendário fiscal abaixo.
 </p>
 </div>
 )}

 {/* Action Cards */}
 <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
 {/* DIMOB Card */}
 <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col overflow-hidden hover:border-primary-300 dark:hover:border-primary-600 transition-colors">
 <div className="p-6 flex-1 flex flex-col">
 <div className="flex justify-between items-start mb-4">
 <div className="flex items-center gap-3">
 <div className="w-12 h-12 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center text-primary-600 dark:text-primary-400">
 <FileText className="w-6 h-6" />
 </div>
 <div>
 <h2 className="text-lg font-bold text-foreground dark:text-white">DIMOB</h2>
 <p className="text-xs text-muted-foreground dark:text-muted-foreground font-medium">Declaração de Atividades Imobiliárias</p>
 </div>
 </div>
 <span className="px-2 py-1 bg-muted text-muted-foreground text-micro font-bold rounded uppercase tracking-wider">
 {dimobLabel}
 </span>
 </div>
 <p className="text-sm text-muted-foreground dark:text-muted-foreground flex-1">
 Gerar arquivo para envio à Receita Federal com informações sobre aluguéis recebidos e pagos durante o ano-calendário.
 </p>
 {dimobStatus && (
 <div className="mt-4 flex items-center gap-4 text-xs font-medium text-muted-foreground dark:text-muted-foreground">
 {dimobStatus.total_rentals > 0 && (
 <span>{dimobStatus.total_rentals} locações</span>
 )}
 {dimobStatus.total_sales > 0 && (
 <span>{dimobStatus.total_sales} vendas</span>
 )}
 </div>
 )}
 <div className="mt-4 flex items-center gap-4 text-xs font-medium text-muted-foreground dark:text-muted-foreground">
 <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> Frequência: Anual</span>
 </div>
 </div>
 <div className="p-4 bg-muted /50 border-t border-border ">
            <Can permission="fiscal:generate">
              <button
                onClick={handleGenerateDimob}
                disabled={generatingDimob}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm disabled:opacity-50"
              >
                {generatingDimob ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                {generatingDimob ? "Gerando..." : "Gerar DIMOB"}
              </button>
            </Can>
          </div>
 </div>

 {/* NFS-e Card */}
 <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col overflow-hidden hover:border-status-ok/40 dark:hover:border-emerald-600 transition-colors">
 <div className="p-6 flex-1 flex flex-col">
 <div className="flex justify-between items-start mb-4">
 <div className="flex items-center gap-3">
 <div className="w-12 h-12 rounded-xl bg-status-ok-soft dark:bg-emerald-900/30 flex items-center justify-center text-status-ok dark:text-emerald-400">
 <Receipt className="w-6 h-6" />
 </div>
 <div>
 <h2 className="text-lg font-bold text-foreground dark:text-white">Nota Fiscal de Serviço</h2>
 <p className="text-xs text-muted-foreground dark:text-muted-foreground font-medium">NFS-e de administração</p>
 </div>
 </div>
 <span className="px-2 py-1 bg-muted text-muted-foreground text-micro font-bold rounded uppercase tracking-wider">Disponível</span>
 </div>
 <p className="text-sm text-muted-foreground dark:text-muted-foreground flex-1">
 Emitir nota fiscal dos serviços de administração de imóveis prestados aos proprietários conforme legislação municipal.
 </p>
 <div className="mt-6 flex items-center gap-4 text-xs font-medium text-muted-foreground dark:text-muted-foreground">
 <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> Frequência: Mensal</span>
 </div>
 </div>
 <div className="p-4 bg-muted /50 border-t border-border ">
            <Can permission="fiscal:generate">
              <button
                onClick={() => toast.info("Redirecionando para emissão de NFS-e...")}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-card border border-status-ok/30 dark:border-emerald-700 text-status-ok dark:text-emerald-300 text-sm font-bold rounded-xl hover:bg-status-ok-soft dark:hover:bg-emerald-900/20 transition-colors shadow-sm"
              >
                <ArrowRight className="w-4 h-4" /> Ir para Emissão
              </button>
            </Can>
          </div>
 </div>

 {/* Informe de Rendimentos Card */}
 <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col overflow-hidden hover:border-status-warning/40 dark:hover:border-amber-600 transition-colors">
 <div className="p-6 flex-1 flex flex-col">
 <div className="flex justify-between items-start mb-4">
 <div className="flex items-center gap-3">
 <div className="w-12 h-12 rounded-xl bg-status-warning-soft dark:bg-amber-900/30 flex items-center justify-center text-status-warning dark:text-amber-400">
 <DollarSign className="w-6 h-6" />
 </div>
 <div>
 <h2 className="text-lg font-bold text-foreground dark:text-white">Informe de Rendimentos</h2>
 <p className="text-xs text-muted-foreground dark:text-muted-foreground font-medium">Para proprietários</p>
 </div>
 </div>
 <span className="px-2 py-1 bg-muted text-muted-foreground text-micro font-bold rounded uppercase tracking-wider">Disponível</span>
 </div>
 <p className="text-sm text-muted-foreground dark:text-muted-foreground flex-1">
 Comprovante anual de rendimentos recebidos para Declaração de Imposto de Renda dos proprietários locadores.
 </p>
 <div className="mt-6 flex items-center gap-4 text-xs font-medium text-muted-foreground dark:text-muted-foreground">
 <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> Frequência: Anual</span>
 </div>
 </div>
 <div className="p-4 bg-muted /50 border-t border-border ">
            <Can permission="fiscal:generate">
              <button
                onClick={handleGenerateInformes}
                disabled={generatingInformes}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-card border border-status-warning/30 dark:border-amber-700 text-status-warning dark:text-amber-300 text-sm font-bold rounded-xl hover:bg-status-warning-soft dark:hover:bg-amber-900/20 transition-colors shadow-sm disabled:opacity-50"
              >
                {generatingInformes ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                {generatingInformes ? "Gerando..." : "Gerar Informes"}
              </button>
            </Can>
          </div>
 </div>
 </div>

 <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
 {/* Calendário Fiscal */}
 <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
 <div className="flex items-center gap-3 mb-6">
 <Calendar className="w-5 h-5 text-primary-600 dark:text-primary-400" />
 <div>
 <h2 className="text-lg font-bold text-foreground dark:text-white">Calendário Fiscal</h2>
 <p className="text-xs text-muted-foreground dark:text-muted-foreground mt-0.5">Próximos prazos e vencimentos importantes</p>
 </div>
 </div>

 {deadlines.length === 0 ? (
 <p className="text-sm text-muted-foreground dark:text-muted-foreground text-center py-8">Nenhum prazo fiscal encontrado.</p>
 ) : (
 <div className="space-y-4">
 {deadlines.map((deadline) => {
 const style = DEADLINE_STYLE[deadline.status];
 return (
 <div key={deadline.id} className={clsx("border rounded-xl p-4 flex items-center justify-between", style.bg)}>
 <div className="flex items-start gap-3">
 {deadline.status === "DUE_SOON" || deadline.status === "OVERDUE" ? (
 <AlertCircle className={clsx("w-5 h-5 mt-0.5", style.icon)} />
 ) : deadline.type === "DIMOB" ? (
 <FileCode className={clsx("w-5 h-5 mt-0.5", style.icon)} />
 ) : (
 <DollarSign className={clsx("w-5 h-5 mt-0.5", style.icon)} />
 )}
 <div>
 <h3 className="text-sm font-bold text-foreground dark:text-white">{deadline.title}</h3>
 <p className="text-xs text-muted-foreground dark:text-muted-foreground mt-0.5">{deadline.description}</p>
 <p className="text-xs font-medium text-foreground mt-1">
 Prazo: {formatDate(deadline.due_date)}
 </p>
 </div>
 </div>
 <span className={clsx("px-2.5 py-1 text-micro font-bold rounded uppercase tracking-wider", style.badge)}>
 {style.badgeText}
 </span>
 </div>
 );
 })}
 </div>
 )}
 </div>

 {/* Histórico de Relatórios */}
 <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
 <div className="flex items-center justify-between mb-6">
 <div className="flex items-center gap-3">
 <History className="w-5 h-5 text-primary-600 dark:text-primary-400" />
 <div>
 <h2 className="text-lg font-bold text-foreground dark:text-white">Histórico de Relatórios</h2>
 <p className="text-xs text-muted-foreground dark:text-muted-foreground mt-0.5">Últimos relatórios gerados</p>
 </div>
 </div>
 </div>

 {reportHistory.length === 0 ? (
 <p className="text-sm text-muted-foreground dark:text-muted-foreground text-center py-8">Nenhum relatório gerado ainda.</p>
 ) : (
 <div className="space-y-3">
 {reportHistory.map((item) => (
 <div key={item.id} className="flex items-center justify-between p-3 border border-border rounded-xl hover:bg-muted dark:hover:bg-slate-700/50 transition-colors group">
 <div className="flex items-center gap-4">
 <span className={clsx("px-2 py-1 text-micro font-bold rounded-md border min-w-[56px] text-center", REPORT_TAG_COLORS[item.type] || "bg-muted text-foreground border-border")}>
 {REPORT_TAG_LABELS[item.type] || item.type}
 </span>
 <div>
 <h4 className="text-sm font-bold text-foreground dark:text-white group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors cursor-pointer">
 {item.name}
 </h4>
 <p className="text-xs text-muted-foreground dark:text-muted-foreground">{formatDate(item.generated_at)}</p>
 </div>
 </div>
 <div className="flex items-center gap-2 text-muted-foreground dark:text-muted-foreground">
 {item.status === "READY" && <CheckCircle2 className="w-4 h-4 text-status-ok" />}
 <button
 onClick={() => handleDownloadReport(item)}
 className="p-2 hover:bg-primary-50 dark:hover:bg-primary-900/20 hover:text-primary-600 dark:hover:text-primary-400 rounded-lg transition-colors"
 title="Baixar arquivo"
 >
 <Download className="w-4 h-4" />
 </button>
 </div>
 </div>
 ))}
 </div>
 )}
 </div>
 </div>
 </>
 )}
 </div>
 </div>
 );
}
