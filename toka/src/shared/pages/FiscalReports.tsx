import { useState, useEffect, useCallback, useMemo, useRef } from "react";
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
  RefreshCw,
  Trash2,
  Users,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { FinanceAreaNav } from "../components/finance/FinanceAreaNav";
import { PageHeader } from "../ui/page-header";
import { PageState, PageStateSkeleton } from "../ui/page-state";
import { DatePicker } from "../ui/date-picker";

import {
  fiscalService,
  type FiscalDeadlineDTO,
  type FiscalReportHistoryDTO,
  type DimobReportDTO,
  type GenerateDimobOptions,
  type InformeDTO,
  type NfseReadiness2027DTO,
} from "../services/fiscal.service";
import { NfseReadiness2027Section } from "../components/fiscal/NfseReadiness2027Section";
import { Button } from "../ui/button";
import { ResponsiveTable } from "../ui/responsive-table";
import { useOptionalAuth } from "../context/AuthContext";
import { getCompany } from "../services/auth.service";
import { extractApiErrorMessage } from "../services/errorToast";
import { Can } from "../../lib/permissions/Can";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { NativeSelect } from "../ui/native-select";

const currentYear = new Date().getFullYear();
/** Anos oferecidos no seletor: o ano corrente e os três anteriores. */
const YEAR_OPTIONS = [currentYear, currentYear - 1, currentYear - 2, currentYear - 3];

