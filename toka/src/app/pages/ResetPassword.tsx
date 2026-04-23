import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { motion } from 'motion/react';
import { Lock, AlertCircle, CheckCircle2, ChevronRight, XCircle } from 'lucide-react';
import { resetPassword, resetPasswordWithRecoverySession, verifyResetToken } from '../services/auth.service';
import suiteeLogo from "../../assets/logo.png";

export const ResetPassword = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const navigate = useNavigate();
  const [recoverySession, setRecoverySession] = useState<{ accessToken: string; refreshToken: string } | null>(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(true);
  const [validToken, setValidToken] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (token) {
      verifyResetToken(token).then((isValid) => {
        setValidToken(isValid);
        setVerifying(false);
      });
      return;
    }

    const hash = window.location.hash || '';
    const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
    const accessToken = params.get('access_token') || '';
    const refreshToken = params.get('refresh_token') || '';
    const type = params.get('type') || '';

    if (type === 'recovery' && accessToken && refreshToken) {
      setRecoverySession({ accessToken, refreshToken });
      setValidToken(true);
      setVerifying(false);
      return;
    }

    setVerifying(false);
    setValidToken(false);
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setError('As senhas não coincidem');
      return;
    }

    setLoading(true);
    setError('');
    
    try {
      if (token) {
        await resetPassword(token, password);
        setSuccess(true);
      } else if (recoverySession) {
        await resetPasswordWithRecoverySession(recoverySession.accessToken, recoverySession.refreshToken, password);
        setSuccess(true);
      }
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Falha ao redefinir a senha');
    } finally {
      setLoading(false);
    }
  };

  if (verifying) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-12 h-12 border-4 border-primary-600 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-muted-foreground font-medium">Verificando link de recuperação...</p>
        </div>
      </div>
    );
  }

  if (!validToken && !success) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background py-12 px-4 sm:px-6 lg:px-8">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full space-y-8 bg-card p-8 rounded-2xl shadow-xl border border-border text-center"
        >
          <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-red-50 dark:bg-red-900/30">
            <XCircle className="h-8 w-8 text-red-600 dark:text-red-400" />
          </div>
          <h2 className="mt-6 text-2xl font-bold text-foreground">Link Inválido ou Expirado</h2>
          <p className="mt-2 text-sm text-muted-foreground">Este link de recuperação de senha não é mais válido. Por favor, solicite um novo link.</p>
          <div className="mt-6">
            <button 
              onClick={() => navigate('/login')} 
              className="w-full flex justify-center py-3 px-4 border border-transparent rounded-xl shadow-sm text-sm font-bold text-white bg-primary-600 hover:bg-primary-700 transition-colors"
            >
              Voltar para o Login
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background py-12 px-4 sm:px-6 lg:px-8">
      <div className="absolute top-8 left-8 hidden sm:block">
        <img src={suiteeLogo} alt="Suitee Logo" className="h-8 w-auto" />
      </div>
      
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-md w-full space-y-8 bg-card p-8 rounded-2xl shadow-xl border border-border"
      >
        <div className="text-center">
          <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-primary-50 mb-6">
            <Lock className="h-8 w-8 text-primary-600" />
          </div>
          <h2 className="text-2xl font-bold text-foreground mb-2">
            Criar nova senha
          </h2>
          <p className="text-sm text-muted-foreground">
            Sua nova senha deve ser diferente das senhas usadas anteriormente.
          </p>
        </div>

        {success ? (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="text-center space-y-6 mt-8"
          >
            <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-emerald-100 text-emerald-600 mb-4">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h3 className="text-xl font-bold text-foreground">Senha redefinida!</h3>
            <p className="text-sm text-muted-foreground">Sua senha foi alterada com sucesso. Você já pode acessar sua conta com a nova senha.</p>
            <button
              onClick={() => navigate('/login')}
              className="w-full flex justify-center py-3 px-4 border border-transparent rounded-xl shadow-sm text-sm font-bold text-white bg-primary-600 hover:bg-primary-700 transition-colors mt-6"
            >
              Fazer Login
            </button>
          </motion.div>
        ) : (
          <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-600 text-sm rounded-lg flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <p className="font-medium">{error}</p>
              </div>
            )}
            
            <div>
              <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">Nova Senha</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                <input
                  name="password"
                  type="password"
                  required
                  placeholder="Mínimo de 8 caracteres"
                  className="w-full pl-10 pr-4 py-3 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition-all placeholder:text-muted-foreground font-medium"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">Confirmar Nova Senha</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                <input
                  name="confirmPassword"
                  type="password"
                  required
                  placeholder="Repita a nova senha"
                  className="w-full pl-10 pr-4 py-3 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition-all placeholder:text-muted-foreground font-medium"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex justify-center items-center py-3 px-4 border border-transparent rounded-xl shadow-sm text-sm font-bold text-white bg-primary-600 hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors mt-6"
            >
              {loading ? (
                <span className="flex items-center">
                  <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" xmlns="http://www.w3.org/0m/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Salvando...
                </span>
              ) : (
                <span className="flex items-center">
                  Salvar nova senha
                  <ChevronRight className="ml-2 h-4 w-4" />
                </span>
              )}
            </button>
          </form>
        )}
      </motion.div>
    </div>
  );
};
