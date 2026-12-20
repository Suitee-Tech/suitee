import { useEffect, useState } from "react";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { AlertCircle, ArrowLeft, CheckCircle2, KeyRound, Mail, RefreshCw, ShieldCheck } from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "../../ui/input-otp";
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
    <form onSubmit={handleSubmit} className="space-y-6 w-full min-w-0">
      <div className="text-center space-y-2.5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <ShieldCheck className="h-7 w-7" />
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">Verificação em duas etapas</h2>
        <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">
          Confirme sua identidade com o código de segurança para concluir o acesso.
        </p>
      </div>

      {availableMethods.length > 1 && (
        <div
          role="tablist"
          aria-label="Métodos de verificação"
          className="flex w-full items-center gap-1 rounded-xl bg-muted p-1.5"
        >
          {availableMethods.includes("totp") && (
            <button
              type="button"
              role="tab"
              aria-selected={method === "totp"}
              onClick={() => void handleMethodChange("totp")}
              className={clsx(
                "flex-auto rounded-lg px-2.5 py-2.5 text-xs font-semibold whitespace-nowrap transition-all",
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
                "flex-auto rounded-lg px-2.5 py-2.5 text-xs font-semibold whitespace-nowrap transition-all",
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
                "flex-auto rounded-lg px-2.5 py-2.5 text-xs font-semibold whitespace-nowrap transition-all",
                method === "recovery" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Recuperação
            </button>
          )}
        </div>
      )}

      {infoMsg && (
        <div role="status" aria-live="polite" className="flex items-start gap-2.5 rounded-xl border border-status-ok/30 bg-status-ok-soft p-3.5 text-xs leading-relaxed text-status-ok">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{infoMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-status-critical/30 bg-status-critical-soft p-3.5 text-xs leading-relaxed text-status-critical">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {method === "recovery" ? (
        <div className="space-y-2.5">
          <label htmlFor="mfa-recovery-input" className="block text-xs font-bold uppercase tracking-wider text-foreground">
            Código de recuperação
          </label>
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="mfa-recovery-input"
              type="text"
              autoComplete="one-time-code"
              autoFocus
              spellCheck={false}
              value={recoveryCode}
              onChange={(e) => {
                setRecoveryCode(e.target.value.toUpperCase());
                if (errorMsg) setErrorMsg("");
              }}
              placeholder="XXXX-XXXX"
              className="h-12 rounded-xl bg-card pl-10 pr-4 font-mono text-base sm:text-sm font-semibold uppercase tracking-[0.2em] placeholder:tracking-[0.2em]"
            />
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Cada código de recuperação pode ser usado apenas uma vez.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1 text-center">
            <p id="mfa-otp-label" className="text-xs font-bold uppercase tracking-wider text-foreground">
              {method === "totp" ? "Código do aplicativo autenticador" : "Código enviado por e-mail"}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {method === "totp" ? (
                "Digite os 6 dígitos exibidos no seu aplicativo."
              ) : (
                <>
                  Informe os 6 dígitos enviados para{" "}
                  <span className="font-semibold text-foreground">{maskedEmail || "seu e-mail"}</span>.
                </>
              )}
            </p>
          </div>
          <div className="flex justify-center py-1">
            <InputOTP
              maxLength={6}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern={REGEXP_ONLY_DIGITS}
              autoFocus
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
              </InputOTPGroup>
              <InputOTPSeparator />
              <InputOTPGroup>
                <InputOTPSlot index={3} />
                <InputOTPSlot index={4} />
                <InputOTPSlot index={5} />
              </InputOTPGroup>
            </InputOTP>
          </div>
          {method === "email" && (
            <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-border/60 pt-3 text-xs text-muted-foreground">
              <span>{emailSent ? "Não recebeu o código?" : "Precisa receber o código?"}</span>
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs font-semibold tabular-nums"
                onClick={() => void triggerEmailCode()}
                disabled={isResending || cooldown > 0}
              >
                {isResending ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Mail className="h-3.5 w-3.5" />
                )}
                {cooldown > 0
                  ? `Reenviar em ${cooldown}s`
                  : emailSent
                    ? "Reenviar código"
                    : "Enviar código por e-mail"}
              </Button>
            </div>
          )}
        </div>
      )}

      <div className="space-y-2.5 pt-1">
        <Button type="submit" size="lg" className="w-full rounded-xl" loading={isSubmitting} disabled={!canSubmit}>
          Verificar e entrar
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full text-muted-foreground hover:text-foreground"
          onClick={onBack}
          disabled={isSubmitting}
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar para login
        </Button>
      </div>
    </form>
  );
}
