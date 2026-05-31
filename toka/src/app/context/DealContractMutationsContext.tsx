import type { ReactNode } from "react";
import { DealContractMutationsProvider as SharedDealContractMutationsProvider } from "../../shared/context/DealContractMutationsContext";
import { useDealsContext } from "./DealsContext";
import { usePropertiesContext } from "./PropertiesContext";
import { useEsteiraDealPipelineContext } from "./EsteiraDealPipelineContext";
import { useContractsContext } from "./ContractsContext";

export { useDealContractMutationsContext } from "../../shared/context/DealContractMutationsContext";

export function DealContractMutationsProvider({ children }: { children: ReactNode }) {
  const { fetchDealById } = useDealsContext();
  const { updatePropertyStatus } = usePropertiesContext();
  const { moveDeal } = useEsteiraDealPipelineContext();
  const { addContract } = useContractsContext();

  return (
    <SharedDealContractMutationsProvider
      fetchDealById={fetchDealById}
      updatePropertyStatus={updatePropertyStatus}
      moveDeal={moveDeal}
      addContract={addContract}
    >
      {children}
    </SharedDealContractMutationsProvider>
  );
}
