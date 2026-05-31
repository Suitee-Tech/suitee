import type { ReactNode } from "react";
import { AgentsProvider } from "../../app/context/AgentsContext";
import { DealChecklistsProvider } from "../../app/context/DealChecklistsContext";
import { FinanceProvider } from "../../app/context/FinanceContext";
import { ContractsProvider } from "../../app/context/ContractsContext";
import { EsteiraDealsProvider } from "../../app/context/EsteiraDealsContext";
import { EsteiraDealMutationsProvider } from "../../app/context/EsteiraDealMutationsContext";
import { DealContractMutationsProvider } from "../../app/context/DealContractMutationsContext";
import { EsteiraDealPipelineProvider } from "../../app/context/EsteiraDealPipelineContext";
import { CalendarProvider } from "../../app/context/CalendarContext";
import { MaintenanceProvider } from "../../app/context/MaintenanceContext";
import { DocumentsProvider } from "../../app/context/DocumentsContext";
import { AuditLogProvider } from "../../app/context/AuditLogContext";
import { KeysProvider } from "../../app/context/KeysContext";
import { InspectionsProvider } from "../../app/context/InspectionsContext";
import { DealsBootstrapProvider } from "../../app/context/DealsBootstrapContext";

export function CRMProviders({ children }: { children: ReactNode }) {
  return (
    <AuditLogProvider>
      <DealsBootstrapProvider>
        <AgentsProvider>
          <DealChecklistsProvider>
            <ContractsProvider>
              <FinanceProvider>
                <CalendarProvider>
                  <MaintenanceProvider>
                    <InspectionsProvider>
                      <KeysProvider>
                        <DocumentsProvider>
                          <EsteiraDealPipelineProvider>
                            <DealContractMutationsProvider>
                              <EsteiraDealMutationsProvider>
                                <EsteiraDealsProvider>{children}</EsteiraDealsProvider>
                              </EsteiraDealMutationsProvider>
                            </DealContractMutationsProvider>
                          </EsteiraDealPipelineProvider>
                        </DocumentsProvider>
                      </KeysProvider>
                    </InspectionsProvider>
                  </MaintenanceProvider>
                </CalendarProvider>
              </FinanceProvider>
            </ContractsProvider>
          </DealChecklistsProvider>
        </AgentsProvider>
      </DealsBootstrapProvider>
    </AuditLogProvider>
  );
}
