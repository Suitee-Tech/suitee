import { Outlet } from "react-router";
import { PortalBottomNav } from "./BottomNav";
import { Toaster } from "sonner";

export function PortalLayout() {
  return (
    <div className="min-h-screen bg-muted pb-16">
      <Outlet />
      <PortalBottomNav />
      <Toaster position="top-center" richColors />
    </div>
  );
}
