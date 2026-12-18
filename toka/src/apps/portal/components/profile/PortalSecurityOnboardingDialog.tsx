import { toast } from "sonner";
import { useLocation } from "react-router";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../../../../shared/ui/dialog";
import { TwoFactorSetupWizard } from "../../../../shared/components/security/TwoFactorSetupWizard";
import { usePortalAuth } from "../../context/PortalAuthContext";
import portalApi from "../../services/portal-api";
import { dismissPortal2FAPrompt, isPortal2FADismissed, usePortalMFAStatus } from "../../hooks/usePortalMFAStatus";

interface PortalSecurityOnboardingDialogProps {
  termsResolved: boolean;
}

export function PortalSecurityOnboardingDialog({ termsResolved }: PortalSecurityOnboardingDialogProps) {
  const location = useLocation();
  const { user, refreshUserData } = usePortalAuth();
  const { status, loading, refresh, setStatus } = usePortalMFAStatus();

  const accountId = user?.id;
  const shouldOpen =
    termsResolved &&
    Boolean(accountId) &&
    !loading &&
    status !== null &&
    status.enabled === false &&
    location.pathname !== "/portal/perfil" &&
    !isPortal2FADismissed(accountId);

  if (!shouldOpen) return null;

  const handleDismiss = () => {
    dismissPortal2FAPrompt(accountId);
  };

  return (
    <Dialog
      open={shouldOpen}
      onOpenChange={(open) => {
        if (!open) {
          handleDismiss();
          void refresh();
        }
      }}
    >
      <DialogContent className="w-[calc(100%-2rem)] sm:max-w-lg max-h-[90vh] overflow-y-auto overflow-x-hidden p-5 sm:p-6">
        <div className="min-w-0 w-full space-y-4 overflow-x-hidden">
          <DialogHeader className="min-w-0 pr-6 text-left">
            <DialogTitle className="text-lg font-bold text-foreground break-words">
              Proteja seu acesso com verificação em duas etapas
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground break-words">
              Cadastre um aplicativo autenticador ou confirmação por e-mail para proteger seus documentos, contratos e pagamentos.
            </DialogDescription>
          </DialogHeader>
          <TwoFactorSetupWizard
            apiClient={portalApi}
            cancelLabel="Configurar depois"
            onCompleted={(res) => {
              if (status) {
                setStatus({
                  ...status,
                  enabled: true,
                  method: res.method,
                  has_totp: res.method === "totp" || status.has_totp,
                  recovery_codes_remaining: res.recovery_codes?.length ?? status.recovery_codes_remaining,
                });
              }
              void refresh();
              void refreshUserData().catch(() => {});
              toast.success("Verificação em duas etapas ativada com sucesso!");
            }}
            onCancel={handleDismiss}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
