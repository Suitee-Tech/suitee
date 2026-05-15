import { useEffect, useMemo, useState } from "react";
import { ExpandableSidePanel } from "../ExpandableSidePanel";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import {
 Select,
 SelectContent,
 SelectItem,
 SelectTrigger,
 SelectValue,
} from "../ui/select";
import { AlertCircle, Loader2, FileText, Upload, X } from "lucide-react";
import type { Contract, SendForSignatureRequest, SignerAuthMethod, Signatory } from "../../types";
import { formatCpf, formatPhoneBR, onlyDigits, parseCpf, parsePhoneBR } from "../../utils/masks";
import { documentService, type DocumentDTO } from "../../services/document.service";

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

const MAX_ATTACHMENTS = 10;
const MAX_INLINE_BYTES = 20 * 1024 * 1024; // 20 MB — matches the backend cap.
const GROUP_NONE = 0;
const GROUP_OPTIONS = [GROUP_NONE, 1, 2, 3, 4, 5];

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

interface InlineAttachmentDraft {
 id: string; // local-only id (so we can render + remove without reordering)
 filename: string;
 sizeBytes: number;
 contentBase64: string; // already stripped of any data: prefix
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
 const [groupBySigner, setGroupBySigner] = useState<Record<string, number>>({});
 const [draftBySigner, setDraftBySigner] = useState<Record<string, DraftSigner>>({});
 const [availableDocs, setAvailableDocs] = useState<DocumentDTO[]>([]);
 const [selectedDocIds, setSelectedDocIds] = useState<Set<string>>(new Set());
 const [inlineFiles, setInlineFiles] = useState<InlineAttachmentDraft[]>([]);
 const [loadingDocs, setLoadingDocs] = useState(false);
 const [submitting, setSubmitting] = useState(false);
 const [error, setError] = useState<string | null>(null);

 // Reset state each time the modal opens so a previous send doesn't leak
 // into the next contract.
 useEffect(() => {
 if (!open) return;
 const defaults: Record<string, SignerAuthMethod[]> = {};
 const groups: Record<string, number> = {};
 const drafts: Record<string, DraftSigner> = {};
 for (const sig of contract.signatories) {
 defaults[sig.id] =
 sig.auth_methods?.length ? (sig.auth_methods as SignerAuthMethod[]) : ["email"];
 groups[sig.id] = sig.group ?? GROUP_NONE;
 drafts[sig.id] = {
 documentation: sig.documentation ? formatCpf(sig.documentation) : "",
 birthday: sig.birthday ?? "",
 phone: sig.phone_number ? formatPhoneBR(sig.phone_number) : "",
 };
 }
 setAuthBySigner(defaults);
 setGroupBySigner(groups);
 setDraftBySigner(drafts);
 setSelectedDocIds(new Set());
 setInlineFiles([]);
 setError(null);
 setSubmitting(false);
 }, [open, contract.signatories]);

 // Load PDFs already stored in toca-deal for this contract/deal so the
 // operator can pick procurations, RGs, comprovantes etc. as attachments.
 useEffect(() => {
 if (!open) return;
 let cancelled = false;
 (async () => {
 setLoadingDocs(true);
 try {
 const fromContract = await documentService
 .getByContract(contract.id)
 .then((r) => r.data ?? [])
 .catch(() => []);
 // Don't double-list the contract's main PDF: filter out the
 // primary contrato doc by storage_key heuristic — contrato PDFs
 // generated by toca-deal store under contracts/<id>/contrato-*.
 const filtered = fromContract.filter(
 (d) =>
 d.file_type === "application/pdf" &&
 !(d.storage_key?.includes(`contrato-${contract.id}`) ?? false),
 );
 if (!cancelled) setAvailableDocs(filtered);
 } finally {
 if (!cancelled) setLoadingDocs(false);
 }
 })();
 return () => {
 cancelled = true;
 };
 }, [open, contract.id]);

