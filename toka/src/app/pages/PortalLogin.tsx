import React, { useState, useRef, useEffect } from "react";
import { ShieldCheck, Mail, Smartphone, ArrowRight } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { usePortalAuth } from "../context/PortalAuthContext";
import { useLocation, useNavigate } from "react-router";
import suiteeLogo from "../../assets/logo.png";

type VerificationMethod = "email" | "whatsapp";
type PortalStep = "identify" | "verify";

export function PortalLogin() {
  const { isAuthenticated, requestOtp, verifyOtp } = usePortalAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const CODE_LENGTH = 8;
  const emptyCode = React.useMemo(() => Array.from({ length: CODE_LENGTH }, () => ""), []);

  const [step, setStep] = useState<PortalStep>("identify");
  const [method, setMethod] = useState<VerificationMethod>("email");
  const [contact, setContact] = useState("");
  const [code, setCode] = useState<string[]>(emptyCode);
  const codeRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const emailParam = searchParams.get('email');
    if (emailParam) {
      setContact(emailParam);
      setMethod('email');
    }
  }, []);

  // Once the portal session is established (after initAuth or successful OTP
  // verification), push the user into the authenticated portal experience.
  // Using useEffect + useNavigate instead of <Navigate> avoids edge cases
  // where the component is already committing state changes from verifyOtp.
  useEffect(() => {
    if (isAuthenticated) {
      const from = (location.state as any)?.from?.pathname || "/portal";
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, location.state, navigate]);

  const handleSendCode = async () => {
    if (!contact.trim()) {
      toast.error("Informe seu e-mail ou telefone.");
      return;
    }
    
    setIsSubmitting(true);
    try {
      await requestOtp(contact, method);
      const via = method === "email" ? "e-mail" : "SMS/WhatsApp";
      toast.success(`Código de verificação enviado via ${via} para ${contact}`);
      setStep("verify");
      setCode(emptyCode);
      setTimeout(() => codeRefs.current[0]?.focus(), 100);
    } catch (error: any) {
      const message =
        error.response?.data?.message ||
        error.response?.data?.error ||
        error.message ||
        "Erro ao solicitar o código.";
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const submitCode = async (fullCode: string) => {
    setIsSubmitting(true);
    try {
      await verifyOtp(contact, fullCode);
      toast.success("Identidade verificada com sucesso!");
    } catch (error: any) {
      const message =
        error.response?.data?.message ||
        error.response?.data?.error ||
        error.message ||
        "Código inválido ou expirado.";
      toast.error(message);
      setCode(emptyCode);
      setTimeout(() => codeRefs.current[0]?.focus(), 10);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCodeChange = async (index: number, value: string) => {
    if (value.length > 1) value = value.slice(-1);
    if (!/^\d*$/.test(value)) return;

    const newCode = [...code];
    newCode[index] = value;
    setCode(newCode);

    if (value && index < CODE_LENGTH - 1) {
      codeRefs.current[index + 1]?.focus();
    }

    if (newCode.every(d => d !== "")) {
      await submitCode(newCode.join(""));
    }
  };

  const handleCodeKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !code[index] && index > 0) {
      codeRefs.current[index - 1]?.focus();
    }
    if (e.key === "Enter") {
      const full = code.join("");
      if (full.length >= 6) {
        submitCode(full);
      }
    }
  };

  const handleCodePaste = async (e: React.ClipboardEvent) => {
    const raw = e.clipboardData.getData("text");
    const digits = raw.replace(/\D/g, "").slice(0, CODE_LENGTH);
    if (!digits) {
      return;
    }
    e.preventDefault();

    const next = [...emptyCode];
    for (let i = 0; i < digits.length; i++) {
      next[i] = digits[i];
    }
    setCode(next);

    if (digits.length === 6 || digits.length === 8) {
      await submitCode(digits);
      return;
    }
    codeRefs.current[digits.length]?.focus();
  };

  const handleBack = () => {
    setStep("identify");
    setCode(emptyCode);
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-gradient-to-br from-slate-100 via-white to-primary-50 font-sans">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 mb-2">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center">
              <img src={suiteeLogo} alt="suitee Logo" className="w-8 h-8 object-contain" />
            </div>
            <span className="text-2xl font-bold text-foreground tracking-tight">suitee</span>
          </div>
          <p className="text-sm text-muted-foreground">Portal Seguro do Cliente</p>
        </div>

        <div className="bg-card rounded-2xl shadow-xl border border-border overflow-hidden">
          <div className="bg-primary-600 px-6 py-4 text-white">
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-6 h-6" />
              <div>
                <h2 className="font-bold text-lg">Acesso Seguro</h2>
                <p className="text-primary-200 text-sm">
                  {step === "identify" ? "Informe seus dados para receber o código" : "Digite o código de verificação"}
                </p>
              </div>
            </div>
          </div>

          <div className="p-6">
            {step === "identify" ? (
              <div className="space-y-5">
                <div className="flex bg-muted p-1 rounded-lg">
                  <button
                    onClick={() => setMethod("email")}
                    className={clsx(
                      "flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-all",
                      method === "email" ? "bg-card text-primary-700 shadow-sm" : "text-muted-foreground"
                    )}
                  >
                    <Mail className="w-4 h-4" /> E-mail
                  </button>
                  <button
                    onClick={() => setMethod("whatsapp")}
                    className={clsx(
                      "flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-all",
                      method === "whatsapp" ? "bg-card text-primary-700 shadow-sm" : "text-muted-foreground"
                    )}
                  >
                    <Smartphone className="w-4 h-4" /> WhatsApp
                  </button>
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">
                    {method === "email" ? "Seu e-mail cadastrado" : "Seu telefone cadastrado"}
                  </label>
                  <input
                    type={method === "email" ? "email" : "tel"}
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder={method === "email" ? "Ex: carlos@email.com" : "Ex: (11) 98765-4321"}
                    className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-foreground outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all"
                    onKeyDown={(e) => e.key === "Enter" && handleSendCode()}
                    disabled={isSubmitting}
                  />
                  {method === "email" && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Apenas clientes convidados pela imobiliária recebem acesso. Se você não recebeu o código, entre em contato.
                    </p>
                  )}
                </div>

                <button
                  onClick={handleSendCode}
                  disabled={isSubmitting}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-primary-600 text-white font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm disabled:opacity-70"
                >
                  {isSubmitting ? "Enviando..." : "Enviar Código"} <ArrowRight className="w-4 h-4" />
                </button>

                <p className="text-xs text-muted-foreground text-center">
                  Você receberá um código para verificar sua identidade.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <p className="text-sm text-muted-foreground text-center">
                  Enviamos um código para <strong className="text-foreground">{contact}</strong>
                </p>

                <div className="flex justify-center gap-2">
                  {code.map((digit, i) => (
                    <input
                      key={i}
                      ref={el => { codeRefs.current[i] = el; }}
                      type="text"
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handleCodeChange(i, e.target.value)}
                      onKeyDown={(e) => handleCodeKeyDown(i, e)}
                      onPaste={handleCodePaste}
                      disabled={isSubmitting}
                      className="w-12 h-14 text-center text-xl font-bold bg-muted border border-border rounded-xl text-foreground outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all disabled:opacity-70"
                    />
                  ))}
                </div>

                <button
                  onClick={() => {
                    const full = code.join("");
                    if (full.length < 6) {
                      toast.error("Informe o código completo.");
                      return;
                    }
                    submitCode(full);
                  }}
                  disabled={isSubmitting || code.join("").length < 6}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-primary-600 text-white font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm disabled:opacity-70"
                >
                  {isSubmitting ? "Verificando..." : "Verificar"}
                </button>

                <button
                  onClick={handleSendCode}
                  disabled={isSubmitting}
                  className="w-full text-sm text-primary-600 font-medium hover:text-primary-800 transition-colors disabled:opacity-70"
                >
                  Reenviar código
                </button>

                <button
                  onClick={handleBack}
                  disabled={isSubmitting}
                  className="w-full text-sm text-muted-foreground hover:text-foreground transition-colors disabled:opacity-70"
                >
                  Voltar
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
