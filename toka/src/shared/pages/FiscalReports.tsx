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
import { Button } from "../ui/button";
import { getCompany } from "../services/auth.service";
import { Can } from "../../lib/permissions/Can";

const currentYear = new Date().getFullYear();

const DEADLINE_STYLE: Record<
  FiscalDeadlineDTO["status"],
  { bg: string; badge: string; badgeText: string; icon: string }
> = {
  UPCOMING: {
    bg: "bg-primary-50/50 border-primary-100",
    badge: "bg-primary-100 text-primary-700",
    badgeText: "Futuro",
    icon: "text-primary-500",
  },
  DUE_SOON: {
    bg: "bg-status-critical-soft border-status-critical/20",
    badge: "bg-status-critical/90 text-white",
    badgeText: "Próximo",
    icon: "text-status-critical",
  },
  OVERDUE: {
    bg: "bg-status-critical-soft border-status-critical/30",
    badge: "bg-status-critical/90 text-white",
    badgeText: "Atrasado",
    icon: "text-status-critical",
  },
  COMPLETED: {
    bg: "bg-status-ok-soft/50 border-status-ok/20",
    badge: "bg-status-ok-soft text-status-ok",
    badgeText: "Concluído",
    icon: "text-status-ok",
  },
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
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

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
      const failed = [calendarRes, historyRes, dimobRes].filter((result) => result.status === "rejected").length;
      if (failed === 3) {
        toast.error("Não foi possível carregar os dados fiscais. Tente novamente.");
      } else if (failed > 0) {
        toast.warning("Alguns dados fiscais não puderam ser carregados.");
      }
    } catch {
      toast.error("Erro ao carregar dados fiscais.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleGenerateDimob = async () => {
    setGeneratingDimob(true);
    try {
      // A declarante (R01) vem da empresa atual: sem CNPJ o TXT não pode
      // ser montado e o download respondia 400. O fallback preserva o
      // comportamento antigo — o backend avisa com mensagem própria.
      let companyCnpj = "";
      let companyName = "";
      try {
        const companyId = localStorage.getItem("current_company_id");
        if (companyId) {
          const company = await getCompany(companyId);
          companyCnpj = company?.tax_id ?? "";
          companyName = company?.legal_name || company?.name || "";
        }
      } catch {
        // segue sem a declarante — o download exibirá a mensagem do backend
      }
      const res = await fiscalService.generateDimob(currentYear, companyCnpj, companyName);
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
      // URL externa (ex.: DANFE do provedor): abre em nova aba.
      if (/^https?:\/\//i.test(report.file_url)) {
        window.open(report.file_url, "_blank", "noopener,noreferrer");
        return;
      }
      // Path da API (/api/v1/fiscal/...): baixa pelo cliente autenticado —
      // window.open não envia o Bearer e o gateway respondia 401.
      try {
        const apiPath = report.file_url.startsWith("/api/v1")
          ? report.file_url.slice("/api/v1".length)
          : report.file_url;
        const response = await fiscalService.downloadFile(apiPath);
        const disposition: string | undefined = response.headers?.["content-disposition"] as string | undefined;
        const match = disposition?.match(/filename="?([^";]+)"?/i);
        const filename = match?.[1] ?? `${report.name}.txt`;
        // A DIMOB expõe as advertências não bloqueantes no header
        // X-Dimob-Warnings (ex.: contrato sem número, CPF/CNPJ de parte
        // ausente). Mostrar aqui evita que o operador envie o arquivo sem
        // saber o que o programa da RFB vai apontar.
        const warnings = response.headers?.["x-dimob-warnings"] as string | undefined;
        if (typeof warnings === "string" && warnings.trim() !== "") {
          toast.warning(`DIMOB gerada com advertências: ${warnings}`, { duration: 12000 });
        }
        const url = URL.createObjectURL(response.data);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } catch (error) {
        // 400 com mensagem do backend (ex.: DIMOB sem CNPJ) — mostra o motivo
        // real em vez de um erro genérico.
        const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
        toast.error(message || "Erro ao baixar relatório.");
      }
      return;
    }
    // Sem file_url o backend responderia 409 (nenhum arquivo gerado para
    // este registro) — não vale a chamada. O INFORME não tem arquivo único:
    // cada proprietário tem o próprio PDF na lista de informes (portal).
    if (report.type === "INFORME") {
      toast.info("Cada informe tem o próprio PDF: baixe na lista de informes do proprietário.");
      return;
    }
    toast.error("O arquivo deste relatório ainda não foi gerado.");
  };

  const hasDueSoonDeadline = deadlines.some(
    (d) => d.status === "DUE_SOON" || d.status === "OVERDUE",
  );

  const dimobLabel =
    dimobStatus?.status === "READY"
      ? "Disponível"
      : dimobStatus?.status === "GENERATING"
        ? "Gerando..."
        : "Disponível";

  return (
    <div className="flex flex-col h-full bg-muted/50 font-sans overflow-hidden">
      <div className="flex-none px-6 lg:px-8 py-6 border-b border-border bg-card sticky top-0 z-10">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <h1 className="text-2xl sm:text-3xl font-bold text-foreground dark:text-white tracking-tight">
                Fiscal
              </h1>
              <span className="px-2.5 py-1 bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 text-xs font-bold rounded-full border border-primary-100 dark:border-primary-800">
                Ano {currentYear}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Declarações fiscais obrigatórias, notas fiscais de serviço e informes de rendimentos
            </p>
          </div>
          <Button variant="outline" onClick={fetchData} disabled={loading}>
            <RefreshCw className={clsx("w-4 h-4", loading && "animate-spin")} />
            Atualizar
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6 lg:p-8 space-y-8">
        {loading && (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="w-8 h-8 text-primary-500 animate-spin" />
          </div>
        )}

        {!loading && (
          <>
            {hasDueSoonDeadline && (
              <div className="bg-status-warning-soft border border-status-warning/30 rounded-xl p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-status-warning flex-shrink-0 mt-0.5" />
                <p className="text-sm text-status-warning font-medium">
                  <span className="font-bold">Atenção:</span> Existem obrigações fiscais com prazo próximo. Verifique o
                  calendário fiscal abaixo.
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col overflow-hidden hover:border-primary-300 dark:hover:border-primary-600 transition-colors">
                <div className="p-6 flex-1 flex flex-col">
                  <div className="flex justify-between items-start mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center text-primary-600 dark:text-primary-400">
                        <FileText className="w-6 h-6" />
                      </div>
                      <div>
                        <h2 className="text-lg font-bold text-foreground dark:text-white">DIMOB</h2>
                        <p className="text-xs text-muted-foreground font-medium">
                          Declaração de Atividades Imobiliárias
                        </p>
                      </div>
                    </div>
                    <span className="px-2 py-1 bg-muted text-muted-foreground text-micro font-bold rounded uppercase tracking-wider">
                      {dimobLabel}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground flex-1">
                    Gerar arquivo para envio à Receita Federal com informações sobre aluguéis recebidos e pagos durante o
                    ano-calendário.
                  </p>
                  {dimobStatus && (
                    <div className="mt-4 flex items-center gap-4 text-xs font-medium text-muted-foreground">
                      {dimobStatus.total_rentals > 0 && <span>{dimobStatus.total_rentals} locações</span>}
                      {dimobStatus.total_sales > 0 && <span>{dimobStatus.total_sales} vendas</span>}
                    </div>
                  )}
                  <div className="mt-4 flex items-center gap-4 text-xs font-medium text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" /> Frequência: Anual
                    </span>
                  </div>
                </div>
                <div className="p-4 bg-muted /50 border-t border-border ">
                  <Can permission="fiscal:generate">
                    <Button
                      onClick={handleGenerateDimob}
                      loading={generatingDimob}
                      loadingText="Gerando..."
                      className="w-full"
                    >
                      <Download className="w-4 h-4" />
                      Gerar DIMOB
                    </Button>
                  </Can>
                </div>
              </div>

              <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col overflow-hidden hover:border-status-ok/40 dark:hover:border-status-ok transition-colors">
                <div className="p-6 flex-1 flex flex-col">
                  <div className="flex justify-between items-start mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-xl bg-status-ok-soft flex items-center justify-center text-status-ok">
                        <Receipt className="w-6 h-6" />
                      </div>
                      <div>
                        <h2 className="text-lg font-bold text-foreground dark:text-white">Nota Fiscal de Serviço</h2>
                        <p className="text-xs text-muted-foreground font-medium">NFS-e de administração</p>
                      </div>
                    </div>
                    <span className="px-2 py-1 bg-muted text-muted-foreground text-micro font-bold rounded uppercase tracking-wider">
                      Em breve
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground flex-1">
                    Emissão de nota fiscal dos serviços de administração de imóveis prestados aos proprietários,
                    conforme legislação municipal.
                  </p>
                  <div className="mt-6 flex items-center gap-4 text-xs font-medium text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" /> Frequência: Mensal
                    </span>
                  </div>
                </div>
                <div className="p-4 bg-muted/50 border-t border-border">
                  {/* NFS-e não é emitida: não há integração com emissor municipal.
                      O registro interno não é nota autorizada, então a área não
                      oferece ação de emissão até a integração existir. */}
                  <div
                    role="note"
                    className="flex items-start gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground"
                  >
                    <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                    <span>
                      Emissão indisponível nesta versão. Depende da integração com o emissor municipal de NFS-e.
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col overflow-hidden hover:border-status-warning/40 dark:hover:border-status-warning transition-colors">
                <div className="p-6 flex-1 flex flex-col">
                  <div className="flex justify-between items-start mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-xl bg-status-warning-soft flex items-center justify-center text-status-warning">
                        <DollarSign className="w-6 h-6" />
                      </div>
                      <div>
                        <h2 className="text-lg font-bold text-foreground dark:text-white">Informe de Rendimentos</h2>
                        <p className="text-xs text-muted-foreground font-medium">Para proprietários</p>
                      </div>
                    </div>
                    <span className="px-2 py-1 bg-muted text-muted-foreground text-micro font-bold rounded uppercase tracking-wider">
                      Disponível
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground flex-1">
                    Comprovante anual de rendimentos recebidos para Declaração de Imposto de Renda dos proprietários
                    locadores.
                  </p>
                  <div className="mt-6 flex items-center gap-4 text-xs font-medium text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" /> Frequência: Anual
                    </span>
                  </div>
                </div>
                <div className="p-4 bg-muted /50 border-t border-border ">
                  <Can permission="fiscal:generate">
                    <Button
                      variant="outline"
                      onClick={handleGenerateInformes}
                      loading={generatingInformes}
                      loadingText="Gerando..."
                      className="w-full border-status-warning/30 text-status-warning hover:bg-status-warning-soft hover:text-status-warning"
                    >
                      <Download className="w-4 h-4" />
                      Gerar Informes
                    </Button>
                  </Can>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
                <div className="flex items-center gap-3 mb-6">
                  <Calendar className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                  <div>
                    <h2 className="text-lg font-bold text-foreground dark:text-white">Calendário Fiscal</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Próximos prazos e vencimentos importantes
                    </p>
                  </div>
                </div>

                {deadlines.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-8">
                    Nenhum prazo fiscal encontrado.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {deadlines.map((deadline) => {
                      const style = DEADLINE_STYLE[deadline.status];
                      return (
                        <div
                          key={deadline.id}
                          className={clsx("border rounded-xl p-4 flex items-center justify-between", style.bg)}
                        >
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
                              <p className="text-xs text-muted-foreground mt-0.5">{deadline.description}</p>
                              <p className="text-xs font-medium text-foreground mt-1">
                                Prazo: {formatDate(deadline.due_date)}
                              </p>
                            </div>
                          </div>
                          <span
                            className={clsx(
                              "px-2.5 py-1 text-micro font-bold rounded uppercase tracking-wider",
                              style.badge,
                            )}
                          >
                            {style.badgeText}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
                <div className="flex items-center justify-between mb-6">
                  <div className="flex items-center gap-3">
                    <History className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                    <div>
                      <h2 className="text-lg font-bold text-foreground dark:text-white">Histórico de Relatórios</h2>
                      <p className="text-xs text-muted-foreground mt-0.5">Últimos relatórios gerados</p>
                    </div>
                  </div>
                </div>

                {reportHistory.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-8">
                    Nenhum relatório gerado ainda.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {reportHistory.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between p-3 border border-border rounded-xl hover:bg-muted transition-colors group"
                      >
                        <div className="flex items-center gap-4">
                          <span
                            className={clsx(
                              "px-2 py-1 text-micro font-bold rounded-md border min-w-[56px] text-center",
                              REPORT_TAG_COLORS[item.type] || "bg-muted text-foreground border-border",
                            )}
                          >
                            {REPORT_TAG_LABELS[item.type] || item.type}
                          </span>
                          <div>
                            <h4 className="text-sm font-bold text-foreground dark:text-white group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors cursor-pointer">
                              {item.name}
                            </h4>
                            <p className="text-xs text-muted-foreground">{formatDate(item.generated_at)}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          {item.status === "READY" && <CheckCircle2 className="w-4 h-4 text-status-ok" />}
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDownloadReport(item)}
                            disabled={!item.file_url}
                            className="size-9 hover:bg-primary-50 hover:text-primary-600 disabled:opacity-40"
                            title={item.file_url
                              ? "Baixar arquivo"
                              : item.type === "INFORME"
                                ? "O PDF de cada informe fica na lista de informes do proprietário"
                                : "Arquivo ainda não gerado"}
                          >
                            <Download className="w-4 h-4" />
                          </Button>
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
