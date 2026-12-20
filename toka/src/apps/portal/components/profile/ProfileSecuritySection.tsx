import { useId } from "react";
import { KeyRound, Mail } from "lucide-react";
import { Button } from "../../../../shared/ui/button";
import { PasswordRequirementsList } from "../../../../shared/components/security/PasswordRequirementsList";
import { PasswordInput } from "../../../../shared/components/security/PasswordInput";
import { TwoFactorSettingsCard } from "../../../../shared/components/security/TwoFactorSettingsCard";
import type { MFAStatus } from "../../../../shared/services/auth.service";
import portalApi from "../../services/portal-api";

export interface PortalPasswordForm {
  current: string;
  next: string;
  confirm: string;
  securityCode: string;
}

interface ProfileSecuritySectionProps {
  hasPassword: boolean | null;
  hasTotp?: boolean;
  passwordForm: PortalPasswordForm;
  setPasswordForm: React.Dispatch<React.SetStateAction<PortalPasswordForm>>;
  passwordSaving: boolean;
  sendingSecurityCode: boolean;
  securityCodeCooldown: number;
  sendingResetLink?: boolean;
  resetLinkCooldown?: number;
  onSendSecurityCode: () => void;
  onSendResetLink?: () => void;
  onChangePassword: () => void;
  onMFAStatusChange?: (status: MFAStatus) => void;
}

export function ProfileSecuritySection({
  hasPassword,
  hasTotp = false,
  passwordForm,
  setPasswordForm,
  passwordSaving,
  sendingSecurityCode,
  securityCodeCooldown,
  sendingResetLink = false,
  resetLinkCooldown = 0,
  onSendSecurityCode,
  onSendResetLink,
  onChangePassword,
  onMFAStatusChange,
}: ProfileSecuritySectionProps) {
  const fieldId = useId();
  return (
    <div className="space-y-5">
      <TwoFactorSettingsCard apiClient={portalApi} onStatusChange={onMFAStatusChange} />

      <div className="bg-card border border-border rounded-3xl p-5 shadow-sm">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <p className="text-title font-bold text-foreground">
              {hasPassword === null
                ? "Senha de acesso"
                : hasPassword
                  ? "Alterar senha"
                  : "Definir senha de acesso"}
            </p>
            <p className="text-label text-muted-foreground">
              {hasPassword === null
                ? "Verificando configuração atual da sua conta..."
                : hasPassword
                  ? "Atualize a senha usada no acesso por e-mail e senha."
                  : hasTotp
                    ? "Você entrou com código de verificação. Defina uma senha usando o código do aplicativo ou um código por e-mail."
                    : "Você entrou com código de verificação. Solicite um código de 6 dígitos por e-mail para definir sua senha."}
            </p>
          </div>
        </div>

        {hasPassword === null ? (
          <div className="mt-4 rounded-2xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
            Carregando opções de senha...
          </div>
        ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onChangePassword();
          }}
          className="mt-5 space-y-4"
        >
          {hasPassword ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor={`${fieldId}-current`} className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                  Senha atual
                </label>
                {onSendResetLink && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    onClick={onSendResetLink}
                    disabled={sendingResetLink || resetLinkCooldown > 0}
                    className="h-auto p-0 text-xs font-semibold tabular-nums"
                  >
                    {resetLinkCooldown > 0
                      ? `Link enviado (${resetLinkCooldown}s)`
                      : "Esqueceu sua senha? Receber link por e-mail"}
                  </Button>
                )}
              </div>
              <PasswordInput
                id={`${fieldId}-current`}
                value={passwordForm.current}
                onChange={(e) => setPasswordForm((p) => ({ ...p, current: e.target.value }))}
                autoComplete="current-password"
                placeholder="••••••••"
                className="bg-background"
              />
            </div>
          ) : (
            <div className="space-y-4 rounded-2xl border border-border bg-muted/30 p-4 sm:p-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-0.5">
                  <label htmlFor={`${fieldId}-sec-code`} className="block text-xs font-bold text-foreground uppercase tracking-wider">
                    {hasTotp ? "Código de segurança" : "Código de segurança por e-mail"}
                  </label>
                  <p className="text-xs text-muted-foreground">
                    {hasTotp
                      ? "Use os 6 dígitos do aplicativo autenticador ou solicite por e-mail."
                      : "Solicite o código de 6 dígitos enviado para o seu e-mail."}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full sm:w-auto shrink-0 tabular-nums"
                  onClick={onSendSecurityCode}
                  disabled={sendingSecurityCode || securityCodeCooldown > 0}
                >
                  <Mail className="h-3.5 w-3.5" />
                  {securityCodeCooldown > 0 ? `Reenviar em ${securityCodeCooldown}s` : "Enviar código por e-mail"}
                </Button>
              </div>
              <input
                id={`${fieldId}-sec-code`}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={passwordForm.securityCode}
                onChange={(e) => setPasswordForm((p) => ({ ...p, securityCode: e.target.value.replace(/\D/g, "").slice(0, 6) }))}
                placeholder="000000"
                className="h-12 w-full px-4 bg-background border border-border rounded-xl text-center font-mono text-lg font-bold tracking-[0.3em] tabular-nums outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all placeholder:text-muted-foreground/40"
              />
            </div>
          )}

          <div>
            <label htmlFor={`${fieldId}-next`} className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Nova senha
            </label>
            <PasswordInput
              id={`${fieldId}-next`}
              value={passwordForm.next}
              onChange={(e) => setPasswordForm((p) => ({ ...p, next: e.target.value }))}
              autoComplete="new-password"
              placeholder="Mínimo 8 caracteres"
              containerClassName="mt-1.5"
              className="bg-background"
            />
            <PasswordRequirementsList password={passwordForm.next} />
          </div>

          <div>
            <label htmlFor={`${fieldId}-confirm`} className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Confirmar nova senha
            </label>
            <PasswordInput
              id={`${fieldId}-confirm`}
              value={passwordForm.confirm}
              onChange={(e) => setPasswordForm((p) => ({ ...p, confirm: e.target.value }))}
              autoComplete="new-password"
              placeholder="Repita a nova senha"
              containerClassName="mt-1.5"
              className="bg-background"
            />
          </div>

          <Button
            type="submit"
            loading={passwordSaving}
            loadingText="Salvando..."
            className="w-full h-11 rounded-xl text-sm font-bold"
          >
            {hasPassword ? "Alterar senha" : "Definir senha"}
          </Button>
        </form>
        )}
      </div>
    </div>
  );
}
