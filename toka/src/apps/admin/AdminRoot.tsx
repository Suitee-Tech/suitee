import { Outlet } from "react-router";
import { RouteTitle } from "../../shared/components/RouteTitle";
import { AdminAuthProviders } from "./AdminAuthProviders";

export function AdminRoot() {
  return (
    <AdminAuthProviders>
      <RouteTitle />
      <Outlet />
    </AdminAuthProviders>
  );
}

