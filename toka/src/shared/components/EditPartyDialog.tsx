import { useEffect, useState } from "react";
import { ExpandableSidePanel } from "./ExpandableSidePanel";
import { Button } from "../ui/button";
import { Input, inputClassNames } from "../ui/input";
import { Label } from "../ui/label";
import { PhoneInput } from "../ui/phone-input";
import { DocumentInput } from "../ui/document-input";
import type { PartyDTO, UpdatePartyDTO } from "../services/deal.service";
import { parsePhoneBR, parseCpfCnpj, isValidCpfCnpj } from "../utils/masks";
import { FieldProvenanceIndicator } from "../ui/FieldWithProvenance";

export function EditPartyDialog({
  open,
  onOpenChange,
  party,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  party: PartyDTO | null;
  onSave: (patch: UpdatePartyDTO) => Promise<void> | void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [docValue, setDocValue] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !party) return;
    setName(party.name ?? "");
    setEmail(party.email ?? "");
    setPhone(parsePhoneBR(party.phone ?? ""));
    setDocValue(parseCpfCnpj(party.document ?? ""));
    setSaving(false);
  }, [open, party]);

  const documentValid = !docValue || isValidCpfCnpj(docValue);
  const canSubmit = name.trim() !== "" && email.trim() !== "" && documentValid && !saving;

  return (
    <ExpandableSidePanel
      open={open}
      onClose={() => onOpenChange(false)}
      defaultSize="lg"
      expandedSize="2xl"
      zIndex={60}
      renderHeader={({ expandButton, closeButton }) => (
        <div className="flex-none px-6 py-5 border-b border-border bg-card">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-foreground">Editar dados da parte</h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                Complete ou corrija os dados de cadastro. O documento (CPF/CNPJ) é exigido para enviar o contrato à assinatura.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {expandButton}
              {closeButton}
            </div>
          </div>
        </div>
      )}
    >
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <Label>Nome</Label>
            <FieldProvenanceIndicator provenance={party?.field_provenance?.name} />
          </div>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Maria Silva" />
          {!name.trim() && <p className="text-xs text-status-critical mt-1">Nome é obrigatório.</p>}
        </div>
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <Label>Email</Label>
            <FieldProvenanceIndicator provenance={party?.field_provenance?.email} />
          </div>
          <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="maria@exemplo.com" />
          {!email.trim() && <p className="text-xs text-status-critical mt-1">E-mail é obrigatório.</p>}
        </div>
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <Label>Telefone</Label>
            <FieldProvenanceIndicator provenance={party?.field_provenance?.phone} />
          </div>
          <PhoneInput value={phone} onChange={setPhone} placeholder="(00) 00000-0000" className={inputClassNames} />
        </div>
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <Label>Documento (CPF/CNPJ)</Label>
            <FieldProvenanceIndicator provenance={party?.field_provenance?.document} />
          </div>
          <DocumentInput
            value={docValue}
            onChange={setDocValue}
            placeholder="000.000.000-00"
            className={inputClassNames}
          />
          {docValue && !documentValid && <p className="text-xs text-status-critical mt-1">CPF/CNPJ inválido.</p>}
        </div>
      </div>

      <div className="flex-none px-6 py-4 border-t border-border bg-card">
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button
            disabled={!canSubmit}
            onClick={async () => {
              if (!party) return;
              setSaving(true);
              try {
                await onSave({
                  name: name.trim(),
                  email: email.trim(),
                  phone: phone.trim(),
                  document: docValue,
                });
                onOpenChange(false);
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </div>
    </ExpandableSidePanel>
  );
}

