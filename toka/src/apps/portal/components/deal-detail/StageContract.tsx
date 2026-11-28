import type { DealDTO } from "../../../../shared/services/deal.service";
import type { PortalSignatureView } from "../../services/portal.service";
import { DealSignersList } from "../DealPartiesSection";
import { ClientSignaturePanel } from "./ClientSignaturePanel";

export function StageContract({
  deal,
  userEmail,
  signatureRealtimeNonce,
  signatureView,
}: {
  deal: DealDTO;
  userEmail?: string;
  signatureRealtimeNonce?: number;
  signatureView?: PortalSignatureView | null;
}) {
  if (deal.status !== "CONTRACT" && deal.status !== "CONVERTED") {
    return (
      <div className="mt-3 p-3 bg-muted/50 rounded-2xl">
        <p className="text-label text-muted-foreground">
          O contrato será gerado após a aprovação da análise.
        </p>
      </div>
    );
  }

  const mySignerInfo = deal.signers?.find((s) => s.email === userEmail);

  return (
    <div className="mt-3 p-4 bg-muted/50 border border-border rounded-2xl space-y-4">
      <p className="text-label text-muted-foreground">O contrato está pronto para assinatura digital.</p>

      {mySignerInfo && (
        <ClientSignaturePanel
          dealId={deal.id}
          userEmail={userEmail}
          mySignerInfo={mySignerInfo}
          realtimeNonce={signatureRealtimeNonce}
        />
      )}

      <DealSignersList
        signers={deal.signers}
        myEmail={userEmail}
        signatureSnapshot={signatureView ?? undefined}
      />
    </div>
  );
}
