import { useCallback, useEffect, useId, useState } from "react";
import type { AxiosInstance } from "axios";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import QRCode from "qrcode";
import { AlertCircle, CheckCircle2, Copy, Mail, ShieldCheck, Smartphone } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import api from "../../services/api";
import {
  confirmAuthenticatedEmail2FA,
  confirmAuthenticatedTOTPSetup,
  confirmSetupEmailWithToken,
  confirmSetupTOTPWithToken,
  initAuthenticatedTOTPSetup,
  initSetupTOTPWithToken,
  requestAuthenticatedEmail2FA,
  requestSetupEmailWithToken,
  type Setup2FAConfirmResponse,
  type TOTPSetupInit,
} from "../../services/auth.service";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "../../ui/input-otp";
import { RecoveryCodesPanel } from "./RecoveryCodesPanel";

interface TwoFactorSetupWizardProps {
  setupToken?: string;
  reason?: string;
  apiClient?: AxiosInstance;
  defaultMethod?: "totp" | "email";
  cancelLabel?: string;
  onCompleted: (res: Setup2FAConfirmResponse) => void;
  onCancel?: () => void;
}

export function TwoFactorSetupWizard({
  setupToken,
  reason,
  apiClient = api,
  defaultMethod = "totp",
  cancelLabel = "Cancelar",
  onCompleted,
  onCancel,
}: TwoFactorSetupWizardProps) {
  const [method, setMethod] = useState<"totp" | "email">(defaultMethod);
  const [totpData, setTotpData] = useState<TOTPSetupInit | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [code, setCode] = useState("");
  const [emailRequested, setEmailRequested] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [completedResult, setCompletedResult] = useState<Setup2FAConfirmResponse | null>(null);
  const [codesSavedAck, setCodesSavedAck] = useState(false);
  const ackCheckboxId = useId();
  const otpLabelId = useId();

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  const loadTOTP = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const init = setupToken
        ? await initSetupTOTPWithToken(setupToken, apiClient)
        : await initAuthenticatedTOTPSetup(apiClient);
      setTotpData(init);
      const url = await QRCode.toDataURL(init.otpauth_uri, { width: 192, margin: 1 });
      setQrDataUrl(url);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || "Não foi possível iniciar a configuração do autenticador.");
    } finally {
      setLoading(false);
    }
  }, [apiClient, setupToken]);

  useEffect(() => {
    if (method === "totp" && !totpData && !completedResult) {
      void loadTOTP();
    }
  }, [method, totpData, completedResult, loadTOTP]);

  const cleanCode = code.replace(/\D/g, "").slice(0, 6);

  const handleRequestEmail = async () => {
    if (loading || cooldown > 0) return;
    setLoading(true);
    setErrorMsg("");
    try {
      if (setupToken) {
        await requestSetupEmailWithToken(setupToken, apiClient);
      } else {
        await requestAuthenticatedEmail2FA(apiClient);
      }
      setEmailRequested(true);
      setCooldown(60);
      toast.success("Código de confirmação enviado por e-mail.");
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || "Não foi possível enviar o código por e-mail.");
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cleanCode.length !== 6 || loading) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const res =
        method === "totp"
          ? setupToken
            ? await confirmSetupTOTPWithToken(setupToken, cleanCode, "Suitee Web", apiClient)
            : await confirmAuthenticatedTOTPSetup(cleanCode, "Suitee Web", apiClient)
          : setupToken
            ? await confirmSetupEmailWithToken(setupToken, cleanCode, apiClient)
            : await confirmAuthenticatedEmail2FA(cleanCode, apiClient);

      if (res.recovery_codes && res.recovery_codes.length > 0) {
        setCompletedResult(res);
      } else {
        onCompleted(res);
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || "Código inválido ou expirado. Confira e tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  if (completedResult?.recovery_codes) {
    return (
      <div className="space-y-5 min-w-0 w-full">
        <div className="flex items-start gap-3 rounded-xl border border-status-ok/30 bg-status-ok-soft p-3.5 sm:p-4 text-status-ok min-w-0">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="text-xs leading-relaxed space-y-1 min-w-0 flex-1 break-words">
            <p className="font-semibold text-sm">Autenticação em duas etapas ativada</p>
            <p>
              Guarde estes 8 códigos de recuperação em local seguro. Eles permitem acessar sua conta caso você perca o acesso ao {method === "totp" ? "aplicativo autenticador" : "e-mail"} e são exibidos apenas uma vez.
            </p>
          </div>
        </div>

        <RecoveryCodesPanel codes={completedResult.recovery_codes} />

        <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-3.5 text-xs leading-relaxed text-foreground">
          <Checkbox
            id={ackCheckboxId}
            checked={codesSavedAck}
            onCheckedChange={(checked) => setCodesSavedAck(checked === true)}
          />
          <label htmlFor={ackCheckboxId} className="cursor-pointer">
            Confirmo que salvei meus códigos de recuperação em segurança.
          </label>
        </div>

        <Button
          type="button"
          size="lg"
          className="w-full rounded-xl"
          disabled={!codesSavedAck}
          onClick={() => onCompleted(completedResult)}
        >
          Concluir
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleConfirm} className="space-y-5 min-w-0 w-full">
      <div className="space-y-1.5 min-w-0">
        <div className="flex items-start gap-2.5 text-foreground font-semibold min-w-0">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <span className="min-w-0 text-sm sm:text-base break-words">Configurar verificação em duas etapas (2FA)</span>
        </div>
        {reason && <p className="text-xs leading-relaxed text-muted-foreground break-words">{reason}</p>}
      </div>

      <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1.5 min-w-0">
        <button
          type="button"
          aria-pressed={method === "totp"}
          onClick={() => {
            setMethod("totp");
            setCode("");
            setErrorMsg("");
          }}
          className={clsx(
            "flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-center text-xs font-semibold leading-snug transition-all",
            method === "totp" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Smartphone className="h-3.5 w-3.5 shrink-0" />
          <span>Aplicativo TOTP</span>
        </button>
        <button
          type="button"
          aria-pressed={method === "email"}
          onClick={() => {
            setMethod("email");
            setCode("");
            setErrorMsg("");
          }}
          className={clsx(
            "flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-center text-xs font-semibold leading-snug transition-all",
            method === "email" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Mail className="h-3.5 w-3.5 shrink-0" />
          <span>Código por e-mail</span>
        </button>
      </div>

      {errorMsg && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-status-critical/30 bg-status-critical-soft p-3.5 text-xs leading-relaxed text-status-critical min-w-0">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{errorMsg}</span>
        </div>
      )}

      {method === "totp" ? (
        <div className="space-y-4 rounded-2xl border border-border bg-muted/20 p-4 sm:p-5 min-w-0 w-full overflow-hidden">
          <p className="text-xs leading-relaxed text-muted-foreground break-words">
            Escaneie o QR Code no Google Authenticator, 1Password ou Authy e digite o código de 6 dígitos gerado.
          </p>
          {qrDataUrl && (
            <div className="flex justify-center rounded-2xl bg-card p-4 border border-border shadow-token-xs">
              <img src={qrDataUrl} alt="QR Code para aplicativo autenticador" className="h-40 w-40 sm:h-44 sm:w-44 max-w-full" />
            </div>
          )}
          {totpData?.secret && (
            <div className="space-y-1.5 min-w-0">
              <span className="block text-xs font-semibold text-muted-foreground">Chave manual</span>
              <div className="flex items-start sm:items-center gap-2 min-w-0">
                <code className="min-w-0 flex-1 break-all rounded-xl border border-border bg-card px-3 py-2 font-mono text-xs leading-relaxed text-foreground">
                  {totpData.secret}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 h-9"
                  aria-label="Copiar chave manual"
                  onClick={() => {
                    void navigator.clipboard.writeText(totpData.secret);
                    toast.success("Chave copiada.");
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4 rounded-2xl border border-border bg-muted/20 p-4 sm:p-5 min-w-0 w-full overflow-hidden">
          <p className="text-xs leading-relaxed text-muted-foreground break-words">
            Você receberá um código de segurança de 6 dígitos no seu e-mail confirmado sempre que fizer login.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full sm:w-auto tabular-nums"
            onClick={() => void handleRequestEmail()}
            disabled={loading || cooldown > 0}
          >
            <Mail className="h-3.5 w-3.5 shrink-0" />
            {cooldown > 0
              ? `Reenviar em ${cooldown}s`
              : emailRequested
                ? "Reenviar código por e-mail"
                : "Enviar código de confirmação"}
          </Button>
        </div>
      )}

      <div className="space-y-3 min-w-0">
        <p id={otpLabelId} className="block text-center text-xs font-bold uppercase tracking-wider text-foreground">
          Código de 6 dígitos
        </p>
        <div className="flex justify-center py-0.5">
          <InputOTP
            maxLength={6}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern={REGEXP_ONLY_DIGITS}
            value={cleanCode}
            onChange={(val) => {
              setCode(val);
              if (errorMsg) setErrorMsg("");
            }}
            aria-labelledby={otpLabelId}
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
      </div>

      <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1 min-w-0">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            className="w-full sm:w-auto sm:shrink-0 rounded-xl"
            onClick={onCancel}
            disabled={loading}
          >
            {cancelLabel}
          </Button>
        )}
        <Button type="submit" className="w-full sm:flex-1 rounded-xl" loading={loading} disabled={cleanCode.length !== 6}>
          Confirmar e ativar 2FA
        </Button>
      </div>
    </form>
  );
}
