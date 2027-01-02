import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../../shared/ui/button";
import { API_URL } from "../services/portal-api";
import { fetchPortalContent } from "../services/portal-content";

interface PDFDownloadButtonProps {
  url: string;
  filename: string;
  label?: string;
  variant?: "default" | "outline" | "ghost" | "secondary";
  size?: "sm" | "default" | "lg" | "icon";
  className?: string;
}

export function PDFDownloadButton({
  url,
  filename,
  label = "Baixar PDF",
  variant = "outline",
  size = "sm",
  className,
}: PDFDownloadButtonProps) {
  const [loading, setLoading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const handleClick = async () => {
    setLoading(true);
    setDownloadError(null);
    try {
      const absoluteUrl = url.startsWith("http") ? url : `${API_URL}${url}`;
      const { blob } = await fetchPortalContent(absoluteUrl);
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const message =
        status === 401
          ? "Sua sessão expirou. Faça login novamente para baixar o PDF."
          : "Não foi possível baixar o PDF.";
      setDownloadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={className?.includes("w-full") ? "flex w-full flex-col items-stretch gap-1" : "inline-flex flex-col items-start gap-1"}>
      <Button
        variant={variant}
        size={size}
        onClick={handleClick}
        disabled={loading}
        aria-busy={loading}
        className={className}
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
        <span className="ml-2">{downloadError ? "Tentar novamente" : label}</span>
      </Button>
      {downloadError && (
        <span role="alert" className="text-caption text-status-critical">
          {downloadError}
        </span>
      )}
    </div>
  );
}

