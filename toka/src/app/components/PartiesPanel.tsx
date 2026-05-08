import { useMemo, useState } from "react";
import type { DealDTO, PartyDTO } from "../services/deal.service";
import { useCRM } from "../context/CRMContext";
import { AddPartyDialog } from "./AddPartyDialog";
import { PartyRepresentationPanel } from "./PartyRepresentationPanel";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ConfirmDialog";
import { Scale, Send, Star, Trash2, Undo2, UserPlus, UserX, Users } from "lucide-react";
import { StatusDot, StatusPill, type StatusTone } from "./esteira/PanelPrimitives";

const roleLabel: Record<string, string> = {
  tenant: "Inquilinos",
  buyer: "Compradores",
  owner: "Proprietários",
  guarantor: "Fiadores/Avalistas",
  witness: "Testemunhas",
  spouse: "Cônjuges",
  attorney: "Procuradores",
  legal_representative: "Representantes legais",
  guardian: "Tutores",
  curator: "Curadores",
};

const roleOptionLabel: Record<string, string> = {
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

const partyRoleOrderSale = ["buyer", "owner", "guarantor", "spouse", "attorney", "legal_representative", "guardian", "curator", "witness"] as const;
const partyRoleOrderRent = ["tenant", "owner", "guarantor", "spouse", "attorney", "legal_representative", "guardian", "curator", "witness"] as const;

const isIncompleteParty = (p: PartyDTO) => {
  const n = (p.name ?? "").trim().toLowerCase();
  const e = (p.email ?? "").trim().toLowerCase();
  if (!n && !e) return true;
  if (n === "unknown") return true;
  return false;
};

const displayPartyLabel = (p: PartyDTO) => {
  const n = (p.name ?? "").trim();
  const e = (p.email ?? "").trim();
  if (n) return n;
  if (e) return e;
  return "Cadastro pendente";
};

export function PartiesPanel({
  deal,
  onRefresh,
}: {
  deal: DealDTO;
  onRefresh: () => Promise<void> | void;
}) {
  const { leads, addPartyToDeal, removePartyFromDeal, setPartyPrimary, updatePartyRole, updateParty, inviteSigner, addChecklistItem } = useCRM();
  const [openAdd, setOpenAdd] = useState(false);
  const [spouseFor, setSpouseFor] = useState<{ partyId: string; label: string } | null>(null);
  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null);
  const [repFor, setRepFor] = useState<PartyDTO | null>(null);
  const [openRep, setOpenRep] = useState(false);
  const [addingRole, setAddingRole] = useState<{ role: any; title: string; description: string; isPrimary: boolean } | null>(null);
  const [showIncomplete, setShowIncomplete] = useState<Record<string, boolean>>({});

  const parties = deal.parties ?? [];

  const rolesToRender = useMemo(() => {
    const base = deal.type === "SALE" ? partyRoleOrderSale : partyRoleOrderRent;
    return base as unknown as string[];
  }, [deal.type]);

  const partiesByRole = useMemo(() => {
    const out: Record<string, PartyDTO[]> = {};
    for (const role of rolesToRender) out[role] = [];
    for (const p of parties) {
      const r = p.role ?? "other";
      out[r] = [...(out[r] ?? []), p];
    }
    return out;
  }, [parties, rolesToRender]);

  const partyNameById = useMemo(() => {
    const out: Record<string, string> = {};
    for (const p of parties) out[p.id] = displayPartyLabel(p);
    return out;
  }, [parties]);

  const spouseByPrincipalId = useMemo(() => {
    const out: Record<string, PartyDTO[]> = {};
    for (const p of parties) {
      if (p.role !== "spouse" || !p.spouse_of_party_id) continue;
      out[p.spouse_of_party_id] = [...(out[p.spouse_of_party_id] ?? []), p];
    }
    return out;
  }, [parties]);

  const principalsByRepresentativeId = useMemo(() => {
    const out: Record<string, PartyDTO[]> = {};
    for (const p of parties) {
      const rep = p.representation;
      if (!rep?.representative_party_id) continue;
      out[rep.representative_party_id] = [...(out[rep.representative_party_id] ?? []), p];
    }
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

      <AddPartyDialog
        open={!!addingRole}
        onOpenChange={(v) => !v && setAddingRole(null)}
        dealType={deal.type}
        leads={leads}
        title={addingRole?.title}
        description={addingRole?.description}
        defaultRole={addingRole?.role}
        defaultIsPrimary={addingRole?.isPrimary}
        lockPrimary={addingRole?.isPrimary}
        onAdd={async (party) => {
          await addPartyToDeal(deal.id, party);
          await onRefresh();
          setAddingRole(null);
        }}
      />

      <AddPartyDialog
        open={!!spouseFor}
        onOpenChange={(v) => !v && setSpouseFor(null)}
        dealType={deal.type}
        leads={leads}
        title="Adicionar cônjuge"
        description={spouseFor ? `Cônjuge vinculado a ${spouseFor.label}.` : undefined}
        defaultRole="spouse"
        lockRole
        spouseOfPartyId={spouseFor?.partyId}
        onAdd={async (party) => {
          if (!spouseFor) return;
          await addPartyToDeal(deal.id, party);
          await updateParty(deal.id, spouseFor.partyId, { no_spouse_declared: false });
          await onRefresh();
          setSpouseFor(null);
        }}
      />

      <PartyRepresentationPanel
        open={openRep}
        onOpenChange={(v) => {
          setOpenRep(v);
          if (!v) setRepFor(null);
        }}
        party={repFor}
        parties={parties}
        onSave={async (representation) => {
          if (!repFor) return;
          await updateParty(deal.id, repFor.id, { representation });
          if (representation) {
            const exists = (deal.checklist ?? []).some((i) => i.party_id === repFor.id && i.name.toLowerCase().includes("procuração"));
            if (!exists) {
              await addChecklistItem(deal.id, {
                name: "Procuração",
                category: "juridico",
                required: true,
                description: "Documento de procuração para representação legal.",
                partyId: repFor.id,
              } as any);
            }
          }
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
        {parties.length === 0 && (
          <div className="p-4 border border-border rounded-2xl bg-card text-sm text-muted-foreground">
            Nenhuma parte cadastrada.
          </div>
        )}

        {rolesToRender.map((role) => {
          const items = partiesByRole[role] ?? [];
          const incompleteCount = items.filter(isIncompleteParty).length;
          const visibleItems = (showIncomplete[role] ? items : items.filter((p) => !isIncompleteParty(p)));
          const canAddPrimaryRole =
            (deal.type === "SALE" && (role === "buyer" || role === "owner")) ||
            (deal.type !== "SALE" && (role === "tenant" || role === "owner"));
          const emptyState =
            visibleItems.length === 0
              ? role === "owner" || role === "buyer" || role === "tenant"
                ? `Nenhum ${roleOptionLabel[role] ?? role} definido.`
                : `Nenhuma parte cadastrada para ${roleLabel[role] ?? role}.`
              : null;

          // Aggregate the role-section status so users can scan the panel
          // without expanding every card. We surface signature progress + the
          // count of incomplete (data-missing) registers since these are the
          // two most actionable signals for an operator.
          const completeItems = items.filter((p) => !isIncompleteParty(p));
          const signersInRole = (deal.signers ?? []).filter((s) =>
            completeItems.some((p) => p.id === s.id || p.email === s.email)
          );
          const signedInRole = signersInRole.filter((s) => (s.status ?? "").toUpperCase() === "SIGNED").length;
          const ddPending = completeItems.filter((p) => (p.due_diligence?.status ?? "").toUpperCase() === "PENDING").length;
          const sectionTone: StatusTone =
            completeItems.length === 0
              ? "neutral"
              : signersInRole.length > 0 && signedInRole === signersInRole.length
                ? "ok"
                : ddPending > 0 || (signersInRole.length > 0 && signedInRole < signersInRole.length)
                  ? "pending"
                  : "neutral";
          const sectionSummary =
            signersInRole.length > 0
              ? `${signedInRole}/${signersInRole.length} assinaturas`
              : completeItems.length > 0
                ? `${completeItems.length} cadastrad${completeItems.length === 1 ? "a" : "as"}`
                : "Sem cadastros";

          return (
            <div key={role} className="border border-border rounded-2xl bg-card overflow-hidden">
              <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <StatusDot tone={sectionTone} />
                  <span className="text-sm font-bold text-foreground truncate">{roleLabel[role] ?? role}</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground shrink-0">
                  <span>{sectionSummary}</span>
                </div>
              </div>

              {emptyState && (
                <div className="p-4 flex items-center justify-between gap-3">
                  <div className="text-sm text-muted-foreground">{emptyState}</div>
                  <Button
                    size="sm"
                    className="gap-2"
                    onClick={() =>
                      setAddingRole({
                        role,
                        title: `Adicionar ${roleOptionLabel[role] ?? "parte"}`,
                        description: "Cadastre a pessoa e defina o papel dela na transação.",
                        isPrimary: canAddPrimaryRole,
                      })
                    }
                  >
                    <UserPlus className="w-4 h-4" />
                    Adicionar
                  </Button>
                </div>
              )}

              {incompleteCount > 0 && !showIncomplete[role] && (
                <div className="px-4 py-3 border-t border-border bg-muted/30 flex items-center justify-between">
                  <div className="text-xs text-muted-foreground">
                    {incompleteCount} registro{incompleteCount > 1 ? "s" : ""} com dados incompletos oculto{incompleteCount > 1 ? "s" : ""}.
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setShowIncomplete((prev) => ({ ...prev, [role]: true }))}
                  >
                    Ver
                  </Button>
                </div>
              )}

              <div className="divide-y divide-border">
                {visibleItems.map((p) => {
                const signer = (deal.signers ?? []).find((s) => s.id === p.id);
                const label = partyNameById[p.id];
                const ddStatusRaw = (p.due_diligence?.status ?? "").toUpperCase();
                const ddStatus = ddStatusLabel[ddStatusRaw] ?? (p.due_diligence?.status ?? "—");
                const signStatusRaw = ((p.sign_status ?? signer?.status ?? "") as string).toUpperCase();
                const signStatus = signatureStatusLabel[signStatusRaw] ?? (p.sign_status ?? signer?.status ?? "—");
                const spouseList = spouseByPrincipalId[p.id] ?? [];
                const spouse = spouseList[0];
                const isCustomerPrimary =
                  (deal.type === "SALE" && p.role === "buyer" && p.is_primary) ||
                  (deal.type !== "SALE" && p.role === "tenant" && p.is_primary);
                const isOwnerPrimary = p.role === "owner" && p.is_primary;
                const needsSpouse = isCustomerPrimary || isOwnerPrimary;
                const isRepresented = !!p.representation?.representative_party_id;
                const representedBy = isRepresented ? partyNameById[p.representation!.representative_party_id] : null;
                const represents = principalsByRepresentativeId[p.id] ?? [];
                const canInvite = !!p.email && signStatusRaw !== "SIGNED" && !!signer;
                const inviteDisabledByRep =
                  (p.role === "buyer" || p.role === "tenant" || p.role === "owner") &&
                  p.representation &&
                  p.representation.representative_party_id &&
                  p.representation.requires_principal_signature === false;

                return (
                  <div key={p.id} className="px-4 py-3 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <div className="text-sm font-semibold text-foreground truncate">{label}</div>
                          {p.is_primary && (
                            <StatusPill tone="ok" icon={<Star className="w-3 h-3" />}>
                              Primário
                            </StatusPill>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground truncate">{p.email}</div>
                        {needsSpouse && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {spouse ? (
                              <StatusPill tone="neutral">
                                Cônjuge: {partyNameById[spouse.id]}
                              </StatusPill>
                            ) : p.no_spouse_declared ? (
                              <StatusPill tone="warning">Sem cônjuge</StatusPill>
                            ) : (
                              <StatusPill tone="critical">Cônjuge pendente</StatusPill>
                            )}
                          </div>
                        )}
                        {isRepresented && representedBy && (
                          <div className="mt-2">
                            <StatusPill tone="neutral" icon={<Scale className="w-3 h-3" />}>
                              Representado por: {representedBy}
                            </StatusPill>
                          </div>
                        )}
                        {represents.length > 0 && (
                          <div className="mt-2">
                            <StatusPill tone="neutral" icon={<Scale className="w-3 h-3" />}>
                              Representa: {represents.map((x) => partyNameById[x.id]).join(", ")}
                            </StatusPill>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-2 shrink-0">
                        <div className="flex flex-wrap justify-end gap-2">
                          {needsSpouse && (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                className="gap-2"
                                onClick={() => setSpouseFor({ partyId: p.id, label })}
                                disabled={!!spouse}
                              >
                                <Users className="w-4 h-4" />
                                Adicionar cônjuge
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="gap-2 border-status-warning/30 bg-status-warning-soft text-status-warning hover:bg-status-warning-soft/80"
                                onClick={async () => {
                                  await updateParty(deal.id, p.id, { no_spouse_declared: !p.no_spouse_declared });
                                  await onRefresh();
                                }}
                              >
                                {p.no_spouse_declared ? <Undo2 className="w-4 h-4" /> : <UserX className="w-4 h-4" />}
                                {p.no_spouse_declared ? "Desfazer" : "Sem cônjuge"}
                              </Button>
                            </>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-2 border-slate-200 bg-card text-foreground hover:bg-muted"
                            onClick={() => {
                              setRepFor(p);
                              setOpenRep(true);
                            }}
                            disabled={p.role === "spouse"}
                          >
                            <Scale className="w-4 h-4" />
                            Representação
                          </Button>
                        </div>

                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-2 border-status-ok/30 bg-status-ok-soft text-status-ok hover:bg-status-ok-soft/80"
                            onClick={async () => {
                              await setPartyPrimary(deal.id, p.id);
                              await onRefresh();
                            }}
                          >
                            <Star className="w-4 h-4" />
                            Definir primário
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-2 border-status-info/30 bg-status-info-soft text-status-info hover:bg-status-info-soft/80"
                            onClick={async () => {
                              if (signer) {
                                await inviteSigner(deal.id, signer.id);
                                await onRefresh();
                              }
                            }}
                            disabled={!canInvite || inviteDisabledByRep}
                          >
                            <Send className="w-4 h-4" />
                            Convidar portal
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={async () => {
                              setRemoving({ id: p.id, label });
                            }}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <div className="px-3 py-2 rounded-xl bg-muted flex items-center justify-between">
                        <span className="text-muted-foreground">Due Diligence</span>
                        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                          <StatusDot
                            tone={
                              ddStatusRaw === "APPROVED"
                                ? "ok"
                                : ddStatusRaw === "REJECTED"
                                  ? "critical"
                                  : ddStatusRaw === "PENDING"
                                    ? "pending"
                                    : "neutral"
                            }
                          />
                          {ddStatus}
                        </span>
                      </div>
                      <div className="px-3 py-2 rounded-xl bg-muted flex items-center justify-between">
                        <span className="text-muted-foreground">Assinatura</span>
                        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                          <StatusDot
                            tone={
                              signStatusRaw === "SIGNED"
                                ? "ok"
                                : signStatusRaw === "REJECTED"
                                  ? "critical"
                                  : signStatusRaw === "PENDING"
                                    ? "pending"
                                    : "neutral"
                            }
                          />
                          {signStatus}
                        </span>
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
                            ? (["buyer", "spouse", "owner", "guarantor", "attorney", "legal_representative", "guardian", "curator", "witness"] as const)
                            : (["tenant", "spouse", "owner", "guarantor", "attorney", "legal_representative", "guardian", "curator", "witness"] as const)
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
          );
        })}
      </div>
    </div>
  );
}
