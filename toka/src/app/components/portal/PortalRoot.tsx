import { Outlet } from "react-router";
import { PortalAuthProvider } from "../../context/PortalAuthContext";
import { PortalDealsProvider } from "../../context/PortalDealsContext";

/**
 * Root wrapper for all portal routes (/portal/*).
 * Provides PortalAuthContext — completely isolated from the admin AuthContext.
 */
export function PortalRoot() {
  return (
    <PortalAuthProvider>
      <PortalDealsProvider>
        <Outlet />
      </PortalDealsProvider>
    </PortalAuthProvider>
  );
}
