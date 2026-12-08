import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  AlertCircle,
  CheckCircle2,
  FileCheck2,
  Hash,
  Search,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SignatureStatusBadge } from "../components/signature/SignatureStatusBadge";
import {
  fetchPublicSignatureVerification,
  normalizeVerificationCode,
  SignatureVerificationError,
  type PublicSignatureVerificationDTO,
} from "../services/signatureVerification.service";

const SIGNER_ROLE_LABELS: Record<string, string> = {
  sign: "Signatário",
  witness: "Testemunha",
  buyer: "Comprador",
  owner: "Proprietário",
  tenant: "Locatário",
  guarantor: "Fiador(a)",
};

function formatDateTimeBR(value?: string): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(d);
}

/**
 * Página pública de verificação de autenticidade de assinatura eletrônica (`/verify/:contractId`),
 * acessada pelo link e QR code impressos no certificado dos contratos assinados.
 */
export function VerifySignature() {
  const { contractId = "" } = useParams<{ contractId?: string }>();
  const navigate = useNavigate();
  const [lookupInput, setLookupInput] = useState(contractId);
  const [data, setData] = useState<PublicSignatureVerificationDTO | null>(null);
  const [loading, setLoading] = useState(Boolean(contractId));
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    const normalized = normalizeVerificationCode(contractId);
    setLookupInput(normalized || contractId);
    if (!normalized) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    if (normalized !== contractId) {
      navigate(`/verify/${encodeURIComponent(normalized)}`, { replace: true });
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchPublicSignatureVerification(normalized, controller.signal)
      .then((res) => {
        setData(res);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setData(null);
        setError(
          err instanceof SignatureVerificationError
            ? err.message
            : "Não foi possível validar o certificado neste momento.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [contractId, navigate, retryNonce]);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeVerificationCode(lookupInput);
    if (!cleaned) return;
    navigate(`/verify/${encodeURIComponent(cleaned)}`);
  };

  const docKindLabel = data?.kind === "distrato" ? "Distrato" : "Contrato";

  return (
    <div className="min-h-screen bg-muted/60 text-foreground flex flex-col">
      <header className="border-b border-border bg-card">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="size-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground truncate">Suitee Sign</p>
              <p className="text-xs text-muted-foreground truncate">
                Verificação pública de autenticidade
              </p>
            </div>
          </div>
          <Link
            to="/login"
            className="text-xs font-semibold text-primary hover:underline whitespace-nowrap"
          >
            Acessar plataforma
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <section className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-foreground">
              Consultar certificado de assinatura
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              Informe ou acesse o código do contrato impresso no certificado do PDF para conferir a integridade das assinaturas.
            </p>
          </div>
          <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2">
            <label htmlFor="verify-contract-id" className="sr-only">
              Código do contrato
            </label>
            <Input
              id="verify-contract-id"
              value={lookupInput}
              onChange={(e) => setLookupInput(e.target.value)}
              placeholder="Ex.: 6b46de4a-c848-4a06-bf26-5110fd61d49a"
              className="font-mono text-xs sm:text-sm"
            />
            <Button type="submit" disabled={!lookupInput.trim()} className="shrink-0">
              <Search className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Verificar
            </Button>
          </form>
        </section>

        {loading && (
          <section
            role="status"
            className="bg-card border border-border rounded-2xl p-8 text-center shadow-sm"
          >
            <p className="text-sm text-muted-foreground">
              Validando registro do certificado…
            </p>
          </section>
        )}

        {!loading && error && (
          <section
            role="alert"
            className="bg-card border border-destructive/30 rounded-2xl p-6 shadow-sm space-y-3"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-foreground">Certificado não validado</h2>
                <p className="text-sm text-muted-foreground">{error}</p>
              </div>
            </div>
            {contractId && (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRetryNonce((n) => n + 1)}
                >
                  Tentar novamente
                </Button>
              </div>
            )}
          </section>
        )}

        {!loading && data && (
          <section className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-sm space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-border">
              <div className="flex items-start gap-3">
                {data.verified ? (
                  <span className="size-10 rounded-xl bg-status-ok-soft text-status-ok flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                  </span>
                ) : (
                  <span className="size-10 rounded-xl bg-muted text-muted-foreground flex items-center justify-center shrink-0">
                    <FileCheck2 className="w-5 h-5" aria-hidden="true" />
                  </span>
                )}
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    {data.verified
                      ? "Documento assinado e autêntico"
                      : `${docKindLabel} com assinatura em andamento`}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {docKindLabel} · Código{" "}
                    <span className="font-mono text-foreground">{data.contract_id}</span>
                  </p>
                </div>
              </div>
              <SignatureStatusBadge kind="envelope" status={data.status} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="rounded-xl bg-muted/60 p-3">
                <p className="text-muted-foreground font-medium">Envelope</p>
                <p className="font-mono font-semibold text-foreground mt-1 break-all">
                  {data.envelope_id}
                </p>
              </div>
              <div className="rounded-xl bg-muted/60 p-3">
                <p className="text-muted-foreground font-medium">Emitido em</p>
                <p className="font-semibold text-foreground mt-1">
                  {formatDateTimeBR(data.created_at)}
                </p>
              </div>
              <div className="rounded-xl bg-muted/60 p-3">
                <p className="text-muted-foreground font-medium">Conclusão das assinaturas</p>
                <p className="font-semibold text-foreground mt-1">
                  {data.completed_at ? formatDateTimeBR(data.completed_at) : "Pendente"}
                </p>
              </div>
            </div>

            {data.documents.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5" aria-hidden="true" />
                  Integridade criptográfica (SHA-256)
                </h3>
                <ul className="space-y-2">
                  {data.documents.map((doc, idx) => (
                    <li
                      key={`${doc.filename ?? "doc"}-${idx}`}
                      className="rounded-xl border border-border bg-muted/30 p-3 text-xs space-y-1"
                    >
                      <p className="font-semibold text-foreground">
                        {doc.filename || `Documento ${idx + 1}`}
                      </p>
                      <p className="font-mono text-muted-foreground break-all">
                        {doc.sha256 || "Hash indisponível"}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Signatários ({data.signers.length})
              </h3>
              <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                {data.signers.map((signer, idx) => (
                  <li
                    key={`${signer.name}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 bg-card px-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground truncate">{signer.name}</p>
                      <p className="text-muted-foreground mt-0.5">
                        {SIGNER_ROLE_LABELS[signer.role] ?? signer.role}
                        {signer.email_hint ? ` · ${signer.email_hint}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      {signer.signed_at && (
                        <span className="text-muted-foreground">
                          {formatDateTimeBR(signer.signed_at)}
                        </span>
                      )}
                      <SignatureStatusBadge kind="signer" size="sm" status={signer.status} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <p className="text-caption text-muted-foreground pt-2 border-t border-border">
              Validade jurídica conforme a Lei nº 14.063/2020 e MP nº 2.200-2/2001. Para proteção de privacidade, dados pessoais completos e anexos não são exibidos na consulta pública.
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
