import { useEffect, useMemo, useState } from "react";
import { portalService, type PortalTransfer, type PortalTransferStatus } from "../services/portal.service";
import { fetchPortalContent } from "../services/portal-content";
import { toGatewayUrl } from "../../../shared/services/api";

export interface UsePortalRepassesReturn {
  transfers: PortalTransfer[];
  loading: boolean;
  error: string | null;
  statusFilter: "" | PortalTransferStatus;
  setStatusFilter: React.Dispatch<React.SetStateAction<"" | PortalTransferStatus>>;
  yearFilter: number | "";
  setYearFilter: React.Dispatch<React.SetStateAction<number | "">>;
  downloadingId: string | null;
  availableYears: number[];
  handleDownload: (transfer: PortalTransfer) => Promise<void>;
  refetch: () => void;
}

export function usePortalRepasses(): UsePortalRepassesReturn {
  const [transfers, setTransfers] = useState<PortalTransfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"" | PortalTransferStatus>("");
  const [yearFilter, setYearFilter] = useState<number | "">("");
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const availableYears = useMemo(() => {
    const set = new Set<number>();
    set.add(new Date().getFullYear());
    for (const t of transfers) {
      const y = parseInt((t.reference_month || "").slice(0, 4), 10);
      if (Number.isFinite(y)) set.add(y);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [transfers]);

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
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : "Erro ao carregar repasses.";
        setError(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusFilter, yearFilter, reloadKey]);

  const refetch = () => setReloadKey((k) => k + 1);

  const handleDownload = async (transfer: PortalTransfer): Promise<void> => {
    setDownloadingId(transfer.id);
    try {
      const url = toGatewayUrl(portalService.getMyTransferReceiptUrl(transfer.id));
      const { blob } = await fetchPortalContent(url);
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = "repasse-" + transfer.reference_month + "-" + transfer.id.slice(0, 8) + ".pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch {
      setError("Erro ao baixar comprovante.");
    } finally {
      setDownloadingId(null);
    }
  };

  return {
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
  };
}
