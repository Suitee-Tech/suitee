import { useNavigate } from "react-router";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../../shared/ui/dialog";
import { useAuth } from "../../shared/context/AuthContext";
import { TwoFactorSetupWizard } from "../../shared/components/security/TwoFactorSetupWizard";

export function MandatoryCompany2FADialog() {
  const { pending2FACompanyId, dismiss2FARequirement, selectCompany, companies } = useAuth();
  const navigate = useNavigate();

  if (!pending2FACompanyId) return null;

  const companyName = companies.find((c) => c.id === pending2FACompanyId)?.name || "esta empresa";

  return (
    <Dialog
      open={Boolean(pending2FACompanyId)}
      onOpenChange={(open) => {
        if (!open) dismiss2FARequirement();
      }}
    >
      <DialogContent className="w-[calc(100%-2rem)] sm:max-w-lg max-h-[90vh] overflow-y-auto overflow-x-hidden p-5 sm:p-6">
        <div className="min-w-0 w-full space-y-4 overflow-x-hidden">
          <DialogHeader className="min-w-0 pr-6 text-left">
            <DialogTitle className="text-lg font-bold text-foreground break-words">
              Verificação em duas etapas obrigatória
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground break-words">
              A empresa {companyName} exige 2FA ativo para todos os membros da equipe.
            </DialogDescription>
          </DialogHeader>
          <TwoFactorSetupWizard
            reason={`Configure seu autenticador ou código por e-mail para acessar ${companyName}.`}
            onCompleted={async () => {
              const targetId = pending2FACompanyId;
              dismiss2FARequirement();
              try {
                await selectCompany(targetId);
                navigate("/");
              } catch {
                // Usuário permanece na tela atual se outra política bloquear
              }
            }}
            onCancel={dismiss2FARequirement}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
