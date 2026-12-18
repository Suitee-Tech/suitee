import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { settingsService } from "../../../services/settings.service";
import { Switch } from "../../../ui/switch";
import { Button } from "../../../ui/button";
import { SectionCard } from "../_shared";

interface CompanySecuritySectionProps {
  companyId: string;
  canManage: boolean;
}

export function CompanySecuritySection({ companyId, canManage }: CompanySecuritySectionProps) {
  const [require2FA, setRequire2FA] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadPolicy = useCallback(() => {
    if (!companyId || typeof settingsService?.getSecurityPolicy !== "function") {
      setLoading(false);
      return () => {};
    }
    let active = true;
    setLoading(true);
    setLoadError(false);
    settingsService
      .getSecurityPolicy()
      .then((pol) => {
        if (active) setRequire2FA(Boolean(pol?.require_2fa));
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [companyId]);

  useEffect(() => loadPolicy(), [loadPolicy]);

  const handleToggle = async (nextValue: boolean) => {
    if (!canManage || saving || loadError) return;
    const prev = require2FA;
    setRequire2FA(nextValue);
    setSaving(true);
    try {
      const updated = await settingsService.updateSecurityPolicy(nextValue);
      setRequire2FA(Boolean(updated.require_2fa));
      toast.success(
        updated.require_2fa
          ? "Autenticação em duas etapas obrigatória ativada para a equipe."
          : "Obrigatoriedade de 2FA da equipe desativada.",
      );
    } catch (err: any) {
      setRequire2FA(prev);
      toast.error(err?.response?.data?.message || "Não foi possível salvar a política de segurança.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard
      title="Segurança do Workspace"
      subtitle="Defina exigências de autenticação para todos os membros da equipe"
      delay={0.08}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-border bg-muted/30 p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-foreground">
              Exigir autenticação em duas etapas (2FA)
            </p>
            <p className="text-xs text-muted-foreground">
              Quando ativo, todos os corretores, gestores e administradores devem configurar aplicativo autenticador ou código por e-mail para acessar este workspace.
            </p>
            {loadError && (
              <div className="flex items-center gap-2 pt-1 text-xs text-status-critical">
                <span>Não foi possível carregar a política de segurança.</span>
                <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => loadPolicy()}>
                  Tentar novamente
                </Button>
              </div>
            )}
          </div>
        </div>
        <Switch
          aria-label="Exigir autenticação em duas etapas (2FA)"
          checked={require2FA}
          disabled={!canManage || loading || saving || loadError}
          onCheckedChange={(checked) => void handleToggle(Boolean(checked))}
        />
      </div>
    </SectionCard>
  );
}
