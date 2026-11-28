import { useEffect, useMemo, useState } from "react";
import { portalService, type PortalInforme } from "../services/portal.service";

export interface UsePortalInformeRendimentosReturn {
  informes: PortalInforme[];
  loading: boolean;
  error: string | null;
  yearFilter: number | "";
  setYearFilter: React.Dispatch<React.SetStateAction<number | "">>;
  availableYears: number[];
  downloadingId: string | null;
  handleDownload: (informe: PortalInforme) => Promise<void>;
  retry: () => void;
}

export function usePortalInformeRendimentos(): UsePortalInformeRendimentosReturn {
  const [informes, setInformes] = useState<PortalInforme[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [yearFilter, setYearFilter] = useState<number | "">("");
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const availableYears = useMemo(() => {
    const set = new Set<number>();
    set.add(new Date().getFullYear() - 1);
    for (const inf of informes) {
      if (Number.isFinite(inf.year)) set.add(inf.year);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [informes]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    portalService
      .getMyInformes(typeof yearFilter === "number" ? yearFilter : undefined)
      .then((data) => {
        if (cancelled) return;
        setInformes(Array.isArray(data) ? data : []);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Erro ao carregar informes.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [yearFilter]);

  const handleDownload = async (informe: PortalInforme): Promise<void> => {
    setDownloadingId(informe.id);
    try {
      const url = portalService.getMyInformePdfUrl(informe.id);
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) {
        throw new Error("HTTP " + String(res.status));
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = "informe-rendimentos-" + String(informe.year) + ".pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (error: unknown) {
      setError(
        error instanceof Error ? error.message : "Erro ao baixar o informe.",
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const retry = () => {
    setError(null);
    setLoading(true);
    setYearFilter((y) => y);
  };

  return {
    informes,
    loading,
    error,
    yearFilter,
    setYearFilter,
    availableYears,
    downloadingId,
    handleDownload,
    retry,
  };
}
