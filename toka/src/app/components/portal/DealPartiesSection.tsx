import { CheckCircle2, Clock, Mail, Phone, Shield, ShieldCheck, ShieldOff, User, XCircle } from "lucide-react";
import { clsx } from "clsx";
import type { PartyDTO, PartyRole, Signer } from "../../services/deal.service";
import { PortalSection } from "./PortalState";

const ROLE_LABELS: Record<PartyRole, string> = {
  tenant: "Inquilino",
  buyer: "Comprador",
  owner: "Proprietário",
  guarantor: "Fiador/Avalista",
  witness: "Testemunha",
  spouse: "Cônjuge",
  attorney: "Procurador(a)",
  legal_representative: "Representante legal",
  guardian: "Tutor(a)",
  curator: "Curador(a)",
};

function maskDocument(doc?: string): string | null {
  if (!doc) return null;
  const digits = doc.replace(/\D/g, "");
  if (digits.length === 11) {
    return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
  }
  if (digits.length === 14) {
    return `**.${digits.slice(2, 5)}.${digits.slice(5, 8)}/****-**`;
  }
  return doc;
}

function isPartySignatureRequired(party: PartyDTO): boolean {
  // Backend semantic: when undefined, falls back to is_primary.
  return party.signature_required ?? Boolean(party.is_primary);
}

function isSignerRequired(signer: Signer): boolean {
  // Backend semantic: when undefined, defaults to true.
  return signer.is_required ?? true;
}

function PartyStatusPill({ status }: { status?: PartyDTO["sign_status"] }) {
  if (!status) return null;
  const config = {
    SIGNED: { label: "Assinou", className: "bg-emerald-50 text-emerald-700", Icon: CheckCircle2 },
    PENDING: { label: "Pendente", className: "bg-amber-50 text-amber-700", Icon: Clock },
    REJECTED: { label: "Recusou", className: "bg-red-50 text-red-700", Icon: XCircle },
  }[status];
  if (!config) return null;
  const { label, className, Icon } = config;
  return (
    <span className={clsx("inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded", className)}>
      <Icon className="w-3 h-3" aria-hidden="true" />
      {label}
    </span>
  );
}

function RequiredSignaturePill({ required }: { required: boolean }) {
  if (required) {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-100">
        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
        Assinatura obrigatória
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
      <ShieldOff className="w-3 h-3" aria-hidden="true" />
      Opcional
    </span>
  );
}

interface DealPartiesSectionProps {
  parties?: PartyDTO[];
  signers?: Signer[];
  myPartyId?: string;
  myEmail?: string;
}

export function DealPartiesSection({ parties, signers, myPartyId, myEmail }: DealPartiesSectionProps) {
  if (!parties || parties.length === 0) {
    if (import.meta.env.DEV && parties === undefined) {
      // Dev-only signal: backend should always send `parties[]` to the portal.
      // eslint-disable-next-line no-console
      console.warn("[portal] DealPartiesSection received undefined parties; check ClientPortalDealDTO");
    }
    return null;
  }

  return (
    <PortalSection title="Partes envolvidas" subtitle="Quem está envolvido nesta transação">
      <ul className="space-y-3">
        {parties.map((party) => {
          const isMe = (myPartyId && party.id === myPartyId) || (myEmail && party.email && party.email === myEmail);
          const required = isPartySignatureRequired(party);
          const document = maskDocument(party.document);
          const associatedSigner = signers?.find((s) => s.email === party.email);
          return (
            <li
              key={party.id}
              className={clsx(
                "rounded-xl border p-3 flex flex-col gap-2",
                isMe ? "border-emerald-200 bg-emerald-50/40" : "border-slate-100 bg-white"
              )}
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 flex-shrink-0">
                  <User className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-[14px] font-bold text-slate-800 truncate">{party.name}</p>
                    {isMe && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white">Você</span>
                    )}
                  </div>
                  <p className="text-[12px] text-slate-500">{ROLE_LABELS[party.role] ?? party.role}</p>
                  {document && <p className="text-[11px] text-slate-400 mt-0.5">{document}</p>}
                  <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-500 flex-wrap">
                    {party.email && (
                      <span className="inline-flex items-center gap-1">
                        <Mail className="w-3 h-3" aria-hidden="true" />
                        <span className="truncate max-w-[180px]">{party.email}</span>
                      </span>
                    )}
                    {party.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3 h-3" aria-hidden="true" />
                        {party.phone}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap pl-12">
                <RequiredSignaturePill required={required} />
                <PartyStatusPill status={party.sign_status} />
                {associatedSigner && associatedSigner.is_required === false && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                    <Shield className="w-3 h-3" aria-hidden="true" />
                    Signatário opcional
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

interface DealSignersListProps {
  signers?: Signer[];
  myEmail?: string;
}

export function DealSignersList({ signers, myEmail }: DealSignersListProps) {
  if (!signers || signers.length === 0) return null;
  const others = signers.filter((s) => s.email !== myEmail);
  if (others.length === 0) return null;
  return (
    <div>
      <h4 className="text-[12px] font-bold text-slate-500 uppercase tracking-wider mb-2 ml-1">Outros Assinantes</h4>
      <div className="space-y-2">
        {others.map((s) => {
          const required = isSignerRequired(s);
          return (
            <div key={s.id} className="flex items-center justify-between bg-white border border-slate-100 rounded-lg p-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-[13px] font-bold text-slate-800 truncate">{s.name}</p>
                  <RequiredSignaturePill required={required} />
                </div>
                <p className="text-[11px] text-slate-500 capitalize">{s.role}</p>
              </div>
              {s.status === "SIGNED" && <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" aria-label="Assinado" />}
              {s.status === "PENDING" && <Clock className="w-4 h-4 text-amber-500 flex-shrink-0" aria-label="Pendente" />}
              {s.status === "REJECTED" && <XCircle className="w-4 h-4 text-red-500 flex-shrink-0" aria-label="Rejeitado" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
