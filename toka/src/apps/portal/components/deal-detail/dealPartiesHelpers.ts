import type { PartyDTO, Signer } from "../../../../shared/services/deal.service";
import type { SignatureSnapshot } from "../DealPartiesSection";

export function maskDocument(doc?: string): string | null {
  if (!doc) return null;
  const digits = doc.replace(/\D/g, "");
  if (digits.length === 11) {
    return "***." + digits.slice(3, 6) + "." + digits.slice(6, 9) + "-**";
  }
  if (digits.length === 14) {
    return "**." + digits.slice(2, 5) + "." + digits.slice(5, 8) + "/****-**";
  }
  return doc;
}

export function isPartySignatureRequired(party: PartyDTO): boolean {
  return party.signature_required ?? Boolean(party.is_primary);
}

export function isSignerRequired(signer: Signer): boolean {
  return signer.is_required ?? true;
}

export function effectiveSignStatusForParty(
  party: PartyDTO,
  snapshot: SignatureSnapshot | undefined,
  myEmail: string | undefined,
): PartyDTO["sign_status"] | undefined {
  const envStatus = (snapshot?.envelope_status ?? "").toUpperCase();
  const partyEmail = party.email?.toLowerCase();
  const matchesMe = !!partyEmail && !!myEmail && partyEmail === myEmail.toLowerCase();
  if (snapshot) {
    const fromSnapshot = matchesMe ? snapshot.my_signer : undefined;
    const fromOthers =
      !matchesMe || !fromSnapshot
        ? snapshot.other_signers?.find(
            (s) => (s.name ?? "").trim().toLowerCase() === (party.name ?? "").trim().toLowerCase(),
          )
        : undefined;
    const candidate = (fromSnapshot ?? fromOthers)?.status?.toUpperCase();
    if (candidate === "SIGNED" || candidate === "REJECTED" || candidate === "REFUSED") {
      return (candidate === "REFUSED" ? "REJECTED" : candidate) as PartyDTO["sign_status"];
    }
  }
  if (envStatus === "FINISHED") {
    return "SIGNED";
  }
  return party.sign_status;
}
