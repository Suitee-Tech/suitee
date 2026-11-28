/**
 * PortalLogin — tela de autenticação OTP do portal do cliente.
 *
 * Wave XXIII: lógica extraída para usePortalLogin.ts
 * Componente passa a ser puramente presentacional.
 */
import React from "react";
import { ShieldCheck, Mail, Smartphone, ArrowRight } from "lucide-react";
import { clsx } from "clsx";
import { Input } from "../../../shared/ui/input";
import { Button } from "../../../shared/ui/button";
import { CompanyLogo } from "../../../shared/components/CompanyLogo";
import { usePortalLogin } from "../hooks/usePortalLogin";

export function PortalLogin() {
  const {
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
  } = usePortalLogin();

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-gradient-to-br from-muted via-background to-muted font-sans">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 mb-2">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center">
              <CompanyLogo className="w-8 h-8 object-contain" />
            </div>
            <span className="text-2xl font-bold text-foreground tracking-tight">suitee</span>
          </div>
          <p className="text-sm text-muted-foreground">Portal Seguro do Cliente</p>
        </div>

        <div className="bg-card rounded-2xl shadow-xl border border-border overflow-hidden">
          <div className="bg-primary px-6 py-4 text-primary-foreground">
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
                <div className="flex bg-muted p-1 rounded-xl">
                  <button
                    onClick={() => setMethod("email")}
                    className={clsx(
                      "flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-sm font-medium transition-all",
                      method === "email" ? "bg-card text-primary-700 shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    <Mail className="w-4 h-4" /> E-mail
                  </button>
                  <button
                    onClick={() => setMethod("whatsapp")}
                    className={clsx(
                      "flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-sm font-medium transition-all",
                      method === "whatsapp" ? "bg-card text-primary-700 shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    <Smartphone className="w-4 h-4" /> WhatsApp
                  </button>
                </div>

                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">
                    {method === "email" ? "Seu e-mail cadastrado" : "Seu número de WhatsApp cadastrado"}
                  </label>
                  <input
                    type={method === "email" ? "email" : "tel"}
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder={method === "email" ? "Ex: carlos@email.com" : "Ex: (11) 98765-4321"}
                    className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-foreground outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all"
                    onKeyDown={(e) => e.key === "Enter" && void handleSendCode()}
                    disabled={isSubmitting}
                  />
                  {method === "email" && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Apenas clientes convidados pela imobiliária recebem acesso. Se você não recebeu o código, entre em contato.
                    </p>
                  )}
                  {method === "whatsapp" && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      O código será enviado por WhatsApp.
                    </p>
                  )}
                </div>

                <Button onClick={() => void handleSendCode()} loading={isSubmitting} loadingText="Enviando..." size="lg" className="w-full">
                  Enviar Código <ArrowRight className="w-4 h-4" />
                </Button>

                <p className="text-xs text-muted-foreground text-center">Você receberá um código para verificar sua identidade.</p>

                <p className="text-caption text-muted-foreground text-center">
                  Antes de continuar, leia os{" "}
                  <a href="/portal/terms" className="underline text-primary-600 hover:text-primary-700">
                    Termos de Uso
                  </a>{" "}
                  e a{" "}
                  <a href="/portal/privacy" className="underline text-primary-600 hover:text-primary-700">
                    Política de Privacidade
                  </a>
                  .
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <p className="text-sm text-muted-foreground text-center">
                  Enviamos um código para <strong className="text-foreground">{contact}</strong>
                </p>
                <p className="text-xs text-muted-foreground text-center">
                  Não chegou em alguns minutos? Confira se este é o e-mail cadastrado no negócio — o código só é
                  enviado para clientes que a imobiliária já cadastrou.
                </p>

                <div className="space-y-2">
                  <label htmlFor="portal-verification-code" className="block text-sm font-medium text-foreground">
                    Código de verificação
                  </label>
                  <Input
                    id="portal-verification-code"
                    type="text"
                    maxLength={MAX_CODE_LENGTH}
                    value={code}
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    aria-describedby="portal-verification-code-help"
                    onChange={(event) =>
                      setCode(event.target.value.replace(/\D/g, "").slice(0, MAX_CODE_LENGTH))
                    }
                    onPaste={(event) => {
                      event.preventDefault();
                      setCode(event.clipboardData.getData("text").replace(/\D/g, "").slice(0, MAX_CODE_LENGTH));
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        if (isCodeComplete) void submitCode(code);
                      }
                    }}
                    disabled={isSubmitting}
                    className="h-14 rounded-xl bg-muted text-center font-mono text-xl tracking-widest"
                  />
                  <p id="portal-verification-code-help" className="text-xs text-muted-foreground">
                    Digite ou cole os 6 ou 8 dígitos do código recebido e clique em Verificar.
                  </p>
                </div>

                <Button
                  onClick={() => void submitCode(code)}
                  loading={isSubmitting}
                  loadingText="Verificando..."
                  disabled={!isCodeComplete}
                  size="lg"
                  className="w-full"
                >
                  Verificar
                </Button>

                <Button
                  variant="link"
                  size="sm"
                  onClick={() => void handleSendCode()}
                  disabled={isSubmitting || resendCooldown > 0}
                  className="w-full"
                >
                  {resendCooldown > 0 ? "Reenviar código em " + resendCooldown + "s" : "Reenviar código"}
                </Button>

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleBack}
                  disabled={isSubmitting}
                  className="w-full text-muted-foreground hover:text-foreground"
                >
                  Voltar
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
