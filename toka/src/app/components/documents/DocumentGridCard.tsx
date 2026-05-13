import { useEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import { Document, Page, pdfjs } from "react-pdf";
import { CheckCircle2, Clock, FileText, FileSignature, AlertCircle, X, PenTool, File as FileIcon } from "lucide-react";
import type { ContractDocument, DocumentCategory, DocumentStatus } from "../../context/CRMContext";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  contrato: "Contrato",
  aditivo: "Aditivo",
  laudo: "Laudo",
  vistoria: "Vistoria",
  procuracao: "Procuracao",
  recibo: "Recibo",
  notificacao: "Notificacao",
  outros: "Outros",
};

const STATUS_LABELS: Record<DocumentStatus, { label: string; color: string; icon: JSX.Element }> = {
  rascunho: { label: "Rascunho", color: "bg-muted text-muted-foreground border-border", icon: <FileIcon className="w-3 h-3" /> },
  pendente: { label: "Pendente", color: "bg-status-warning-soft text-status-warning border-status-warning/30", icon: <Clock className="w-3 h-3" /> },
  pendente_assinatura: { label: "Aguardando Assinatura", color: "bg-status-warning-soft text-status-warning border-status-warning/30", icon: <Clock className="w-3 h-3" /> },
  parcialmente_assinado: { label: "Parcialmente Assinado", color: "bg-status-info-soft text-status-info border-status-info/30", icon: <PenTool className="w-3 h-3" /> },
  assinado: { label: "Assinado", color: "bg-status-ok-soft text-status-ok border-status-ok/30", icon: <CheckCircle2 className="w-3 h-3" /> },
  expirado: { label: "Expirado", color: "bg-status-critical-soft text-status-critical border-status-critical/30", icon: <AlertCircle className="w-3 h-3" /> },
  cancelado: { label: "Cancelado", color: "bg-muted text-muted-foreground border-border", icon: <X className="w-3 h-3" /> },
};

function formatSize(bytes: number): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // Treat 0001-01-01 (Go zero value) as "no date".
  if (d.getFullYear() < 1970) return "";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function inferThumbKind(doc: ContractDocument): "pdf" | "image" | "docx" | "none" {
  const ct = (doc.fileType || "").toLowerCase();
  if (ct.includes("pdf")) return "pdf";
  if (ct.startsWith("image/")) return "image";
  if (ct.includes("wordprocessingml") || ct.includes("officedocument")) return "docx";
  if (!doc.fileUrl) return "none";
  const ext = doc.fileUrl.split("?")[0].split(".").pop()?.toLowerCase();
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext && ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return "image";
  return "none";
}

interface Props {
  doc: ContractDocument;
  reference?: string;
  onClick: () => void;
}

/**
 * Card surface for the grid view of the Central de Documentos. Thumbnail
 * is lazy-loaded via IntersectionObserver — PDFs/images don't fetch until
 * the card scrolls near the viewport, so a 50-item grid does not slam the
 * gateway with 50 parallel downloads on mount.
 *
 * DOCX previews are deliberately skipped (SuperDoc init is heavy); we show
 * a category icon as the thumbnail instead — operators recognize the
 * contract layout from the title + badges anyway.
 */
export function DocumentGridCard({ doc, reference, onClick }: Props) {
  const cardRef = useRef<HTMLButtonElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            io.disconnect();
            break;
          }
        }
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  const kind = inferThumbKind(doc);
  const statusCfg = STATUS_LABELS[doc.status] ?? STATUS_LABELS.rascunho;

  return (
    <button
      ref={cardRef}
      onClick={onClick}
      type="button"
      className="group text-left bg-card border border-border rounded-2xl overflow-hidden shadow-sm hover:shadow-md hover:border-primary-300 transition-all flex flex-col"
    >
      <div className="aspect-[4/3] bg-muted relative flex items-center justify-center overflow-hidden">
        {!visible && <ThumbPlaceholder kind={kind} />}
        {visible && kind === "pdf" && doc.fileUrl && (
          <Document
            file={doc.fileUrl}
            loading={<ThumbPlaceholder kind={kind} />}
            error={<ThumbPlaceholder kind={kind} />}
            className="w-full h-full flex items-center justify-center"
          >
            <Page
              pageNumber={1}
              width={260}
              renderTextLayer={false}
              renderAnnotationLayer={false}
              className="pointer-events-none"
            />
          </Document>
        )}
        {visible && kind === "image" && doc.fileUrl && (
          <img src={doc.fileUrl} alt={doc.name} className="max-h-full max-w-full object-contain" loading="lazy" />
        )}
        {visible && (kind === "docx" || kind === "none") && <ThumbPlaceholder kind={kind} />}

        <span
          className={clsx(
            "absolute top-2 right-2 inline-flex items-center gap-1 py-0.5 px-2 rounded-full text-caption font-bold border",
            statusCfg.color,
          )}
        >
          {statusCfg.icon}
          {statusCfg.label}
        </span>
      </div>

      <div className="p-3 flex-1 flex flex-col gap-1">
        <p className="text-sm font-bold text-foreground truncate" title={doc.name}>
          {doc.name}
        </p>
        {reference && (
          <p className="text-xs text-muted-foreground truncate" title={reference}>
            {reference}
          </p>
        )}
        <div className="mt-1 flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1 py-0.5 px-2 rounded-full text-caption font-bold border bg-primary-50 text-primary-700 border-primary-200">
            {CATEGORY_LABELS[doc.category] ?? doc.category}
          </span>
          {(doc.tags ?? []).slice(0, 2).map((t) => (
            <span
              key={t}
              className="inline-flex items-center py-0.5 px-2 rounded-full text-caption font-medium bg-muted text-muted-foreground border border-border"
            >
              {t}
            </span>
          ))}
          {(doc.tags ?? []).length > 2 && (
            <span className="text-caption text-muted-foreground">+{(doc.tags ?? []).length - 2}</span>
          )}
        </div>
        <div className="mt-1 flex items-center justify-between text-caption text-muted-foreground">
          <span>{formatSize(doc.fileSize)}</span>
          <span>{formatDate(doc.uploadDate)}</span>
        </div>
      </div>
    </button>
  );
}

function ThumbPlaceholder({ kind }: { kind: "pdf" | "image" | "docx" | "none" }) {
  const Icon = kind === "pdf" ? FileText : kind === "docx" ? FileSignature : FileIcon;
  return (
    <div className="flex flex-col items-center justify-center gap-2 text-muted-foreground">
      <Icon className="w-10 h-10" />
      <span className="text-xs uppercase tracking-wider">
        {kind === "pdf" ? "PDF" : kind === "docx" ? "DOCX" : kind === "image" ? "Imagem" : "Sem arquivo"}
      </span>
    </div>
  );
}
