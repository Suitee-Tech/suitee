import type { ReactNode } from "react";
import { AgentsProvider } from "../../app/context/AgentsContext";
import { DealChecklistsProvider } from "../../app/context/DealChecklistsContext";
import { FinanceProvider } from "../../app/context/FinanceContext";
import { ContractsProvider } from "../../app/context/ContractsContext";
import { CalendarProvider } from "../../app/context/CalendarContext";
import { MaintenanceProvider } from "../../app/context/MaintenanceContext";
import { DocumentsProvider } from "../../app/context/DocumentsContext";
import { AuditLogProvider } from "../../app/context/AuditLogContext";
import { KeysProvider } from "../../app/context/KeysContext";
import { InspectionsProvider } from "../../app/context/InspectionsContext";

export function CRMProviders({ children }: { children: ReactNode }) {
  return (
    <AuditLogProvider>
      <AgentsProvider>
        <DealChecklistsProvider>
          <ContractsProvider>
            <FinanceProvider>
              <CalendarProvider>
                <MaintenanceProvider>
                  <InspectionsProvider>
                    <KeysProvider>
                      <DocumentsProvider>{children}</DocumentsProvider>
                    </KeysProvider>
                  </InspectionsProvider>
                </MaintenanceProvider>
              </CalendarProvider>
            </FinanceProvider>
          </ContractsProvider>
        </DealChecklistsProvider>
      </AgentsProvider>
    </AuditLogProvider>
  );
}
