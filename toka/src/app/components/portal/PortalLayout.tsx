export { PortalLayout } from "../../../apps/portal/shell/PortalLayout";

import { Outlet } from "react-router";
import { PortalBottomNav } from "./BottomNav";
import { Toaster } from "sonner";
import { TermsAcceptanceModal } from "../TermsAcceptanceModal";
import { usePortalAuth } from "../../context/PortalAuthContext";

function PortalLayoutApp() {
  const { logout } = usePortalAuth();
  return (
    <div className="min-h-screen bg-muted pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <Outlet />
      <PortalBottomNav />
      {/* #477 — Force aceite quando TermsVersion atual diferente da
          aceita pelo usuário. Bloqueante; oferece logout como escape. */}
      <TermsAcceptanceModal policyPath="/portal/privacy" onLogout={logout} />
      <Toaster position="top-center" richColors />
    </div>
  );
}

void PortalLayoutApp;
