/**
 * usePortalLogin — lógica de autenticação OTP do portal do cliente.
 *
 * Extrai:
 *  - Estado de etapa (identify / verify)
 *  - Estado do método de verificação (email / whatsapp)
 *  - Estado do contato e do código
 *  - Estado de submissão e cooldown de reenvio
 *  - Efeito de pré-preenchimento via query string (?email=)
 *  - Efeito de redirecionamento pós-autenticação
 *  - Efeito de timer de cooldown de reenvio
 *  - Handlers: handleSendCode, submitCode, handleBack
 */
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { usePortalAuth } from "../context/PortalAuthContext";
import { portalService, type PortalAuthResponse } from "../services/portal.service";
import type { TwoFactorMethod } from "../../../shared/services/auth.service";
import { passwordSchema } from "../../../shared/lib/passwordPolicy";
import { useLocation, useNavigate } from "react-router";
import { extractPortalErrorMessage } from "../lib/portalErrors";
import { clearPortal2FADismissal } from "./usePortalMFAStatus";

export type VerificationMethod = "email" | "whatsapp";
export type PortalStep = "identify" | "verify";
export type PortalAuthMode = "otp" | "password" | "activation" | "forgot_password";

export interface UsePortalLoginReturn {
  authMode: PortalAuthMode;
  setAuthMode: (mode: PortalAuthMode) => void;
  step: PortalStep;
  activationStep: "request" | "confirm";
  method: VerificationMethod;
  contact: string;
  password: string;
  confirmPassword: string;
  code: string;
  isSubmitting: boolean;
  isCodeComplete: boolean;
  resendCooldown: number;
  activationCooldown: number;
  MAX_CODE_LENGTH: number;
  mfaChallenge: PortalAuthResponse | null;
  setMethod: (m: VerificationMethod) => void;
  setContact: (c: string) => void;
  setPassword: (p: string) => void;
  setConfirmPassword: (p: string) => void;
  setCode: (c: string) => void;
  setMfaChallenge: (c: PortalAuthResponse | null) => void;
  handleSendCode: () => Promise<void>;
  submitCode: (fullCode: string) => Promise<void>;
  handlePasswordLogin: (e?: React.FormEvent) => Promise<void>;
  handleRequestActivation: () => Promise<void>;
  handleConfirmActivation: (e?: React.FormEvent) => Promise<void>;
  handleForgotPassword: (e?: React.FormEvent) => Promise<void>;
  handleVerify2FA: (method: TwoFactorMethod, mfaCode: string) => Promise<void>;
  handleSend2FAEmail: () => Promise<void>;
  handleComplete2FASetup: (res: { access_token?: string }) => Promise<void>;
  handleBack: () => void;
}

const MAX_CODE_LENGTH = 8;
const RESEND_COOLDOWN_SECONDS = 30;

