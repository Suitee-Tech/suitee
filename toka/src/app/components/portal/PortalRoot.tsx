export { PortalRoot } from "../../../apps/portal/PortalRoot";

import { Outlet } from "react-router";
import { PortalAuthProvider } from "../../context/PortalAuthContext";
import { PortalDealsProvider } from "../../context/PortalDealsContext";
import { usePortalRealtimeSync } from "../../hooks/portal/usePortalRealtimeSync";

/**
 * Root wrapper for all portal routes (/portal/*).
 * Provides PortalAuthContext — completely isolated from the admin AuthContext.
 */
function PortalRootApp() {
  return (
    <PortalAuthProvider>
      <PortalDealsProvider>
        <PortalRealtimeBridge />
        <Outlet />
      </PortalDealsProvider>
    </PortalAuthProvider>
  );
}

function PortalRealtimeBridge() {
  usePortalRealtimeSync();
  return null;
}

void PortalRootApp;
