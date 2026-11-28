import { ShieldCheck, ShieldOff } from "lucide-react";
import type { PartyDTO } from "../../../../shared/services/deal.service";
import { SignatureStatusBadge } from "../../../../shared/components/signature/SignatureStatusBadge";

export function PartyStatusPill({ status }: { status?: PartyDTO["sign_status"] | string }) {
  if (!status) return null;
  return <SignatureStatusBadge kind="signer" status={status as PartyDTO["sign_status"]} size="sm" />;
}

export function RequiredSignaturePill({ required }: { required: boolean }) {
  if (required) {
    return (
      <span className="inline-flex items-center gap-1 text-micro font-bold px-2 py-0.5 rounded-full bg-status-critical-soft text-status-critical border border-status-critical/20">
        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
        Assinatura obrigatória
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-micro font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
      <ShieldOff className="w-3 h-3" aria-hidden="true" />
      Opcional
    </span>
  );
}
