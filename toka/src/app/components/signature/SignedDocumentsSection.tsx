import { useEffect, useMemo, useState } from "react";
import { Download, ExternalLink, FileCheck, FileText, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { DocumentViewerDialog } from "../DocumentViewerDialog";
import { contractService, type SignedFileResponse } from "../../services/contract.service";
import { signatureService } from "../../services/signature.service";
import type { Contract, SignatureEnvelope, SignatureEnvelopeDocument } from "../../types";

interface Props {
  contract: Contract | null;
}

interface ViewerState {
  url: string;
  title: string;
}

/**
 * SignedDocumentsSection — surfaces the actual PDF(s) that came back from
 * Clicksign after every signer concluded. Renders nothing while the
 * contract is still pre-signature; once the contract flips to SIGNED, the
 * operator sees the contract's signed PDF plus any attachment that rode
 * along on the same envelope.
 *
 * The "Visualizar" button hits `GET /contracts/:id/signed-file` and opens
 * the URL in `DocumentViewerDialog`. The endpoint prefers the persisted
 * MinIO copy (durable) and falls back to the Clicksign URL during the
 * brief window before PersistSignedContractPDF finishes — that's
 * abstracted away from the UI here.
 */
export function SignedDocumentsSection({ contract }: Props) {
  const [envelope, setEnvelope] = useState<SignatureEnvelope | null>(null);
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [viewer, setViewer] = useState<ViewerState | null>(null);

  const contractIsSigned = (contract?.status ?? "").toString().toUpperCase() === "SIGNED";

  useEffect(() => {
    if (!contractIsSigned || !contract?.id) {
      setEnvelope(null);
      return;
    }
    let cancelled = false;
    signatureService
      .getByContract(contract.id)
      .then((env) => {
        if (!cancelled) setEnvelope(env);
      })
      .catch(() => {
        if (!cancelled) setEnvelope(null);
      });
    return () => {
      cancelled = true;
    };
  }, [contract?.id, contractIsSigned]);

  // Documents to surface: main contract first (always present when SIGNED),
  // then every attachment from the envelope. Falls back to a single contract
  // entry when the envelope hasn't been loaded yet so the section never
  // renders empty when the contract is genuinely signed.
  const documents = useMemo(() => {
    if (!contractIsSigned || !contract) return [];
    const docs = envelope?.documents ?? (envelope?.document ? [envelope.document] : []);
    if (docs.length === 0) {
      return [
        {
          filename: defaultContractFilename(contract),
          isPrimary: true,
          envelopeDoc: undefined as SignatureEnvelopeDocument | undefined,
        },
      ];
    }
    return docs.map((d, idx) => ({
      filename: d.filename || (idx === 0 ? defaultContractFilename(contract) : `Anexo ${idx}`),
      isPrimary: idx === 0,
      envelopeDoc: d,
    }));
  }, [contract, contractIsSigned, envelope]);

  if (!contractIsSigned || !contract) {
    return null;
  }

  const handleOpen = async (filename: string) => {
    if (!contract.id || loadingUrl) return;
    setLoadingUrl(true);
    try {
      const resp = await contractService.getSignedFileUrl(contract.id);
      // Only the backend-resolved URL is usable — it is a presigned URL from
      // our own storage. The raw Clicksign URL on the contract is NOT
      // browser-loadable (its S3 bucket has no CORS for the app origin), so
      // it is deliberately not used as a fallback.
      const url = resp?.url;
      if (!url) {
        toast.error("URL do PDF assinado ainda não disponível. Tente novamente em alguns segundos.");
        return;
      }
      setViewer({ url, title: filename });
    } catch {
      toast.error("Não foi possível abrir o documento assinado.");
    } finally {
      setLoadingUrl(false);
    }
  };

  // Baixar passa por `/contracts/:id/signed-file` (mesmo endpoint do
  // Visualizar) e força o download via Blob. Razão: presigned URLs do
  // MinIO em <a href> abrem inline no navegador em vez de baixar, e a
  // URL bruta em contract.signed_document_url pode apontar para o DOCX
  // em alguns payloads da Clicksign — passando pelo backend ficamos
  // com o PDF persistido como única fonte de verdade.
  const handleDownload = async (filename: string) => {
    if (!contract.id || downloading) return;
    setDownloading(true);
    try {
      const resp = await contractService.getSignedFileUrl(contract.id);
      const url = resp?.url;
      if (!url) {
        toast.error("PDF assinado ainda não disponível. Tente novamente em alguns segundos.");
        return;
      }
      const fetched = await fetch(url, { credentials: "omit" });
      if (!fetched.ok) throw new Error(`status ${fetched.status}`);
      const blob = await fetched.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = filename.toLowerCase().endsWith(".pdf") ? filename : `${filename}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      toast.error("Não foi possível baixar o documento assinado.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="bg-card p-5 rounded-2xl border border-status-ok/30 shadow-sm">
      <header className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-status-ok-soft">
            <ShieldCheck className="w-4 h-4 text-status-ok" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Documentos assinados pelas partes</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              PDF final emitido pela Clicksign — inclui as assinaturas, evidências de autenticação e log de auditoria.
            </p>
          </div>
        </div>
        <Badge variant="success">
          {documents.length} arquivo{documents.length === 1 ? "" : "s"}
        </Badge>
      </header>

      <ul className="space-y-2">
        {documents.map((d, idx) => (
          <li
            key={`${d.envelopeDoc?.clicksign_document_key ?? "primary"}-${idx}`}
            className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3 py-2.5"
          >
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-foreground truncate">{d.filename}</div>
                <div className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5 flex-wrap">
                  {d.isPrimary ? (
                    <Badge variant="outline" className="font-medium">Contrato principal</Badge>
                  ) : (
                    <Badge variant="outline" className="font-medium">Anexo</Badge>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <FileCheck className="w-3 h-3" />
                    Assinado
                  </span>
                  {typeof d.envelopeDoc?.size_bytes === "number" && d.envelopeDoc.size_bytes > 0 && (
                    <span>{formatFileSize(d.envelopeDoc.size_bytes)}</span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {/* Anexos (non-primary) don't have a dedicated signed URL on
                  contract.signed_document_url today — only the main doc.
                  Disable them with a hint until per-doc signed URLs land. */}
              <Button
                variant="outline"
                size="sm"
                disabled={loadingUrl || !d.isPrimary}
                onClick={() => handleOpen(d.filename)}
                title={d.isPrimary ? "Abrir o PDF assinado" : "Anexo signed-URL ainda não exposto pelo envelope"}
              >
                {loadingUrl && d.isPrimary ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ExternalLink className="w-3.5 h-3.5" />
                )}
                Visualizar
              </Button>
              {d.isPrimary && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={downloading}
                  onClick={() => handleDownload(d.filename)}
                  title="Baixar o PDF assinado"
                >
                  {downloading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  Baixar
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>

      {viewer && (
        <DocumentViewerDialog
          open={!!viewer}
          onOpenChange={(o) => !o && setViewer(null)}
          url={viewer.url}
          title={viewer.title}
          contentType="application/pdf"
        />
      )}
    </div>
  );
}

function defaultContractFilename(c: Contract): string {
  return `Contrato ${c.display_id ?? c.id}.pdf`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
