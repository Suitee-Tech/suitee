import { useEffect, useMemo, useState } from "react";
import { ExpandableSidePanel } from "../ExpandableSidePanel";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { AlertCircle, Loader2 } from "lucide-react";
import type { Contract, SendForSignatureRequest, SignerAuthMethod, Signatory } from "../../types";
import { formatCpf, formatPhoneBR, onlyDigits, parseCpf, parsePhoneBR } from "../../utils/masks";

const AUTH_METHODS: { value: SignerAuthMethod; label: string; hint?: string }[] = [
 { value: "email", label: "E-mail (token)", hint: "Padrão. Sem custo extra." },
 { value: "whatsapp", label: "WhatsApp (token)", hint: "Útil para clientes que pouco abrem e-mail." },
 { value: "sms", label: "SMS (token)", hint: "Pode ter custo adicional pelo plano Clicksign." },
 { value: "selfie", label: "Selfie", hint: "Captura biometria pela câmera." },
 { value: "selfie+document", label: "Selfie + Documento oficial", hint: "Maior garantia jurídica. Custo extra (R$1,50–R$4,50)." },
];

const ROLE_LABEL: Record<string, string> = {
 inquilino: "Inquilino",
 proprietario: "Proprietário",
 fiador: "Fiador",
 locador: "Locador",
 locatario: "Locatário",
 comprador: "Comprador",
 vendedor: "Vendedor",
 avalista: "Avalista",
 testemunha: "Testemunha",
};

// Auth methods that require CPF + birthday on the signer (Clicksign rejects
// otherwise). WhatsApp and SMS require phone_number — but most signers already
// have it; we surface a warning rather than blocking.
const METHODS_REQUIRING_CPF_AND_BIRTHDAY: SignerAuthMethod[] = ["selfie+document", "icp_brasil"];
const METHODS_REQUIRING_PHONE: SignerAuthMethod[] = ["whatsapp", "sms"];

interface Props {
 open: boolean;
 onClose: () => void;
 contract: Contract;
 onSubmit: (req: SendForSignatureRequest, patches: Record<string, SignerPatch>) => Promise<void>;
}

export interface SignerPatch {
 documentation?: string; // CPF (digits only)
 birthday?: string; // YYYY-MM-DD
 phone_number?: string; // digits only
}

interface DraftSigner {
 documentation: string; // formatted CPF for display
 birthday: string; // YYYY-MM-DD
 phone: string; // formatted phone for display
}

/**
 * SendForSignatureModal — operator picks the auth methods per signer before
 * dispatching the contract to Clicksign. The default selection is
 * `email` for everyone, which matches the cheapest viable Clicksign flow.
 *
 * When an auth method requires CPF/birthday (selfie+document, ICP-Brasil) and
 * the signer doesn't have them, an inline editor appears so the operator can
 * fill in the missing data without leaving the modal. The patched values are
 * passed back to the parent via `patches` so it can PATCH the contract before
 * actually sending it to Clicksign.
 */
