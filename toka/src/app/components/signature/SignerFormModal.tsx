import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { clsx } from "clsx";

// Single modal used both for editing an existing signer and adding a new one
// to an active envelope. The shape is intentionally minimal — fields the
// Clicksign /signers endpoint accepts in both POST and PATCH. Role + auth
// only appear on add (PATCH doesn't support changing them without rewriting
// requirements, which is out of scope here).

export type SignerFormValues = {
  name: string;
  email: string;
  phone_number?: string;
  documentation?: string;
  birthday?: string;
  role?: string;
  auth?: string[];
};

type Mode = "edit" | "add";

export function SignerFormModal({
  mode,
  open,
  onClose,
  onSubmit,
  initial,
}: {
  mode: Mode;
  open: boolean;
  onClose: () => void;
  onSubmit: (values: SignerFormValues) => Promise<void>;
  initial?: Partial<SignerFormValues>;
}) {
  const [values, setValues] = useState<SignerFormValues>({
    name: "",
    email: "",
    phone_number: "",
    documentation: "",
    birthday: "",
    role: "comprador",
    auth: ["email"],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset state whenever the modal reopens — initial may differ between
  // edits for different signers, and a stale form would leak across them.
  useEffect(() => {
    if (open) {
      setValues({
        name: initial?.name ?? "",
        email: initial?.email ?? "",
        phone_number: initial?.phone_number ?? "",
        documentation: initial?.documentation ?? "",
        birthday: initial?.birthday ?? "",
        role: initial?.role ?? "comprador",
        auth: initial?.auth ?? ["email"],
      });
      setError(null);
    }
  }, [open, initial?.name, initial?.email, initial?.phone_number, initial?.documentation, initial?.birthday, initial?.role]);

  if (!open) return null;

  const handleSubmit = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await onSubmit(values);
      onClose();
    } catch (e: any) {
      const msg = e?.response?.data?.message ?? e?.message ?? "Não foi possível salvar.";
      setError(String(msg));
    } finally {
      setBusy(false);
    }
  };

  const set = <K extends keyof SignerFormValues>(k: K, v: SignerFormValues[K]) =>
    setValues((prev) => ({ ...prev, [k]: v }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="bg-card border border-border rounded-2xl shadow-lg w-full max-w-md p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-foreground">{mode === "edit" ? "Editar signatário" : "Adicionar signatário"}</h3>
          <button
            onClick={onClose}
            disabled={busy}
            className="text-muted-foreground hover:text-foreground rounded-md p-1 hover:bg-muted"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <Field label="Nome completo" required>
            <input
              type="text"
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder="Ex: João da Silva"
              className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </Field>
          <Field label="E-mail" required>
            <input
              type="email"
              value={values.email}
              onChange={(e) => set("email", e.target.value)}
              placeholder="email@exemplo.com"
              className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </Field>
          <Field label="Telefone (opcional)">
            <input
              type="tel"
              value={values.phone_number ?? ""}
              onChange={(e) => set("phone_number", e.target.value)}
              placeholder="(11) 99999-9999"
              className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </Field>
          <Field label="CPF/CNPJ (opcional)">
            <input
              type="text"
              value={values.documentation ?? ""}
              onChange={(e) => set("documentation", e.target.value)}
              placeholder="000.000.000-00"
              className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </Field>
          <Field label="Nascimento (opcional)">
            <input
              type="date"
              value={values.birthday ?? ""}
              onChange={(e) => set("birthday", e.target.value)}
              className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </Field>
          {mode === "add" && (
            <>
              <Field label="Papel">
                <select
                  value={values.role ?? "comprador"}
                  onChange={(e) => set("role", e.target.value)}
                  className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="comprador">Comprador</option>
                  <option value="vendedor">Vendedor</option>
                  <option value="inquilino">Inquilino</option>
                  <option value="proprietario">Proprietário</option>
                  <option value="fiador">Fiador</option>
                  <option value="avalista">Avalista</option>
                  <option value="testemunha">Testemunha</option>
                  <option value="locador">Locador</option>
                  <option value="locatario">Locatário</option>
                </select>
              </Field>
              <Field label="Autenticação">
                <select
                  value={(values.auth ?? ["email"])[0] ?? "email"}
                  onChange={(e) => set("auth", [e.target.value])}
                  className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="email">Token por e-mail</option>
                  <option value="sms">Token por SMS</option>
                  <option value="whatsapp">Token por WhatsApp</option>
                  <option value="selfie">Selfie</option>
                  <option value="icp_brasil">ICP-Brasil</option>
                </select>
              </Field>
            </>
          )}
        </div>

        {error && (
          <div className="text-xs font-bold text-status-critical bg-status-critical-soft border border-status-critical/30 rounded-lg p-2">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            disabled={busy}
            className="px-3 py-1.5 text-xs font-bold text-muted-foreground hover:bg-muted rounded-lg"
          >
            Cancelar
          </button>
          <button
            onClick={handleSubmit}
            disabled={busy || !values.name || !values.email}
            className={clsx(
              "px-3 py-1.5 text-xs font-bold text-white rounded-lg flex items-center gap-1",
              busy || !values.name || !values.email
                ? "bg-muted-foreground/30 cursor-not-allowed"
                : "bg-primary hover:bg-primary/90",
            )}
          >
            {busy && <Loader2 className="w-3 h-3 animate-spin" />}
            {mode === "edit" ? "Salvar" : "Adicionar"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs font-bold text-muted-foreground mb-1 block">
        {label}
        {required && <span className="text-status-critical"> *</span>}
      </span>
      {children}
    </label>
  );
}
