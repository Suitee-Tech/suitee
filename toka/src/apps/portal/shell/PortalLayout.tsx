import { Outlet } from "react-router";
import { Toaster } from "sonner";
import { TermsAcceptanceModal } from "../../../shared/components/TermsAcceptanceModal";
import { portalService } from "../services/portal.service";
import { usePortalAuth } from "../context/PortalAuthContext";
import { PortalBottomNav } from "./PortalBottomNav";

export function PortalLayout() {
  const { logout } = usePortalAuth();
  return (
    <div className="min-h-screen bg-muted pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <Outlet />
      <PortalBottomNav />
      <TermsAcceptanceModal policyPath="/portal/privacy" onLogout={logout} settings={portalService} />
      <Toaster position="top-center" richColors />
    </div>
  );
}
