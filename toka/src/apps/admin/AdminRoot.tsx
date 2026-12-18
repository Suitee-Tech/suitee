import { Outlet } from "react-router";
import { RouteTitle } from "../../shared/components/RouteTitle";
import { AdminAuthProviders } from "./AdminAuthProviders";
import { MandatoryCompany2FADialog } from "./MandatoryCompany2FADialog";

export function AdminRoot() {
  return (
    <AdminAuthProviders>
      <RouteTitle />
      <Outlet />
      <MandatoryCompany2FADialog />
    </AdminAuthProviders>
  );
}

