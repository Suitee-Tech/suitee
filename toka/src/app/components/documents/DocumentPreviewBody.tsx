import { useEffect, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { SuperDocEditor } from "@superdoc-dev/react";
import "@superdoc-dev/react/style.css";
import { FileWarning, Loader2 } from "lucide-react";
import { Button } from "../ui/button";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

type Kind = "pdf" | "image" | "docx" | "unknown";

function inferKind(url: string, fileType?: string | null, fileName?: string): Kind {
  const ct = (fileType || "").toLowerCase();
  if (ct.includes("pdf")) return "pdf";
  if (ct.startsWith("image/")) return "image";
  if (ct.includes("wordprocessingml") || ct.includes("officedocument")) return "docx";

  const candidate = (fileName || url).split("#")[0]?.split("?")[0] || "";
  const ext = candidate.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext && ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "svg"].includes(ext)) return "image";
  return "unknown";
}

interface Props {
  url: string;
  fileType?: string | null;
  fileName?: string;
  /** Optional className passed to the outer container. */
  className?: string;
}

/**
 * Embedded document renderer for the Central de Documentos drawer. Lighter
 * than {@link DocumentViewerDialog}: no zoom/rotate/page-nav chrome, no
 * dialog wrapper — it just renders the file inline so the surrounding panel
 * keeps its own header and footer.
 *
 * Supports PDF (react-pdf), images (<img>), and DOCX (SuperDocEditor in
 * read-only mode). For DOCX we fetch the bytes and convert to File so the
 * SuperDoc widget can mount; the fetch goes through the gateway and reuses
 * the user's session cookie / bearer token via {@link fetch} defaults.
 */
export function DocumentPreviewBody({ url, fileType, fileName, className }: Props) {
  const kind = useMemo(() => inferKind(url, fileType, fileName), [url, fileType, fileName]);

  if (!url) {
    return <EmptyState message="Documento ainda não foi gerado." />;
  }

  return (
    <div className={className ?? "flex-1 min-h-0 overflow-hidden bg-muted rounded-xl"}>
      {kind === "pdf" && <PdfInline url={url} />}
      {kind === "image" && <ImageInline url={url} alt={fileName || "Imagem"} />}
      {kind === "docx" && <DocxInline url={url} fileName={fileName} />}
      {kind === "unknown" && <UnsupportedState />}
    </div>
  );
}

function PdfInline({ url }: { url: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState<number | undefined>(undefined);
  const [numPages, setNumPages] = useState<number | null>(null);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth - 24));
    ro.observe(el);
    setWidth(el.clientWidth - 24);
    return () => ro.disconnect();
  }, []);

  if (errored) return <ErrorState onRetry={() => setErrored(false)} />;

  return (
    <div ref={containerRef} className="h-full overflow-y-auto p-3">
      <Document
        file={url}
        onLoadSuccess={(info) => setNumPages(info.numPages)}
        onLoadError={() => setErrored(true)}
        loading={<LoadingState />}
        error={<ErrorState onRetry={() => setErrored(false)} />}
      >
        {Array.from(new Array(numPages ?? 0), (_, idx) => (
          <Page
            key={idx + 1}
            pageNumber={idx + 1}
            width={width}
            renderTextLayer={false}
            renderAnnotationLayer={false}
            className="mb-3 shadow-sm bg-card"
          />
        ))}
      </Document>
    </div>
  );
}

function ImageInline({ url, alt }: { url: string; alt: string }) {
  const [errored, setErrored] = useState(false);
  if (errored) return <ErrorState onRetry={() => setErrored(false)} />;
  return (
    <div className="h-full flex items-center justify-center p-3">
      <img
        src={url}
        alt={alt}
        onError={() => setErrored(true)}
        className="max-w-full max-h-full object-contain"
      />
    </div>
  );
}

function DocxInline({ url, fileName }: { url: string; fileName?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFile(null);
    setErrored(false);
    (async () => {
      try {
        // credentials: "omit" — presigned Supabase URLs encode auth in the
        // querystring; sending cookies forces the browser to require a
        // non-wildcard CORS header that Supabase doesn't emit, so the
        // request would fail even though the URL itself is valid. Same
        // pattern as DocumentViewerDialog's PDF magic-bytes probe.
        const res = await fetch(url, { credentials: "omit" });
        if (!res.ok) throw new Error(`status ${res.status}`);
        const blob = await res.blob();
        const name = fileName || "documento.docx";
        const f = new File([blob], name, {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });
        if (!cancelled) setFile(f);
      } catch {
        if (!cancelled) setErrored(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [url, fileName]);

  if (errored) return <ErrorState onRetry={() => setErrored(false)} />;
  if (!file) return <LoadingState />;

  return (
    <div className="h-full overflow-hidden">
      <SuperDocEditor
        document={file}
        user={{ name: "Admin", email: "admin@suitee.com" }}
        isInternal={true}
        hideToolbar={true}
      />
    </div>
  );
}

function LoadingState() {
  return (
    <div className="h-full flex items-center justify-center text-muted-foreground gap-2 p-6">
      <Loader2 className="w-4 h-4 animate-spin" />
      <span className="text-sm">Carregando documento…</span>
    </div>
  );
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
      <FileWarning className="w-8 h-8 text-status-warning" />
      <p className="text-sm text-foreground font-medium">Não foi possível carregar o documento.</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        Tentar novamente
      </Button>
    </div>
  );
}

function UnsupportedState() {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-2 p-6 text-center">
      <FileWarning className="w-8 h-8 text-muted-foreground" />
      <p className="text-sm text-foreground font-medium">Pré-visualização indisponível.</p>
      <p className="text-xs text-muted-foreground">Faça download para visualizar este arquivo.</p>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="h-full flex items-center justify-center p-6 text-center">
      <p className="text-sm text-muted-foreground">{message}</p>
    </div>
  );
}