export function SendForSignatureModal({ open, onClose, contract, onSubmit }: Props) {
 const [authBySigner, setAuthBySigner] = useState<Record<string, SignerAuthMethod[]>>({});
 const [draftBySigner, setDraftBySigner] = useState<Record<string, DraftSigner>>({});
 const [submitting, setSubmitting] = useState(false);
 const [error, setError] = useState<string | null>(null);

 // Reset state each time the modal opens so a previous send doesn't leak
 // into the next contract.
 useEffect(() => {
 if (!open) return;
 const defaults: Record<string, SignerAuthMethod[]> = {};
 const drafts: Record<string, DraftSigner> = {};
 for (const sig of contract.signatories) {
 defaults[sig.id] =
 sig.auth_methods?.length ? (sig.auth_methods as SignerAuthMethod[]) : ["email"];
 drafts[sig.id] = {
 documentation: sig.documentation ? formatCpf(sig.documentation) : "",
 birthday: sig.birthday ?? "",
 phone: sig.phone_number ? formatPhoneBR(sig.phone_number) : "",
 };
 }
 setAuthBySigner(defaults);
 setDraftBySigner(drafts);
 setError(null);
 setSubmitting(false);
 }, [open, contract.signatories]);

 const toggleMethod = (signerId: string, method: SignerAuthMethod) => {
 setAuthBySigner((prev) => {
 const current = prev[signerId] ?? [];
 const next = current.includes(method) ? current.filter((m) => m !== method) : [...current, method];
 return { ...prev, [signerId]: next };
 });
 };

 const updateDraft = (signerId: string, patch: Partial<DraftSigner>) => {
 setDraftBySigner((prev) => ({
 ...prev,
 [signerId]: { ...prev[signerId], ...patch },
 }));
 };

 // Per-signer validation. A signer is valid when:
 // - at least one auth method is selected
 // - if any selected method requires CPF+birthday, both are filled
 const validation = useMemo(() => {
 const errors: Record<string, string[]> = {};
 for (const sig of contract.signatories) {
 const methods = authBySigner[sig.id] ?? [];
 const draft = draftBySigner[sig.id] ?? { documentation: "", birthday: "", phone: "" };
 const errs: string[] = [];
 if (methods.length === 0) errs.push("Selecione ao menos 1 método.");
 const requiresCpfBday = methods.some((m) => METHODS_REQUIRING_CPF_AND_BIRTHDAY.includes(m));
 if (requiresCpfBday) {
 if (parseCpf(draft.documentation).length !== 11) errs.push("Informe um CPF válido (11 dígitos).");
 if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.birthday)) errs.push("Informe a data de nascimento (YYYY-MM-DD).");
 }
 const requiresPhone = methods.some((m) => METHODS_REQUIRING_PHONE.includes(m));
 if (requiresPhone && parsePhoneBR(draft.phone).length < 10) {
 errs.push("Informe um telefone válido (DDD + número).");
 }
 if (errs.length > 0) errors[sig.id] = errs;
 }
 return errors;
 }, [contract.signatories, authBySigner, draftBySigner]);

 const allValid = Object.keys(validation).length === 0;

 const handleSubmit = async () => {
 if (!allValid) return;
 setSubmitting(true);
 setError(null);
 try {
 // Build the patches map: only include signers whose draft differs
 // from what's already on the contract — saves a round-trip when the
 // operator didn't actually change anything.
 const patches: Record<string, SignerPatch> = {};
 for (const sig of contract.signatories) {
 const draft = draftBySigner[sig.id];
 if (!draft) continue;
 const cpf = parseCpf(draft.documentation);
 const phone = parsePhoneBR(draft.phone);
 const patch: SignerPatch = {};
 if (cpf && cpf !== sig.documentation) patch.documentation = cpf;
 if (draft.birthday && draft.birthday !== sig.birthday) patch.birthday = draft.birthday;
 if (phone && phone !== sig.phone_number) patch.phone_number = phone;
 if (Object.keys(patch).length > 0) patches[sig.id] = patch;
 }
 await onSubmit({ signer_auth: authBySigner }, patches);
 onClose();
 } catch (e) {
 setError(e instanceof Error ? e.message : "Falha ao enviar para assinatura");
 } finally {
 setSubmitting(false);
 }
 };

 return (
 <ExpandableSidePanel open={open} onClose={onClose} defaultSize="2xl">
 <div className="flex h-full flex-col">
 <header className="border-b px-6 py-4">
 <h2 className="text-lg font-semibold">Enviar contrato para assinatura</h2>
 <p className="mt-1 text-sm text-muted-foreground">
 Escolha o método de autenticação de cada signatário. O contrato será
 enviado pela Clicksign e ficará bloqueado para edição até finalizar
 ou ser cancelado.
 </p>
 </header>

 <div className="flex-1 overflow-y-auto px-6 py-4">
 {contract.signatories.length === 0 ? (
 <div className="flex items-center gap-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-700">
 <AlertCircle className="h-4 w-4" />
 Nenhum signatário cadastrado. Adicione signatários ao contrato antes de enviar.
 </div>
 ) : (
 <div className="space-y-6">
 {contract.signatories.map((sig: Signatory) => {
 const selected = authBySigner[sig.id] ?? [];
 const draft = draftBySigner[sig.id] ?? { documentation: "", birthday: "", phone: "" };
 const errs = validation[sig.id] ?? [];
 const requiresCpfBday = selected.some((m) => METHODS_REQUIRING_CPF_AND_BIRTHDAY.includes(m));
 const requiresPhone = selected.some((m) => METHODS_REQUIRING_PHONE.includes(m));
 return (
 <div key={sig.id} className="rounded border p-4">
 <div className="flex items-center justify-between">
 <div>
 <p className="font-medium">{sig.name || sig.email}</p>
 <p className="text-xs text-muted-foreground">
 {sig.email} · {ROLE_LABEL[sig.role] ?? sig.role}
 </p>
 </div>
 </div>
 <div className="mt-3 grid gap-2">
 {AUTH_METHODS.map((m) => {
 const id = `auth-${sig.id}-${m.value}`;
 const checked = selected.includes(m.value);
 return (
 <label key={m.value} htmlFor={id} className="flex cursor-pointer items-start gap-2 text-sm">
 <Checkbox
 id={id}
 checked={checked}
 onCheckedChange={() => toggleMethod(sig.id, m.value)}
 />
 <div>
 <Label htmlFor={id} className="cursor-pointer font-medium">
 {m.label}
 </Label>
 {m.hint && <p className="text-xs text-muted-foreground">{m.hint}</p>}
 </div>
 </label>
 );
 })}
 </div>

 {(requiresCpfBday || requiresPhone) && (
 <div className="mt-4 grid grid-cols-1 gap-3 rounded border border-dashed border-primary-200 bg-primary-50/30 p-3 sm:grid-cols-3">
 <p className="col-span-full text-xs text-muted-foreground">
 Os métodos selecionados exigem dados adicionais do signatário.
 As alterações abaixo serão salvas no contrato antes do envio.
 </p>
 {requiresCpfBday && (
 <>
 <div>
 <Label htmlFor={`cpf-${sig.id}`} className="text-xs">CPF</Label>
 <Input
 id={`cpf-${sig.id}`}
 value={draft.documentation}
 onChange={(e) => updateDraft(sig.id, { documentation: formatCpf(onlyDigits(e.target.value)) })}
 placeholder="000.000.000-00"
 />
 </div>
 <div>
 <Label htmlFor={`bday-${sig.id}`} className="text-xs">Data de nascimento</Label>
 <Input
 id={`bday-${sig.id}`}
 type="date"
 value={draft.birthday}
 onChange={(e) => updateDraft(sig.id, { birthday: e.target.value })}
 />
 </div>
 </>
 )}
 {requiresPhone && (
 <div>
 <Label htmlFor={`phone-${sig.id}`} className="text-xs">Telefone (DDD + número)</Label>
 <Input
 id={`phone-${sig.id}`}
 value={draft.phone}
 onChange={(e) => updateDraft(sig.id, { phone: formatPhoneBR(onlyDigits(e.target.value)) })}
 placeholder="(11) 99999-0000"
 />
 </div>
 )}
 </div>
 )}

 {errs.length > 0 && (
 <ul className="mt-3 space-y-0.5 text-xs text-red-600">
 {errs.map((e) => (
 <li key={e}>• {e}</li>
 ))}
 </ul>
 )}
 </div>
 );
 })}
 </div>
 )}

 {error && (
 <div className="mt-4 flex items-start gap-2 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700">
 <AlertCircle className="mt-0.5 h-4 w-4" /> {error}
 </div>
 )}
 </div>

 <footer className="flex items-center justify-end gap-2 border-t px-6 py-4">
 <Button variant="outline" onClick={onClose} disabled={submitting}>
 Cancelar
 </Button>
 <Button onClick={handleSubmit} disabled={!allValid || submitting || contract.signatories.length === 0}>
 {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
 Enviar pela Clicksign
 </Button>
 </footer>
 </div>
 </ExpandableSidePanel>
 );
}
