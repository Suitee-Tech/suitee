import type { DealDTO, DealType, PartyDTO, Proposal } from "../../../shared/services/deal.service";
import { portalRoleLabel } from "./portalPersona";

export interface ProposalPartyAcceptanceStatus {
  partyId: string;
  name: string;
  roleLabel: string;
  isMe: boolean;
  accepted: boolean;
  acceptedAt?: string;
}

export interface ProposalAcceptanceSummary {
  requiredCount: number;
  acceptedCount: number;
  allAccepted: boolean;
  myPartyId?: string;
  myAccepted: boolean;
  myAcceptedAt?: string;
  pendingNames: string[];
  partyStatuses: ProposalPartyAcceptanceStatus[];
}

function isRequiredProposalParty(party: PartyDTO, dealType: DealType): boolean {
  const customerRole = dealType === "RENT" ? "tenant" : "buyer";
  if (party.role !== customerRole && party.role !== "owner") return false;
  return party.signature_required ?? party.is_primary;
}

function resolveActingPartyId(deal: Pick<DealDTO, "my_party_id" | "parties">): string | undefined {
  if (!deal.my_party_id) return undefined;
  const parties = deal.parties ?? [];
  const mine = parties.find((p) => p.id === deal.my_party_id);
  if (!mine) return deal.my_party_id;

  const isRep =
    mine.role === "attorney" ||
    mine.role === "legal_representative" ||
    mine.role === "guardian" ||
    mine.role === "curator";
  if (!isRep) return mine.id;

  const principal = parties.find(
    (p) =>
      p.representation?.representative_party_id === mine.id &&
      p.representation.allow_representative_proposal &&
      p.is_primary,
  );
  return principal?.id ?? mine.id;
}

export function getProposalAcceptanceSummary(
  proposal: Proposal | null | undefined,
  deal: Pick<DealDTO, "type" | "parties" | "my_party_id">,
): ProposalAcceptanceSummary {
  if (!proposal) {
    return {
      requiredCount: 0,
      acceptedCount: 0,
      allAccepted: false,
      myPartyId: deal.my_party_id,
      myAccepted: false,
      pendingNames: [],
      partyStatuses: [],
    };
  }

  const parties = deal.parties ?? [];
  const actingPartyId = resolveActingPartyId(deal);
  const acceptedBy = proposal.accepted_by ?? [];
  const requiredParties = parties.filter((party) => isRequiredProposalParty(party, deal.type));

  const partyStatuses: ProposalPartyAcceptanceStatus[] = requiredParties.map((party) => {
    const match = acceptedBy.find((entry) => entry.party_id === party.id);
    const implicitlyAccepted = proposal.status === "ACCEPTED" && !acceptedBy.length;
    return {
      partyId: party.id,
      name: party.name || party.email || portalRoleLabel(party.role),
      roleLabel: portalRoleLabel(party.role),
      isMe: actingPartyId === party.id,
      accepted: Boolean(match) || implicitlyAccepted,
      acceptedAt: match?.accepted_at,
    };
  });

  const acceptedCount = partyStatuses.filter((p) => p.accepted).length;
  const requiredCount = partyStatuses.length;
  const pendingNames = partyStatuses.filter((p) => !p.accepted).map((p) => p.name);
  const myEntry = actingPartyId
    ? partyStatuses.find((p) => p.partyId === actingPartyId)
    : undefined;
  const directAcceptance = actingPartyId
    ? acceptedBy.find((entry) => entry.party_id === actingPartyId)
    : undefined;

  const myAccepted = Boolean(
    myEntry?.accepted || directAcceptance || proposal.status === "ACCEPTED",
  );
  const myAcceptedAt = myEntry?.acceptedAt ?? directAcceptance?.accepted_at;
  const allAccepted =
    proposal.status === "ACCEPTED" ||
    (requiredCount > 0 && pendingNames.length === 0);

  return {
    requiredCount,
    acceptedCount,
    allAccepted,
    myPartyId: actingPartyId,
    myAccepted,
    myAcceptedAt,
    pendingNames,
    partyStatuses,
  };
}
