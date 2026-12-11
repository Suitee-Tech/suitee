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

  const normalizedEmail = userEmail?.trim().toLowerCase();
  const mySignerInfo = normalizedEmail
    ? deal.signers?.find((s) => s.email?.trim().toLowerCase() === normalizedEmail)
    : undefined;
  const totalSigners = signatureView?.total_count ?? deal.signers?.length ?? 0;
  const signedSigners =
    signatureView?.signed_count ?? deal.signers?.filter((s) => s.status === "SIGNED").length ?? 0;
  const isAmendment = Boolean(signatureView?.is_amendment);
  const allSigned = totalSigners > 0 && signedSigners >= totalSigners;
  const contractSummary = allSigned
    ? isAmendment
      ? "Todas as assinaturas deste aditivo foram concluídas."
      : "Todas as assinaturas deste contrato foram concluídas."
    : isAmendment
      ? "O aditivo contratual está pronto para assinatura digital."
      : "O contrato está pronto para assinatura digital.";

  return (
    <div className="mt-3 p-4 bg-muted/50 border border-border rounded-2xl space-y-4">
      <p className="text-label text-muted-foreground">{contractSummary}</p>

      {mySignerInfo && (
        <ClientSignaturePanel
          dealId={deal.id}
          userEmail={userEmail}
          mySignerInfo={mySignerInfo}
          realtimeNonce={signatureRealtimeNonce}
          hideOtherSigners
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
