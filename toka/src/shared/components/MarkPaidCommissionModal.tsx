import { useState, type FormEvent } from "react";
import { CheckCircle2, FileCheck2, Link2, Paperclip, Upload } from "lucide-react";
import { toast } from "sonner";

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetTitle } from "../ui/sheet";
import { Button } from "../ui/button";
import { proofService } from "../services/proof.service";

interface MarkPaidCommissionPayload {
  proof_url?: string;
  note?: string;
}

export type MarkPaidCommissionMode = "mark-paid" | "attach-proof";
const MAX_PROOF_SIZE_BYTES = 20 * 1024 * 1024;

interface MarkPaidCommissionModalProps {
  mode?: MarkPaidCommissionMode;
  commissionId: string;
  brokerLabel?: string;
  netAmount?: number;
  onClose: () => void;
  onSave: (commissionId: string, data: MarkPaidCommissionPayload) => Promise<void>;
}

const isLikelyURL = (value: string) => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

export function MarkPaidCommissionModal({
  mode = "mark-paid",
  commissionId,
  brokerLabel,
  netAmount,
  onClose,
  onSave,
}: MarkPaidCommissionModalProps) {
  const attachingProof = mode === "attach-proof";
  const [form, setForm] = useState<{ proof_url: string; note: string }>({ proof_url: "", note: "" });
  const [file, setFile] = useState<File | null>(null);
  const [uploadedProof, setUploadedProof] = useState<{ file: File; url: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const proofInvalid = Boolean(touched.proof_url && !isLikelyURL(form.proof_url));
  const proofMissing = Boolean(attachingProof && touched.proof_url && !file && !form.proof_url.trim());

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const typedProofURL = form.proof_url.trim();

    if (typedProofURL && !isLikelyURL(typedProofURL)) {
      setTouched((previous) => ({ ...previous, proof_url: true }));
      toast.error("URL de comprovante inválida.");
      return;
    }
    if (attachingProof && !file && !typedProofURL) {
      setTouched((previous) => ({ ...previous, proof_url: true }));
      toast.error("Anexe um arquivo ou informe a URL do comprovante.");
      return;
    }

    setSaving(true);
    setSubmitError(null);
    try {
      let proofURL = typedProofURL || undefined;
      if (file) {
        if (uploadedProof?.file === file) {
          proofURL = uploadedProof.url;
        } else {
          setUploading(true);
          const uploaded = await proofService.upload(file, "commission");
          proofURL = uploaded.url;
          setUploadedProof({ file, url: uploaded.url });
        }
      }
      await onSave(commissionId, {
        proof_url: proofURL,
        note: form.note.trim() || undefined,
      });
      onClose();
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      const message =
        status && status >= 500
          ? "O armazenamento de comprovantes está temporariamente indisponível. O arquivo selecionado foi mantido; tente novamente."
          : attachingProof
            ? "Não foi possível anexar o comprovante. O arquivo selecionado foi mantido; tente novamente."
            : "Não foi possível confirmar o pagamento. Revise os dados e tente novamente.";
      setSubmitError(message);
      toast.error(message);
    } finally {
      setUploading(false);
      setSaving(false);
    }
  };

  return (
    <Sheet open onOpenChange={(next) => { if (!next && !saving) onClose(); }}>
      <SheetContent side="right" expandable className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <div className="flex items-center gap-3 border-b border-border bg-muted/50 px-6 py-4 pr-20">
          <div className="rounded-xl bg-status-ok-soft p-2">
            {attachingProof ? <Paperclip className="h-5 w-5 text-status-ok" /> : <CheckCircle2 className="h-5 w-5 text-status-ok" />}
          </div>
          <div className="min-w-0">
            <SheetTitle className="text-lg font-bold text-foreground">
              {attachingProof ? "Resolver: comprovante ausente" : "Marcar comissão como paga"}
            </SheetTitle>
            <SheetDescription className="truncate text-xs">
              {brokerLabel ? `Comissão de ${brokerLabel}` : "Pagamento da comissão"}
              {netAmount !== undefined && ` · líquido ${netAmount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`}
            </SheetDescription>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto p-6">
            {attachingProof && (
              <div className="rounded-xl border border-status-warning/30 bg-status-warning-soft p-4 text-sm">
                <p className="font-bold text-foreground">Por que esta correção é necessária?</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  A comissão já está paga, mas a evidência do pagamento não foi registrada. O comprovante encerra a pendência sem alterar o valor ou a data da baixa.
                </p>
              </div>
            )}

            <div>
              <label className="mb-1.5 flex items-center gap-1 text-sm font-bold text-foreground" htmlFor="commission-proof-file">
                <Upload className="h-3.5 w-3.5 text-muted-foreground" /> Arquivo do comprovante {attachingProof && "*"}
              </label>
              <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/30 px-4 py-4 text-center transition-colors hover:border-primary-500 hover:bg-muted/50">
                <Paperclip className="mb-2 h-5 w-5 text-primary-600" />
                <span className="text-sm font-bold text-foreground">{file ? file.name : "Selecionar PDF, JPG ou PNG"}</span>
                <span className="mt-1 text-xs text-muted-foreground">Máximo de 20 MB</span>
                <input
                  id="commission-proof-file"
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  className="sr-only"
                  onChange={(event) => {
                    const selected = event.target.files?.[0] ?? null;
                    if (selected && selected.size > MAX_PROOF_SIZE_BYTES) {
                      toast.error("O comprovante deve ter no máximo 20 MB.");
                      event.target.value = "";
                      setFile(null);
                      setUploadedProof(null);
                      return;
                    }
                    setFile(selected);
                    setUploadedProof(null);
                    setSubmitError(null);
                    setTouched((previous) => ({ ...previous, proof_url: true }));
                  }}
                />
              </label>
              {!attachingProof && (
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Se você concluir sem comprovante, a comissão ficará em “Valor sob revisão” até a evidência ser anexada.
                </p>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
              ou informe um link
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1 text-sm font-bold text-foreground" htmlFor="commission-proof-url">
                <Link2 className="h-3.5 w-3.5 text-muted-foreground" /> URL do comprovante
              </label>
              <input
                id="commission-proof-url"
                type="url"
                value={form.proof_url}
                onChange={(event) => {
                  setForm({ ...form, proof_url: event.target.value });
                  setSubmitError(null);
                }}
                onBlur={() => setTouched((previous) => ({ ...previous, proof_url: true }))}
                placeholder="https://drive.google.com/… ou https://s3…/comprovante.pdf"
                aria-invalid={proofInvalid || proofMissing}
                className={`w-full rounded-xl border bg-muted px-4 py-2.5 outline-none transition-all focus:bg-card ${
                  proofInvalid || proofMissing
                    ? "border-status-critical focus:ring-2 focus:ring-status-critical/20"
                    : "border-border focus:border-status-ok focus:ring-2 focus:ring-status-ok/20"
                }`}
              />
              {proofInvalid && <p className="mt-1 text-xs text-status-critical">URL deve começar com http:// ou https://</p>}
              {proofMissing && <p className="mt-1 text-xs text-status-critical">Anexe um arquivo ou informe a URL do comprovante.</p>}
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-bold text-foreground" htmlFor="commission-proof-note">Observação</label>
              <textarea
                id="commission-proof-note"
                value={form.note}
                onChange={(event) => setForm({ ...form, note: event.target.value })}
                rows={4}
                placeholder="Ex.: PIX conferido no extrato em 22/08 às 14:30"
                className="w-full resize-y rounded-xl border border-border bg-muted px-4 py-2.5 text-sm outline-none transition-all focus:border-status-ok focus:bg-card focus:ring-2 focus:ring-status-ok/20"
              />
            </div>

            <div className="flex gap-2 rounded-xl border border-status-info/25 bg-status-info-soft p-3 text-xs text-status-info">
              <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0" />
              <p>A correção é registrada no audit trail. O status e o valor financeiro permanecem inalterados ao anexar evidência a uma comissão já paga.</p>
            </div>

            {submitError && (
              <div role="alert" className="rounded-xl border border-status-critical/30 bg-status-critical-soft p-3 text-xs text-status-critical">
                <p className="font-bold">Não foi possível concluir</p>
                <p className="mt-1 leading-relaxed">{submitError}</p>
              </div>
            )}
          </div>

          <SheetFooter className="mt-auto flex-row justify-end gap-2 border-t border-border bg-background px-6 py-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" variant="success" loading={saving} loadingText={uploading ? "Enviando..." : "Salvando..."}>
              {attachingProof ? "Anexar e resolver" : "Confirmar pagamento"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
