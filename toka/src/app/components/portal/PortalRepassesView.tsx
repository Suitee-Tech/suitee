import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, Download, Loader2, Receipt as ReceiptIcon } from "lucide-react";
import { clsx } from "clsx";
import { EmptyState } from "../ui/EmptyState";
import { PortalError, PortalLoading } from "./PortalState";
import { portalService, type PortalTransfer, type PortalTransferStatus } from "../../services/portal.service";
import { PDFDownloadButton } from "../PDFDownloadButton";

export { PortalRepassesView } from "../../../apps/portal/components/PortalRepassesView";

// PortalRepassesView — Issue #457. Tela "Repasses Recebidos" do portal
// do proprietário. Renderizada por PortalFinance quando o usuário tem
// pelo menos um deal com `my_role === "owner"`.
//
// Layout segue o padrão do PortalFinance (cobranças): header com botão
// voltar, filtros como pills, lista cronológica. Cada card mostra
// reference_month, valor bruto, taxa admin, IRRF (other_deductions),
// líquido, status + botão "Baixar comprovante".

function formatCurrencyBRL(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// Converte "YYYY-MM" em "Mai/2025" — o reference_month do backend não
// é uma Date completa, então tratamos como string.
function formatReferenceMonth(yyyymm: string): string {
  const [y, m] = yyyymm.split("-");
  const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const idx = parseInt(m, 10) - 1;
  if (idx >= 0 && idx < 12 && y) return `${months[idx]}/${y}`;
  return yyyymm;
}

const STATUS_LABEL: Record<PortalTransferStatus, { label: string; tone: "warn" | "ok" | "fail" }> = {
  PENDING: { label: "Pendente", tone: "warn" },
  APPROVED: { label: "Aprovado", tone: "warn" },
  PROCESSED: { label: "Recebido", tone: "ok" },
  FAILED: { label: "Falhou", tone: "fail" },
  CANCELLED: { label: "Cancelado", tone: "fail" },
};

function PortalRepassesViewApp() {
  const navigate = useNavigate();
  const [transfers, setTransfers] = useState<PortalTransfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"" | PortalTransferStatus>("");
  const [yearFilter, setYearFilter] = useState<number | "">("");
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Anos disponíveis no filtro: anos com pelo menos um repasse na
  // resposta atual + ano corrente. Reage à lista — assim que filtros
  // mudam, o universo de anos disponíveis é re-computado pelo conjunto
  // visível.
  const availableYears = useMemo(() => {
    const set = new Set<number>();
    set.add(new Date().getFullYear());
    for (const t of transfers) {
      const y = parseInt((t.reference_month || "").slice(0, 4), 10);
      if (Number.isFinite(y)) set.add(y);
    }
    return Array.from(set).sort((a, b) => b - a); // desc, ano atual primeiro
  }, [transfers]);

  // Refetch quando filtros mudam. O backend já aceita status/year via
  // query, então não filtramos client-side novamente — economiza CPU e
  // garante consistência com paginação futura.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    portalService
      .getMyTransfers({
        status: statusFilter || undefined,
        year: typeof yearFilter === "number" ? yearFilter : undefined,
        limit: 100,
      })
      .then((data) => {
        if (cancelled) return;
        setTransfers(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.message || "Erro ao carregar repasses.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusFilter, yearFilter]);

  // Download do PDF: usa fetch via cookies (mesmo padrão de qualquer
  // GET autenticado do portal). Convertemos para Blob e disparamos
  // download via <a download> programaticamente — abrir em nova aba
  // não funciona porque o response é PDF binário sem Content-Disposition
  // garantido para todos os browsers.
  const handleDownload = async (transfer: PortalTransfer) => {
    setDownloadingId(transfer.id);
    try {
      const url = portalService.getMyTransferReceiptUrl(transfer.id);
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `repasse-${transfer.reference_month}-${transfer.id.slice(0, 8)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      setError("Erro ao baixar comprovante.");
    } finally {
      setDownloadingId(null);
    }
  };

  if (loading && transfers.length === 0) {
    return (
      <div className="bg-[#fafafa] min-h-screen">
        <PortalLoading rows={4} />
      </div>
    );
  }

  // Erro com lista vazia — ocupar a tela inteira (sem header padrão pra
  // não esconder o "Tentar novamente").
  if (error && transfers.length === 0) {
    return (
      <div className="bg-[#fafafa] min-h-screen px-5 pt-8">
        <PortalError
          title="Não foi possível carregar"
          description={error}
          onRetry={() => {
            setError(null);
            setLoading(true);
            // Trigger refetch via state ping; effect roda novamente.
            setStatusFilter((s) => s);
          }}
        />
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
      <header className="sticky top-0 z-10 bg-[#fafafa] px-5 pt-8 pb-4 flex items-center gap-4">
        <button
          onClick={() => navigate("/portal")}
          className="w-10 h-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground transition-colors hover:bg-border"
          aria-label="Voltar"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-section font-bold text-foreground tracking-tight">Repasses Recebidos</h1>
      </header>

      {/* Filtros — status pills + dropdown de ano. Layout horizontal
          mantém consistência com a tela de cobranças. */}
      <div className="px-5 mt-2 flex flex-wrap items-center gap-2">
        <button
          onClick={() => setStatusFilter("")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            statusFilter === ""
              ? "bg-[#1f232b] text-white"
              : "bg-card border border-border text-muted-foreground",
          )}
        >
          Todos
        </button>
        <button
          onClick={() => setStatusFilter("PROCESSED")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            statusFilter === "PROCESSED"
              ? "bg-[#1f232b] text-white"
              : "bg-card border border-border text-muted-foreground",
          )}
        >
          Recebidos
        </button>
        <button
          onClick={() => setStatusFilter("PENDING")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            statusFilter === "PENDING"
              ? "bg-[#1f232b] text-white"
              : "bg-card border border-border text-muted-foreground",
          )}
        >
          Pendentes
        </button>
        <select
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value ? Number(e.target.value) : "")}
          className="ml-auto px-3 py-2 rounded-full bg-card border border-border text-sm font-medium text-muted-foreground"
          aria-label="Filtrar por ano"
        >
          <option value="">Todos os anos</option>
          {availableYears.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>

      {/* Summary card — total líquido recebido no filtro corrente.
          Ajuda o owner ter visão imediata sem somar mentalmente. */}
      {transfers.length > 0 && (
        <section className="px-5 mt-4">
          <SummaryCard transfers={transfers} />
        </section>
      )}

      {/* Lista de repasses */}
      <section className="px-5 mt-6 space-y-4">
        {loading && transfers.length > 0 && (
          <div className="text-center py-2 text-caption text-muted-foreground inline-flex items-center gap-2 justify-center w-full">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Atualizando…
          </div>
        )}

        {!loading && transfers.length === 0 && (
          <div className="mt-8">
            <EmptyState
              icon={ReceiptIcon}
              title="Nenhum repasse encontrado"
              message={
                statusFilter || yearFilter
                  ? "Nenhum repasse para os filtros selecionados."
                  : "Você ainda não recebeu repasses. Eles aparecerão aqui após o primeiro processamento."
              }
            />
          </div>
        )}

        {transfers.map((t) => (
          <TransferCard
            key={t.id}
            transfer={t}
            downloading={downloadingId === t.id}
            onDownload={() => handleDownload(t)}
          />
        ))}
      </section>

      <div className="h-4" />
    </div>
  );
}

// ─────────────────────────── Summary card ──────────────────────────

function SummaryCard({ transfers }: { transfers: PortalTransfer[] }) {
  // Soma só os PROCESSED — pendentes ainda não caíram na conta. O
  // título reflete isso ("Recebido"), evitando inflar a impressão de
  // saldo.
  const totals = useMemo(() => {
    let processed = 0;
    let processedCount = 0;
    let pending = 0;
    let pendingCount = 0;
    for (const t of transfers) {
      if (t.status === "PROCESSED") {
        processed += t.net_amount;
        processedCount++;
      } else if (t.status === "PENDING" || t.status === "APPROVED") {
        pending += t.net_amount;
        pendingCount++;
      }
    }
    return { processed, processedCount, pending, pendingCount };
  }, [transfers]);

  return (
    <div className="bg-[#1f232b] rounded-3xl p-6 shadow-md text-white">
      <p className="text-label text-muted-foreground/70 font-medium mb-1">Total recebido (filtro atual)</p>
      <h2 className="text-[36px] font-bold tracking-tight leading-tight mb-1">{formatCurrencyBRL(totals.processed)}</h2>
      <p className="text-sm text-muted-foreground/70">
        {totals.processedCount} repasse{totals.processedCount === 1 ? "" : "s"} processado
        {totals.processedCount === 1 ? "" : "s"}
        {totals.pendingCount > 0 && (
          <>
            {" · "}
            <span className="text-status-warning">
              {formatCurrencyBRL(totals.pending)} pendente em {totals.pendingCount} repasse{totals.pendingCount === 1 ? "" : "s"}
            </span>
          </>
        )}
      </p>
    </div>
  );
}

// ─────────────────────────── Transfer card ─────────────────────────

interface TransferCardProps {
  transfer: PortalTransfer;
  downloading: boolean;
  onDownload: () => void;
}

function TransferCard({ transfer, downloading, onDownload }: TransferCardProps) {
  const statusCfg = STATUS_LABEL[transfer.status] || { label: transfer.status, tone: "warn" as const };
  const statusClass = {
    ok: "bg-status-ok-soft text-status-ok",
    warn: "bg-status-warning-soft text-status-warning",
    fail: "bg-status-critical-soft text-status-critical",
  }[statusCfg.tone];

  return (
    <div className="bg-card border border-border rounded-3xl p-5 shadow-sm">
      <div className="flex items-start justify-between mb-3">
        <div>
          <h3 className="text-title font-bold text-foreground">{formatReferenceMonth(transfer.reference_month)}</h3>
          {transfer.processed_at && (
            <p className="text-label text-muted-foreground mt-0.5">
              Processado em {new Date(transfer.processed_at).toLocaleDateString("pt-BR")}
            </p>
          )}
        </div>
        <span className={clsx("px-2.5 py-1 rounded-md text-caption font-semibold tracking-wide", statusClass)}>
          {statusCfg.label}
        </span>
      </div>

      {/* Net amount em destaque + breakdown abaixo */}
      <p className="text-[24px] font-bold text-foreground">{formatCurrencyBRL(transfer.net_amount)}</p>
      <p className="text-caption text-muted-foreground mb-3">Valor líquido</p>

      <dl className="grid grid-cols-2 gap-2 text-caption mb-4">
        <BreakdownRow label="Aluguel bruto" value={transfer.gross_rent} positive />
        <BreakdownRow label={`Taxa adm (${transfer.admin_fee_percent.toFixed(1)}%)`} value={-transfer.admin_fee_amount} />
        {transfer.maintenance_deductions > 0 && (
          <BreakdownRow label="Manutenções" value={-transfer.maintenance_deductions} />
        )}
        {transfer.other_deductions > 0 && (
          <BreakdownRow label="Outras deduções" value={-transfer.other_deductions} />
        )}
      </dl>

      {/* Download — disponível pra qualquer status; backend que decide
          se o comprovante já existe (e responde 404 se ainda não). */}
      <div className="space-y-2">
        <button
          onClick={onDownload}
          disabled={downloading}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-card border border-border hover:bg-muted text-sm font-bold text-foreground disabled:opacity-50 transition-colors"
        >
          {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          Baixar comprovante PDF
        </button>
        {/* Phase 6 — demonstrativo mensal consolidado: agrega todos os
            repasses do account no mês de referência. Útil para o owner
            que tem múltiplos imóveis. */}
        {transfer.reference_month && (() => {
          const [y, m] = transfer.reference_month.split('-');
          if (!y || !m) return null;
          return (
            <PDFDownloadButton
              url={`/client-portal/owner-statements?year=${y}&month=${parseInt(m, 10)}&format=pdf`}
              filename={`demonstrativo-${transfer.reference_month}.pdf`}
              label={`Demonstrativo de ${formatReferenceMonth(transfer.reference_month)}`}
              variant="outline"
              size="sm"
              className="w-full"
            />
          );
        })()}
      </div>
    </div>
  );
}

function BreakdownRow({ label, value, positive }: { label: string; value: number; positive?: boolean }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={clsx("text-right font-medium tabular-nums", positive ? "text-status-ok" : "text-foreground")}>
        {value < 0 ? "-" : ""}
        {formatCurrencyBRL(Math.abs(value))}
      </dd>
    </>
  );
}

void PortalRepassesViewApp;
