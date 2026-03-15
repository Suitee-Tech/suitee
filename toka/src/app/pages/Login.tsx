import { useState } from "react";
import { useNavigate } from "react-router";
import { motion, AnimatePresence } from "motion/react";
import { z } from "zod";
import InputMask from "react-input-mask";
import { 
  ArrowRight, 
  ArrowLeft, 
  Mail, 
  Lock, 
  User, 
  Phone, 
  Briefcase, 
  CheckCircle,
  Building2,
  ChevronRight,
  Eye,
  EyeOff,
  AlertCircle
} from "lucide-react";
import { clsx } from "clsx";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";

// Schemas de Validação
const loginSchema = z.object({
  email: z.string().email("E-mail inválido"),
  password: z.string().min(1, "Senha é obrigatória"),
});

const step1Schema = z.object({
  email: z.string().email("E-mail inválido"),
  phone: z.string().min(10, "Telefone inválido (mínimo 10 dígitos)"),
});

const step2Schema = z.object({
  firstName: z.string().min(2, "Nome deve ter pelo menos 2 caracteres"),
  lastName: z.string().min(2, "Sobrenome deve ter pelo menos 2 caracteres"),
  role: z.string().min(1, "Cargo é obrigatório"),
});

const step3Schema = z.object({
  password: z.string().min(8, "A senha deve ter pelo menos 8 caracteres"),
  confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, {
  message: "As senhas não coincidem",
  path: ["confirmPassword"],
});

export function Login() {
  const navigate = useNavigate();
  const { login, register } = useAuth();
  const { theme: themeSettings } = useTheme();
  const [isLogin, setIsLogin] = useState(true);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);
  
  // Login State
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  
  // Register State
  const [step, setStep] = useState(1);
  const [regData, setRegData] = useState({
    email: "",
    phone: "",
    firstName: "",
    lastName: "",
    role: "Corretor",
    password: "",
    confirmPassword: ""
  });

  const validateLogin = () => {
    try {
      loginSchema.parse({ email: loginEmail, password: loginPassword });
      setFieldErrors({});
      return true;
    } catch (err) {
      if (err instanceof z.ZodError) {
        const errors: Record<string, string> = {};
        err.issues.forEach((issue) => {
          if (issue.path[0]) errors[issue.path[0] as string] = issue.message;
        });
        setFieldErrors(errors);
      }
      return false;
    }
  };

  const validateStep = (currentStep: number) => {
    try {
      if (currentStep === 1) {
        step1Schema.parse({ email: regData.email, phone: regData.phone });
      } else if (currentStep === 2) {
        step2Schema.parse({ 
          firstName: regData.firstName, 
          lastName: regData.lastName, 
          role: regData.role 
        });
      } else if (currentStep === 3) {
        step3Schema.parse({ 
          password: regData.password, 
          confirmPassword: regData.confirmPassword 
        });
      }
      setFieldErrors({});
      return true;
    } catch (err) {
      if (err instanceof z.ZodError) {
        const errors: Record<string, string> = {};
        err.issues.forEach((issue) => {
          if (issue.path[0]) errors[issue.path[0] as string] = issue.message;
        });
        setFieldErrors(errors);
      }
      return false;
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateLogin()) return;

    setError("");
    setIsLoading(true);
    try {
      await login(loginEmail, loginPassword);
      navigate("/");
    } catch (err: any) {
      console.error(err);
      setError("Falha no login. Verifique suas credenciais.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegister = async () => {
    // Validate all steps before submission just in case
    const isStep1Valid = step1Schema.safeParse({ email: regData.email, phone: regData.phone }).success;
    const isStep2Valid = step2Schema.safeParse({ firstName: regData.firstName, lastName: regData.lastName, role: regData.role }).success;
    const isStep3Valid = step3Schema.safeParse({ password: regData.password, confirmPassword: regData.confirmPassword }).success;

    if (!isStep1Valid || !isStep2Valid || !isStep3Valid) {
      setError("Por favor, corrija os erros nos passos anteriores.");
      return;
    }

    setError("");
    setIsLoading(true);
    try {
      await register({
        email: regData.email,
        password: regData.password,
        confirm_password: regData.confirmPassword,
        type: 'individual',
        firstname: regData.firstName,
        lastname: regData.lastName,
        phone: regData.phone,
        role: regData.role,
      });
      // After successful registration, redirect to onboarding or dashboard
      navigate("/onboarding");
    } catch (err: any) {
      console.error(err);
      // Map backend errors to fields if possible
      const message = err.response?.data?.message || err.message || "Falha no cadastro.";
      
      if (typeof message === 'string') {
        if (message.toLowerCase().includes("email")) {
          setFieldErrors(prev => ({ ...prev, email: "Este e-mail já está em uso ou é inválido." }));
          // If error is in step 1, we might want to alert the user
          setError("Erro no passo 1: " + message);
        } else if (message.toLowerCase().includes("password")) {
          setFieldErrors(prev => ({ ...prev, password: message }));
          setError("Erro no passo 3: " + message);
        } else {
          setError(message);
        }
      } else {
        setError("Falha no cadastro. Tente novamente.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const updateRegData = (field: string, value: string) => {
    setRegData(prev => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors[field];
        return newErrors;
      });
    }
  };

  const updateLoginData = (field: 'email' | 'password', value: string) => {
    if (field === 'email') setLoginEmail(value);
    if (field === 'password') setLoginPassword(value);
    
    if (fieldErrors[field]) {
      setFieldErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors[field];
        return newErrors;
      });
    }
  };

  return (
    <div className="min-h-screen flex bg-white font-sans text-slate-900">
      
      {/* Left side - Banner (Desktop only) */}
      <div className="hidden lg:flex lg:w-1/2 relative bg-slate-900 overflow-hidden">
        <img 
          src="https://images.unsplash.com/photo-1764019097365-639b5bd93cb8?auto=format&fit=crop&q=80&w=1080" 
          alt="Modern Building" 
          className="absolute inset-0 w-full h-full object-cover opacity-50 mix-blend-overlay"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-slate-900/60 to-transparent"></div>
        <div className="relative z-10 p-16 flex flex-col justify-end h-full">
          <div className="flex items-center gap-2 text-white mb-8">
            <Building2 className="w-8 h-8 text-indigo-400" />
            <span className="text-2xl font-bold tracking-tight">TOKA CRM</span>
          </div>
          <h2 className="text-4xl font-bold text-white leading-tight mb-4">
            {themeSettings.loginTagline || "A plataforma completa para a nova era do mercado imobiliario."}
          </h2>
          <p className="text-slate-300 text-lg max-w-md">
            Gerencie leads, automatize sua esteira digital e feche mais negócios com inteligência de dados.
          </p>
        </div>
      </div>

      {/* Right side - Form Area */}
      <div className="w-full lg:w-1/2 flex flex-col items-center justify-center p-8 sm:p-12 lg:p-20 overflow-y-auto relative bg-slate-50 lg:bg-white">
        
        {/* Mobile Header */}
        <div className="flex lg:hidden items-center gap-2 mb-10 w-full justify-center">
          <Building2 className="w-8 h-8 text-indigo-600" />
          <span className="text-2xl font-bold tracking-tight text-slate-900">TOKA CRM</span>
        </div>

        <div className="w-full max-w-md">
          {/* Toggle Switch */}
          <div className="bg-slate-100 p-1.5 rounded-xl flex mb-10 relative shadow-inner">
            <div 
              className={clsx(
                "absolute top-1.5 bottom-1.5 w-[calc(50%-6px)] bg-white rounded-lg shadow-sm transition-all duration-300 ease-out",
                isLogin ? "left-1.5" : "left-[calc(50%+1.5px)]"
              )}
            ></div>
            <button 
              onClick={() => { setIsLogin(true); setStep(1); setFieldErrors({}); setError(""); }}
              className={clsx(
                "flex-1 py-2.5 text-sm font-bold z-10 transition-colors",
                isLogin ? "text-indigo-600" : "text-slate-500 hover:text-slate-700"
              )}
            >
              Entrar
            </button>
            <button 
              onClick={() => { setIsLogin(false); setFieldErrors({}); setError(""); }}
              className={clsx(
                "flex-1 py-2.5 text-sm font-bold z-10 transition-colors",
                !isLogin ? "text-indigo-600" : "text-slate-500 hover:text-slate-700"
              )}
            >
              Cadastre-se
            </button>
          </div>

          <AnimatePresence mode="wait">
            {isLogin ? (
              <motion.div
                key="login"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.2 }}
              >
                <div className="text-center mb-8">
                  <h1 className="text-2xl font-bold text-slate-900 mb-2">Bem-vindo de volta!</h1>
                  <p className="text-sm text-slate-500">Insira suas credenciais para acessar sua conta.</p>
                </div>

                {error && (
                  <div className="mb-6 p-3 bg-red-50 border border-red-200 text-red-600 text-sm rounded-lg flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {error}
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">E-mail Corporativo</label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                      <input 
                        type="email" 
                        required
                        value={loginEmail}
                        onChange={(e) => updateLoginData('email', e.target.value)}
                        placeholder="nome@imobiliaria.com.br"
                        className={clsx(
                          "w-full pl-10 pr-4 py-3 bg-white border rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all placeholder:text-slate-400 font-medium",
                          fieldErrors.email ? "border-red-300 focus:ring-red-200" : "border-slate-200"
                        )}
                      />
                    </div>
                    {fieldErrors.email && <p className="mt-1 text-xs text-red-500 font-medium">{fieldErrors.email}</p>}
                  </div>
                  
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">Senha</label>
                      <button type="button" className="text-xs font-bold text-indigo-600 hover:text-indigo-700">Esqueci minha senha</button>
                    </div>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                      <input 
                        type={showPassword ? "text" : "password"}
                        required
                        value={loginPassword}
                        onChange={(e) => updateLoginData('password', e.target.value)}
                        placeholder="••••••••"
                        className={clsx(
                          "w-full pl-10 pr-10 py-3 bg-white border rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all placeholder:text-slate-400 font-medium",
                          fieldErrors.password ? "border-red-300 focus:ring-red-200" : "border-slate-200"
                        )}
                      />
                      <button 
                        type="button" 
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {fieldErrors.password && <p className="mt-1 text-xs text-red-500 font-medium">{fieldErrors.password}</p>}
                  </div>

                  <button 
                    type="submit" 
                    disabled={isLoading}
                    className="w-full py-3.5 bg-indigo-600 text-white text-sm font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-md hover:shadow-lg flex items-center justify-center gap-2 group mt-2 disabled:opacity-70 disabled:cursor-not-allowed"
                  >
                    {isLoading ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        Entrar <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                      </>
                    )}
                  </button>
                </form>

                <div className="mt-8 relative">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200"></div>
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="px-4 bg-slate-50 lg:bg-white text-slate-400 font-medium">Ou continue com</span>
                  </div>
                </div>

                <div className="mt-8 grid grid-cols-2 gap-4">
                  <button type="button" className="flex justify-center items-center gap-2 py-2.5 px-4 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors text-sm font-medium text-slate-700 shadow-sm">
                    <svg className="w-5 h-5" viewBox="0 0 24 24">
                      <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                    </svg>
                    Google
                  </button>
                  <button type="button" className="flex justify-center items-center gap-2 py-2.5 px-4 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors text-sm font-medium text-slate-700 shadow-sm">
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.04 2.26-.74 3.58-.74 1.25.04 2.45.54 3.25 1.45-2.82 1.64-2.36 5.53.5 6.64-.7 1.84-1.63 3.84-2.41 4.82zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.32 2.37-2.08 4.31-3.74 4.25z"/>
                    </svg>
                    Apple
                  </button>
                </div>
                
                <div className="mt-8 bg-indigo-50 border border-indigo-100 rounded-xl p-4 flex gap-3">
                  <div className="mt-1">
                    <Building2 className="w-5 h-5 text-indigo-600" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-indigo-900">Recebeu um convite?</h4>
                    <p className="text-xs text-indigo-700 mt-0.5">Se a sua imobiliária já usa o TOKA CRM, peça o link de convite para ingressar no time.</p>
                  </div>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="register"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                transition={{ duration: 0.2 }}
              >
                <div className="mb-6 flex items-center justify-between">
                  <div className="flex gap-1.5">
                    {[1, 2, 3, 4].map(s => (
                      <div key={s} className={clsx("h-1.5 rounded-full transition-all duration-300", step >= s ? "bg-indigo-600" : "bg-slate-200", step === s ? "w-8" : "w-4")} />
                    ))}
                  </div>
                  <span className="text-xs font-bold text-slate-400">Passo {step} de 4</span>
                </div>

                <div className="text-center mb-8">
                  <h1 className="text-2xl font-bold text-slate-900 mb-2">
                    {step === 1 && "Seus dados de contato"}
                    {step === 2 && "Identificação e Perfil"}
                    {step === 3 && "Crie sua Senha"}
                    {step === 4 && "Revise seus dados"}
                  </h1>
                  <p className="text-sm text-slate-500">
                    {step === 1 && "Vamos começar com o básico para sua conta."}
                    {step === 2 && "Como devemos chamar você na plataforma?"}
                    {step === 3 && "Escolha uma senha forte e segura (mín. 8 caracteres)."}
                    {step === 4 && "Tudo certo? Confirme para criar sua conta."}
                  </p>
                </div>

                {error && (
                  <div className="mb-6 p-3 bg-red-50 border border-red-200 text-red-600 text-sm rounded-lg flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {error}
                  </div>
                )}

                <div className="space-y-5 min-h-[220px]">
                  {step === 1 && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">E-mail Corporativo</label>
                        <div className="relative">
                          <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                          <input 
                            type="email" 
                            value={regData.email}
                            onChange={(e) => updateRegData('email', e.target.value)}
                            placeholder="nome@suaimobiliaria.com.br"
                            className={clsx(
                              "w-full pl-10 pr-4 py-3 bg-white border rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all placeholder:text-slate-400",
                              fieldErrors.email ? "border-red-300 focus:ring-red-200" : "border-slate-200"
                            )}
                          />
                        </div>
                        {fieldErrors.email && <p className="mt-1 text-xs text-red-500 font-medium">{fieldErrors.email}</p>}
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Telefone / Celular</label>
                        <div className="relative">
                          <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                          <InputMask 
                            mask="(99) 99999-9999"
                            value={regData.phone}
                            onChange={(e) => updateRegData('phone', e.target.value)}
                            placeholder="(00) 00000-0000"
                            className={clsx(
                              "w-full pl-10 pr-4 py-3 bg-white border rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all placeholder:text-slate-400",
                              fieldErrors.phone ? "border-red-300 focus:ring-red-200" : "border-slate-200"
                            )}
                          />
                        </div>
                        {fieldErrors.phone && <p className="mt-1 text-xs text-red-500 font-medium">{fieldErrors.phone}</p>}
                      </div>
                    </motion.div>
                  )}

                  {step === 2 && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Nome</label>
                          <div className="relative">
                            <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                            <input 
                              type="text" 
                              value={regData.firstName}
                              onChange={(e) => updateRegData('firstName', e.target.value)}
                              className={clsx(
                                "w-full pl-9 pr-3 py-3 bg-white border rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all",
                                fieldErrors.firstName ? "border-red-300 focus:ring-red-200" : "border-slate-200"
                              )}
                            />
                          </div>
                          {fieldErrors.firstName && <p className="mt-1 text-xs text-red-500 font-medium">{fieldErrors.firstName}</p>}
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Sobrenome</label>
                          <input 
                            type="text" 
                            value={regData.lastName}
                            onChange={(e) => updateRegData('lastName', e.target.value)}
                            className={clsx(
                              "w-full px-4 py-3 bg-white border rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all",
                              fieldErrors.lastName ? "border-red-300 focus:ring-red-200" : "border-slate-200"
                            )}
                          />
                          {fieldErrors.lastName && <p className="mt-1 text-xs text-red-500 font-medium">{fieldErrors.lastName}</p>}
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Cargo / Função</label>
                        <div className="relative">
                          <Briefcase className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                          <select 
                            value={regData.role}
                            onChange={(e) => updateRegData('role', e.target.value)}
                            className={clsx(
                              "w-full pl-10 pr-4 py-3 bg-white border rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all appearance-none",
                              fieldErrors.role ? "border-red-300 focus:ring-red-200" : "border-slate-200"
                            )}
                          >
                            <option value="Administrador">Administrador da Imobiliária</option>
                            <option value="Gerente">Gerente de Vendas / Locação</option>
                            <option value="Corretor">Corretor / Captador</option>
                            <option value="Secretário">Secretário / Administrativo</option>
                          </select>
                          <ChevronRight className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 rotate-90" />
                        </div>
                        {fieldErrors.role && <p className="mt-1 text-xs text-red-500 font-medium">{fieldErrors.role}</p>}
                      </div>
                    </motion.div>
                  )}

                  {step === 3 && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Senha</label>
                        <div className="relative">
                          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                          <input 
                            type={showPassword ? "text" : "password"}
                            value={regData.password}
                            onChange={(e) => updateRegData('password', e.target.value)}
                            className={clsx(
                              "w-full pl-10 pr-10 py-3 bg-white border rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all",
                              fieldErrors.password ? "border-red-300 focus:ring-red-200" : "border-slate-200"
                            )}
                          />
                          <button 
                            type="button" 
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                        {fieldErrors.password && <p className="mt-1 text-xs text-red-500 font-medium">{fieldErrors.password}</p>}
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Confirme a Senha</label>
                        <div className="relative">
                          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                          <input 
                            type="password"
                            value={regData.confirmPassword}
                            onChange={(e) => updateRegData('confirmPassword', e.target.value)}
                            className={clsx(
                              "w-full pl-10 pr-4 py-3 bg-white border rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all",
                              fieldErrors.confirmPassword ? "border-red-300 focus:ring-red-200" : "border-slate-200"
                            )}
                          />
                        </div>
                        {fieldErrors.confirmPassword && <p className="mt-1 text-xs text-red-500 font-medium">{fieldErrors.confirmPassword}</p>}
                      </div>
                    </motion.div>
                  )}

                  {step === 4 && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 shadow-sm">
                      <div className="flex items-center gap-4 border-b border-slate-100 pb-4">
                        <div className="w-12 h-12 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold text-lg">
                          {regData.firstName.charAt(0) || 'U'}
                        </div>
                        <div>
                          <p className="font-bold text-slate-900">{regData.firstName} {regData.lastName}</p>
                          <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">{regData.role}</p>
                        </div>
                      </div>
                      <div className="space-y-2 pt-2">
                        <div className="flex justify-between items-center text-sm">
                          <span className="text-slate-500">E-mail:</span>
                          <span className="font-medium text-slate-900">{regData.email}</span>
                        </div>
                        <div className="flex justify-between items-center text-sm">
                          <span className="text-slate-500">Telefone:</span>
                          <span className="font-medium text-slate-900">{regData.phone}</span>
                        </div>
                      </div>
                      <div className="bg-emerald-50 text-emerald-700 text-xs font-medium p-3 rounded-lg flex items-start gap-2 mt-4">
                        <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        Ao clicar em "Criar conta", você concorda com nossos Termos de Serviço e Políticas de Privacidade.
                      </div>
                    </motion.div>
                  )}
                </div>

                <div className="flex gap-3 mt-8">
                  {step > 1 && (
                    <button 
                      type="button"
                      onClick={() => setStep(step - 1)}
                      className="px-4 py-3.5 bg-white border border-slate-200 text-slate-700 rounded-xl hover:bg-slate-50 transition-colors font-bold flex items-center justify-center"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  )}
                  <button 
                    type="button"
                    onClick={() => {
                      if (step < 4) {
                        if (validateStep(step)) setStep(step + 1);
                      }
                      else handleRegister();
                    }}
                    disabled={isLoading}
                    className="flex-1 py-3.5 bg-indigo-600 text-white text-sm font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-md hover:shadow-lg flex items-center justify-center gap-2 group disabled:opacity-70 disabled:cursor-not-allowed"
                  >
                    {isLoading ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        {step === 4 ? "Criar minha conta" : "Continuar"} 
                        {step < 4 && <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />}
                      </>
                    )}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
