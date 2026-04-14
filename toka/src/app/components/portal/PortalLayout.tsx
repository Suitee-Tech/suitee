import { Outlet } from "react-router";
import { PortalBottomNav } from "./BottomNav";

export function PortalLayout() {
  return (
    <div className="min-h-screen bg-muted pb-16">
      <Outlet />
      <PortalBottomNav />
    </div>
  );
}
