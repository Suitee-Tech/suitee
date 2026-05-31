import type { ReactNode } from "react";
import { DealsBootstrapProvider } from "../../app/context/DealsBootstrapContext";
import { DealContractMutationsProvider } from "../../app/context/DealContractMutationsContext";
import { EsteiraDealPipelineProvider } from "../../app/context/EsteiraDealPipelineContext";

export function EsteiraRouteProviders({ children }: { children: ReactNode }) {
  return (
    <DealsBootstrapProvider>
      <EsteiraDealPipelineProvider>
        <DealContractMutationsProvider>{children}</DealContractMutationsProvider>
      </EsteiraDealPipelineProvider>
    </DealsBootstrapProvider>
  );
}
