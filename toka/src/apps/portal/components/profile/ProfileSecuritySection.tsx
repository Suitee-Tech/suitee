import { useId } from "react";
import { KeyRound } from "lucide-react";
import { Button } from "../../../../shared/ui/button";

interface PasswordForm {
  current: string;
  next: string;
  confirm: string;
}

interface ProfileSecuritySectionProps {
  passwordForm: PasswordForm;
  setPasswordForm: React.Dispatch<React.SetStateAction<PasswordForm>>;
  passwordSaving: boolean;
  onChangePassword: () => void;
}

export function ProfileSecuritySection({
  passwordForm,
  setPasswordForm,
  passwordSaving,
  onChangePassword,
}: ProfileSecuritySectionProps) {
  const fieldId = useId();
  return (
    <div className="bg-card border border-border rounded-3xl p-5 shadow-sm">
      <div className="flex items-center gap-3 mb-1">
        <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
          <KeyRound className="w-5 h-5" />
        </div>
        <div>
          <p className="text-title font-bold text-foreground">Segurança e senha</p>
          <p className="text-label text-muted-foreground">Altere a senha de acesso à sua conta.</p>
        </div>
      </div>
      <div className="mt-4 space-y-3">
        <div>
          <label htmlFor={`${fieldId}-current`} className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Senha atual</label>
          <input
            id={`${fieldId}-current`}
            type="password"
            value={passwordForm.current}
            onChange={(e) => setPasswordForm((p) => ({ ...p, current: e.target.value }))}
            autoComplete="current-password"
            placeholder="••••••••"
            className="mt-1 w-full px-3 py-2.5 bg-background border border-border rounded-xl text-sm"
          />
        </div>
        <div>
          <label htmlFor={`${fieldId}-next`} className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Nova senha</label>
          <input
            id={`${fieldId}-next`}
            type="password"
            value={passwordForm.next}
            onChange={(e) => setPasswordForm((p) => ({ ...p, next: e.target.value }))}
            autoComplete="new-password"
            placeholder="Mínimo 8 caracteres"
            className="mt-1 w-full px-3 py-2.5 bg-background border border-border rounded-xl text-sm"
          />
        </div>
        <div>
          <label htmlFor={`${fieldId}-confirm`} className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
            Confirmar nova senha
          </label>
          <input
            id={`${fieldId}-confirm`}
            type="password"
            value={passwordForm.confirm}
            onChange={(e) => setPasswordForm((p) => ({ ...p, confirm: e.target.value }))}
            autoComplete="new-password"
            placeholder="Repita a nova senha"
            className="mt-1 w-full px-3 py-2.5 bg-background border border-border rounded-xl text-sm"
          />
        </div>
        <Button
          onClick={onChangePassword}
          disabled={passwordSaving}
          className="w-full h-11 rounded-xl text-sm font-bold"
        >
          {passwordSaving ? "Salvando..." : "Alterar senha"}
        </Button>
      </div>
    </div>
  );
}
