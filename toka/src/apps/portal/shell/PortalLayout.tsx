import { Outlet } from "react-router";
import { Toaster } from "sonner";
import { TermsAcceptanceModal } from "../../../shared/components/TermsAcceptanceModal";
import { usePortalAuth } from "../../../app/context/PortalAuthContext";
import { PortalBottomNav } from "../../../app/components/portal/BottomNav";

export function PortalLayout() {
  const { logout } = usePortalAuth();
  return (
    <div className="min-h-screen bg-muted pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <Outlet />
      <PortalBottomNav />
      <TermsAcceptanceModal policyPath="/portal/privacy" onLogout={logout} />
      <Toaster position="top-center" richColors />
    </div>
  );
}
