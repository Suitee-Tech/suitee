import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { motion } from "motion/react";
import { z } from "zod";
import {
 ArrowRight,
 ArrowLeft,
 MapPin,
 Users,
 CheckCircle,
 AlertCircle
} from "lucide-react";
import { clsx } from "clsx";
import { createCompany } from "../services/auth.service";
import { useAuth } from "../context/AuthContext";
import { formatCep, formatCnpj, formatPhoneBR, parseCnpj, parsePhoneBR } from "../utils/masks";
import suiteeLogo from "../../assets/logo.png";

const step1Schema = z.object({
 name: z.string().min(2, "Nome da empresa é obrigatório"),
 legal_name: z.string().min(2, "Razão social é obrigatória"),
 tax_id: z.string().min(18, "CNPJ deve estar completo"),
 phone: z.string().min(14, "Telefone deve estar completo"),
});

const addressSchema = z.object({
 street: z.string().min(1, "Rua é obrigatória"),
 number: z.string().min(1, "Número é obrigatório"),
 complement: z.string().optional(),
 district: z.string().min(1, "Bairro é obrigatório"),
 city: z.string().min(1, "Cidade é obrigatória"),
 state: z.string().min(2, "Estado é obrigatório"),
 zip_code: z.string().min(9, "CEP deve estar completo"),
});

const companySchema = step1Schema.extend({ address: addressSchema });

