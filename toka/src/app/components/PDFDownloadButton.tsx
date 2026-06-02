export { PDFDownloadButton } from "../../apps/portal/components/PDFDownloadButton";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { API_URL as ADMIN_API_URL, getAccessToken } from "../services/api";
import { API_URL as PORTAL_API_URL, getPortalAccessToken } from "../services/portal-api";

interface PDFDownloadButtonProps {
  /** Caminho relativo a partir de /api/v1 (ex.: `/charges/abc/receipt`) ou URL absoluta. */
  url: string;
  filename: string;
  label?: string;
  variant?: 'default' | 'outline' | 'ghost' | 'secondary';
  size?: 'sm' | 'default' | 'lg' | 'icon';
  className?: string;
}

/**
 * Botão universal que baixa um PDF protegido por JWT.
 * Faz fetch com Authorization, converte em blob e dispara download.
 * Mesmo padrão usado em PortalInformeRendimentos.handleDownload.
 */
function PDFDownloadButtonApp({
  url,
  filename,
  label = "Baixar PDF",
  variant = "outline",
  size = "sm",
  className,
}: PDFDownloadButtonProps) {
  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    setLoading(true);
    try {
      const isPortal = typeof window !== "undefined" && window.location.pathname.startsWith("/portal");
      const token = isPortal ? (getPortalAccessToken() ?? "") : (getAccessToken() ?? "");
      const baseUrl = isPortal ? PORTAL_API_URL : ADMIN_API_URL;
      const absoluteUrl = url.startsWith('http') ? url : `${baseUrl}${url}`;
      const res = await fetch(absoluteUrl, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/pdf",
        },
      });
      if (!res.ok) {
        if (res.status === 401) {
          throw new Error("UNAUTHORIZED");
        }
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      console.error("PDF download failed", err);
      const message =
        err instanceof Error && err.message === "UNAUTHORIZED"
          ? "Sua sessão expirou. Faça login novamente para baixar o PDF."
          : "Não foi possível baixar o PDF.";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button variant={variant} size={size} onClick={handleClick} disabled={loading} className={className}>
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
      <span className="ml-2">{label}</span>
    </Button>
  );
}

void PDFDownloadButtonApp;
