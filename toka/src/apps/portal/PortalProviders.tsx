import { type ReactNode } from "react";
import { PortalAuthProvider } from "./context/PortalAuthContext";
import { PortalDealsProvider } from "./context/PortalDealsContext";
import { usePortalRealtimeSync } from "./hooks/usePortalRealtimeSync";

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
