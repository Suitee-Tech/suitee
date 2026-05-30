import { Outlet } from "react-router";
import { AdminProviders } from "./AdminProviders";

export function AdminRoot() {
  return (
    <AdminProviders>
      <Outlet />
    </AdminProviders>
  );
}