 const toggleMethod = (signerId: string, method: SignerAuthMethod) => {
 setAuthBySigner((prev) => {
 const current = prev[signerId] ?? [];
 const next = current.includes(method) ? current.filter((m) => m !== method) : [...current, method];
 return { ...prev, [signerId]: next };
 });
 };

 const setGroup = (signerId: string, group: number) => {
 setGroupBySigner((prev) => ({ ...prev, [signerId]: group }));
 };

 const toggleAttachment = (docId: string) => {
 setSelectedDocIds((prev) => {
 const next = new Set(prev);
 if (next.has(docId)) {
 next.delete(docId);
 } else {
 next.add(docId);
 }
 return next;
 });
 };

 const updateDraft = (signerId: string, patch: Partial<DraftSigner>) => {
 setDraftBySigner((prev) => ({
 ...prev,
 [signerId]: { ...prev[signerId], ...patch },
 }));
 };

 const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
 const files = Array.from(e.target.files ?? []);
 e.target.value = ""; // allow re-selecting the same file
 if (files.length === 0) return;
 const totalSlots = MAX_ATTACHMENTS - selectedDocIds.size - inlineFiles.length;
 if (files.length > totalSlots) {
 setError(`Limite de ${MAX_ATTACHMENTS} anexos por envelope.`);
 return;
 }
 const drafts: InlineAttachmentDraft[] = [];
 for (const f of files) {
 if (!f.name.toLowerCase().endsWith(".pdf") || f.type !== "application/pdf") {
 setError(`Apenas PDFs são aceitos: ${f.name}`);
 return;
 }
 if (f.size > MAX_INLINE_BYTES) {
 setError(`${f.name} excede 20 MB.`);
 return;
 }
 const base64 = await fileToBase64(f);
 drafts.push({
 id: `${f.name}-${f.size}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
 filename: f.name,
 sizeBytes: f.size,
 contentBase64: base64,
 });
 }
 setError(null);
 setInlineFiles((prev) => [...prev, ...drafts]);
 };

 const removeInline = (id: string) => {
 setInlineFiles((prev) => prev.filter((f) => f.id !== id));
 };

 const totalAttachments = selectedDocIds.size + inlineFiles.length;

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
 if (totalAttachments > MAX_ATTACHMENTS) {
 setError(`Limite de ${MAX_ATTACHMENTS} anexos por envelope.`);
 return;
 }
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
 // Drop GROUP_NONE entries so the backend gets `undefined` instead of
 // an explicit 0 — keeps the wire payload smaller and matches the
 // legacy parallel default.
 const signerGroups: Record<string, number> = {};
 for (const [id, group] of Object.entries(groupBySigner)) {
 if (group && group > 0) signerGroups[id] = group;
 }
 await onSubmit(
 {
 signer_auth: authBySigner,
 signer_groups: Object.keys(signerGroups).length > 0 ? signerGroups : undefined,
 attachment_document_ids: selectedDocIds.size > 0 ? [...selectedDocIds] : undefined,
 inline_attachments:
 inlineFiles.length > 0
 ? inlineFiles.map((f) => ({ filename: f.filename, content_base64: f.contentBase64 }))
 : undefined,
 },
 patches,
 );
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
 Escolha o método de autenticação de cada signatário, defina a ordem
 de assinatura e adicione documentos extras ao envelope. O contrato
 será enviado pela Clicksign e ficará bloqueado para edição até
 finalizar ou ser cancelado.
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
 <div className="flex items-start justify-between gap-3">
 <div>
 <p className="font-medium">{sig.name || sig.email}</p>
 <p className="text-xs text-muted-foreground">
 {sig.email} · {ROLE_LABEL[sig.role] ?? sig.role}
 </p>
 </div>
 <div className="flex flex-col items-end gap-1">
 <Label htmlFor={`group-${sig.id}`} className="text-xs">
 Ordem de assinatura
 </Label>
 <Select
 value={String(groupBySigner[sig.id] ?? GROUP_NONE)}
 onValueChange={(v) => setGroup(sig.id, Number(v))}
 >
 <SelectTrigger id={`group-${sig.id}`} className="w-44" size="sm">
 <SelectValue />
 </SelectTrigger>
 <SelectContent>
 {GROUP_OPTIONS.map((g) => (
 <SelectItem key={g} value={String(g)}>
 {g === 0 ? "Sem ordem (paralelo)" : `Grupo ${g}`}
 </SelectItem>
 ))}
 </SelectContent>
 </Select>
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

 <section className="rounded border p-4">
 <header className="mb-3">
 <h3 className="text-sm font-semibold">Documentos adicionais</h3>
 <p className="text-xs text-muted-foreground">
 Anexe procurações, RGs ou outros PDFs ao envelope. O contrato
 principal é incluído automaticamente. Limite: {MAX_ATTACHMENTS}{" "}
 anexos ({totalAttachments} selecionado{totalAttachments === 1 ? "" : "s"}).
 </p>
 </header>

 <div className="mb-4">
 <p className="mb-2 text-xs font-medium text-muted-foreground">
 Documentos já cadastrados no contrato
 </p>
 {loadingDocs ? (
 <p className="text-xs text-muted-foreground">Carregando documentos…</p>
 ) : availableDocs.length === 0 ? (
 <p className="text-xs text-muted-foreground">
 Nenhum PDF adicional encontrado para este contrato.
 </p>
 ) : (
 <ul className="space-y-1.5">
 {availableDocs.map((d) => {
 const id = `attach-${d.id}`;
 const checked = selectedDocIds.has(d.id);
 return (
 <li key={d.id} className="flex items-center gap-2 text-sm">
 <Checkbox
 id={id}
 checked={checked}
 onCheckedChange={() => toggleAttachment(d.id)}
 />
 <FileText className="h-3.5 w-3.5 text-muted-foreground" />
 <Label htmlFor={id} className="cursor-pointer text-sm font-normal">
 {d.name}
 </Label>
 <span className="text-xs text-muted-foreground">
 ({(d.file_size / 1024).toFixed(0)} KB)
 </span>
 </li>
 );
 })}
 </ul>
 )}
 </div>

 <div>
 <p className="mb-2 text-xs font-medium text-muted-foreground">
 Enviar PDFs do seu computador
 </p>
 <label className="flex w-fit cursor-pointer items-center gap-2 rounded border border-dashed px-3 py-2 text-sm hover:bg-muted/40">
 <Upload className="h-4 w-4" />
 Selecionar PDFs (máx. 20 MB cada)
 <input
 type="file"
 accept="application/pdf"
 multiple
 className="hidden"
 onChange={handleFileChange}
 />
 </label>
 {inlineFiles.length > 0 && (
 <ul className="mt-2 space-y-1.5">
 {inlineFiles.map((f) => (
 <li key={f.id} className="flex items-center gap-2 text-sm">
 <FileText className="h-3.5 w-3.5 text-muted-foreground" />
 <span className="font-normal">{f.filename}</span>
 <span className="text-xs text-muted-foreground">
 ({(f.sizeBytes / 1024).toFixed(0)} KB)
 </span>
 <button
 type="button"
 onClick={() => removeInline(f.id)}
 className="ml-1 inline-flex items-center text-muted-foreground hover:text-red-600"
 aria-label={`Remover ${f.filename}`}
 >
 <X className="h-3.5 w-3.5" />
 </button>
 </li>
 ))}
 </ul>
 )}
 </div>
 </section>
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

// fileToBase64 turns a File into a plain base64 string (no "data:" prefix).
// The backend strips the prefix either way, but keeping the wire payload tidy
// means smaller request bodies and fewer string-manipulation cycles upstream.
function fileToBase64(file: File): Promise<string> {
 return new Promise((resolve, reject) => {
 const reader = new FileReader();
 reader.onerror = () => reject(reader.error ?? new Error("read failed"));
 reader.onload = () => {
 const result = typeof reader.result === "string" ? reader.result : "";
 const comma = result.indexOf(",");
 resolve(comma >= 0 ? result.slice(comma + 1) : result);
 };
 reader.readAsDataURL(file);
 });
}
