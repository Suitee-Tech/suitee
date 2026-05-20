import { useEffect, useState } from "react";
import { ExpandableSidePanel } from "./ExpandableSidePanel";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import type { PartyDTO, UpdatePartyDTO } from "../services/deal.service";
import { formatPhoneBR, parsePhoneBR, formatCpfCnpj, parseCpfCnpj, isValidCpfCnpj } from "../utils/masks";

/**
 * EditPartyDialog — edita os campos identificadores de uma parte já
 * cadastrada (nome, e-mail, telefone, documento). É o caminho que faltava
 * para o operador completar o CPF/CNPJ: sem ele, um negócio cuja parte foi
 * criada sem documento ficava travado no gate de transição para Contrato
 * sem forma de correção pela interface.
 */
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
                Complete ou corrija os dados de cadastro. O documento (CPF/CNPJ) é exigido para
                enviar o contrato à assinatura.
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
          <Label>Nome</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Maria Silva" />
          {!name.trim() && <p className="text-xs text-status-critical mt-1">Nome é obrigatório.</p>}
        </div>
        <div className="space-y-1">
          <Label>Email</Label>
          <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="maria@exemplo.com" />
          {!email.trim() && <p className="text-xs text-status-critical mt-1">E-mail é obrigatório.</p>}
        </div>
        <div className="space-y-1">
          <Label>Telefone</Label>
          <Input
            value={formatPhoneBR(phone)}
            onChange={(e) => setPhone(parsePhoneBR(e.target.value))}
            placeholder="(00) 00000-0000"
          />
        </div>
        <div className="space-y-1">
          <Label>Documento (CPF/CNPJ)</Label>
          <Input
            value={formatCpfCnpj(docValue)}
            onChange={(e) => setDocValue(parseCpfCnpj(e.target.value))}
            placeholder="000.000.000-00"
          />
          {docValue && !documentValid && (
            <p className="text-xs text-status-critical mt-1">CPF/CNPJ inválido.</p>
          )}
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
