import { useCallback, useEffect, useId, useState } from "react";
import type { AxiosInstance } from "axios";
import QRCode from "qrcode";
import { AlertCircle, CheckCircle2, Copy, Download, Mail, ShieldCheck, Smartphone } from "lucide-react";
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
import { InputOTP, InputOTPGroup, InputOTPSlot } from "../../ui/input-otp";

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

  const copyRecoveryCodes = async () => {
    if (!completedResult?.recovery_codes) return;
    await navigator.clipboard.writeText(completedResult.recovery_codes.join("\n"));
    toast.success("Códigos de recuperação copiados.");
  };

  const downloadRecoveryCodes = () => {
    if (!completedResult?.recovery_codes) return;
    const blob = new Blob(
      [
        "Suitee — Códigos de recuperação 2FA (uso único)\n\n",
        completedResult.recovery_codes.join("\n"),
        "\n",
      ],
      { type: "text/plain;charset=utf-8" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "suitee-codigos-recuperacao-2fa.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  if (completedResult?.recovery_codes) {
    return (
      <div className="space-y-4 min-w-0 w-full">
        <div className="flex items-start gap-3 rounded-xl border border-status-ok/30 bg-status-ok-soft p-3 text-status-ok min-w-0">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="text-xs space-y-1 min-w-0 flex-1 break-words">
            <p className="font-semibold text-sm">Autenticação em duas etapas ativada</p>
            <p>
              Guarde estes 8 códigos de recuperação em local seguro. Eles permitem acessar sua conta caso você perca o acesso ao {method === "totp" ? "aplicativo autenticador" : "e-mail"} e são exibidos apenas uma vez.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/40 p-3 font-mono text-xs">
          {completedResult.recovery_codes.map((rc) => (
            <div key={rc} className="rounded-md bg-card px-2.5 py-1.5 text-center border border-border">
              {rc}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void copyRecoveryCodes()}>
            <Copy className="mr-1.5 h-3.5 w-3.5" />
            Copiar códigos
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={downloadRecoveryCodes}>
            <Download className="mr-1.5 h-3.5 w-3.5" />
            Baixar (.txt)
          </Button>
        </div>

        <div className="flex items-start gap-2.5 rounded-lg border border-border bg-card p-3 text-xs text-foreground">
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
          className="w-full"
          disabled={!codesSavedAck}
          onClick={() => onCompleted(completedResult)}
        >
          Concluir
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleConfirm} className="space-y-4 min-w-0 w-full">
      <div className="space-y-1 min-w-0">
        <div className="flex items-start gap-2 text-foreground font-semibold min-w-0">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <span className="min-w-0 break-words">Configurar verificação em duas etapas (2FA)</span>
        </div>
        {reason && <p className="text-xs text-muted-foreground break-words">{reason}</p>}
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-1 min-w-0">
        <button
          type="button"
          aria-pressed={method === "totp"}
          onClick={() => {
            setMethod("totp");
            setCode("");
            setErrorMsg("");
          }}
          className={clsx(
            "flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors",
            method === "totp" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Smartphone className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Aplicativo TOTP</span>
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
            "flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors",
            method === "email" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Mail className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Código por e-mail</span>
        </button>
      </div>

      {errorMsg && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-status-critical/30 bg-status-critical-soft p-3 text-xs text-status-critical min-w-0">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{errorMsg}</span>
        </div>
      )}

      {method === "totp" ? (
        <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4 min-w-0 w-full overflow-hidden">
          <p className="text-xs text-muted-foreground break-words">
            Escaneie o QR Code no Google Authenticator, 1Password ou Authy e digite o código de 6 dígitos gerado.
          </p>
          {qrDataUrl && (
            <div className="flex justify-center rounded-xl bg-card p-3 border border-border">
              <img src={qrDataUrl} alt="QR Code para aplicativo autenticador" className="h-40 w-40 sm:h-44 sm:w-44 max-w-full" />
            </div>
          )}
          {totpData?.secret && (
            <div className="space-y-1 min-w-0">
              <span className="block text-xs font-medium text-muted-foreground">Chave manual</span>
              <div className="flex items-start sm:items-center gap-2 min-w-0">
                <code className="min-w-0 flex-1 break-all rounded-lg border border-border bg-card px-2.5 py-1.5 font-mono text-xs text-foreground">
                  {totpData.secret}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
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
        <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4 min-w-0 w-full overflow-hidden">
          <p className="text-xs text-muted-foreground break-words">
            Você receberá um código de segurança de 6 dígitos no seu e-mail confirmado sempre que fizer login.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleRequestEmail()}
            disabled={loading || cooldown > 0}
          >
            <Mail className="mr-1.5 h-3.5 w-3.5 shrink-0" />
            {cooldown > 0
              ? `Reenviar em ${cooldown}s`
              : emailRequested
                ? "Reenviar código por e-mail"
                : "Enviar código de confirmação"}
          </Button>
        </div>
      )}

      <div className="space-y-2 min-w-0">
        <p id={otpLabelId} className="block text-center text-xs font-semibold uppercase tracking-wider text-foreground">
          Código de 6 dígitos
        </p>
        <div className="flex justify-center">
          <InputOTP maxLength={6} value={cleanCode} onChange={setCode} aria-labelledby={otpLabelId}>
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
      </div>

      <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1 min-w-0">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            className="w-full sm:w-auto sm:shrink-0"
            onClick={onCancel}
            disabled={loading}
          >
            {cancelLabel}
          </Button>
        )}
        <Button type="submit" className="w-full sm:flex-1" loading={loading} disabled={cleanCode.length !== 6}>
          Confirmar e ativar 2FA
        </Button>
      </div>
    </form>
  );
}
