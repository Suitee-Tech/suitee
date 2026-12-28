/**
 * PortalLogin — tela de autenticação OTP do portal do cliente.
 *
 * Wave XXIII: lógica extraída para usePortalLogin.ts
 * Componente passa a ser puramente presentacional.
 */
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { ShieldCheck, Mail, Smartphone, ArrowLeft, ArrowRight, Lock, KeyRound, RefreshCw } from "lucide-react";
import { clsx } from "clsx";
import { Input } from "../../../shared/ui/input";
import { Button } from "../../../shared/ui/button";
import { CompanyLogo } from "../../../shared/components/CompanyLogo";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "../../../shared/ui/input-otp";
import { PasswordRequirementsList } from "../../../shared/components/security/PasswordRequirementsList";
import { PasswordInput } from "../../../shared/components/security/PasswordInput";
import { TwoFactorChallengeStep } from "../../../shared/components/security/TwoFactorChallengeStep";
import { TwoFactorSetupWizard } from "../../../shared/components/security/TwoFactorSetupWizard";
import portalApi from "../services/portal-api";
import { usePortalLogin } from "../hooks/usePortalLogin";

export function PortalLogin() {
  const {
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
  } = usePortalLogin();

  return (
    <div className="min-h-dvh flex items-center justify-center px-4 py-12 bg-gradient-to-br from-muted via-background to-muted font-sans">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 mb-2">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center">
              <CompanyLogo variant="icon" alt="Suitee" className="w-8 h-8 object-contain" />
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
                <p className="text-primary-foreground/80 text-sm">
                  {mfaChallenge
                    ? "Confirme seu segundo fator de segurança"
                    : authMode === "activation"
                      ? "Ative seu acesso definindo uma senha"
                      : authMode === "forgot_password"
                        ? "Recupere o acesso à sua conta"
                        : authMode === "password"
                          ? "Entre com seu e-mail e senha"
                          : step === "identify"
                            ? "Informe seus dados para receber o código"
                            : "Digite o código de verificação"}
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 sm:p-7">
            {mfaChallenge ? (
              mfaChallenge.status === "mfa_setup_required" || mfaChallenge.mfa_setup_required ? (
                <TwoFactorSetupWizard
                  setupToken={mfaChallenge.setup_token}
                  reason={mfaChallenge.reason}
                  apiClient={portalApi}
                  onCompleted={(res) => void handleComplete2FASetup(res)}
                  onCancel={() => setMfaChallenge(null)}
                />
              ) : (
                <TwoFactorChallengeStep
                  preferredMethod={mfaChallenge.preferred_method || "totp"}
                  availableMethods={mfaChallenge.available_methods || ["totp", "email", "recovery"]}
                  maskedEmail={mfaChallenge.masked_email}
                  onVerify={handleVerify2FA}
                  onSendEmailCode={handleSend2FAEmail}
                  onBack={() => setMfaChallenge(null)}
                />
              )
            ) : (
              <>
                {step === "identify" && activationStep === "request" && (
                  <div role="tablist" aria-label="Métodos de acesso" className="grid grid-cols-3 gap-1 bg-muted p-1 rounded-xl mb-5">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authMode === "otp"}
                      onClick={() => setAuthMode("otp")}
                      className={clsx(
                        "py-2 px-2 rounded-lg text-xs font-semibold transition-all",
                        authMode === "otp" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Código
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authMode === "password" || authMode === "forgot_password"}
                      onClick={() => setAuthMode("password")}
                      className={clsx(
                        "py-2 px-2 rounded-lg text-xs font-semibold transition-all",
                        authMode === "password" || authMode === "forgot_password"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Senha
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authMode === "activation"}
                      onClick={() => setAuthMode("activation")}
                      className={clsx(
                        "py-2 px-2 rounded-lg text-xs font-semibold transition-all",
                        authMode === "activation" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Primeiro acesso
                    </button>
                  </div>
                )}

                {authMode === "password" ? (
                  <form onSubmit={(e) => void handlePasswordLogin(e)} className="space-y-4">
                    <div>
                      <label htmlFor="portal-login-email" className="block text-sm font-medium text-foreground mb-1.5">
                        Seu e-mail cadastrado
                      </label>
                      <input
                        id="portal-login-email"
                        type="email"
                        autoComplete="email"
                        value={contact}
                        onChange={(e) => setContact(e.target.value)}
                        placeholder="Ex: carlos@email.com"
                        className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-foreground outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all"
                        disabled={isSubmitting}
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="portal-login-password" className="block text-sm font-medium text-foreground">
                          Senha
                        </label>
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          className="h-auto p-0 text-xs font-semibold"
                          onClick={() => setAuthMode("forgot_password")}
                        >
                          Esqueci minha senha
                        </Button>
                      </div>
                      <PasswordInput
                        id="portal-login-password"
                        autoComplete="current-password"
                        leftIcon={<Lock className="w-4 h-4" />}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Sua senha"
                        className="py-3 bg-muted"
                        disabled={isSubmitting}
                      />
                    </div>
                    <Button type="submit" loading={isSubmitting} loadingText="Entrando..." size="lg" className="w-full">
                      Entrar <ArrowRight className="w-4 h-4" />
                    </Button>
                    <p className="text-xs text-muted-foreground text-center">
                      Ainda não configurou senha? Use{" "}
                      <button
                        type="button"
                        onClick={() => setAuthMode("activation")}
                        className="font-semibold text-primary underline underline-offset-2"
                      >
                        Primeiro acesso
                      </button>{" "}
                      ou entre por Código.
                    </p>
                  </form>
                ) : authMode === "forgot_password" ? (
                  <form onSubmit={(e) => void handleForgotPassword(e)} className="space-y-4">
                    <div>
                      <label htmlFor="portal-forgot-email" className="block text-sm font-medium text-foreground mb-1.5">
                        E-mail cadastrado
                      </label>
                      <input
                        id="portal-forgot-email"
                        type="email"
                        autoComplete="email"
                        value={contact}
                        onChange={(e) => setContact(e.target.value)}
                        placeholder="Ex: carlos@email.com"
                        className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-foreground outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all"
                        disabled={isSubmitting}
                      />
                      <p className="mt-2 text-xs text-muted-foreground">
                        Enviaremos um link para você cadastrar ou redefinir sua senha.
                      </p>
                    </div>
                    <Button type="submit" loading={isSubmitting} loadingText="Enviando..." size="lg" className="w-full">
                      Enviar link de redefinição
                    </Button>
                    <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => setAuthMode("password")}>
                      Voltar
                    </Button>
                  </form>
                ) : authMode === "activation" ? (
                  activationStep === "request" ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleRequestActivation();
                      }}
                      className="space-y-4"
                    >
                      <div>
                        <label htmlFor="portal-activate-email" className="block text-sm font-medium text-foreground mb-1.5">
                          E-mail informado à imobiliária
                        </label>
                        <input
                          id="portal-activate-email"
                          type="email"
                          autoComplete="email"
                          value={contact}
                          onChange={(e) => setContact(e.target.value)}
                          placeholder="Ex: carlos@email.com"
                          className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-foreground outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all"
                          disabled={isSubmitting}
                        />
                        <p className="mt-2 text-xs text-muted-foreground">
                          Enviaremos um código de confirmação de 6 dígitos para ativar sua senha de acesso.
                        </p>
                      </div>
                      <Button type="submit" loading={isSubmitting} loadingText="Enviando..." size="lg" className="w-full">
                        Enviar código de ativação <ArrowRight className="w-4 h-4" />
                      </Button>
                    </form>
                  ) : (
                    <form onSubmit={(e) => void handleConfirmActivation(e)} className="space-y-5">
                      <div className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-center text-sm text-muted-foreground">
                        Código enviado para <strong className="text-foreground break-all">{contact}</strong>
                      </div>
                      <div className="space-y-3">
                        <p id="portal-activation-code-label" className="block text-center text-xs font-bold uppercase tracking-wider text-foreground">
                          Código de ativação (6 dígitos)
                        </p>
                        <div className="flex justify-center py-0.5">
                          <InputOTP
                            maxLength={6}
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            pattern={REGEXP_ONLY_DIGITS}
                            autoFocus
                            value={code.replace(/\D/g, "").slice(0, 6)}
                            onChange={setCode}
                            aria-labelledby="portal-activation-code-label"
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
                      <div className="space-y-4">
                        <div>
                          <label htmlFor="portal-activate-pwd" className="block text-sm font-medium text-foreground mb-1.5">
                            Criar senha de acesso
                          </label>
                          <PasswordInput
                            id="portal-activate-pwd"
                            autoComplete="new-password"
                            leftIcon={<KeyRound className="w-4 h-4" />}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Mínimo de 8 caracteres"
                            className="py-3 bg-muted"
                            disabled={isSubmitting}
                          />
                          <PasswordRequirementsList password={password} />
                        </div>
                        <div>
                          <label htmlFor="portal-activate-confirm" className="block text-sm font-medium text-foreground mb-1.5">
                            Confirmar senha
                          </label>
                          <PasswordInput
                            id="portal-activate-confirm"
                            autoComplete="new-password"
                            leftIcon={<KeyRound className="w-4 h-4" />}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Repita a senha"
                            className="py-3 bg-muted"
                            disabled={isSubmitting}
                          />
                        </div>
                      </div>
                      <Button type="submit" loading={isSubmitting} loadingText="Ativando..." size="lg" className="w-full rounded-xl">
                        Ativar conta e entrar
                      </Button>
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={handleBack}
                          disabled={isSubmitting}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          <ArrowLeft className="h-4 w-4" />
                          Voltar
                        </Button>
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          onClick={() => void handleRequestActivation()}
                          disabled={isSubmitting || activationCooldown > 0}
                          className="h-auto p-0 tabular-nums"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          {activationCooldown > 0 ? `Reenviar em ${activationCooldown}s` : "Reenviar código"}
                        </Button>
                      </div>
                    </form>
                  )
                ) : step === "identify" ? (
              <div className="space-y-5">
                <div className="flex bg-muted p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setMethod("email")}
                    className={clsx(
                      "flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-sm font-medium transition-all",
                      method === "email" ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Mail className="w-4 h-4" /> E-mail
                  </button>
                  <button
                    type="button"
                    onClick={() => setMethod("whatsapp")}
                    className={clsx(
                      "flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-sm font-medium transition-all",
                      method === "whatsapp" ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Smartphone className="w-4 h-4" /> WhatsApp
                  </button>
                </div>

                <div>
                  <label htmlFor="portal-otp-contact" className="block text-sm font-medium text-foreground mb-1.5">
                    {method === "email" ? "Seu e-mail cadastrado" : "Seu número de WhatsApp cadastrado"}
                  </label>
                  <input
                    id="portal-otp-contact"
                    type={method === "email" ? "email" : "tel"}
                    autoComplete={method === "email" ? "email" : "tel"}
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
                      Você receberá o código pelo WhatsApp no telefone cadastrado pela imobiliária. Caso não receba, tente por e-mail.
                    </p>
                  )}
                </div>

                <Button type="button" onClick={() => void handleSendCode()} loading={isSubmitting} loadingText="Enviando..." size="lg" className="w-full">
                  Enviar Código <ArrowRight className="w-4 h-4" />
                </Button>

                <p className="text-xs text-muted-foreground text-center">Você receberá um código para verificar sua identidade.</p>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="space-y-2 rounded-xl border border-border bg-muted/40 px-4 py-3.5 text-center">
                  <p className="text-sm text-muted-foreground">
                    Enviamos um código para <strong className="text-foreground break-all">{contact}</strong>
                  </p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Não chegou em alguns minutos? Confira se este é o contato cadastrado pela imobiliária.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <label htmlFor="portal-verification-code" className="block text-center text-xs font-bold uppercase tracking-wider text-foreground">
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
                    placeholder="000000"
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
                    className="h-14 rounded-xl bg-background border-border text-center font-mono text-2xl font-bold tabular-nums tracking-[0.28em] placeholder:tracking-[0.28em] placeholder:text-muted-foreground/40 shadow-token-xs"
                  />
                  <p id="portal-verification-code-help" className="text-center text-xs leading-relaxed text-muted-foreground">
                    Digite ou cole os 6 ou 8 dígitos do código recebido e clique em Verificar.
                  </p>
                </div>

                <Button
                  type="button"
                  onClick={() => void submitCode(code)}
                  loading={isSubmitting}
                  loadingText="Verificando..."
                  disabled={!isCodeComplete}
                  size="lg"
                  className="w-full rounded-xl"
                >
                  Verificar
                </Button>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleBack}
                    disabled={isSubmitting}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Voltar
                  </Button>
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    onClick={() => void handleSendCode()}
                    disabled={isSubmitting || resendCooldown > 0}
                    className="h-auto p-0 tabular-nums"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {resendCooldown > 0 ? `Reenviar em ${resendCooldown}s` : "Reenviar código"}
                  </Button>
                </div>
              </div>
            )}
              </>
            )}
            <p className="mt-5 pt-4 border-t border-border/60 text-caption text-muted-foreground text-center">
              Ao continuar, você concorda com os{" "}
              <a href="/portal/terms" className="underline text-primary hover:opacity-80">
                Termos de Uso
              </a>{" "}
              e a{" "}
              <a href="/portal/privacy" className="underline text-primary hover:opacity-80">
                Política de Privacidade
              </a>
              .
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