const HISTORY_PAGE_SIZE = 10;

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
    badge: "bg-status-critical-soft text-status-critical border border-status-critical/30",
    badgeText: "Próximo",
    icon: "text-status-critical",
  },
  OVERDUE: {
    bg: "bg-status-critical-soft border-status-critical/30",
    badge: "bg-status-critical-soft text-status-critical border border-status-critical/30",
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

const HISTORY_TYPE_FILTERS = [
  { value: "", label: "Todos os tipos" },
  { value: "DIMOB", label: "DIMOB" },
  { value: "INFORME", label: "Informes" },
  { value: "NFSE", label: "NFS-e" },
];

const DIMOB_STATUS_LABEL: Record<string, string> = {
  PENDING: "Não gerada",
  GENERATING: "Gerando...",
  READY: "Pronta para envio",
  SUBMITTED: "Transmitida",
  ERROR: "Erro na geração",
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatDateTime(iso?: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

/**
 * Informes gerados antes da separação por fluxo (T-06) não têm os campos de
 * locação/venda — a tabela cai nos totais legados e avisa para regravar.
 */
function hasFlowBreakdown(informe: InformeDTO): boolean {
  return (informe.rental_count ?? 0) > 0 || (informe.sale_count ?? 0) > 0;
}

function formatCurrency(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Extrai o nome do arquivo do Content-Disposition, com fallback. */
function filenameFromHeaders(headers: unknown, fallback: string): string {
  const disposition = (headers as Record<string, string> | undefined)?.["content-disposition"];
  const match = disposition?.match(/filename="?([^";]+)"?/i);
  return match?.[1] ?? fallback;
}

/** Salva um blob como download, sem depender de window.open (Bearer). */
function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const SITUACAO_ESPECIAL_OPTIONS = [
  { value: "", label: "Normal (sem evento especial)" },
  { value: "01", label: "01 · Extinção" },
  { value: "02", label: "02 · Fusão" },
  { value: "03", label: "03 · Incorporação" },
  { value: "04", label: "04 · Cisão" },
];

export function FiscalReports() {
  const auth = useOptionalAuth();
  const activeCompany = useMemo(() => {
    const companies = auth?.companies ?? [];
    return companies.find((c) => c.id === auth?.user?.current_company_id) || companies[0];
  }, [auth?.companies, auth?.user?.current_company_id]);
  const activeCompanyId = activeCompany?.id ?? "";

  const [year, setYear] = useState(currentYear);
  const [deadlines, setDeadlines] = useState<FiscalDeadlineDTO[]>([]);
  const [reportHistory, setReportHistory] = useState<FiscalReportHistoryDTO[]>([]);
  const [reportTotal, setReportTotal] = useState(0);
  const [dimobStatus, setDimobStatus] = useState<DimobReportDTO | null>(null);
  const [informes, setInformes] = useState<InformeDTO[]>([]);
  const [readiness2027, setReadiness2027] = useState<NfseReadiness2027DTO | null>(null);
  const [loadingReadiness, setLoadingReadiness] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMoreReports, setLoadingMoreReports] = useState(false);
  const [generatingDimob, setGeneratingDimob] = useState(false);
  const [generatingInformes, setGeneratingInformes] = useState(false);
  const [downloadingDimob, setDownloadingDimob] = useState(false);
  const [historyType, setHistoryType] = useState("");
  const [reportToArchive, setReportToArchive] = useState<FiscalReportHistoryDTO | null>(null);

  // Opções avançadas de entrega da DIMOB (Retificadora e Situação Especial)
  const [showDimobOptions, setShowDimobOptions] = useState(false);
  const [retificadora, setRetificadora] = useState(false);
  const [previousReceipt, setPreviousReceipt] = useState("");
  const [situacaoCodigo, setSituacaoCodigo] = useState("");
  const [situacaoData, setSituacaoData] = useState("");

  // Registro de transmissão (recibo oficial RFB -> SUBMITTED)
  const [showSubmitForm, setShowSubmitForm] = useState(false);
  const [submitReceiptInput, setSubmitReceiptInput] = useState("");
  const [submittingDimob, setSubmittingDimob] = useState(false);

  const requestIdRef = useRef(0);

  const fetchData = useCallback(async (targetYear: number, type: string, offset = 0, append = false) => {
    const reqId = ++requestIdRef.current;
    if (!append) {
      setLoading(true);
      setLoadingReadiness(true);
    }
    try {
      const [calendarRes, historyRes, dimobRes, informesRes, readinessRes] = await Promise.allSettled([
        fiscalService.getCalendar(targetYear),
        fiscalService.getReportHistory({
          limit: HISTORY_PAGE_SIZE,
          offset,
          type: type || undefined,
          year: targetYear,
        }),
        fiscalService.getDimobStatus(targetYear),
        fiscalService.listInformes(targetYear),
        fiscalService.getReadiness2027(targetYear),
      ]);
      if (reqId !== requestIdRef.current) return;

      if (calendarRes.status === "fulfilled") setDeadlines(calendarRes.value.data);
      if (historyRes.status === "fulfilled") {
        const page = historyRes.value.data ?? [];
        setReportHistory((prev) => (append ? [...prev, ...page] : page));
        const total = Number((historyRes.value.meta as { total?: number } | undefined)?.total ?? page.length);
        setReportTotal(total);
      }
      if (dimobRes.status === "fulfilled") setDimobStatus(dimobRes.value.data);
      if (informesRes.status === "fulfilled") setInformes(informesRes.value.data ?? []);
      if (readinessRes.status === "fulfilled") setReadiness2027(readinessRes.value.data ?? null);
      else if (!append) setReadiness2027(null);

      const failed = [calendarRes, historyRes, dimobRes, informesRes].filter((r) => r.status === "rejected").length;
      if (failed === 4) {
        toast.error("Não foi possível carregar os dados fiscais. Tente novamente.");
      } else if (failed > 0 && !append) {
        toast.warning("Alguns dados fiscais não puderam ser carregados.");
      }
    } catch {
      if (reqId !== requestIdRef.current) return;
      toast.error("Erro ao carregar dados fiscais.");
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
        setLoadingReadiness(false);
        setLoadingMoreReports(false);
      }
    }
  }, []);

  useEffect(() => {
    setShowDimobOptions(false);
    setShowSubmitForm(false);
    setRetificadora(false);
    setPreviousReceipt("");
    setSubmitReceiptInput("");
    void fetchData(year, historyType);
  }, [fetchData, year, historyType, activeCompanyId]);

  const handleGenerateDimob = async (forceRetificadora?: boolean) => {
    const isRetificadora = forceRetificadora ?? retificadora;
    const cleanRecibo = (previousReceipt || dimobStatus?.receipt_number || "").replace(/\D/g, "");
    if (isRetificadora && !cleanRecibo) {
      toast.error("Informe o número do recibo da declaração substituída (até 10 dígitos).");
      return;
    }

    setGeneratingDimob(true);
    try {
      let company = activeCompany;
      if (!company) {
        try {
          const companyId = localStorage.getItem("current_company_id");
          if (companyId) {
            company = await getCompany(companyId);
          }
        } catch {
          // fallback para resolução interna no backend via AuthClient
        }
      }
      const addressParts = [
        company?.address?.street
          ? `${company.address.street}${company.address.number ? `, ${company.address.number}` : ""}`
          : "",
        company?.address?.complement || "",
        company?.address?.district || "",
      ].filter(Boolean);

      const opts: GenerateDimobOptions = {
        company_id: company?.id,
        company_cnpj: company?.tax_id ?? "",
        company_name: company?.legal_name || company?.name || "",
        responsible_cpf: company?.responsible_cpf ?? "",
        company_address: addressParts.join(" - "),
        company_uf: company?.address?.state ?? "",
        municipality_code: company?.municipality_code ?? "",
        retificadora: isRetificadora,
        receipt_number: isRetificadora ? cleanRecibo : undefined,
        situacao_especial_codigo: situacaoCodigo || undefined,
        situacao_especial_data: situacaoCodigo && situacaoData ? situacaoData : undefined,
      };
      const res = await fiscalService.generateDimob(year, opts);
      setDimobStatus(res.data);
      setShowDimobOptions(false);
      toast.success(
        isRetificadora
          ? `DIMOB retificadora ${year} gerada. Baixe o arquivo e transmita na Receita Federal.`
          : `DIMOB ${year} gerada. Baixe o arquivo e importe no programa da Receita Federal.`,
      );
      void fetchData(year, historyType);
    } catch (error) {
      toast.error(await extractApiErrorMessage(error, "Erro ao gerar DIMOB."));
    } finally {
      setGeneratingDimob(false);
    }
  };

  const handleSubmitDimob = async () => {
    const cleanReceipt = submitReceiptInput.replace(/\D/g, "");
    if (!cleanReceipt || cleanReceipt.length > 10) {
      toast.error("Informe o número do recibo da RFB (até 10 dígitos numéricos).");
      return;
    }
    setSubmittingDimob(true);
    try {
      const res = await fiscalService.submitDimob(year, cleanReceipt);
      setDimobStatus(res.data);
      setShowSubmitForm(false);
      setSubmitReceiptInput("");
      toast.success(`Transmissão da DIMOB ${year} registrada (recibo ${res.data.receipt_number || cleanReceipt}).`);
      void fetchData(year, historyType);
    } catch (error) {
      toast.error(await extractApiErrorMessage(error, "Erro ao registrar envio da DIMOB."));
    } finally {
      setSubmittingDimob(false);
    }
  };

  const handleDownloadDimob = async () => {
    setDownloadingDimob(true);
    try {
      const response = await fiscalService.downloadFile(`/fiscal/dimob/${year}/file`);
      saveBlob(response.data, `dimob-${year}.txt`);
      const warnings = (response.headers as Record<string, string> | undefined)?.["x-dimob-warnings"];
      if (typeof warnings === "string" && warnings.trim() !== "") {
        toast.warning(`DIMOB gerada com advertências: ${warnings}`, { duration: 15000 });
      } else {
        toast.success(`Arquivo dimob-${year}.txt baixado.`);
      }
    } catch (error) {
      toast.error(await extractApiErrorMessage(error, "Erro ao baixar a DIMOB."));
    } finally {
      setDownloadingDimob(false);
    }
  };

  const handleGenerateInformes = async () => {
    setGeneratingInformes(true);
    try {
      await fiscalService.generateInformes(year);
      toast.success("Informes de rendimentos gerados!");
      void fetchData(year, historyType);
    } catch {
      toast.error("Erro ao gerar informes.");
    } finally {
      setGeneratingInformes(false);
    }
  };

  const handleDownloadInforme = async (informe: InformeDTO) => {
    try {
      const response = await fiscalService.downloadInformePDF(informe.id);
      const url = URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
      window.open(url, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      toast.error("Erro ao abrir o informe. Tente novamente.");
    }
  };

  const handleDownloadReport = async (report: FiscalReportHistoryDTO) => {
    if (!report.file_url && report.type !== "DIMOB") {
      toast.error("O arquivo deste relatório ainda não foi gerado.");
      return;
    }
    const normalizePath = (url: string) => {
      const raw = url.startsWith("/api/v1") ? url.slice("/api/v1".length) : url;
      if (!raw.startsWith("/fiscal/") || raw.startsWith("//") || raw.includes("..")) {
        throw new Error("Caminho de relatório inválido.");
      }
      return raw;
    };
    try {
      // Para DIMOB no histórico, prioriza o snapshot imutável armazenado na geração.
      let response;
      if (report.type === "DIMOB") {
        try {
          response = await fiscalService.downloadFile(`/fiscal/reports/${report.id}/download`);
        } catch (snapshotErr) {
          if (report.file_url) {
            response = await fiscalService.downloadFile(normalizePath(report.file_url));
          } else {
            throw snapshotErr;
          }
        }
      } else {
        response = await fiscalService.downloadFile(normalizePath(report.file_url!));
      }
      const filename = filenameFromHeaders(response.headers, `${report.name}.txt`);
      saveBlob(response.data, filename);
      const warnings = (response.headers as Record<string, string> | undefined)?.["x-dimob-warnings"];
      if (typeof warnings === "string" && warnings.trim() !== "") {
        toast.warning(`Arquivo gerado com advertências: ${warnings}`, { duration: 15000 });
      }
    } catch (error) {
      toast.error(await extractApiErrorMessage(error, "Erro ao baixar relatório."));
    }
  };

  const handleArchiveReport = async () => {
    if (!reportToArchive) return;
    const target = reportToArchive;
    try {
      await fiscalService.archiveReport(target.id);
      setReportHistory((prev) => prev.filter((item) => item.id !== target.id));
      setReportTotal((prev) => Math.max(0, prev - 1));
      setReportToArchive(null);
      toast.success("Relatório arquivado: sai da listagem e o registro fica para auditoria.");
    } catch (error) {
      toast.error(await extractApiErrorMessage(error, "Erro ao arquivar o relatório."));
    }
  };

  const handleLoadMoreReports = () => {
    setLoadingMoreReports(true);
    void fetchData(year, historyType, reportHistory.length, true);
  };

  const hasDueSoonDeadline = deadlines.some((d) => d.status === "DUE_SOON" || d.status === "OVERDUE");
  const dimobReady = dimobStatus?.status === "READY" || dimobStatus?.status === "SUBMITTED";
  const dimobLabel = DIMOB_STATUS_LABEL[dimobStatus?.status ?? "PENDING"] ?? "Não gerada";
  const missingDeclarante = dimobReady && !dimobStatus?.declarante_cnpj;
  const informesTotalNet = useMemo(
    () => informes.reduce((sum, informe) => sum + (informe.total_net ?? 0), 0),
    [informes],
  );
  const hasMoreReports = reportHistory.length < reportTotal;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 font-sans">
      <FinanceAreaNav />
      <PageHeader title="Relatórios Fiscais" description="DIMOB, IR e informes de rendimentos.">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="hidden sm:inline">Ano-calendário</span>
            <NativeSelect
              aria-label="Ano-calendário"
              value={year}
              onChange={(event) => setYear(Number(event.target.value))}
              className="h-10 rounded-lg border border-border bg-card pl-3 text-sm font-medium text-foreground"
              wrapperClassName="w-auto"
            >
              {YEAR_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </NativeSelect>
          </label>
          <Button variant="outline" onClick={() => void fetchData(year, historyType)} disabled={loading}>
            <RefreshCw className={clsx("w-4 h-4", loading && "animate-spin")} />
            Atualizar
          </Button>
        </div>
      </PageHeader>

      <div className="space-y-6">
        {loading && (
          <PageState loading skeleton={<PageStateSkeleton rows={4} />}>{null}</PageState>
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
              {/* DIMOB */}
              <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col overflow-hidden hover:border-primary-300 dark:hover:border-primary-600 transition-colors">
                <div className="p-6 flex-1 flex flex-col">
                  <div className="flex justify-between items-start mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center text-primary-600 dark:text-primary-400">
                        <FileText className="w-6 h-6" />
                      </div>
                      <div>
                        <h2 className="text-lg font-bold text-foreground">DIMOB</h2>
                        <p className="text-xs text-muted-foreground font-medium">
                          Declaração de Atividades Imobiliárias
                        </p>
                      </div>
                    </div>
                    <span
                      className={clsx(
                        "px-2 py-1 text-micro font-bold rounded uppercase tracking-wider",
                        dimobStatus?.status === "ERROR"
                          ? "bg-status-critical-soft text-status-critical"
                          : dimobReady
                            ? "bg-status-ok-soft text-status-ok"
                            : "bg-muted text-muted-foreground",
                      )}
                    >
                      {dimobLabel}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground flex-1">
                    Arquivo para envio à Receita Federal com locações (R02) e vendas (R03/R04) do ano-calendário {year}, no
                    leiaute oficial da DIMOB.
                  </p>

                  {dimobStatus && (dimobStatus.total_rentals > 0 || dimobStatus.total_sales > 0) && (
                    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-muted-foreground">
                      <span>
                        {dimobStatus.total_rentals} {dimobStatus.total_rentals === 1 ? "locação" : "locações"} (R02)
                      </span>
                      {dimobStatus.total_sales > 0 && (
                        <span>
                          · {dimobStatus.total_sales} {dimobStatus.total_sales === 1 ? "venda" : "vendas"} (R03/R04)
                        </span>
                      )}
                    </div>
                  )}

                  {dimobReady && (
                    <dl className="mt-4 space-y-1 text-xs">
                      <div className="flex flex-wrap gap-x-1.5 gap-y-0.5 min-w-0">
                        <dt className="text-muted-foreground shrink-0">Declarante:</dt>
                        <dd className="font-medium text-foreground min-w-0 break-words">
                          {dimobStatus?.declarante_cnpj
                            ? `${dimobStatus.declarante_nome || "—"} · ${dimobStatus.declarante_cnpj}`
                            : "não informada"}
                        </dd>
                      </div>
                      {dimobStatus?.retificadora && (
                        <div className="flex gap-1.5">
                          <dt className="text-muted-foreground">Modalidade:</dt>
                          <dd className="font-medium text-foreground">
                            Retificadora (substitui recibo {dimobStatus.receipt_number || "—"})
                          </dd>
                        </div>
                      )}
                      {dimobStatus?.status === "SUBMITTED" && dimobStatus?.receipt_number && (
                        <div className="flex gap-1.5">
                          <dt className="text-muted-foreground">Recibo RFB:</dt>
                          <dd className="font-mono font-semibold text-status-ok">{dimobStatus.receipt_number}</dd>
                        </div>
                      )}
                      {dimobStatus?.generated_at && (
                        <div className="flex gap-1.5">
                          <dt className="text-muted-foreground">Gerada em:</dt>
                          <dd className="font-medium text-foreground">{formatDateTime(dimobStatus.generated_at)}</dd>
                        </div>
                      )}
                      {dimobStatus?.submitted_at && (
                        <div className="flex gap-1.5">
                          <dt className="text-muted-foreground">Transmitida em:</dt>
                          <dd className="font-medium text-foreground">{formatDateTime(dimobStatus.submitted_at)}</dd>
                        </div>
                      )}
                    </dl>
                  )}

                  {missingDeclarante && (
                    <p className="mt-3 flex items-start gap-2 rounded-lg border border-status-warning/30 bg-status-warning-soft px-3 py-2 text-xs text-status-warning">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        Gerada sem o CNPJ da empresa. Preencha o CNPJ no cadastro e gere novamente — sem ele o download
                        é recusado.
                      </span>
                    </p>
                  )}

                  {dimobStatus?.last_warnings && dimobStatus.last_warnings.length > 0 && (
                    <div className="mt-3 rounded-lg border border-status-warning/30 bg-status-warning-soft px-3 py-2 text-xs text-status-warning space-y-1">
                      <p className="font-semibold flex items-center gap-1.5">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Avisos / pendências de cadastro
                      </p>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {dimobStatus.last_warnings.slice(0, 3).map((warn, idx) => (
                          <li key={idx}>{warn}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <Can permission="fiscal:generate">
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setShowDimobOptions((prev) => !prev);
                          if (!previousReceipt && dimobStatus?.receipt_number) {
                            setPreviousReceipt(dimobStatus.receipt_number);
                          }
                        }}
                        className="text-xs font-medium text-primary-600 dark:text-primary-400 hover:underline"
                      >
                        {showDimobOptions ? "Ocultar opções de envio" : "Retificadora ou situação especial"}
                      </button>

                      {showDimobOptions && (
                        <div className="mt-2 rounded-xl border border-border bg-muted/40 p-3 space-y-2.5 text-xs">
                          <label className="flex items-center gap-2 font-medium text-foreground cursor-pointer">
                            <input
                              type="checkbox"
                              checked={retificadora}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setRetificadora(checked);
                                if (checked && !previousReceipt && dimobStatus?.receipt_number) {
                                  setPreviousReceipt(dimobStatus.receipt_number);
                                }
                              }}
                            />
                            Declaração retificadora
                          </label>
                          {retificadora && (
                            <input
                              type="text"
                              aria-label="Número do recibo substituído"
                              value={previousReceipt}
                              onChange={(e) => setPreviousReceipt(e.target.value.replace(/\D/g, "").slice(0, 10))}
                              placeholder="Recibo da declaração substituída (10 dígitos)"
                              className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground font-mono"
                            />
                          )}
                          <div className="grid grid-cols-1 gap-2">
                            <NativeSelect
                              aria-label="Situação especial"
                              value={situacaoCodigo}
                              onChange={(e) => setSituacaoCodigo(e.target.value)}
                              className="h-8 w-full rounded-lg border border-border bg-card px-2 text-xs text-foreground"
                            >
                              {SITUACAO_ESPECIAL_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </NativeSelect>
                            {situacaoCodigo && (
                              <DatePicker
                                aria-label="Data da situação especial"
                                compact
                                clearable
                                value={situacaoData}
                                onChange={setSituacaoData}
                              />
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {showSubmitForm && dimobStatus?.status === "READY" && (
                      <div className="mt-3 rounded-xl border border-primary-200 dark:border-primary-800 bg-primary-50/40 dark:bg-primary-900/10 p-3 space-y-2">
                        <label
                          htmlFor="dimob-submit-receipt"
                          className="block text-xs font-medium text-foreground"
                        >
                          Recibo oficial da Receita Federal
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="dimob-submit-receipt"
                            type="text"
                            aria-label="Recibo oficial da Receita Federal"
                            value={submitReceiptInput}
                            onChange={(e) => setSubmitReceiptInput(e.target.value.replace(/\D/g, "").slice(0, 10))}
                            placeholder="0012345678"
                            className="flex-1 min-w-0 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-mono text-foreground"
                          />
                          <Button
                            size="sm"
                            onClick={() => void handleSubmitDimob()}
                            loading={submittingDimob}
                            loadingText="Salvando..."
                          >
                            Confirmar envio
                          </Button>
                        </div>
                      </div>
                    )}
                  </Can>

                  <div className="mt-4 flex items-center gap-4 text-xs font-medium text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" /> Anual · entrega até o último dia útil de fevereiro
                    </span>
                  </div>
                </div>
                <div className="p-4 bg-muted/50 border-t border-border flex flex-wrap gap-2">
                  <Can permission="fiscal:generate">
                    {dimobStatus?.status === "SUBMITTED" ? (
                      <Button
                        size="sm"
                        onClick={() => {
                          if (!showDimobOptions || !retificadora) {
                            setShowDimobOptions(true);
                            setRetificadora(true);
                            if (dimobStatus?.receipt_number) {
                              setPreviousReceipt(dimobStatus.receipt_number);
                            }
                            return;
                          }
                          void handleGenerateDimob(true);
                        }}
                        loading={generatingDimob}
                        loadingText="Retificando..."
                        className="flex-1 min-w-[130px]"
                        variant="outline"
                      >
                        <RefreshCw className="w-4 h-4" />
                        Retificar DIMOB
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => void handleGenerateDimob()}
                        loading={generatingDimob}
                        loadingText="Gerando..."
                        className="flex-1 min-w-[130px]"
                        variant={dimobReady ? "outline" : "default"}
                      >
                        <RefreshCw className="w-4 h-4" />
                        {dimobReady ? "Gerar novamente" : "Gerar DIMOB"}
                      </Button>
                    )}
                  </Can>
                  <Button
                    size="sm"
                    onClick={() => void handleDownloadDimob()}
                    loading={downloadingDimob}
                    loadingText="Baixando..."
                    disabled={!dimobReady}
                    title={dimobReady ? "Baixar o arquivo de importação" : "Gere a DIMOB primeiro"}
                    className="flex-1 min-w-[130px]"
                  >
                    <Download className="w-4 h-4" />
                    Baixar arquivo
                  </Button>
                  {dimobStatus?.status === "READY" && (
                    <Can permission="fiscal:generate">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setShowSubmitForm((prev) => !prev)}
                        className="w-full justify-center text-xs"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {showSubmitForm ? "Cancelar registro de envio" : "Registrar transmissão (recibo)"}
                      </Button>
                    </Can>
                  )}
                </div>
              </div>

              {/* NFS-e */}
              <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col overflow-hidden hover:border-status-ok/40 dark:hover:border-status-ok transition-colors">
                <div className="p-6 flex-1 flex flex-col">
                  <div className="flex justify-between items-start mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-xl bg-status-ok-soft flex items-center justify-center text-status-ok">
                        <Receipt className="w-6 h-6" />
                      </div>
                      <div>
                        <h2 className="text-lg font-bold text-foreground">Nota Fiscal de Serviço</h2>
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

              {/* Informes de rendimentos */}
              <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col overflow-hidden hover:border-status-warning/40 dark:hover:border-status-warning transition-colors">
                <div className="p-6 flex-1 flex flex-col">
                  <div className="flex justify-between items-start mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-xl bg-status-warning-soft flex items-center justify-center text-status-warning">
                        <DollarSign className="w-6 h-6" />
                      </div>
                      <div>
                        <h2 className="text-lg font-bold text-foreground">Informe de Rendimentos</h2>
                        <p className="text-xs text-muted-foreground font-medium">Para proprietários</p>
                      </div>
                    </div>
                    <span
                      className={clsx(
                        "px-2 py-1 text-micro font-bold rounded uppercase tracking-wider",
                        informes.length > 0 ? "bg-status-ok-soft text-status-ok" : "bg-muted text-muted-foreground",
                      )}
                    >
                      {informes.length > 0 ? `${informes.length} gerados` : "Não gerados"}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground flex-1">
                    Comprovante anual de rendimentos recebidos para a Declaração de Imposto de Renda dos proprietários
                    locadores.
                  </p>
                  {informes.length > 0 && (
                    <div className="mt-4 text-xs font-medium text-muted-foreground">
                      Total líquido de {year}:{" "}
                      <span className="text-foreground">{formatCurrency(informesTotalNet)}</span>
                    </div>
                  )}
                  <div className="mt-4 flex items-center gap-4 text-xs font-medium text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" /> Frequência: Anual
                    </span>
                  </div>
                </div>
                <div className="p-4 bg-muted/50 border-t border-border">
                  <Can permission="fiscal:generate">
                    <Button
                      variant="outline"
                      onClick={handleGenerateInformes}
                      loading={generatingInformes}
                      loadingText="Gerando..."
                      className="w-full border-status-warning/30 text-status-warning hover:bg-status-warning-soft hover:text-status-warning"
                    >
                      <Download className="w-4 h-4" />
                      {informes.length > 0 ? "Gerar novamente" : "Gerar Informes"}
                    </Button>
                  </Can>
                </div>
              </div>
            </div>

            <NfseReadiness2027Section report={readiness2027} loading={loadingReadiness} />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
                <div className="flex items-center gap-3 mb-6">
                  <Calendar className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                  <div>
                    <h2 className="text-lg font-bold text-foreground">Calendário Fiscal</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">Próximos prazos e vencimentos importantes</p>
                  </div>
                </div>

                {deadlines.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-8">
                    Nenhum prazo fiscal cadastrado para {year}.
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
                              <h3 className="text-sm font-bold text-foreground">{deadline.title}</h3>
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

              {/* Histórico de relatórios */}
              <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
                  <div className="flex items-center gap-3">
                    <History className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                    <div>
                      <h2 className="text-lg font-bold text-foreground">Histórico de Relatórios</h2>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {reportTotal > 0 ? `${reportTotal} arquivo(s) em ${year}` : `Nenhum arquivo em ${year}`}
                      </p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="sr-only">Filtrar por tipo</span>
                    <NativeSelect
                      aria-label="Filtrar por tipo"
                      value={historyType}
                      onChange={(event) => setHistoryType(event.target.value)}
                      compact
                      wrapperClassName="w-auto"
                      className="rounded-lg border border-border bg-card pl-2.5 text-xs font-medium text-foreground"
                    >
                      {HISTORY_TYPE_FILTERS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </label>
                </div>

                {reportHistory.length === 0 ? (
                  <div className="text-center py-8">
                    <p className="text-sm text-muted-foreground">
                      {historyType
                        ? `Nenhum relatório do tipo ${REPORT_TAG_LABELS[historyType] ?? historyType} em ${year}.`
                        : `Nenhum relatório gerado para ${year}.`}
                    </p>
                    {!historyType && (
                      <Can permission="fiscal:generate">
                        <Button variant="outline" size="sm" className="mt-4" onClick={() => void handleGenerateDimob()}>
                          <FileText className="w-4 h-4" />
                          Gerar DIMOB {year}
                        </Button>
                      </Can>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {reportHistory.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 p-3 border border-border rounded-xl hover:bg-muted transition-colors group"
                      >
                        <div className="flex items-center gap-4 min-w-0">
                          <span
                            className={clsx(
                              "px-2 py-1 text-micro font-bold rounded-md border min-w-[56px] text-center",
                              REPORT_TAG_COLORS[item.type] || "bg-muted text-foreground border-border",
                            )}
                          >
                            {REPORT_TAG_LABELS[item.type] || item.type}
                          </span>
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold text-foreground dark:text-white truncate">{item.name}</h4>
                            <p className="text-xs text-muted-foreground">{formatDateTime(item.generated_at)}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 text-muted-foreground shrink-0">
                          {item.status === "READY" ? (
                            <CheckCircle2 className="w-4 h-4 text-status-ok" aria-label="Pronto" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-status-critical" aria-label="Com erro" />
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => void handleDownloadReport(item)}
                            disabled={!item.file_url}
                            className="size-9 hover:bg-primary-50 hover:text-primary-600 disabled:opacity-40"
                            title={item.file_url ? "Baixar arquivo" : "Arquivo ainda não gerado"}
                            aria-label={`Baixar ${item.name}`}
                          >
                            <Download className="w-4 h-4" />
                          </Button>
                          <Can permission="fiscal:generate">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setReportToArchive(item)}
                              className="size-9 hover:bg-status-critical-soft hover:text-status-critical"
                              title="Arquivar (sai da listagem; a linha fica para auditoria)"
                              aria-label={`Arquivar ${item.name}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </Can>
                        </div>
                      </div>
                    ))}

                    {hasMoreReports && (
                      <Button
                        variant="outline"
                        className="w-full"
                        onClick={handleLoadMoreReports}
                        loading={loadingMoreReports}
                        loadingText="Carregando..."
                      >
                        Carregar mais ({reportTotal - reportHistory.length} restantes)
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Informes de rendimentos do ano */}
            <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
                <div className="flex items-center gap-3">
                  <Users className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                  <div>
                    <h2 className="text-lg font-bold text-foreground">
                      Informes de Rendimentos — {year}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Um informe por proprietário, com o total bruto, a taxa de administração e o valor líquido do ano
                    </p>
                  </div>
                </div>
                {informes.length > 0 && (
                  <Can permission="fiscal:generate">
                    <Button variant="outline" size="sm" onClick={handleGenerateInformes} loading={generatingInformes}>
                      <RefreshCw className="w-4 h-4" />
                      Regravar informes
                    </Button>
                  </Can>
                )}
              </div>

              {informes.some((informe) => !hasFlowBreakdown(informe)) && (
                <div className="mb-4 flex flex-col gap-2 rounded-xl border border-status-warning/30 bg-status-warning-soft px-4 py-3 text-xs text-status-warning sm:flex-row sm:items-center sm:justify-between">
                  <span className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Há informes gerados antes da separação por locação e venda. Regrave para ver os valores de cada
                      fluxo e a comissão de intermediação de venda.
                    </span>
                  </span>
                  <Can permission="fiscal:generate">
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      onClick={handleGenerateInformes}
                      loading={generatingInformes}
                    >
                      Regravar informes de {year}
                    </Button>
                  </Can>
                </div>
              )}

              {informes.length === 0 ? (
                <div className="text-center py-8">
                  <p className="text-sm text-muted-foreground">Nenhum informe de rendimentos gerado para {year}.</p>
                  <Can permission="fiscal:generate">
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-4"
                      onClick={handleGenerateInformes}
                      loading={generatingInformes}
                    >
                      <DollarSign className="w-4 h-4" />
                      Gerar informes de {year}
                    </Button>
                  </Can>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <ResponsiveTable
                    data={informes}
                    caption="Informes de rendimentos por proprietário"
                    getRowKey={(informe) => informe.id}
                    columns={[
                      { key: "owner", header: "Proprietário", primary: true, cell: (informe) => informe.owner_name || "—" },
                      {
                        key: "rental",
                        header: "Locação",
                        className: "text-right",
                        cell: (informe) => hasFlowBreakdown(informe) ? formatCurrency(informe.rental_gross ?? 0) : <span className="text-muted-foreground">—</span>,
                      },
                      {
                        key: "admin",
                        header: "Taxa adm.",
                        className: "text-right",
                        cell: (informe) => hasFlowBreakdown(informe) ? <span className="text-muted-foreground">{formatCurrency(informe.rental_admin_fee ?? 0)}</span> : <span className="text-muted-foreground">—</span>,
                      },
                      {
                        key: "sale",
                        header: "Vendas",
                        className: "text-right",
                        hideOnMobile: true,
                        cell: (informe) => hasFlowBreakdown(informe) ? <span title={`${informe.sale_count ?? 0} venda(s) no ano`}>{formatCurrency(informe.sale_gross ?? 0)}</span> : <span className="text-muted-foreground">—</span>,
                      },
                      {
                        key: "intermediation",
                        header: "Intermediação",
                        className: "text-right",
                        cell: (informe) => hasFlowBreakdown(informe) ? (
                          <span title={`Locação: ${formatCurrency(informe.rental_intermediation ?? 0)} · Venda: ${formatCurrency(informe.sale_intermediation ?? 0)}`}>
                            {formatCurrency((informe.rental_intermediation ?? 0) + (informe.sale_intermediation ?? 0))}
                          </span>
                        ) : <span className="text-muted-foreground">{formatCurrency(informe.total_intermediation ?? 0)}</span>,
                      },
                      { key: "net", header: "Líquido", className: "text-right", cell: (informe) => <span className="font-bold">{formatCurrency(informe.total_net ?? 0)}</span> },
                      {
                        key: "status",
                        header: "Situação",
                        cell: (informe) => (
                          <span className={clsx(
                            "px-2 py-0.5 text-micro font-bold rounded uppercase tracking-wider",
                            informe.status === "READY" ? "bg-status-ok-soft text-status-ok" : informe.status === "ERROR" ? "bg-status-critical-soft text-status-critical" : "bg-muted text-muted-foreground",
                          )}>
                            {informe.status === "READY" ? "Pronto" : informe.status === "ERROR" ? "Erro" : "Processando"}
                          </span>
                        ),
                      },
                      {
                        key: "download",
                        header: "Informe",
                        className: "text-right",
                        cell: (informe) => (
                          <Button variant="ghost" size="sm" onClick={() => void handleDownloadInforme(informe)} aria-label={`Abrir informe de ${informe.owner_name || informe.owner_id}`}>
                            <Download className="w-4 h-4" /> PDF
                          </Button>
                        ),
                      },
                    ]}
                  />
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <ConfirmDialog
        open={reportToArchive !== null}
        title="Arquivar relatório?"
        description={
          reportToArchive
            ? `"${reportToArchive.name}" sai da listagem do histórico. O arquivo deixa de aparecer, mas o registro permanece para auditoria.`
            : ""
        }
        confirmLabel="Arquivar"
        variant="warning"
        onConfirm={handleArchiveReport}
        onCancel={() => setReportToArchive(null)}
      />
    </div>
  );
}
