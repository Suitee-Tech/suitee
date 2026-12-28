import { useState, useCallback, useEffect } from "react";
import { Eye, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../../../shared/ui/button";
import { ClicksignWidget } from "../../../../shared/components/signature/ClicksignWidget";
import { DocumensoSignButton } from "../../../../shared/components/signature/DocumensoSignButton";
import { SignatureStatusBadge } from "../../../../shared/components/signature/SignatureStatusBadge";
import { DocumentViewerDialog } from "../../../../shared/components/DocumentViewerDialog";
import { downloadUrlAsFile } from "../../../../shared/components/signature/useSignedContractDocument";
import { portalService, PortalSignatureView } from "../../services/portal.service";
import { portalRoleLabel } from "../../lib/portalPersona";

export function ClientSignaturePanel({
  dealId,
  userEmail: _userEmail,
  mySignerInfo,
  realtimeNonce,
  hideOtherSigners = false,
}: {
  dealId: string;
  userEmail?: string;
  mySignerInfo: { role?: string; status?: string };
  realtimeNonce?: number;
  /** Oculta a lista duplicada quando a tela pai já renderiza DealSignersList. */
  hideOtherSigners?: boolean;
}) {
  const [view, setView] = useState<PortalSignatureView | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [contractViewerOpen, setContractViewerOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setLoadError(false);
      try {
        const v = await portalService.getDealSignature(dealId);
        if (!cancelled) setView(v);
      } catch {
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [dealId, refreshNonce, realtimeNonce]);

  // A URL do contrato assinado é pré-assinada e vale ~5 minutos: uma aba aberta
  // por mais tempo baixava o XML de "Request has expired" do storage. Antes de
  // abrir ou baixar, o painel relê o view — a consulta gera um link NOVO.
  const loadFreshSignature = useCallback(async (): Promise<PortalSignatureView | null> => {
    try {
      const v = await portalService.getDealSignature(dealId);
      setView(v);
      setLoadError(false);
      return v;
    } catch {
      toast.error("Não foi possível atualizar os dados da assinatura. Tente novamente.");
      return null;
    }
  }, [dealId]);

  const role = view?.my_signer?.role ?? mySignerInfo.role ?? "";
  const myStatus = view?.my_signer?.status ?? mySignerInfo.status ?? "PENDING";
  const signerKey = view?.my_signer?.request_signature_key;
  const signingURL = view?.my_signer?.signing_url ?? "";
  const provider = view?.provider ?? "clicksign";
  const isDocumenso = provider === "documenso";
  const alreadySigned = myStatus === "SIGNED";
  const otherSigners = view?.other_signers ?? [];

  return (
    <div className="bg-card border border-border rounded-xl p-4 shadow-sm">
      <h4 className="text-sm font-bold text-foreground mb-1">Sua Assinatura</h4>
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs text-muted-foreground">Papel: {portalRoleLabel(role)}</span>
        <SignatureStatusBadge kind="signer" size="sm" status={myStatus} />
      </div>

      {loading ? (
        <p className="text-xs text-muted-foreground">Carregando informações da assinatura…</p>
      ) : loadError ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-status-warning/30 bg-status-warning-soft/50 p-3">
          <p className="text-xs text-foreground">
            Não foi possível carregar os dados da assinatura agora.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setRefreshNonce((n) => n + 1)}
            className="shrink-0 bg-card"
          >
            Tentar novamente
          </Button>
        </div>
      ) : !view?.has_envelope ? (
        <p className="text-xs text-muted-foreground">
          O contrato ainda não foi enviado para assinatura. Você será notificado assim que estiver disponível.
        </p>
      ) : alreadySigned ? (
        (() => {
          const pendingOthers = otherSigners.filter((s) => s.status !== "SIGNED");
          const allDone = pendingOthers.length === 0;
          const summary =
            otherSigners.length === 0
              ? "Sua assinatura foi registrada. O contrato foi finalizado."
              : allDone
                ? `Sua assinatura foi registrada. Contrato finalizado (${view.signed_count}/${view.total_count}).`
                : `Sua assinatura foi registrada. Aguardando ${pendingOthers.length} de ${view.total_count} assinatura(s):`;
          return (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">{summary}</p>
              {!hideOtherSigners && otherSigners.length > 0 && (
                <ul className="space-y-1">
                  {otherSigners.map((s) => (
                    <li key={s.signer_id} className="flex items-center justify-between text-xs">
                      <span className="truncate">
                        <span className="font-medium text-foreground">{s.name}</span>
                        {s.role && <span className="text-muted-foreground"> · {portalRoleLabel(s.role)}</span>}
                      </span>
                      <SignatureStatusBadge kind="signer" size="sm" status={s.status} />
                    </li>
                  ))}
                </ul>
              )}
              {view.signed_document_url && (
                <>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const fresca = await loadFreshSignature();
                        if (fresca?.signed_document_url) setContractViewerOpen(true);
                      }}
                      className="inline-flex items-center gap-2 px-3 py-2 bg-card border border-border rounded-xl text-xs font-bold text-foreground hover:bg-muted transition-colors"
                    >
                      <Eye className="w-4 h-4" /> Visualizar contrato assinado
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const fresca = await loadFreshSignature();
                        const url = fresca?.signed_document_url;
                        if (!url) return;
                        const ok = await downloadUrlAsFile(url, "Contrato assinado.pdf");
                        if (!ok) toast.error("Não foi possível baixar o contrato assinado.");
                      }}
                      className="inline-flex items-center gap-2 px-3 py-2 bg-card border border-border rounded-xl text-xs font-bold text-foreground hover:bg-muted transition-colors"
                    >
                      <Download className="w-4 h-4" /> Baixar
                    </button>
                  </div>
                  <DocumentViewerDialog
                    open={contractViewerOpen}
                    onOpenChange={setContractViewerOpen}
                    url={view.signed_document_url}
                    title="Contrato assinado"
                    contentType="application/pdf"
                  />
                </>
              )}
            </div>
          );
        })()
      ) : !signerKey && !signingURL ? (
        <p className="text-xs text-muted-foreground">
          Estamos finalizando a preparação do envelope. Atualize esta página em alguns segundos.
          <Button
            variant="link"
            onClick={() => setRefreshNonce((n) => n + 1)}
            className="ml-2 h-auto p-0 align-baseline text-foreground underline"
          >
            Atualizar agora
          </Button>
        </p>
      ) : (
        <div>
          {otherSigners.length > 0 && (
            <p className="mb-2 text-xs text-muted-foreground">
              Progresso: {view.signed_count} de {view.total_count} assinatura(s).
            </p>
          )}
          {isDocumenso ? (
            signingURL ? (
              <DocumensoSignButton
                signingURL={signingURL}
                onSigned={() => {
                  toast.success("Obrigado! Assim que sua assinatura for confirmada, o status será atualizado.");
                  setRefreshNonce((n) => n + 1);
                }}
              />
            ) : (
              <p className="text-xs text-muted-foreground">
                Preparando o link de assinatura… Aguarde alguns instantes e atualize a página.
                <Button
                  variant="link"
                  onClick={() => setRefreshNonce((n) => n + 1)}
                  className="ml-2 h-auto p-0 align-baseline text-foreground underline"
                >
                  Atualizar agora
                </Button>
              </p>
            )
          ) : signerKey ? (
            <ClicksignWidget
              signerKey={signerKey}
              environment={view.environment === "production" ? "production" : "sandbox"}
              onSigned={() => {
                toast.success("Assinatura registrada! Aguardando os demais signatários.");
                setRefreshNonce((n) => n + 1);
              }}
              onClose={() => setRefreshNonce((n) => n + 1)}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              Estamos finalizando a preparação do envelope. Atualize esta página em alguns segundos.
              <Button
                variant="link"
                onClick={() => setRefreshNonce((n) => n + 1)}
                className="ml-2 h-auto p-0 align-baseline text-foreground underline"
              >
                Atualizar agora
              </Button>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
