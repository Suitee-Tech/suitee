import type { PartyDTO, DealType } from "../services/deal.service";
import { useDealsContext } from "../context/DealsContext";
import { PartyDueDiligenceCard as SharedPartyDueDiligenceCard } from "../../shared/components/PartyDueDiligenceCard";

export function PartyDueDiligenceCard({
  dealId,
  dealType,
  party,
  onRefresh,
}: {
  dealId: string;
  dealType: DealType;
  party: PartyDTO;
  onRefresh: () => Promise<void> | void;
}) {
  const { updatePartyDueDiligence } = useDealsContext();
  return (
    <SharedPartyDueDiligenceCard
      dealId={dealId}
      dealType={dealType}
      party={party}
      onRefresh={onRefresh}
      onUpdatePartyDueDiligence={updatePartyDueDiligence}
    />
  );
}
