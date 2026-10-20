import { useEffect, useMemo, useState } from "react";
import { ExternalLink, FileText, Loader2, RotateCw } from "lucide-react";
import type { DocumentDTO } from "../../services/document.service";
import {
  fetchPrivateContent,
  getAccessToken,
  getGatewayOrigin,
  toGatewayUrl,
  withGatewayToken,
} from "../../services/api";
import { cn } from "../../ui/utils";

type FileKind = "pdf" | "image" | "other";

function inferFileKind(fileType: string | undefined, name: string | undefined): FileKind {
  const contentType = (fileType || "").toLowerCase();
  if (contentType.includes("pdf")) return "pdf";
  if (contentType.startsWith("image/")) return "image";
  const clean = (name || "").split("#")[0]?.split("?")[0] || "";
  const extension = clean.split(".").pop()?.toLowerCase();
  if (extension === "pdf") return "pdf";
  if (extension && ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "svg"].includes(extension)) return "image";
  return "other";
}

function isPrivateApiUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, getGatewayOrigin());
    if (parsed.origin !== getGatewayOrigin()) return false;
    if (parsed.pathname.startsWith("/storage/v1/")) return false;
    return parsed.pathname.startsWith("/api/");
  } catch {
    return false;
  }
}

function formatBytes(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Preview inline para o workspace de revisão.
 *
 * Reutiliza a mesma autenticação do DocumentViewerDialog (fetch autenticado
 * para rotas /api/), mas em um iframe/img simples para caber ao lado dos campos.
 */
export function DocumentInlinePreview({ document }: { document: DocumentDTO | null }) {
  // A URL do endpoint privado precisa do token também na query: o download
  // redireciona para o storage e o link "Abrir" (nova aba) não carrega o
  // header Authorization do fetch. Sem isso, o preview/abrir falha mesmo com
  // a sessão válida.
  const effectiveUrl = useMemo(() => {
    if (!document?.file_url) return "";
    const gatewayUrl = toGatewayUrl(document.file_url);
    return withGatewayToken(gatewayUrl, getAccessToken());
  }, [document?.file_url]);
  const [displayUrl, setDisplayUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    if (!effectiveUrl) {
      setDisplayUrl("");
      setLoading(false);
      setError(false);
      return;
    }

    if (!isPrivateApiUrl(effectiveUrl)) {
      setDisplayUrl(effectiveUrl);
      setLoading(false);
      setError(false);
      return;
    }

    setDisplayUrl("");
    setLoading(true);
    setError(false);
    fetchPrivateContent(effectiveUrl)
      .then(({ blob }) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setDisplayUrl(objectUrl);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLoading(false);
        setError(true);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [effectiveUrl, reloadKey]);

  const kind = inferFileKind(document?.file_type, document?.name);
  const openUrl = effectiveUrl;
  const size = formatBytes(document?.file_size);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-none items-center justify-between gap-2 border-b border-border bg-card px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-foreground">{document?.name || "Documento"}</p>
          <p className="text-micro text-muted-foreground">
            {kind === "pdf" ? "PDF" : kind === "image" ? "Imagem" : document?.file_type || "Arquivo"}
            {size ? ` · ${size}` : ""}
          </p>
        </div>
        {openUrl && (
          <a
            href={openUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1 text-caption font-semibold text-primary hover:underline"
          >
            <ExternalLink className="h-3 w-3" /> Abrir
          </a>
        )}
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-muted/30 p-2">
        {!effectiveUrl && (
          <div className="max-w-[240px] text-center">
            <FileText className="mx-auto mb-2 h-8 w-8 text-muted-foreground/60" />
            <p className="text-xs font-medium text-foreground">Arquivo sem URL de visualização</p>
            <p className="mt-1 text-caption text-muted-foreground">
              Abra o documento pela esteira para conferir a evidência.
            </p>
          </div>
        )}

        {effectiveUrl && loading && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando documento…
          </div>
        )}

        {effectiveUrl && error && (
          <div className="max-w-[280px] text-center">
            <FileText className="mx-auto mb-2 h-8 w-8 text-status-critical/60" />
            <p className="text-xs font-medium text-foreground">Não foi possível carregar o documento</p>
            <p className="mt-1 text-caption text-muted-foreground">
              Sua sessão pode ter expirado ou o arquivo não está disponível.
            </p>
            <div className="mt-2 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setReloadKey((key) => key + 1)}
                className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-caption font-semibold text-foreground hover:bg-muted"
              >
                <RotateCw className="h-3 w-3" /> Tentar novamente
              </button>
              {openUrl && (
                <a
                  href={openUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-caption font-semibold text-primary hover:underline"
                >
                  <ExternalLink className="h-3 w-3" /> Abrir
                </a>
              )}
            </div>
          </div>
        )}

        {effectiveUrl && !loading && !error && kind === "pdf" && (
          <iframe
            title={document?.name || "Documento"}
            src={displayUrl}
            className={cn("h-full w-full rounded-md border border-border bg-white", !displayUrl && "hidden")}
          />
        )}

        {effectiveUrl && !loading && !error && kind === "image" && (
          <img
            src={displayUrl}
            alt={document?.name || "Documento"}
            className={cn("max-h-full max-w-full rounded-md object-contain", !displayUrl && "hidden")}
          />
        )}

        {effectiveUrl && !loading && !error && kind === "other" && (
          <div className="max-w-[260px] text-center">
            <FileText className="mx-auto mb-2 h-8 w-8 text-muted-foreground/60" />
            <p className="text-xs font-medium text-foreground">Pré-visualização não disponível</p>
            <p className="mt-1 text-caption text-muted-foreground">
              Este formato não pode ser exibido ao lado dos campos. Use “Abrir” para baixar o arquivo.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
