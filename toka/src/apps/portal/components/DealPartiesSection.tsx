import { CheckCircle2, Clock, Mail, Phone, Shield, User, XCircle } from "lucide-react";
import { clsx } from "clsx";
import type { PartyDTO, Signer } from "../../../shared/services/deal.service";
import { PortalSection } from "./PortalState";
import { portalRoleLabel } from "../lib/portalPersona";
import { maskDocument, isPartySignatureRequired, isSignerRequired, effectiveSignStatusForParty } from "./deal-detail/dealPartiesHelpers";
import { PartyStatusPill, RequiredSignaturePill } from "./deal-detail/DealPartiesPills";

export interface SignatureSnapshot {
  envelope_status?: string;
  my_signer?: { name?: string; status?: string; signed_at?: string };
  other_signers?: Array<{ name?: string; status?: string; signed_at?: string }>;
}

interface DealPartiesSectionProps {
  parties?: PartyDTO[];
  signers?: Signer[];
  myPartyId?: string;
  myEmail?: string;
  signatureSnapshot?: SignatureSnapshot;
  /** Estágio do deal — oculta PII de terceiros em fases iniciais (PROPOSAL/NEGOTIATION). */
  dealStatus?: string;
}

export function DealPartiesSection({ parties, signers, myPartyId, myEmail, signatureSnapshot, dealStatus }: DealPartiesSectionProps) {
  if (!parties || parties.length === 0) {
    if (import.meta.env.DEV && parties === undefined) {
      console.warn("[portal] DealPartiesSection received undefined parties; check ClientPortalDealDTO");
    }
    return null;
  }
  const hidePii = dealStatus === "PROPOSAL" || dealStatus === "NEGOTIATION";
  return (
    <PortalSection title="Partes envolvidas" subtitle="Quem está envolvido nesta transação">
      <ul className="space-y-3">
        {parties.map((party) => {
          const normalizedMyEmail = myEmail?.trim().toLowerCase();
          const normalizedPartyEmail = party.email?.trim().toLowerCase();
          const isMe =
            (myPartyId && party.id === myPartyId) ||
            Boolean(normalizedMyEmail && normalizedPartyEmail && normalizedPartyEmail === normalizedMyEmail);
          const associatedSigner = normalizedPartyEmail
            ? signers?.find((s) => s.email?.trim().toLowerCase() === normalizedPartyEmail)
            : undefined;
          const doc = maskDocument(party.document);
          return (
            <li key={party.id} className={clsx("rounded-xl border p-3 flex flex-col gap-2", isMe ? "border-status-ok/30 bg-status-ok-soft/50" : "border-border bg-card")}>
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center text-muted-foreground flex-shrink-0">
                  <User className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-bold text-foreground truncate">{party.name}</p>
                    {isMe && <span className="text-micro font-bold px-2 py-0.5 rounded-full bg-status-ok text-status-ok-foreground">Você</span>}
                  </div>
                  <p className="text-xs text-muted-foreground">{portalRoleLabel(party.role)}</p>
                  {doc && <p className="text-caption text-muted-foreground/80 mt-0.5">{doc}</p>}
                  <div className="flex items-center gap-3 mt-1 text-caption text-muted-foreground flex-wrap">
                    {party.email && (!hidePii || isMe) && (
                      <span className="inline-flex items-center gap-1"><Mail className="w-3 h-3" aria-hidden="true" /><span className="truncate max-w-[180px]">{party.email}</span></span>
                    )}
                    {party.phone && (!hidePii || isMe) && (
                      <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3" aria-hidden="true" />{party.phone}</span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap pl-12">
                <RequiredSignaturePill required={isPartySignatureRequired(party)} />
                <PartyStatusPill status={effectiveSignStatusForParty(party, signatureSnapshot, myEmail)} />
                {associatedSigner && associatedSigner.is_required === false && (
                  <span className="inline-flex items-center gap-1 text-micro font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                    <Shield className="w-3 h-3" aria-hidden="true" />Signatário opcional
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </PortalSection>
  );
}

interface DealSignersListProps { signers?: Signer[]; myEmail?: string; signatureSnapshot?: SignatureSnapshot; }

export function DealSignersList({ signers, myEmail, signatureSnapshot }: DealSignersListProps) {
  if (!signers || signers.length === 0) return null;
  const normalizedMyEmail = myEmail?.trim().toLowerCase();
  const others = signers.filter((s) => {
    if (!normalizedMyEmail) return true;
    return s.email?.trim().toLowerCase() !== normalizedMyEmail;
  });
  if (others.length === 0) return null;
  const envFinished = (signatureSnapshot?.envelope_status ?? "").toUpperCase() === "FINISHED";
  const snapshotByName = new Map<string, { status?: string }>();
  for (const o of signatureSnapshot?.other_signers ?? []) {
    if (o.name) snapshotByName.set(o.name.trim().toLowerCase(), o);
  }
  return (
    <div>
      <h4 className="text-caption font-bold text-muted-foreground uppercase tracking-wider mb-2 ml-1">Outros Assinantes</h4>
      <div className="space-y-2">
        {others.map((s) => {
          const fromSnapshot = snapshotByName.get((s.name ?? "").trim().toLowerCase())?.status?.toUpperCase();
          const effectiveStatus = envFinished ? "SIGNED" : fromSnapshot ?? s.status;
          return (
            <div key={s.id} className="flex items-center justify-between bg-card border border-border rounded-2xl p-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-label font-bold text-foreground truncate">{s.name}</p>
                  <RequiredSignaturePill required={isSignerRequired(s)} />
                </div>
                <p className="text-caption text-muted-foreground">{portalRoleLabel(s.role)}</p>
              </div>
              {effectiveStatus === "SIGNED" && <CheckCircle2 className="w-4 h-4 text-status-ok flex-shrink-0" aria-label="Assinado" />}
              {effectiveStatus === "PENDING" && <Clock className="w-4 h-4 text-status-pending flex-shrink-0" aria-label="Pendente" />}
              {(effectiveStatus === "REJECTED" || effectiveStatus === "REFUSED") && <XCircle className="w-4 h-4 text-status-critical flex-shrink-0" aria-label="Rejeitado" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