export function usePortalLogin(): UsePortalLoginReturn {
  const { isAuthenticated, requestOtp, verifyOtp, loginWithPassword, confirmActivation, completeMFA } = usePortalAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const initialActivation =
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("activate") === "1";

  const [authMode, setAuthModeState] = useState<PortalAuthMode>(initialActivation ? "activation" : "otp");
  const [step, setStep] = useState<PortalStep>("identify");
  const [activationStep, setActivationStep] = useState<"request" | "confirm">("request");
  const [method, setMethod] = useState<VerificationMethod>("email");
  const [contact, setContact] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [activationCooldown, setActivationCooldown] = useState(0);
  const [mfaChallenge, setMfaChallenge] = useState<PortalAuthResponse | null>(null);

  const setAuthMode = (nextMode: PortalAuthMode) => {
    setAuthModeState(nextMode);
    setStep("identify");
    setActivationStep("request");
    setPassword("");
    setConfirmPassword("");
    setCode("");
    setMfaChallenge(null);
  };

  const isCodeComplete = /^(?:\d{6}|\d{8})$/.test(code);

  // Pré-preencher contato via query string (?email=)
  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const emailParam = searchParams.get("email");
    if (emailParam) {
      setContact(emailParam);
      setMethod("email");
    }
  }, []);

  // Redirecionar para o destino após autenticação bem-sucedida (preservando search e hash)
  useEffect(() => {
    if (isAuthenticated) {
      const locationState = location.state as {
        from?: { pathname?: string; search?: string; hash?: string };
      } | null;
      const pathname = locationState?.from?.pathname || "/portal";
      const search = locationState?.from?.search || "";
      const hash = locationState?.from?.hash || "";
      navigate(`${pathname}${search}${hash}`, { replace: true });
    }
  }, [isAuthenticated, location.state, navigate]);

  // Timer de cooldown de reenvio (countdown de 30s)
  useEffect(() => {
    if (step !== "verify") return;
    if (resendCooldown <= 0) return;
    const id = window.setInterval(() => {
      setResendCooldown((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown, step]);

  const handleSendCode = async (): Promise<void> => {
    if (!contact.trim()) {
      toast.error("Informe seu e-mail ou telefone.");
      return;
    }

    setIsSubmitting(true);
    try {
      await requestOtp(contact, method);
      const via = method === "email" ? "e-mail" : "SMS/WhatsApp";
      const isLocal =
        typeof window !== "undefined" &&
        (window.location.hostname === "localhost" ||
          window.location.hostname === "127.0.0.1");
      toast.success(
        "Código enviado via " + via,
        isLocal
          ? {
              description: "Ambiente local: consulte o Mailpit.",
              action: {
                label: "Abrir Mailpit",
                onClick: () =>
                  window.open(
                    "http://localhost:54324",
                    "_blank",
                    "noopener,noreferrer",
                  ),
              },
            }
          : { description: contact },
      );
      setStep("verify");
      setCode("");
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (error: unknown) {
      const message = extractPortalErrorMessage(error, "Erro ao solicitar o código.");
      if (method === "whatsapp") {
        toast.error("Envio por WhatsApp indisponível no momento. Tente pelo e-mail.", { description: message !== "Erro ao solicitar o código." ? message : undefined });
      } else {
        toast.error(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const submitCode = async (fullCode: string): Promise<void> => {
    if (isSubmitting) return;
    if (!/^(?:\d{6}|\d{8})$/.test(fullCode)) {
      toast.error("Informe os 6 ou 8 dígitos do código recebido.");
      return;
    }
    setIsSubmitting(true);
    try {
      clearPortal2FADismissal();
      const res = (await verifyOtp(contact, fullCode)) as PortalAuthResponse | void;
      if (
        res &&
        (res.status === "mfa_required" || res.mfa_required || res.status === "mfa_setup_required" || res.mfa_setup_required)
      ) {
        setMfaChallenge(res);
        setCode("");
        return;
      }
      toast.success("Identidade verificada com sucesso!");
    } catch (error: unknown) {
      const message = extractPortalErrorMessage(error, "Código inválido ou expirado.");
      toast.error(message);
      setCode("");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePasswordLogin = async (e?: React.FormEvent): Promise<void> => {
    e?.preventDefault();
    if (!contact.trim() || !password) {
      toast.error("Informe seu e-mail e senha.");
      return;
    }
    if (!loginWithPassword || isSubmitting) return;
    setIsSubmitting(true);
    try {
      clearPortal2FADismissal();
      const res = await loginWithPassword(contact.trim(), password);
      if (res?.status === "mfa_required" || res?.mfa_required || res?.status === "mfa_setup_required" || res?.mfa_setup_required) {
        setMfaChallenge(res);
        return;
      }
      toast.success("Acesso realizado com sucesso!");
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 429) {
        toast.error("Muitas tentativas de acesso. Aguarde alguns minutos e tente novamente.");
      } else if (status === 403 && err?.response?.data?.data?.code === "EMAIL_NOT_VERIFIED") {
        toast.error("Confirme seu e-mail antes de entrar com senha. Você também pode acessar pelo Código por e-mail.");
      } else {
        toast.error(extractPortalErrorMessage(err, "E-mail ou senha inválidos."));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Timer de cooldown de reenvio da ativação de conta
  useEffect(() => {
    if (activationCooldown <= 0) return;
    const id = window.setTimeout(() => setActivationCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [activationCooldown]);

  const handleRequestActivation = async (): Promise<void> => {
    if (!contact.trim() || isSubmitting || activationCooldown > 0) {
      if (!contact.trim()) toast.error("Informe seu e-mail cadastrado pela imobiliária.");
      return;
    }
    setIsSubmitting(true);
    try {
      await portalService.requestActivation(contact.trim());
      setActivationStep("confirm");
      setActivationCooldown(60);
      toast.success("Se houver um cadastro elegível, enviaremos um código de 6 dígitos por e-mail.");
    } catch (err: any) {
      if (err?.response?.status === 429) {
        toast.error("Muitas solicitações. Aguarde alguns minutos antes de tentar novamente.");
      } else {
        toast.error(extractPortalErrorMessage(err, "Não foi possível enviar o código de ativação."));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmActivation = async (e?: React.FormEvent): Promise<void> => {
    e?.preventDefault();
    if (!confirmActivation || isSubmitting) return;
    const cleanCode = code.replace(/\D/g, "").slice(0, 6);
    if (cleanCode.length !== 6) {
      toast.error("Informe o código de 6 dígitos enviado por e-mail.");
      return;
    }
    const pwdCheck = passwordSchema.safeParse(password);
    if (!pwdCheck.success) {
      toast.error(pwdCheck.error.issues[0]?.message || "A senha não atende aos requisitos mínimos.");
      return;
    }
    if (password !== confirmPassword) {
      toast.error("As senhas não coincidem.");
      return;
    }
    setIsSubmitting(true);
    try {
      clearPortal2FADismissal();
      const res = await confirmActivation(contact.trim(), cleanCode, password);
      if (res?.status === "mfa_required" || res?.mfa_required || res?.status === "mfa_setup_required" || res?.mfa_setup_required) {
        setMfaChallenge(res);
        return;
      }
      toast.success("Conta ativada com sucesso!");
    } catch (err: any) {
      toast.error(extractPortalErrorMessage(err, "Código inválido ou conta não elegível para ativação."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPassword = async (e?: React.FormEvent): Promise<void> => {
    e?.preventDefault();
    if (!contact.trim() || isSubmitting) {
      if (!contact.trim()) toast.error("Informe seu e-mail para recuperar a senha.");
      return;
    }
    setIsSubmitting(true);
    try {
      await portalService.forgotPassword(contact.trim());
      toast.success("Se o e-mail estiver cadastrado, enviaremos um link de redefinição.");
      setAuthMode("password");
    } catch {
      toast.error("Não foi possível processar a recuperação no momento.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerify2FA = async (mfaMethod: TwoFactorMethod, mfaCode: string): Promise<void> => {
    if (!mfaChallenge?.challenge_token) return;
    const res = await portalService.verify2FA(mfaChallenge.challenge_token, mfaMethod, mfaCode);
    await completeMFA?.(res);
    setMfaChallenge(null);
    toast.success("Identidade verificada com sucesso!");
  };

  const handleSend2FAEmail = async (): Promise<void> => {
    const tok = mfaChallenge?.challenge_token || mfaChallenge?.setup_token;
    if (!tok) return;
    await portalService.send2FAEmailCode(tok, Boolean(mfaChallenge?.setup_token));
  };

  const handleComplete2FASetup = async (res: { access_token?: string }): Promise<void> => {
    setMfaChallenge(null);
    await completeMFA?.(res);
    toast.success("Autenticação em duas etapas configurada com sucesso!");
  };

  const handleBack = (): void => {
    setStep("identify");
    setActivationStep("request");
    setMfaChallenge(null);
    setCode("");
  };

  return {
    authMode,
    setAuthMode,
    step,
    activationStep,
    method,
    contact,
    password,
    confirmPassword,
    code,
    isSubmitting,
    isCodeComplete,
    resendCooldown,
    activationCooldown,
    MAX_CODE_LENGTH,
    mfaChallenge,
    setMethod,
    setContact,
    setPassword,
    setConfirmPassword,
    setCode,
    setMfaChallenge,
    handleSendCode,
    submitCode,
    handlePasswordLogin,
    handleRequestActivation,
    handleConfirmActivation,
    handleForgotPassword,
    handleVerify2FA,
    handleSend2FAEmail,
    handleComplete2FASetup,
    handleBack,
  };
}
