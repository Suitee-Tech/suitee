import { ArrowRight, ShieldCheck } from "lucide-react";
import { Link } from "react-router";
import { usePortalMFAStatus } from "../../hooks/usePortalMFAStatus";

export function PortalSecurityBanner() {
  const { status } = usePortalMFAStatus();

  if (!status || status.enabled) {
    return null;
  }

  return (
    <div className="rounded-2xl border border-primary/25 bg-primary/5 p-4 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Reforce a segurança da sua conta</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Cadastre um aplicativo autenticador ou código por e-mail para proteger seu acesso ao portal.
            </p>
          </div>
        </div>
        <Link
          to="/portal/perfil?tab=seguranca"
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 transition-opacity shrink-0"
        >
          Ativar verificação em duas etapas
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    </div>
  );
}
