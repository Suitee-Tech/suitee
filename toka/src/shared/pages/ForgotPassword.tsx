import React, { useState } from 'react';
import { useNavigate } from 'react-router';
import { motion } from 'motion/react';
import { ArrowLeft, CheckCircle2, Mail } from 'lucide-react';
import { forgotPassword } from '../services/auth.service';
import suiteeLogo from "../../assets/logo.png";
import { Button } from '../ui/button';

export const ForgotPassword = () => {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await forgotPassword(email);
      setSubmitted(true);
    } catch {
      // Show success anyway to prevent email enumeration
      setSubmitted(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background py-12 px-4 sm:px-6 lg:px-8">
      <div className="absolute top-8 left-8 hidden sm:block">
        <img src={suiteeLogo} alt="Suitee Logo" className="h-8 w-auto" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-md w-full space-y-6 bg-card p-6 sm:p-8 rounded-2xl shadow-xl border border-border"
      >
        <div className="text-center space-y-2.5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Mail className="h-7 w-7" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">
            Recuperar senha
          </h2>
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">
            Informe seu e-mail e enviaremos um link para redefinir sua senha.
          </p>
        </div>

        {submitted ? (
          <div className="text-center space-y-5 pt-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-status-ok-soft text-status-ok">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg font-bold text-foreground">E-mail enviado</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Se o e-mail existir em nossa base, você receberá um link de recuperação em instantes.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="w-full rounded-xl"
              onClick={() => navigate('/login')}
            >
              Voltar para o login
            </Button>
          </div>
        ) : (
          <form className="space-y-5" onSubmit={handleSubmit}>
            <div>
              <label
                htmlFor="email-address"
                className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2"
              >
                E-mail da conta
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                <input
                  id="email-address"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="nome@imobiliaria.com.br"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 bg-card border border-border rounded-xl text-sm font-medium focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all placeholder:text-muted-foreground"
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <Button type="submit" size="lg" loading={loading} loadingText="Enviando..." className="w-full rounded-xl">
                Enviar link de recuperação
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => navigate('/login')}
                className="w-full text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" />
                Voltar para o login
              </Button>
            </div>
          </form>
        )}
      </motion.div>
    </div>
  );
};
