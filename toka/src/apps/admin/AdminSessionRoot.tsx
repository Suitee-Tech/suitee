import { Outlet } from "react-router";
import { AdminSessionProviders } from "./AdminProviders";

export function AdminSessionRoot() {
  return (
    <AdminSessionProviders>
      <Outlet />
    </AdminSessionProviders>
  );
}
