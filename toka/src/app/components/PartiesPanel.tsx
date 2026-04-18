import { useMemo, useState } from "react";
import type { DealDTO, PartyDTO } from "../services/deal.service";
import { useCRM } from "../context/CRMContext";
import { AddPartyDialog } from "./AddPartyDialog";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ConfirmDialog";
import { Trash2, UserPlus } from "lucide-react";

const roleLabel: Record<string, string> = {
  tenant: "Inquilinos",
  buyer: "Compradores",
  owner: "Proprietários",
  guarantor: "Fiadores/Avalistas",
  witness: "Testemunhas",
};

const roleOptionLabel: Record<string, string> = {
  tenant: "Inquilino",
  buyer: "Comprador",
  owner: "Proprietário",
  guarantor: "Fiador/Avalista",
  witness: "Testemunha",
};

const ddStatusLabel: Record<string, string> = {
  APPROVED: "Aprovado",
  REJECTED: "Reprovado",
  PENDING: "Pendente",
};

const signatureStatusLabel: Record<string, string> = {
  SIGNED: "Assinado",
  REJECTED: "Rejeitado",
  PENDING: "Pendente",
};

export function PartiesPanel({
  deal,
  onRefresh,
}: {
  deal: DealDTO;
  onRefresh: () => Promise<void> | void;
}) {
  const { leads, addPartyToDeal, removePartyFromDeal, setPartyPrimary, updatePartyRole, inviteSigner } = useCRM();
  const [openAdd, setOpenAdd] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null);

  const parties = deal.parties ?? [];

  const grouped = useMemo(() => {
    const m = new Map<string, PartyDTO[]>();
    for (const p of parties) {
      const k = p.role ?? "other";
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    return Array.from(m.entries());
  }, [parties]);

  const partyNameById = useMemo(() => {
    const out: Record<string, string> = {};
    for (const p of parties) out[p.id] = p.name || p.email || p.lead_id || p.id;
    return out;
  }, [parties]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-lg font-bold text-foreground">Partes</div>
          <div className="text-sm text-muted-foreground">Gerencie roles, primários e convites.</div>
        </div>
        <Button onClick={() => setOpenAdd(true)} className="gap-2">
          <UserPlus className="w-4 h-4" />
          Adicionar
        </Button>
      </div>

      <AddPartyDialog
        open={openAdd}
        onOpenChange={setOpenAdd}
        dealType={deal.type}
        leads={leads}
        onAdd={async (party) => {
          await addPartyToDeal(deal.id, party);
          await onRefresh();
        }}
      />

      <ConfirmDialog
        open={!!removing}
        title="Remover parte"
        description={removing ? `Remover "${removing.label}" deste negócio?` : ""}
        confirmLabel="Remover"
        cancelLabel="Cancelar"
        variant="danger"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          const id = removing.id;
          setRemoving(null);
          await removePartyFromDeal(deal.id, id);
          await onRefresh();
        }}
      />

      <div className="space-y-4">
        {grouped.length === 0 && (
          <div className="p-4 border border-border rounded-2xl bg-card text-sm text-muted-foreground">
            Nenhuma parte cadastrada.
          </div>
        )}

        {grouped.map(([role, items]) => (
          <div key={role} className="border border-border rounded-2xl bg-card overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <div className="text-sm font-bold text-foreground">{roleLabel[role] ?? role}</div>
              <div className="text-xs text-muted-foreground">{items.length}</div>
            </div>
            <div className="divide-y divide-border">
              {items.map((p) => {
                const signer = (deal.signers ?? []).find((s) => s.id === p.id);
                const label = partyNameById[p.id];
                const ddStatusRaw = (p.due_diligence?.status ?? "").toUpperCase();
                const ddStatus = ddStatusLabel[ddStatusRaw] ?? (p.due_diligence?.status ?? "—");
                const signStatusRaw = ((p.sign_status ?? signer?.status ?? "") as string).toUpperCase();
                const signStatus = signatureStatusLabel[signStatusRaw] ?? (p.sign_status ?? signer?.status ?? "—");

                return (
                  <div key={p.id} className="px-4 py-3 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <div className="text-sm font-semibold text-foreground truncate">{label}</div>
                          {p.is_primary && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary-100 text-primary-700">
                              Primário
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground truncate">{p.email}</div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={async () => {
                            await setPartyPrimary(deal.id, p.id);
                            await onRefresh();
                          }}
                        >
                          Definir primário
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={async () => {
                            if (signer) {
                              await inviteSigner(deal.id, signer.id);
                              await onRefresh();
                            }
                          }}
                          disabled={!p.email || signStatusRaw === "SIGNED" || !signer}
                        >
                          Convidar portal
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={async () => {
                            setRemoving({ id: p.id, label });
                          }}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <div className="px-3 py-2 rounded-xl bg-muted flex items-center justify-between">
                        <span className="text-muted-foreground">Due Diligence</span>
                        <span className="font-semibold text-foreground">{ddStatus}</span>
                      </div>
                      <div className="px-3 py-2 rounded-xl bg-muted flex items-center justify-between">
                        <span className="text-muted-foreground">Assinatura</span>
                        <span className="font-semibold text-foreground">{signStatus}</span>
                      </div>
                      <div className="px-3 py-2 rounded-xl bg-muted flex items-center justify-between">
                        <span className="text-muted-foreground">Papel</span>
                        <select
                          value={p.role}
                          onChange={async (e) => {
                            await updatePartyRole(deal.id, p.id, e.target.value as any);
                            await onRefresh();
                          }}
                          className="bg-transparent text-foreground font-semibold outline-none"
                        >
                          {(deal.type === "SALE"
                            ? (["buyer", "owner", "guarantor", "witness"] as const)
                            : (["tenant", "owner", "guarantor", "witness"] as const)
                          ).map((r) => (
                            <option key={r} value={r}>
                              {roleOptionLabel[r] ?? r}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
