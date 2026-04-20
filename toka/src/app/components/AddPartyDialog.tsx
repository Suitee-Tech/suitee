import { useEffect, useMemo, useState } from "react";
import { ExpandableSidePanel } from "./ExpandableSidePanel";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "./ui/command";
import type { Lead } from "../data";
import type { CreatePartyDTO, PartyRole, DealType } from "../services/deal.service";

const roleOptionsByDealType: Record<DealType, PartyRole[]> = {
  RENT: ["tenant", "spouse", "owner", "guarantor", "attorney", "legal_representative", "guardian", "curator", "witness"],
  SALE: ["buyer", "spouse", "owner", "guarantor", "attorney", "legal_representative", "guardian", "curator", "witness"],
};

const roleLabel: Record<PartyRole, string> = {
  tenant: "Inquilino",
  buyer: "Comprador",
  owner: "Proprietário",
  guarantor: "Fiador/Avalista",
  witness: "Testemunha",
  spouse: "Cônjuge",
  attorney: "Procurador",
  legal_representative: "Representante legal",
  guardian: "Tutor",
  curator: "Curador",
};

export function AddPartyDialog({
  open,
  onOpenChange,
  dealType,
  leads,
  onAdd,
  title,
  description,
  defaultRole,
  lockRole,
  defaultIsPrimary,
  lockPrimary,
  spouseOfPartyId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dealType: DealType;
  leads: Lead[];
  onAdd: (party: CreatePartyDTO) => void;
  title?: string;
  description?: string;
  defaultRole?: PartyRole;
  lockRole?: boolean;
  defaultIsPrimary?: boolean;
  lockPrimary?: boolean;
  spouseOfPartyId?: string;
}) {
  const roles = roleOptionsByDealType[dealType] ?? ["tenant", "owner", "guarantor", "witness"];
  const leadById = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);

  const [selectedLeadId, setSelectedLeadId] = useState<string>("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<PartyRole>(defaultRole ?? roles[0]);
  const [isPrimary, setIsPrimary] = useState(Boolean(defaultIsPrimary));

  const loadFromLead = (leadId: string) => {
    const l = leadById.get(leadId);
    setSelectedLeadId(leadId);
    if (!l) return;
    setName(l.name ?? "");
    setEmail(l.email ?? "");
    setPhone(l.phone ?? "");
  };

  const reset = () => {
    setSelectedLeadId("");
    setName("");
    setEmail("");
    setPhone("");
    setRole(defaultRole ?? roles[0]);
    setIsPrimary(Boolean(defaultIsPrimary));
  };

  const canSubmit = role && (selectedLeadId || (name.trim() && email.trim()));

  useEffect(() => {
    if (!open) return;
    reset();
  }, [open, dealType, defaultRole, defaultIsPrimary]);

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
              <h2 className="text-lg font-bold text-foreground">{title ?? "Adicionar parte"}</h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                {description ?? "Inclua uma nova pessoa no negócio e defina o papel dela na transação."}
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
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
        <div className="space-y-2">
          <Label>Selecionar lead (opcional)</Label>
          <div className="border border-border rounded-xl overflow-hidden bg-card">
            <Command>
              <CommandInput placeholder="Buscar lead por nome ou email..." />
              <CommandList className="max-h-64">
                <CommandEmpty>Nenhum lead encontrado</CommandEmpty>
                {leads.map((l) => (
                  <CommandItem
                    key={l.id}
                    value={`${l.name ?? ""} ${l.email ?? ""}`.trim()}
                    onSelect={() => loadFromLead(l.id)}
                  >
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-medium truncate">{l.name}</span>
                      <span className="text-xs text-muted-foreground truncate">{l.email}</span>
                    </div>
                  </CommandItem>
                ))}
              </CommandList>
            </Command>
          </div>
          <div className="text-xs text-muted-foreground">
            Se você selecionar um lead, os dados são preenchidos automaticamente (e você pode ajustar se necessário).
          </div>
        </div>

        <div className="space-y-4">
          <div className="space-y-1">
            <Label>Nome</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Maria Silva" />
          </div>
          <div className="space-y-1">
            <Label>Email</Label>
            <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="maria@exemplo.com" />
          </div>
          <div className="space-y-1">
            <Label>Telefone</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(00) 00000-0000" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Papel na transação</Label>
              {lockRole ? (
                <div className="h-10 w-full rounded-md border border-input bg-muted px-3 py-2 text-sm flex items-center font-semibold text-foreground">
                  {roleLabel[role]}
                </div>
              ) : (
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as PartyRole)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  {roles.map((r) => (
                    <option key={r} value={r}>
                      {roleLabel[r]}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="space-y-1">
              <Label>Primário</Label>
              <div className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm flex items-center gap-2">
                <Checkbox
                  checked={isPrimary}
                  onCheckedChange={(v) => {
                    if (lockPrimary) return;
                    setIsPrimary(Boolean(v));
                  }}
                />
                <span>Definir como primário</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex-none px-6 py-4 border-t border-border bg-card">
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            disabled={!canSubmit}
            onClick={() => {
              onAdd({
                lead_id: selectedLeadId || undefined,
                name: name.trim() || undefined,
                email: email.trim() || undefined,
                phone: phone.trim() || undefined,
                role,
                spouse_of_party_id: spouseOfPartyId,
                is_primary: isPrimary,
              });
              onOpenChange(false);
            }}
          >
            Adicionar
          </Button>
        </div>
      </div>
    </ExpandableSidePanel>
  );
}