export function Onboarding() {
 const navigate = useNavigate();
 const { user, logout, refreshUserData } = useAuth();
 const [step, setStep] = useState(1);
 const [isLoading, setIsLoading] = useState(false);
 const [isLoggingOut, setIsLoggingOut] = useState(false);
 const [error, setError] = useState("");
 const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
 const [formData, setFormData] = useState({
 name: "",
 legal_name: "",
 tax_id: "",
 phone: "",
 address: {
 street: "",
 number: "",
 complement: "",
 district: "",
 city: "",
 state: "",
 zip_code: ""
 },
 size: "1-10",
 type: "imobiliaria"
 });

 const handleSair = async () => {
   if (isLoggingOut) return;
   setIsLoggingOut(true);
   try {
     await logout();
   } finally {
     navigate("/login", { replace: true });
   }
 };

 const handleCreateCompany = async () => {
 setIsLoading(true);
 setError("");

 try {
 const ownerEmail = user?.email;
 if (!ownerEmail) {
 setError("Não foi possível identificar seu e-mail. Faça login novamente.");
 return;
 }
 z.string().email().parse(ownerEmail);

 const validatedData = companySchema.parse(formData);

 await createCompany({
 name: validatedData.name,
 legal_name: validatedData.legal_name || validatedData.name,
  tax_id: parseCnpj(validatedData.tax_id),
  email: ownerEmail,
  phone: parsePhoneBR(validatedData.phone),
 address: validatedData.address,
 type: formData.type
 });

 await refreshUserData();
 navigate("/");
 } catch (err: any) {
 console.error(err);
 if (err instanceof z.ZodError) {
 setError(err.issues[0].message);
 return;
 }
 const status: number | undefined = err?.response?.status;
 const backendMessage: string | undefined = err?.response?.data?.message;
 const isNetworkError = !err?.response || err?.code === 'ERR_NETWORK';

 if (status === 409) {
   setError("Já existe uma empresa cadastrada com esse CNPJ. Se essa empresa é sua, solicite acesso ao administrador.");
 } else if (isNetworkError) {
   setError("Sem conexão com o servidor. Verifique sua internet e tente novamente.");
 } else if (status && status >= 500) {
   setError("Não conseguimos criar sua imobiliária no momento. Tente novamente em alguns instantes.");
 } else {
   setError(backendMessage || err.message || "Falha ao criar empresa. Tente novamente.");
 }
 } finally {
 setIsLoading(false);
 }
 };

 const updateForm = (field: string, value: string) => {
 setFormData(prev => ({ ...prev, [field]: value }));
 if (fieldErrors[field]) {
   setFieldErrors(prev => { const next = { ...prev }; delete next[field]; return next; });
 }
 };

 const updateAddress = (field: string, value: string) => {
 setFormData(prev => ({ ...prev, address: { ...prev.address, [field]: value } }));
 const key = `address.${field}`;
 if (fieldErrors[key]) {
   setFieldErrors(prev => { const next = { ...prev }; delete next[key]; return next; });
 }
 };

 const blurValidate = <T extends z.ZodTypeAny>(schema: T, value: unknown, key: string) => {
   const result = schema.safeParse(value);
   if (!result.success) {
     setFieldErrors(prev => ({ ...prev, [key]: result.error.issues[0].message }));
   }
 };

 const nextDisabled = useMemo(() => {
   if (isLoading) return true;
   if (step === 1) {
     return !step1Schema.safeParse({
       name: formData.name,
       legal_name: formData.legal_name,
       tax_id: formData.tax_id,
       phone: formData.phone,
     }).success;
   }
   if (step === 2) {
     return !addressSchema.safeParse(formData.address).success;
   }
   return false;
 }, [isLoading, step, formData.name, formData.legal_name, formData.tax_id, formData.phone, formData.address]);

 return (
 <div className="min-h-screen bg-muted flex flex-col font-sans">
 <div className="flex items-center justify-between px-6 lg:px-10 py-5 bg-card border-b border-border">
 <div className="flex items-center gap-2 text-foreground">
 <img src={suiteeLogo} alt="suitee Logo" className="h-6 object-contain" />
 </div>
 <button
 type="button"
 onClick={handleSair}
 disabled={isLoggingOut}
 className="text-sm font-bold text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
 >
 {isLoggingOut ? 'Saindo...' : 'Sair'}
 </button>
 </div>

 <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10">
 <div className="w-full max-w-xl">

 <div className="mb-10 flex items-center justify-center">
 <div className="flex items-center gap-2">
 <div className={clsx("w-8 h-2 rounded-full transition-colors", step >= 1 ? "bg-primary-600" : "bg-muted")} />
 <div className={clsx("w-8 h-2 rounded-full transition-colors", step >= 2 ? "bg-primary-600" : "bg-muted")} />
 <div className={clsx("w-8 h-2 rounded-full transition-colors", step >= 3 ? "bg-primary-600" : "bg-muted")} />
 </div>
 </div>

 <motion.div
 key={step}
 initial={{ opacity: 0, y: 20 }}
 animate={{ opacity: 1, y: 0 }}
 className="bg-card rounded-3xl border border-border p-8 sm:p-12 shadow-xl shadow-slate-200/40"
 >
 {error && (
 <div className="mb-6 p-3 bg-status-critical-soft border border-status-critical/30 text-status-critical text-sm rounded-lg flex items-center gap-2">
 <AlertCircle className="w-4 h-4 shrink-0" />
 {error}
 </div>
 )}

 {step === 1 && (
 <div className="space-y-6">
 <div className="text-center mb-8">
 <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-6">
 <img src="/icon.png" alt="suitee Icon" className="w-10 h-10 object-contain opacity-80" />
 </div>
 <h1 className="text-2xl font-bold text-foreground mb-2">Bem-vindo(a) ao suitee!</h1>
 <p className="text-muted-foreground">Para começarmos, qual o nome da sua imobiliária?</p>
 </div>

 <div>
 <label htmlFor="onboarding-name" className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">Nome Fantasia</label>
 <input
 id="onboarding-name"
 type="text"
 value={formData.name}
 onChange={(e) => updateForm('name', e.target.value)}
 onBlur={() => blurValidate(step1Schema.shape.name, formData.name, 'name')}
 placeholder="Ex: Lumière Imóveis"
 className={clsx(
   "w-full px-4 py-3 bg-muted border rounded-xl text-lg font-medium text-foreground focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none transition-all",
   fieldErrors.name ? "border-status-critical/40 focus:ring-status-critical/30" : "border-border"
 )}
 />
 {fieldErrors.name && <p className="mt-1 text-xs text-status-critical font-medium">{fieldErrors.name}</p>}
 </div>
 <div>
 <label htmlFor="onboarding-legal-name" className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">Razão Social</label>
 <input
 id="onboarding-legal-name"
 type="text"
 value={formData.legal_name}
 onChange={(e) => updateForm('legal_name', e.target.value)}
 onBlur={() => blurValidate(step1Schema.shape.legal_name, formData.legal_name, 'legal_name')}
 placeholder="Ex: Lumière Negócios Imobiliários Ltda"
 className={clsx(
   "w-full px-4 py-3 bg-muted border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none transition-all",
   fieldErrors.legal_name ? "border-status-critical/40 focus:ring-status-critical/30" : "border-border"
 )}
 />
 {fieldErrors.legal_name && <p className="mt-1 text-xs text-status-critical font-medium">{fieldErrors.legal_name}</p>}
 </div>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <div>
 <label htmlFor="onboarding-tax-id" className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">CNPJ</label>
  <input
  id="onboarding-tax-id"
  type="text"
  value={formData.tax_id}
  onChange={(e) => updateForm('tax_id', formatCnpj(e.target.value))}
  onBlur={() => blurValidate(step1Schema.shape.tax_id, formData.tax_id, 'tax_id')}
  placeholder="00.000.000/0000-00"
  className={clsx(
    "w-full px-4 py-3 bg-muted border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none transition-all",
    fieldErrors.tax_id ? "border-status-critical/40 focus:ring-status-critical/30" : "border-border"
  )}
  />
  {fieldErrors.tax_id && <p className="mt-1 text-xs text-status-critical font-medium">{fieldErrors.tax_id}</p>}
 </div>
 <div>
 <label htmlFor="onboarding-phone" className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">Telefone Comercial</label>
  <input
  id="onboarding-phone"
  type="text"
  value={formData.phone}
  onChange={(e) => updateForm('phone', formatPhoneBR(e.target.value))}
  onBlur={() => blurValidate(step1Schema.shape.phone, formData.phone, 'phone')}
  placeholder="(00) 00000-0000"
  className={clsx(
    "w-full px-4 py-3 bg-muted border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none transition-all",
    fieldErrors.phone ? "border-status-critical/40 focus:ring-status-critical/30" : "border-border"
  )}
  />
  {fieldErrors.phone && <p className="mt-1 text-xs text-status-critical font-medium">{fieldErrors.phone}</p>}
 </div>
 </div>
 </div>
 )}

 {step === 2 && (
 <div className="space-y-6">
 <div className="text-center mb-8">
 <div className="w-16 h-16 bg-primary-50 text-primary-600 rounded-full flex items-center justify-center mx-auto mb-6">
 <MapPin className="w-8 h-8" />
 </div>
 <h1 className="text-2xl font-bold text-foreground mb-2">Endereço Comercial</h1>
 <p className="text-muted-foreground">Onde fica a matriz da sua operação?</p>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
 <div className="col-span-1">
 <label htmlFor="onboarding-cep" className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">CEP</label>
  <input
  id="onboarding-cep"
  type="text"
  value={formData.address.zip_code}
  onChange={(e) => updateAddress('zip_code', formatCep(e.target.value))}
  onBlur={() => blurValidate(addressSchema.shape.zip_code, formData.address.zip_code, 'address.zip_code')}
  placeholder="00000-000"
  className={clsx(
    "w-full px-4 py-3 bg-muted border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none transition-all",
    fieldErrors['address.zip_code'] ? "border-status-critical/40 focus:ring-status-critical/30" : "border-border"
  )}
  />
  {fieldErrors['address.zip_code'] && <p className="mt-1 text-xs text-status-critical font-medium">{fieldErrors['address.zip_code']}</p>}
 </div>
 <div className="col-span-2">
 <label htmlFor="onboarding-street" className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">Rua / Logradouro</label>
 <input
 id="onboarding-street"
 type="text"
 value={formData.address.street}
 onChange={(e) => updateAddress('street', e.target.value)}
 onBlur={() => blurValidate(addressSchema.shape.street, formData.address.street, 'address.street')}
 className={clsx(
   "w-full px-4 py-3 bg-muted border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none transition-all",
   fieldErrors['address.street'] ? "border-status-critical/40 focus:ring-status-critical/30" : "border-border"
 )}
 />
 {fieldErrors['address.street'] && <p className="mt-1 text-xs text-status-critical font-medium">{fieldErrors['address.street']}</p>}
 </div>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
 <div className="col-span-1">
 <label htmlFor="onboarding-number" className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">Número</label>
 <input
 id="onboarding-number"
 type="text"
 value={formData.address.number}
 onChange={(e) => updateAddress('number', e.target.value)}
 onBlur={() => blurValidate(addressSchema.shape.number, formData.address.number, 'address.number')}
 className={clsx(
   "w-full px-4 py-3 bg-muted border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none transition-all",
   fieldErrors['address.number'] ? "border-status-critical/40 focus:ring-status-critical/30" : "border-border"
 )}
 />
 {fieldErrors['address.number'] && <p className="mt-1 text-xs text-status-critical font-medium">{fieldErrors['address.number']}</p>}
 </div>
 <div className="col-span-2">
 <label htmlFor="onboarding-complement" className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">Complemento</label>
 <input
 id="onboarding-complement"
 type="text"
 value={formData.address.complement}
 onChange={(e) => updateAddress('complement', e.target.value)}
 className="w-full px-4 py-3 bg-muted border border-border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none transition-all"
 />
 </div>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
 <div className="col-span-1">
 <label htmlFor="onboarding-district" className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">Bairro</label>
 <input
 id="onboarding-district"
 type="text"
 value={formData.address.district}
 onChange={(e) => updateAddress('district', e.target.value)}
 onBlur={() => blurValidate(addressSchema.shape.district, formData.address.district, 'address.district')}
 className={clsx(
   "w-full px-4 py-3 bg-muted border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none transition-all",
   fieldErrors['address.district'] ? "border-status-critical/40 focus:ring-status-critical/30" : "border-border"
 )}
 />
 {fieldErrors['address.district'] && <p className="mt-1 text-xs text-status-critical font-medium">{fieldErrors['address.district']}</p>}
 </div>
 <div className="col-span-1">
 <label htmlFor="onboarding-city" className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">Cidade</label>
 <input
 id="onboarding-city"
 type="text"
 value={formData.address.city}
 onChange={(e) => updateAddress('city', e.target.value)}
 onBlur={() => blurValidate(addressSchema.shape.city, formData.address.city, 'address.city')}
 className={clsx(
   "w-full px-4 py-3 bg-muted border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none transition-all",
   fieldErrors['address.city'] ? "border-status-critical/40 focus:ring-status-critical/30" : "border-border"
 )}
 />
 {fieldErrors['address.city'] && <p className="mt-1 text-xs text-status-critical font-medium">{fieldErrors['address.city']}</p>}
 </div>
 <div className="col-span-1">
 <label htmlFor="onboarding-state" className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">Estado</label>
 <select
 id="onboarding-state"
 value={formData.address.state}
 onChange={(e) => updateAddress('state', e.target.value)}
 onBlur={() => blurValidate(addressSchema.shape.state, formData.address.state, 'address.state')}
 className={clsx(
   "w-full px-4 py-3 bg-muted border rounded-xl text-sm focus:bg-card focus:ring-2 focus:ring-primary-500 outline-none transition-all appearance-none",
   fieldErrors['address.state'] ? "border-status-critical/40 focus:ring-status-critical/30" : "border-border"
 )}
 >
 <option value="">UF</option>
 <option value="SP">SP</option>
 <option value="RJ">RJ</option>
 <option value="MG">MG</option>
 <option value="RS">RS</option>
 <option value="PR">PR</option>
 <option value="SC">SC</option>
 </select>
 {fieldErrors['address.state'] && <p className="mt-1 text-xs text-status-critical font-medium">{fieldErrors['address.state']}</p>}
 </div>
 </div>
 </div>
 )}

 {step === 3 && (
 <div className="space-y-6">
 <div className="text-center mb-8">
 <div className="w-16 h-16 bg-primary-50 text-primary-600 rounded-full flex items-center justify-center mx-auto mb-6">
 <Users className="w-8 h-8" />
 </div>
 <h1 className="text-2xl font-bold text-foreground mb-2">Tamanho da Equipe</h1>
 <p className="text-muted-foreground">Quantas pessoas usarão o sistema?</p>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
 {['1-10', '11-50', '51-200', '200+'].map(size => (
 <button
 key={size}
 onClick={() => updateForm('size', size)}
 className={clsx(
 "py-4 rounded-xl border text-sm font-bold transition-all",
 formData.size === size
 ? "bg-primary-50 border-primary-600 text-primary-700 shadow-sm"
 : "bg-card border-border text-muted-foreground hover:border-border"
 )}
 >
 {size}
 </button>
 ))}
 </div>

 <div className="mt-8 bg-status-ok-soft text-status-ok p-4 rounded-xl flex items-start gap-3">
 <CheckCircle className="w-5 h-5 shrink-0 mt-0.5 text-status-ok" />
 <div>
 <h4 className="text-sm font-bold">Pronto para decolar!</h4>
 <p className="text-xs mt-1 text-status-ok">Ao finalizar, criaremos seu ambiente seguro e isolado para sua equipe.</p>
 </div>
 </div>
 </div>
 )}

 <div className="flex gap-3 mt-10">
 {step > 1 && (
 <button
 type="button"
 aria-label="Voltar ao passo anterior"
 onClick={() => setStep(step - 1)}
 disabled={isLoading}
 className="px-5 py-4 bg-card border border-border text-foreground rounded-xl hover:bg-muted transition-colors font-bold flex items-center justify-center"
 >
 <ArrowLeft className="w-5 h-5" />
 </button>
 )}
 <button
 type="button"
 aria-label={step === 3 ? 'Finalizar e Acessar CRM' : 'Próximo Passo'}
 onClick={() => {
 if (step < 3) setStep(step + 1);
 else handleCreateCompany();
 }}
 disabled={nextDisabled}
 className="flex-1 py-4 bg-primary-600 text-white text-base font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-md hover:shadow-lg flex items-center justify-center gap-2 group disabled:opacity-50 disabled:cursor-not-allowed"
 >
 {isLoading ? (
 <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
 ) : (
 <>
 {step === 3 ? "Finalizar e Acessar CRM" : "Próximo Passo"}
 {step < 3 && <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />}
 </>
 )}
 </button>
 </div>
 </motion.div>
 </div>
 </div>
 </div>
 );
}
