import { type ReactNode } from "react";
import { PortalAuthProvider } from "../../app/context/PortalAuthContext";
import { PortalDealsProvider } from "../../app/context/PortalDealsContext";
import { usePortalRealtimeSync } from "../../app/hooks/portal/usePortalRealtimeSync";

export function PortalProviders({ children }: { children: ReactNode }) {
  return (
    <PortalAuthProvider>
      <PortalDealsProvider>
        <PortalRealtimeBridge />
        {children}
      </PortalDealsProvider>
    </PortalAuthProvider>
  );
}

function PortalRealtimeBridge() {
  usePortalRealtimeSync();
  return null;
}
