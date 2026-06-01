import { Outlet } from "react-router";
import { PortalProviders } from "./PortalProviders";

export function PortalRoot() {
  return (
    <PortalProviders>
      <Outlet />
    </PortalProviders>
  );
}
