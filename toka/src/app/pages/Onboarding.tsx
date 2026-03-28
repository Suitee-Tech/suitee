import { useState } from "react";
import { useNavigate } from "react-router";
import { motion } from "motion/react";
import InputMask from "react-input-mask";
import { z } from "zod";
import {
  Building2,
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
import suiteeLogo from "../../assets/logo.png";
// removed suiteeIcon

const companySchema = z.object({
  name: z.string().min(2, "Nome da empresa é obrigatório"),
  legal_name: z.string().min(2, "Razão social é obrigatória"),
  tax_id: z.string().min(18, "CNPJ deve estar completo"),
  phone: z.string().min(14, "Telefone deve estar completo"),
  address: z.object({
    street: z.string().min(1, "Rua é obrigatória"),
    number: z.string().min(1, "Número é obrigatório"),
    complement: z.string().optional(),
    district: z.string().min(1, "Bairro é obrigatório"),
    city: z.string().min(1, "Cidade é obrigatória"),
    state: z.string().min(2, "Estado é obrigatório"),
    zip_code: z.string().min(9, "CEP deve estar completo")
  })
});

export function Onboarding() {
  const navigate = useNavigate();
  const { user, refreshUserData } = useAuth();
  const [step, setStep] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [formData, setFormData] = useState({
    name: "",
    legal_name: "",
    tax_id: "",
    phone: "",
    email: user?.email || "",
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

  const handleCreateCompany = async () => {
    setIsLoading(true);
    setError("");

    try {
      // Validate data with Zod
      const validatedData = companySchema.parse(formData);

      await createCompany({
        name: validatedData.name,
        legal_name: validatedData.legal_name || validatedData.name,
        tax_id: validatedData.tax_id.replace(/\D/g, ''), // Remove mask
        email: formData.email,
        phone: validatedData.phone.replace(/\D/g, ''),
        address: validatedData.address,
        type: formData.type
      });

      // Refresh user context to get the new company
      await refreshUserData();

      navigate("/");
    } catch (err: any) {
      console.error(err);
      if (err instanceof z.ZodError) {
        setError(err.issues[0].message);
      } else {
        setError(err.response?.data?.message || err.message || "Falha ao criar empresa. Tente novamente.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const updateForm = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const updateAddress = (field: string, value: string) => {
    setFormData(prev => ({
      ...prev,
      address: { ...prev.address, [field]: value }
    }));
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      {/* Top Bar */}
      <div className="flex items-center justify-between px-6 lg:px-10 py-5 bg-white border-b border-slate-200">
        <div className="flex items-center gap-2 text-slate-900">
          <img src={suiteeLogo} alt="suitee Logo" className="h-6 object-contain" />
        </div>
        <button
          onClick={() => navigate("/login")}
          className="text-sm font-bold text-slate-500 hover:text-slate-900 transition-colors"
        >
          Sair
        </button>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-xl">

          {/* Progress */}
          <div className="mb-10 flex items-center justify-center">
            <div className="flex items-center gap-2">
              <div className={clsx("w-8 h-2 rounded-full transition-colors", step >= 1 ? "bg-primary-600" : "bg-slate-200")} />
              <div className={clsx("w-8 h-2 rounded-full transition-colors", step >= 2 ? "bg-primary-600" : "bg-slate-200")} />
              <div className={clsx("w-8 h-2 rounded-full transition-colors", step >= 3 ? "bg-primary-600" : "bg-slate-200")} />
            </div>
          </div>

          <motion.div
            key={step}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-3xl border border-slate-200 p-8 sm:p-12 shadow-xl shadow-slate-200/40"
          >
            {error && (
              <div className="mb-6 p-3 bg-red-50 border border-red-200 text-red-600 text-sm rounded-lg flex items-center gap-2">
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
                  <h1 className="text-2xl font-bold text-slate-900 mb-2">Bem-vindo(a) ao suitee!</h1>
                  <p className="text-slate-500">Para começarmos, qual o nome da sua imobiliária?</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Nome Fantasia</label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => updateForm('name', e.target.value)}
                    placeholder="Ex: Lumière Imóveis"
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-lg font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none transition-all"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Razão Social</label>
                  <input
                    type="text"
                    value={formData.legal_name}
                    onChange={(e) => updateForm('legal_name', e.target.value)}
                    placeholder="Ex: Lumière Negócios Imobiliários Ltda"
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none transition-all"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">CNPJ</label>
                    <InputMask
                      mask="99.999.999/9999-99"
                      value={formData.tax_id}
                      onChange={(e) => updateForm('tax_id', e.target.value)}
                      placeholder="00.000.000/0000-00"
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Telefone Comercial</label>
                    <InputMask
                      mask="(99) 99999-9999"
                      value={formData.phone}
                      onChange={(e) => updateForm('phone', e.target.value)}
                      placeholder="(00) 00000-0000"
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none transition-all"
                    />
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
                  <h1 className="text-2xl font-bold text-slate-900 mb-2">Endereço Comercial</h1>
                  <p className="text-slate-500">Onde fica a matriz da sua operação?</p>
                </div>

                <div className="grid grid-cols-3 gap-4">
                  <div className="col-span-1">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">CEP</label>
                    <InputMask
                      mask="99999-999"
                      value={formData.address.zip_code}
                      onChange={(e) => updateAddress('zip_code', e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none transition-all"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Rua / Logradouro</label>
                    <input
                      type="text"
                      value={formData.address.street}
                      onChange={(e) => updateAddress('street', e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4">
                  <div className="col-span-1">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Número</label>
                    <input
                      type="text"
                      value={formData.address.number}
                      onChange={(e) => updateAddress('number', e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none transition-all"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Complemento</label>
                    <input
                      type="text"
                      value={formData.address.complement}
                      onChange={(e) => updateAddress('complement', e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4">
                  <div className="col-span-1">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Bairro</label>
                    <input
                      type="text"
                      value={formData.address.district}
                      onChange={(e) => updateAddress('district', e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none transition-all"
                    />
                  </div>
                  <div className="col-span-1">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Cidade</label>
                    <input
                      type="text"
                      value={formData.address.city}
                      onChange={(e) => updateAddress('city', e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none transition-all"
                    />
                  </div>
                  <div className="col-span-1">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Estado</label>
                    <select
                      value={formData.address.state}
                      onChange={(e) => updateAddress('state', e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-primary-500 outline-none transition-all appearance-none"
                    >
                      <option value="">UF</option>
                      <option value="SP">SP</option>
                      <option value="RJ">RJ</option>
                      <option value="MG">MG</option>
                      <option value="RS">RS</option>
                      <option value="PR">PR</option>
                      <option value="SC">SC</option>
                    </select>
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
                  <h1 className="text-2xl font-bold text-slate-900 mb-2">Tamanho da Equipe</h1>
                  <p className="text-slate-500">Quantas pessoas usarão o sistema?</p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {['1-10', '11-50', '51-200', '200+'].map(size => (
                    <button
                      key={size}
                      onClick={() => updateForm('size', size)}
                      className={clsx(
                        "py-4 rounded-xl border text-sm font-bold transition-all",
                        formData.size === size
                          ? "bg-primary-50 border-primary-600 text-primary-700 shadow-sm"
                          : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
                      )}
                    >
                      {size}
                    </button>
                  ))}
                </div>

                <div className="mt-8 bg-emerald-50 text-emerald-800 p-4 rounded-xl flex items-start gap-3">
                  <CheckCircle className="w-5 h-5 shrink-0 mt-0.5 text-emerald-600" />
                  <div>
                    <h4 className="text-sm font-bold">Pronto para decolar!</h4>
                    <p className="text-xs mt-1 text-emerald-700">Ao finalizar, criaremos seu ambiente seguro e isolado para sua equipe.</p>
                  </div>
                </div>
              </div>
            )}

            <div className="flex gap-3 mt-10">
              {step > 1 && (
                <button
                  onClick={() => setStep(step - 1)}
                  disabled={isLoading}
                  className="px-5 py-4 bg-white border border-slate-200 text-slate-700 rounded-xl hover:bg-slate-50 transition-colors font-bold flex items-center justify-center"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              )}
              <button
                onClick={() => {
                  if (step < 3) setStep(step + 1);
                  else handleCreateCompany();
                }}
                disabled={isLoading || (step === 1 && !formData.name)}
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