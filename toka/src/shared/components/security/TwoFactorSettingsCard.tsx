import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { AxiosInstance } from "axios";
import { KeyRound, Mail, RefreshCw, ShieldAlert, ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import api from "../../services/api";
import {
  authorize2FAReconfigure,
  disable2FA,
  getMFAStatus,
  regenerateRecoveryCodes,
  requestStepUpSecurityCode,
  type MFAStatus,
} from "../../services/auth.service";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { PasswordInput } from "./PasswordInput";
import { RecoveryCodesPanel } from "./RecoveryCodesPanel";
import { TwoFactorSetupWizard } from "./TwoFactorSetupWizard";

interface TwoFactorSettingsCardProps {
  apiClient?: AxiosInstance;
  className?: string;
  onStatusChange?: (status: MFAStatus) => void;
}

type ActionModalMode = "setup" | "reconfigure" | "regenerate" | "disable" | null;

export function TwoFactorSettingsCard({ apiClient = api, className, onStatusChange }: TwoFactorSettingsCardProps) {
  const [status, setStatus] = useState<MFAStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [mode, setMode] = useState<ActionModalMode>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [securityCode, setSecurityCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [regeneratedCodes, setRegeneratedCodes] = useState<string[] | null>(null);
  const currentPwdId = useId();
  const secCodeId = useId();
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      setLoadError(false);
      const data = await getMFAStatus(apiClient);
      setStatus(data);
      if (data && typeof data.enabled === "boolean") {
        onStatusChangeRef.current?.(data);
      }
    } catch {
      setLoadError(true);
    } finally {
      setLoadingStatus(false);
    }
  }, [apiClient]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const resetStepUp = () => {
    setMode(null);
    setCurrentPassword("");
    setSecurityCode("");
    setRegeneratedCodes(null);
  };

  const handleSendStepUpCode = async () => {
    if (busy || cooldown > 0) return;
    setBusy(true);
    try {
      await requestStepUpSecurityCode(apiClient);
      setCooldown(60);
      toast.success("Código de segurança enviado para seu e-mail.");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Não foi possível enviar o código.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmStepUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword.trim() && !securityCode.trim()) {
      toast.error("Informe sua senha atual ou código de segurança.");
      return;
    }
    setBusy(true);
    const payload = {
      ...(currentPassword.trim() ? { current_password: currentPassword } : {}),
      ...(securityCode.trim() ? { security_code: securityCode.trim() } : {}),
    };
    try {
      if (mode === "disable") {
        await disable2FA(payload, apiClient);
        toast.success("Autenticação em duas etapas desativada.");
        resetStepUp();
        await loadStatus();
      } else if (mode === "regenerate") {
        const res = await regenerateRecoveryCodes(payload, apiClient);
        setRegeneratedCodes(res.recovery_codes);
        toast.success("Novos códigos de recuperação gerados.");
        await loadStatus();
      } else if (mode === "reconfigure") {
        await authorize2FAReconfigure(payload, apiClient);
        setCurrentPassword("");
        setSecurityCode("");
        setMode("setup");
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Não foi possível validar sua solicitação.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={className}>
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-6 space-y-5 min-w-0 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-5 w-5 shrink-0 text-primary" />
              <h3 className="text-base font-semibold text-foreground">Autenticação em duas etapas (2FA)</h3>
              {status ? (
                status.enabled ? (
                  <Badge variant="default">
                    Ativo · {status.method === "totp" ? "Aplicativo" : "E-mail"}
                  </Badge>
                ) : (
                  <Badge variant="secondary">Desativado</Badge>
                )
              ) : loadingStatus ? (
                <Badge variant="secondary">Carregando...</Badge>
              ) : (
                <Badge variant="secondary">Indisponível</Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Proteja seu acesso exigindo um código no aplicativo autenticador ou enviado por e-mail além da sua senha.
            </p>
          </div>
          {loadError && (
            <Button type="button" variant="outline" size="sm" onClick={() => void loadStatus()}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              Recarregar
            </Button>
          )}
        </div>

        {status?.enforced_by_company && (
          <div className="flex items-start gap-2.5 rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs text-foreground">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              Política obrigatória ativa nas empresas: <strong>{status.enforcing_company_names?.join(", ")}</strong>. A desativação do 2FA está bloqueada enquanto esta política estiver vigente.
            </span>
          </div>
        )}

        {status && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 text-xs">
            <span className="text-muted-foreground">
              E-mail confirmado: <strong className="text-foreground">{status.email_verified ? "Sim" : "Pendente"}</strong>
              {status.enabled && (
                <>
                  {" · "}Códigos de recuperação restantes:{" "}
                  <strong className="text-foreground">{status.recovery_codes_remaining}</strong>
                </>
              )}
            </span>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={status.enabled ? "outline" : "default"}
                onClick={() => {
                  const target: ActionModalMode = status.enabled ? "reconfigure" : "setup";
                  setMode(mode === target || (status.enabled && mode === "setup") ? null : target);
                }}
              >
                {status.enabled ? "Alterar método" : "Ativar 2FA"}
              </Button>
              {status.enabled && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setRegeneratedCodes(null);
                      setMode(mode === "regenerate" ? null : "regenerate");
                    }}
                  >
                    <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                    Novos códigos
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={status.enforced_by_company}
                    onClick={() => setMode(mode === "disable" ? null : "disable")}
                  >
                    <ShieldOff className="mr-1.5 h-3.5 w-3.5" />
                    Desativar
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        {mode === "setup" && (
          <div className="border-t border-border pt-5 min-w-0 overflow-hidden">
            <TwoFactorSetupWizard
              apiClient={apiClient}
              defaultMethod={status?.method === "email" ? "email" : "totp"}
              onCompleted={() => {
                resetStepUp();
                void loadStatus();
              }}
              onCancel={resetStepUp}
            />
          </div>
        )}

        {(mode === "reconfigure" || mode === "regenerate" || mode === "disable") && (
          <div className="rounded-2xl border border-border bg-muted/20 p-4 sm:p-5 space-y-4">
            {regeneratedCodes ? (
              <div className="space-y-4">
                <p className="text-xs leading-relaxed font-medium text-foreground">
                  Novos códigos de recuperação gerados (os anteriores foram invalidados). Guarde-os em um local seguro:
                </p>
                <RecoveryCodesPanel codes={regeneratedCodes} />
                <Button type="button" size="sm" className="rounded-xl" onClick={resetStepUp}>
                  Concluir
                </Button>
              </div>
            ) : (
              <form onSubmit={handleConfirmStepUp} className="space-y-4">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {status?.has_password === false
                    ? mode === "disable"
                      ? "Para desativar a autenticação em duas etapas, informe um código de segurança."
                      : mode === "reconfigure"
                        ? "Para alterar o método de autenticação em duas etapas, informe um código de segurança."
                        : "Para gerar novos códigos de recuperação, informe um código de segurança."
                    : mode === "disable"
                      ? "Para desativar a autenticação em duas etapas, confirme sua senha atual ou um código de segurança."
                      : mode === "reconfigure"
                        ? "Para alterar o método de autenticação em duas etapas, confirme sua senha atual ou um código de segurança."
                        : "Para gerar novos códigos de recuperação, confirme sua senha atual ou um código de segurança."}
                </p>
                <div className={status?.has_password === false ? "grid grid-cols-1 gap-4" : "grid grid-cols-1 sm:grid-cols-2 gap-4"}>
                  {status?.has_password !== false && (
                    <div className="space-y-1.5">
                      <label htmlFor={currentPwdId} className="block text-xs font-semibold text-foreground">Senha atual</label>
                      <PasswordInput
                        id={currentPwdId}
                        autoComplete="current-password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="Sua senha atual"
                        className="h-11 py-2.5 bg-background"
                      />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <label htmlFor={secCodeId} className="block text-xs font-semibold text-foreground">
                      {status?.has_password === false ? "Código de segurança" : "Ou código de segurança"}
                    </label>
                    <Input
                      id={secCodeId}
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={securityCode}
                      onChange={(e) => setSecurityCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="000000"
                      className="h-11 rounded-xl bg-background text-center font-mono text-base sm:text-sm font-semibold tracking-[0.25em] tabular-nums placeholder:tracking-[0.25em]"
                    />
                    <p className="text-caption text-muted-foreground">Aplicativo autenticador ou e-mail (6 dígitos).</p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-border/60 pt-3.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full sm:w-auto tabular-nums"
                    onClick={() => void handleSendStepUpCode()}
                    disabled={busy || cooldown > 0}
                  >
                    <Mail className="h-3.5 w-3.5" />
                    {cooldown > 0 ? `Reenviar em ${cooldown}s` : "Enviar código por e-mail"}
                  </Button>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={resetStepUp} disabled={busy}>
                      Cancelar
                    </Button>
                    <Button type="submit" size="sm" variant={mode === "disable" ? "destructive" : "default"} loading={busy}>
                      {mode === "disable"
                        ? "Confirmar desativação"
                        : mode === "reconfigure"
                          ? "Continuar"
                          : "Gerar códigos"}
                    </Button>
                  </div>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
