import { Outlet } from "react-router";
import { PortalBottomNav } from "./BottomNav";
import { Toaster } from "sonner";

export function PortalLayout() {
  return (
    <div className="min-h-screen bg-muted pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <Outlet />
      <PortalBottomNav />
      <Toaster position="top-center" richColors />
    </div>
  );
}
