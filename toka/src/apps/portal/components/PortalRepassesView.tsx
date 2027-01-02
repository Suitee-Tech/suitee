import type { ReactNode } from "react";
import { Loader2, Receipt as ReceiptIcon } from "lucide-react";
import { clsx } from "clsx";
import { NativeSelect } from "../../../shared/ui/native-select";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { PortalError, PortalLoading } from "./PortalState";
import { PortalPage } from "../shell/PortalPage";
import { PortalPageHeader } from "../shell/PortalPageHeader";
import { usePortalRepasses } from "../hooks/usePortalRepasses";
import { SummaryCard } from "./repasses/SummaryCard";
import { TransferCard } from "./repasses/TransferCard";

export function PortalRepassesView({
  title = "Repasses recebidos",
  backTo = "/portal",
  headerExtra,
}: { title?: string; backTo?: string; headerExtra?: ReactNode } = {}) {
  const {
    transfers,
    loading,
    error,
    statusFilter,
    setStatusFilter,
    yearFilter,
    setYearFilter,
    downloadingId,
    availableYears,
    handleDownload,
    refetch,
  } = usePortalRepasses();

  if (loading && transfers.length === 0) {
    return (
      <PortalPage>
        <PortalPageHeader title={title} backTo={backTo} />
        {headerExtra}
        <PortalLoading rows={4} />
      </PortalPage>
    );
  }

  if (error && transfers.length === 0) {
    return (
      <PortalPage>
        <PortalPageHeader title={title} backTo={backTo} />
        {headerExtra}
        <div className="px-5 pt-4">
          <PortalError
            title="Não foi possível carregar"
            description={error}
            onRetry={refetch}
          />
        </div>
      </PortalPage>
    );
  }

  return (
    <PortalPage>
      <PortalPageHeader title={title} backTo={backTo} />

      {headerExtra}

      <div className="px-5 mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={statusFilter === ""}
          onClick={() => setStatusFilter("")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            statusFilter === "" ? "bg-primary text-primary-foreground" : "bg-card border border-border text-muted-foreground",
          )}
        >
          Todos
        </button>
        <button
          type="button"
          aria-pressed={statusFilter === "PROCESSED"}
          onClick={() => setStatusFilter("PROCESSED")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            statusFilter === "PROCESSED"
              ? "bg-primary text-primary-foreground"
              : "bg-card border border-border text-muted-foreground",
          )}
        >
          Recebidos
        </button>
        <button
          type="button"
          aria-pressed={statusFilter === "PENDING,APPROVED"}
          onClick={() => setStatusFilter("PENDING,APPROVED")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            statusFilter === "PENDING,APPROVED" ? "bg-primary text-primary-foreground" : "bg-card border border-border text-muted-foreground",
          )}
        >
          Pendentes
        </button>
        <NativeSelect
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value ? Number(e.target.value) : "")}
          className="ml-auto rounded-full font-medium text-muted-foreground"
          aria-label="Filtrar por ano"
        >
          <option value="">Todos os anos</option>
          {availableYears.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </NativeSelect>
      </div>

      {error && transfers.length > 0 && (
        <div className="px-5 mt-4">
          <PortalError
            title="Falha ao atualizar"
            description={error}
            onRetry={refetch}
          />
        </div>
      )}

      {transfers.length > 0 && (
        <section className="px-5 mt-4">
          <SummaryCard transfers={transfers} />
        </section>
      )}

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
    </PortalPage>
  );
}
