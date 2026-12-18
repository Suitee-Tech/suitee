import { useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, KeyRound, Mail, RefreshCw, ShieldCheck } from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "../../ui/input-otp";
import type { TwoFactorMethod } from "../../services/auth.service";

interface TwoFactorChallengeStepProps {
  preferredMethod?: "totp" | "email";
  availableMethods?: TwoFactorMethod[];
  maskedEmail?: string;
  onVerify: (method: TwoFactorMethod, code: string) => Promise<void>;
  onSendEmailCode: () => Promise<void>;
  onBack: () => void;
}

export function TwoFactorChallengeStep({
  preferredMethod = "totp",
  availableMethods = ["totp", "email", "recovery"],
  maskedEmail,
  onVerify,
  onSendEmailCode,
  onBack,
}: TwoFactorChallengeStepProps) {
  const initialMethod: TwoFactorMethod = availableMethods.includes(preferredMethod)
    ? preferredMethod
    : availableMethods[0] || "totp";

  const [method, setMethod] = useState<TwoFactorMethod>(initialMethod);
  const [code, setCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState(initialMethod === "email" ? 60 : 0);
  const [emailSent, setEmailSent] = useState(initialMethod === "email");
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  const cleanOtp = code.replace(/\D/g, "").slice(0, 6);
  const activeValue = method === "recovery" ? recoveryCode.trim() : cleanOtp;
  const canSubmit = method === "recovery" ? activeValue.length >= 6 : cleanOtp.length === 6;

  const handleMethodChange = async (next: TwoFactorMethod) => {
    setMethod(next);
    setErrorMsg("");
    setInfoMsg("");
    setCode("");
    setRecoveryCode("");
    if (next === "email" && !emailSent && cooldown === 0) {
      await triggerEmailCode();
    }
  };

  const triggerEmailCode = async () => {
    if (isResending || cooldown > 0) return;
    setIsResending(true);
    setErrorMsg("");
    try {
      await onSendEmailCode();
      setEmailSent(true);
      setCooldown(60);
      setInfoMsg(`Código enviado para ${maskedEmail || "seu e-mail cadastrado"}.`);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || "Não foi possível enviar o código de segurança.");
    } finally {
      setIsResending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || isSubmitting) return;
    setErrorMsg("");
    setInfoMsg("");
    setIsSubmitting(true);
    try {
      await onVerify(method, activeValue);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || "Código inválido ou expirado. Tente novamente.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 w-full min-w-0">
      <div className="text-center space-y-2">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <h2 className="text-2xl font-bold text-foreground">Verificação em duas etapas</h2>
        <p className="text-sm text-muted-foreground">
          Confirme sua identidade com o código de segurança para concluir o acesso.
        </p>
      </div>

      {availableMethods.length > 1 && (
        <div role="tablist" aria-label="Métodos de verificação" className={clsx("grid gap-1.5 rounded-xl bg-muted p-1", availableMethods.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
          {availableMethods.includes("totp") && (
            <button
              type="button"
              role="tab"
              aria-selected={method === "totp"}
              onClick={() => void handleMethodChange("totp")}
              className={clsx(
                "rounded-lg px-2 py-2 text-xs font-semibold transition-colors",
                method === "totp" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Aplicativo
            </button>
          )}
          {availableMethods.includes("email") && (
            <button
              type="button"
              role="tab"
              aria-selected={method === "email"}
              onClick={() => void handleMethodChange("email")}
              className={clsx(
                "rounded-lg px-2 py-2 text-xs font-semibold transition-colors",
                method === "email" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              E-mail
            </button>
          )}
          {availableMethods.includes("recovery") && (
            <button
              type="button"
              role="tab"
              aria-selected={method === "recovery"}
              onClick={() => void handleMethodChange("recovery")}
              className={clsx(
                "rounded-lg px-2 py-2 text-xs font-semibold transition-colors",
                method === "recovery" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Recuperação
            </button>
          )}
        </div>
      )}

      {infoMsg && (
        <div role="status" aria-live="polite" className="rounded-lg border border-status-ok/30 bg-status-ok-soft p-3 text-xs text-status-ok">
          {infoMsg}
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-status-critical/30 bg-status-critical-soft p-3 text-xs text-status-critical">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {method === "recovery" ? (
        <div className="space-y-2">
          <label htmlFor="mfa-recovery-input" className="block text-xs font-semibold uppercase tracking-wider text-foreground">
            Código de recuperação
          </label>
          <div className="relative">
            <KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="mfa-recovery-input"
              type="text"
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
              placeholder="XXXX-XXXX"
              className="pl-9 font-mono uppercase tracking-widest"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Cada código de recuperação pode ser usado apenas uma vez.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <p id="mfa-otp-label" className="block text-center text-xs font-semibold uppercase tracking-wider text-foreground">
            {method === "totp"
              ? "Código de 6 dígitos do aplicativo autenticador"
              : `Código de 6 dígitos enviado para ${maskedEmail || "seu e-mail"}`}
          </p>
          <div className="flex justify-center">
            <InputOTP
              maxLength={6}
              value={cleanOtp}
              aria-labelledby="mfa-otp-label"
              onChange={(val) => {
                setCode(val);
                if (errorMsg) setErrorMsg("");
              }}
            >
              <InputOTPGroup>
                <InputOTPSlot index={0} />
                <InputOTPSlot index={1} />
                <InputOTPSlot index={2} />
                <InputOTPSlot index={3} />
                <InputOTPSlot index={4} />
                <InputOTPSlot index={5} />
              </InputOTPGroup>
            </InputOTP>
          </div>
          {method === "email" && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="link"
                size="sm"
                onClick={() => void triggerEmailCode()}
                disabled={isResending || cooldown > 0}
              >
                {isResending ? (
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Mail className="mr-1.5 h-3.5 w-3.5" />
                )}
                {cooldown > 0 ? `Reenviar código em ${cooldown}s` : "Enviar código por e-mail"}
              </Button>
            </div>
          )}
        </div>
      )}

      <div className="space-y-2">
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting} disabled={!canSubmit}>
          Verificar e entrar
        </Button>
        <Button type="button" variant="ghost" size="sm" className="w-full" onClick={onBack} disabled={isSubmitting}>
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          Voltar para login
        </Button>
      </div>
    </form>
  );
}
