import type { ReactNode } from "react";
import { DealsBootstrapProvider } from "../../app/context/DealsBootstrapContext";
import { DealContractMutationsProvider } from "../../app/context/DealContractMutationsContext";
import { EsteiraDealMutationsProvider } from "../../app/context/EsteiraDealMutationsContext";
import { EsteiraDealPipelineProvider } from "../../app/context/EsteiraDealPipelineContext";

export function EsteiraRouteProviders({ children }: { children: ReactNode }) {
  return (
    <DealsBootstrapProvider>
      <EsteiraDealPipelineProvider>
        <DealContractMutationsProvider>
          <EsteiraDealMutationsProvider>{children}</EsteiraDealMutationsProvider>
        </DealContractMutationsProvider>
      </EsteiraDealPipelineProvider>
    </DealsBootstrapProvider>
  );
}
