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
import { useLocation, useNavigate } from "react-router";
import { extractPortalErrorMessage } from "../lib/portalErrors";

export type VerificationMethod = "email" | "whatsapp";
export type PortalStep = "identify" | "verify";

export interface UsePortalLoginReturn {
  step: PortalStep;
  method: VerificationMethod;
  contact: string;
  code: string;
  isSubmitting: boolean;
  isCodeComplete: boolean;
  resendCooldown: number;
  MAX_CODE_LENGTH: number;
  setMethod: (m: VerificationMethod) => void;
  setContact: (c: string) => void;
  setCode: (c: string) => void;
  handleSendCode: () => Promise<void>;
  submitCode: (fullCode: string) => Promise<void>;
  handleBack: () => void;
}

const MAX_CODE_LENGTH = 8;
const RESEND_COOLDOWN_SECONDS = 30;

export function usePortalLogin(): UsePortalLoginReturn {
  const { isAuthenticated, requestOtp, verifyOtp } = usePortalAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [step, setStep] = useState<PortalStep>("identify");
  const [method, setMethod] = useState<VerificationMethod>("email");
  const [contact, setContact] = useState("");
  const [code, setCode] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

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

  // Redirecionar para o destino após autenticação bem-sucedida
  useEffect(() => {
    if (isAuthenticated) {
      const locationState = location.state as { from?: { pathname?: string } } | null;
      const from = locationState?.from?.pathname || "/portal";
      navigate(from, { replace: true });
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
        "Código de verificação enviado via " + via + " para " + contact,
        isLocal
          ? {
              description:
                "No ambiente local, o código fica no Mailpit (não vai para a caixa real).",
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
          : undefined,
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
      await verifyOtp(contact, fullCode);
      toast.success("Identidade verificada com sucesso!");
    } catch (error: unknown) {
      const message = extractPortalErrorMessage(error, "Código inválido ou expirado.");
      toast.error(message);
      setCode("");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBack = (): void => {
    setStep("identify");
    setCode("");
  };

  return {
    step,
    method,
    contact,
    code,
    isSubmitting,
    isCodeComplete,
    resendCooldown,
    MAX_CODE_LENGTH,
    setMethod,
    setContact,
    setCode,
    handleSendCode,
    submitCode,
    handleBack,
  };
}
