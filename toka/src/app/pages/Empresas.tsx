import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import InputMask from "react-input-mask";
import { z } from "zod";
import {
  Building2,
  Plus,
  Check,
  ArrowRight,
  ArrowLeft,
  MapPin,
  Users,
  CheckCircle,
  AlertCircle,
  X,
  Phone,
  Mail,
  Globe,
  Shield,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { useAuth } from "../context/AuthContext";
import { createCompany } from "../services/auth.service";
import { useTheme } from "../context/ThemeContext";
import tokaIcon from "../../../public/icon.png";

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
    zip_code: z.string().min(9, "CEP deve estar completo"),
  }),
});

const STATES = [
  "AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG",
  "PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO",
];

const emptyForm = {
  name: "",
  legal_name: "",
  tax_id: "",
  phone: "",
  email: "",
  address: {
    street: "",
    number: "",
    complement: "",
    district: "",
    city: "",
    state: "",
    zip_code: "",
  },
  size: "1-10",
  type: "imobiliaria",
};

export function Empresas() {
  const { user, companies, selectCompany, refreshUserData } = useAuth();
  const { resolvedMode } = useTheme();
  const dark = resolvedMode === "dark";

  const [showModal, setShowModal] = useState(false);
  const [step, setStep] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [isSwitching, setSwitching] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [formData, setFormData] = useState({ ...emptyForm, email: user?.email || "" });

  const currentCompanyId = user?.current_company_id;

  const handleSwitch = async (companyId: string) => {
    if (companyId === currentCompanyId) return;
    setSwitching(companyId);
    try {
      await selectCompany(companyId);
      toast.success("Empresa alterada com sucesso!");
    } catch {
      toast.error("Erro ao trocar de empresa.");
    } finally {
      setSwitching(null);
    }
  };

  const openModal = () => {
    setFormData({ ...emptyForm, email: user?.email || "" });
    setStep(1);
    setError("");
    setShowModal(true);
  };

  const updateForm = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const updateAddress = (field: string, value: string) => {
    setFormData((prev) => ({
      ...prev,
      address: { ...prev.address, [field]: value },
    }));
  };

  const handleCreate = async () => {
    setIsLoading(true);
    setError("");
    try {
      const validated = companySchema.parse(formData);
      await createCompany({
        name: validated.name,
        legal_name: validated.legal_name || validated.name,
        tax_id: validated.tax_id.replace(/\D/g, ""),
        email: formData.email,
        phone: validated.phone.replace(/\D/g, ""),
        address: validated.address,
        type: formData.type,
      });
      await refreshUserData();
      setShowModal(false);
      toast.success("Empresa criada com sucesso!");
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        setError(err.issues[0].message);
      } else {
        setError(err.response?.data?.message || err.message || "Falha ao criar empresa.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const inputCls = clsx(
    "w-full px-4 py-3 border rounded-xl text-sm outline-none transition-all",
    dark
      ? "bg-slate-700 border-slate-600 text-slate-100 placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-500/40 focus:bg-slate-600"
      : "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:ring-2 focus:ring-indigo-500"
  );

  const labelCls = clsx(
    "block text-xs font-bold uppercase tracking-wider mb-2",
    dark ? "text-slate-400" : "text-slate-700"
  );

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className={clsx("text-2xl font-bold", dark ? "text-slate-100" : "text-slate-900")}>
            Empresas
          </h1>
          <p className={clsx("text-sm mt-1", dark ? "text-slate-400" : "text-slate-500")}>
            Gerencie suas imobiliárias e alterne entre workspaces.
          </p>
        </div>
        <button
          onClick={openModal}
          className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white text-sm font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Nova Empresa
        </button>
      </div>

      {/* Current Company Banner */}
      {currentCompanyId && (() => {
        const current = companies.find((c) => c.id === currentCompanyId);
        if (!current) return null;
        return (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className={clsx(
              "mb-8 p-5 rounded-2xl border-2 border-indigo-500/30",
              dark ? "bg-indigo-950/40" : "bg-indigo-50/60"
            )}
          >
            <div className="flex items-center gap-2 mb-3">
              <Shield className="w-4 h-4 text-indigo-500" />
              <span className={clsx("text-xs font-bold uppercase tracking-wider", dark ? "text-indigo-400" : "text-indigo-600")}>
                Workspace Ativo
              </span>
            </div>
            <div className="flex items-center gap-4">
              <div className={clsx(
                "w-14 h-14 rounded-xl flex items-center justify-center shrink-0",
                dark ? "bg-slate-800" : "bg-white border border-slate-200"
              )}>
                <img src={tokaIcon} alt="Logo" className="w-8 h-8 object-contain opacity-80" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className={clsx("text-lg font-bold truncate", dark ? "text-slate-100" : "text-slate-900")}>
                  {current.name}
                </h3>
                <div className="flex items-center gap-4 mt-1">
                  {current.email && (
                    <span className={clsx("flex items-center gap-1 text-xs", dark ? "text-slate-400" : "text-slate-500")}>
                      <Mail className="w-3 h-3" /> {current.email}
                    </span>
                  )}
                  {current.phone && (
                    <span className={clsx("flex items-center gap-1 text-xs", dark ? "text-slate-400" : "text-slate-500")}>
                      <Phone className="w-3 h-3" /> {current.phone}
                    </span>
                  )}
                </div>
              </div>
              <span className={clsx(
                "inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold",
                dark ? "bg-emerald-900/50 text-emerald-400" : "bg-emerald-100 text-emerald-700"
              )}>
                <Check className="w-3 h-3" /> Conectado
              </span>
            </div>
          </motion.div>
        );
      })()}

      {/* Company Cards */}
      <div className="grid gap-4">
        {companies.map((company, index) => {
          const isActive = company.id === currentCompanyId;
          return (
            <motion.div
              key={company.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.05 }}
              className={clsx(
                "p-5 rounded-2xl border transition-all group",
                isActive
                  ? dark
                    ? "bg-slate-800 border-indigo-500/40"
                    : "bg-white border-indigo-300 shadow-sm"
                  : dark
                    ? "bg-slate-800 border-slate-700 hover:border-slate-600"
                    : "bg-white border-slate-200 hover:border-slate-300 hover:shadow-sm"
              )}
            >
              <div className="flex items-center gap-4">
                <div className={clsx(
                  "w-12 h-12 rounded-xl flex items-center justify-center shrink-0 overflow-hidden",
                  isActive
                    ? dark ? "bg-slate-700" : "bg-white border border-slate-200"
                    : dark ? "bg-slate-700/50" : "bg-slate-50 border border-slate-100"
                )}>
                  <img src={tokaIcon} alt="Logo" className={clsx(
                    "w-6 h-6 object-contain",
                    isActive ? "opacity-80" : "opacity-40 grayscale"
                  )} />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className={clsx("text-base font-bold truncate", dark ? "text-slate-100" : "text-slate-900")}>
                      {company.name}
                    </h3>
                    {isActive && (
                      <span className={clsx(
                        "inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider",
                        dark ? "bg-indigo-900/50 text-indigo-400" : "bg-indigo-50 text-indigo-700"
                      )}>
                        Ativo
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 mt-1">
                    {company.legal_name && (
                      <span className={clsx("text-xs truncate", dark ? "text-slate-500" : "text-slate-500")}>
                        {company.legal_name}
                      </span>
                    )}
                    {company.tax_id && (
                      <span className={clsx("text-xs", dark ? "text-slate-600" : "text-slate-400")}>
                        CNPJ: {company.tax_id}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-4 mt-2">
                    {company.email && (
                      <span className={clsx("flex items-center gap-1 text-xs", dark ? "text-slate-500" : "text-slate-500")}>
                        <Mail className="w-3 h-3" /> {company.email}
                      </span>
                    )}
                    {company.address?.city && company.address?.state && (
                      <span className={clsx("flex items-center gap-1 text-xs", dark ? "text-slate-500" : "text-slate-500")}>
                        <Globe className="w-3 h-3" /> {company.address.city}/{company.address.state}
                      </span>
                    )}
                    <span className={clsx(
                      "inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider",
                      dark ? "bg-slate-700 text-slate-400" : "bg-slate-100 text-slate-600"
                    )}>
                      {company.role || "Membro"}
                    </span>
                  </div>
                </div>

                {isActive ? (
                  <div className={clsx(
                    "w-10 h-10 rounded-full flex items-center justify-center shrink-0",
                    dark ? "bg-emerald-900/50 text-emerald-400" : "bg-emerald-100 text-emerald-600"
                  )}>
                    <Check className="w-5 h-5" />
                  </div>
                ) : (
                  <button
                    onClick={() => handleSwitch(company.id)}
                    disabled={isSwitching !== null}
                    className={clsx(
                      "flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all shrink-0",
                      dark
                        ? "bg-slate-700 text-slate-300 hover:bg-indigo-900/50 hover:text-indigo-400"
                        : "bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-600"
                    )}
                  >
                    {isSwitching === company.id ? (
                      <div className="w-4 h-4 border-2 border-indigo-400/30 border-t-indigo-400 rounded-full animate-spin" />
                    ) : (
                      <>
                        <ArrowRight className="w-4 h-4" />
                        Acessar
                      </>
                    )}
                  </button>
                )}
              </div>
            </motion.div>
          );
        })}

        {/* Empty state */}
        {companies.length === 0 && (
          <div className={clsx(
            "text-center py-16 rounded-2xl border-2 border-dashed",
            dark ? "border-slate-700" : "border-slate-200"
          )}>
            <img src={tokaIcon} alt="Logo" className={clsx("w-12 h-12 mx-auto mb-4 object-contain opacity-40 grayscale", dark ? "" : "opacity-30")} />
            <h3 className={clsx("text-lg font-bold mb-1", dark ? "text-slate-300" : "text-slate-700")}>
              Nenhuma empresa cadastrada
            </h3>
            <p className={clsx("text-sm mb-6", dark ? "text-slate-500" : "text-slate-500")}>
              Crie sua primeira imobiliária para começar a usar o sistema.
            </p>
            <button
              onClick={openModal}
              className="inline-flex items-center gap-2 px-6 py-3 bg-indigo-600 text-white text-sm font-bold rounded-xl hover:bg-indigo-700 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Cadastrar Empresa
            </button>
          </div>
        )}

        {/* Add new card */}
        {companies.length > 0 && (
          <button
            onClick={openModal}
            className={clsx(
              "p-5 rounded-2xl border-2 border-dashed transition-all flex items-center justify-center gap-2 font-bold text-sm",
              dark
                ? "border-slate-700 text-slate-500 hover:border-indigo-500/40 hover:text-indigo-400 hover:bg-slate-800/50"
                : "border-slate-300 text-slate-500 hover:border-indigo-300 hover:text-indigo-600 hover:bg-indigo-50/30"
            )}
          >
            <Plus className="w-5 h-5" />
            Cadastrar Nova Empresa
          </button>
        )}
      </div>

      {/* Create Company Modal */}
      <AnimatePresence>
        {showModal && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm"
              onClick={() => !isLoading && setShowModal(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <div
                className={clsx(
                  "w-full max-w-xl rounded-3xl border shadow-2xl overflow-hidden",
                  dark ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"
                )}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Modal Header */}
                <div className={clsx(
                  "flex items-center justify-between px-8 py-5 border-b",
                  dark ? "border-slate-700" : "border-slate-200"
                )}>
                  <div className="flex items-center gap-3">
                    <div className={clsx(
                      "w-10 h-10 rounded-xl flex items-center justify-center",
                      dark ? "bg-slate-700" : "bg-slate-100"
                    )}>
                      <img src={tokaIcon} alt="Logo" className="w-5 h-5 object-contain opacity-50 grayscale" />
                    </div>
                    <div>
                      <h2 className={clsx("text-lg font-bold", dark ? "text-slate-100" : "text-slate-900")}>
                        Nova Empresa
                      </h2>
                      <p className={clsx("text-xs", dark ? "text-slate-500" : "text-slate-500")}>
                        Passo {step} de 3
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => !isLoading && setShowModal(false)}
                    className={clsx(
                      "p-2 rounded-lg transition-colors",
                      dark ? "text-slate-500 hover:bg-slate-700" : "text-slate-400 hover:bg-slate-100"
                    )}
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Progress */}
                <div className="px-8 pt-5">
                  <div className="flex gap-2">
                    {[1, 2, 3].map((s) => (
                      <div
                        key={s}
                        className={clsx(
                          "flex-1 h-1.5 rounded-full transition-colors",
                          s <= step
                            ? "bg-indigo-600"
                            : dark ? "bg-slate-700" : "bg-slate-200"
                        )}
                      />
                    ))}
                  </div>
                </div>

                {/* Modal Body */}
                <div className="px-8 py-6 max-h-[60vh] overflow-y-auto">
                  {error && (
                    <div className="mb-5 p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 text-sm rounded-lg flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      {error}
                    </div>
                  )}

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={step}
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -20 }}
                      transition={{ duration: 0.2 }}
                    >
                      {step === 1 && (
                        <div className="space-y-5">
                          <div className="text-center mb-6">
                            <div className={clsx(
                              "w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4",
                              dark ? "bg-slate-700" : "bg-slate-100"
                            )}>
                              <img src={tokaIcon} alt="Logo" className="w-8 h-8 object-contain opacity-50 grayscale" />
                            </div>
                            <h3 className={clsx("text-xl font-bold mb-1", dark ? "text-slate-100" : "text-slate-900")}>
                              Dados da Empresa
                            </h3>
                            <p className={clsx("text-sm", dark ? "text-slate-400" : "text-slate-500")}>
                              Informações básicas da sua imobiliária
                            </p>
                          </div>

                          <div>
                            <label className={labelCls}>Nome Fantasia</label>
                            <input
                              type="text"
                              value={formData.name}
                              onChange={(e) => updateForm("name", e.target.value)}
                              placeholder="Ex: Lumière Imóveis"
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label className={labelCls}>Razão Social</label>
                            <input
                              type="text"
                              value={formData.legal_name}
                              onChange={(e) => updateForm("legal_name", e.target.value)}
                              placeholder="Ex: Lumière Negócios Imobiliários Ltda"
                              className={inputCls}
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <label className={labelCls}>CNPJ</label>
                              <InputMask
                                mask="99.999.999/9999-99"
                                value={formData.tax_id}
                                onChange={(e) => updateForm("tax_id", e.target.value)}
                                placeholder="00.000.000/0000-00"
                                className={inputCls}
                              />
                            </div>
                            <div>
                              <label className={labelCls}>Telefone</label>
                              <InputMask
                                mask="(99) 99999-9999"
                                value={formData.phone}
                                onChange={(e) => updateForm("phone", e.target.value)}
                                placeholder="(00) 00000-0000"
                                className={inputCls}
                              />
                            </div>
                          </div>
                          <div>
                            <label className={labelCls}>E-mail da Empresa</label>
                            <input
                              type="email"
                              value={formData.email}
                              onChange={(e) => updateForm("email", e.target.value)}
                              placeholder="contato@empresa.com"
                              className={inputCls}
                            />
                          </div>
                        </div>
                      )}

                      {step === 2 && (
                        <div className="space-y-5">
                          <div className="text-center mb-6">
                            <div className={clsx(
                              "w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4",
                              dark ? "bg-indigo-900/60 text-indigo-400" : "bg-indigo-50 text-indigo-600"
                            )}>
                              <MapPin className="w-7 h-7" />
                            </div>
                            <h3 className={clsx("text-xl font-bold mb-1", dark ? "text-slate-100" : "text-slate-900")}>
                              Endereço Comercial
                            </h3>
                            <p className={clsx("text-sm", dark ? "text-slate-400" : "text-slate-500")}>
                              Onde fica a matriz da operação?
                            </p>
                          </div>

                          <div className="grid grid-cols-3 gap-4">
                            <div>
                              <label className={labelCls}>CEP</label>
                              <InputMask
                                mask="99999-999"
                                value={formData.address.zip_code}
                                onChange={(e) => updateAddress("zip_code", e.target.value)}
                                placeholder="00000-000"
                                className={inputCls}
                              />
                            </div>
                            <div className="col-span-2">
                              <label className={labelCls}>Rua / Logradouro</label>
                              <input
                                type="text"
                                value={formData.address.street}
                                onChange={(e) => updateAddress("street", e.target.value)}
                                className={inputCls}
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-3 gap-4">
                            <div>
                              <label className={labelCls}>Número</label>
                              <input
                                type="text"
                                value={formData.address.number}
                                onChange={(e) => updateAddress("number", e.target.value)}
                                className={inputCls}
                              />
                            </div>
                            <div className="col-span-2">
                              <label className={labelCls}>Complemento</label>
                              <input
                                type="text"
                                value={formData.address.complement}
                                onChange={(e) => updateAddress("complement", e.target.value)}
                                className={inputCls}
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-3 gap-4">
                            <div>
                              <label className={labelCls}>Bairro</label>
                              <input
                                type="text"
                                value={formData.address.district}
                                onChange={(e) => updateAddress("district", e.target.value)}
                                className={inputCls}
                              />
                            </div>
                            <div>
                              <label className={labelCls}>Cidade</label>
                              <input
                                type="text"
                                value={formData.address.city}
                                onChange={(e) => updateAddress("city", e.target.value)}
                                className={inputCls}
                              />
                            </div>
                            <div>
                              <label className={labelCls}>Estado</label>
                              <select
                                value={formData.address.state}
                                onChange={(e) => updateAddress("state", e.target.value)}
                                className={clsx(inputCls, "appearance-none")}
                              >
                                <option value="">UF</option>
                                {STATES.map((s) => (
                                  <option key={s} value={s}>{s}</option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </div>
                      )}

                      {step === 3 && (
                        <div className="space-y-5">
                          <div className="text-center mb-6">
                            <div className={clsx(
                              "w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4",
                              dark ? "bg-indigo-900/60 text-indigo-400" : "bg-indigo-50 text-indigo-600"
                            )}>
                              <Users className="w-7 h-7" />
                            </div>
                            <h3 className={clsx("text-xl font-bold mb-1", dark ? "text-slate-100" : "text-slate-900")}>
                              Tamanho da Equipe
                            </h3>
                            <p className={clsx("text-sm", dark ? "text-slate-400" : "text-slate-500")}>
                              Quantas pessoas usarão o sistema?
                            </p>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            {["1-10", "11-50", "51-200", "200+"].map((size) => (
                              <button
                                key={size}
                                onClick={() => updateForm("size", size)}
                                className={clsx(
                                  "py-4 rounded-xl border text-sm font-bold transition-all",
                                  formData.size === size
                                    ? dark
                                      ? "bg-indigo-900/50 border-indigo-500 text-indigo-300"
                                      : "bg-indigo-50 border-indigo-600 text-indigo-700 shadow-sm"
                                    : dark
                                      ? "bg-slate-700 border-slate-600 text-slate-400 hover:border-slate-500"
                                      : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
                                )}
                              >
                                {size}
                              </button>
                            ))}
                          </div>

                          <div className={clsx(
                            "mt-6 p-4 rounded-xl flex items-start gap-3",
                            dark ? "bg-emerald-900/30 text-emerald-400" : "bg-emerald-50 text-emerald-800"
                          )}>
                            <CheckCircle className={clsx("w-5 h-5 shrink-0 mt-0.5", dark ? "text-emerald-500" : "text-emerald-600")} />
                            <div>
                              <h4 className="text-sm font-bold">Pronto para decolar!</h4>
                              <p className={clsx("text-xs mt-1", dark ? "text-emerald-500" : "text-emerald-700")}>
                                Ao finalizar, criaremos seu ambiente seguro e isolado.
                              </p>
                            </div>
                          </div>
                        </div>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>

                {/* Modal Footer */}
                <div className={clsx(
                  "px-8 py-5 border-t flex gap-3",
                  dark ? "border-slate-700" : "border-slate-200"
                )}>
                  {step > 1 && (
                    <button
                      onClick={() => setStep(step - 1)}
                      disabled={isLoading}
                      className={clsx(
                        "px-5 py-3 border rounded-xl font-bold flex items-center justify-center transition-colors",
                        dark
                          ? "bg-slate-700 border-slate-600 text-slate-300 hover:bg-slate-600"
                          : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                  )}
                  <button
                    onClick={() => {
                      if (step < 3) setStep(step + 1);
                      else handleCreate();
                    }}
                    disabled={isLoading || (step === 1 && !formData.name)}
                    className="flex-1 py-3 bg-indigo-600 text-white text-sm font-bold rounded-xl hover:bg-indigo-700 transition-colors flex items-center justify-center gap-2 group disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isLoading ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : step === 3 ? (
                      <>
                        <CheckCircle className="w-4 h-4" />
                        Criar Empresa
                      </>
                    ) : (
                      <>
                        Próximo
                        <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
