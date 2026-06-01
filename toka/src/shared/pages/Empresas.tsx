import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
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
  Phone,
  Mail,
  Globe,
  Shield,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";

import { EmptyState } from "../ui/EmptyState";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { useAuth } from "../context/AuthContext";
import { createCompany } from "../services/auth.service";
import { formatCep, formatCnpj, formatPhoneBR, parseCnpj, parsePhoneBR } from "../utils/masks";

const companySchema = z.object({
  name: z.string().min(2, "Nome da empresa é obrigatório"),
  legal_name: z.string().min(2, "Razão social é obrigatória"),
  tax_id: z.string().min(18, "CNPJ deve estar completo"),
  email: z.string().min(1, "E-mail é obrigatório").email("E-mail inválido"),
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
        tax_id: parseCnpj(validated.tax_id),
        email: validated.email,
        phone: parsePhoneBR(validated.phone),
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
        const status = err?.response?.status;
        if (status === 409) {
          setError("Já existe uma empresa cadastrada com esse CNPJ ou e-mail.");
        } else {
          setError(err.response?.data?.message || err.message || "Falha ao criar empresa.");
        }
      }
    } finally {
      setIsLoading(false);
    }
  };

  const inputCls = "w-full px-4 py-3 border border-border bg-muted text-foreground rounded-xl text-sm outline-none transition-all placeholder:text-muted-foreground focus:bg-card focus:ring-2 focus:ring-primary/40";

  const labelCls = clsx(
    "block text-xs font-bold uppercase tracking-wider mb-2",
    "text-foreground"
  );

  return (
    <div className="p-3 sm:p-6 lg:p-8 max-w-5xl mx-auto w-full overflow-x-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 sm:mb-8">
        <div>
          <h1 className={clsx("text-2xl font-bold", "text-foreground")}>
            Empresas
          </h1>
          <p className={clsx("text-sm mt-1", "text-muted-foreground")}>
            Gerencie suas imobiliárias e alterne entre workspaces.
          </p>
        </div>
        <Button onClick={openModal} className="w-full sm:w-auto">
          <Plus className="w-4 h-4" />
          Nova Empresa
        </Button>
      </div>

      {currentCompanyId && (() => {
        const current = companies.find((c) => c.id === currentCompanyId);
        if (!current) return null;
        return (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className={clsx(
              "mb-6 sm:mb-8 p-4 sm:p-5 rounded-2xl border-2 border-primary-500/30 overflow-hidden",
              "bg-primary/10"
            )}
          >
            <div className="flex items-center gap-2 mb-3">
              <Shield className="w-4 h-4 text-primary-500 shrink-0" />
              <span className={clsx("text-xs font-bold uppercase tracking-wider truncate", "text-primary")}>
                Workspace Ativo
              </span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
              <div className="flex items-center gap-3 sm:gap-4 flex-1 min-w-0">
                <div className={clsx(
                  "w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center shrink-0",
                  "bg-card border border-border"
                )}>
                  <img src="/icon.png" alt="Logo" className="w-6 h-6 sm:w-8 sm:h-8 object-contain opacity-80" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 sm:block">
                    <h3 className={clsx("text-base sm:text-lg font-bold truncate", "text-foreground")}>
                      {current.name}
                    </h3>
                    <span className={clsx(
                      "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold sm:hidden shrink-0",
                      "bg-status-ok-soft text-status-ok"
                    )}>
                      <Check className="w-3 h-3" /> Conectado
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1 mt-1 min-w-0">
                    {current.email && (
                      <span className={clsx("flex items-center gap-1 text-xs min-w-0 max-w-full", "text-muted-foreground")}>
                        <Mail className="w-3 h-3 shrink-0" /> <span className="truncate">{current.email}</span>
                      </span>
                    )}
                    {current.phone && (
                      <span className={clsx("flex items-center gap-1 text-xs min-w-0", "text-muted-foreground")}>
                        <Phone className="w-3 h-3 shrink-0" /> <span className="truncate">{current.phone}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="hidden sm:flex justify-end shrink-0">
                <span className={clsx(
                  "inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold",
                  "bg-status-ok-soft text-status-ok"
                )}>
                  <Check className="w-3 h-3" /> Conectado
                </span>
              </div>
            </div>
          </motion.div>
        );
      })()}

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
                "p-4 sm:p-5 rounded-2xl border transition-all group bg-card overflow-hidden",
                isActive
                  ? "border-primary/40 shadow-sm"
                  : "border-border hover:border-border hover:shadow-sm"
              )}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
                <div className="flex items-start sm:items-center gap-3 sm:gap-4 flex-1 min-w-0">
                  <div className={clsx(
                    "w-12 h-12 rounded-xl flex items-center justify-center shrink-0 overflow-hidden",
                    isActive
                      ? "bg-card border border-border"
                      : "bg-muted border border-border"
                  )}>
                    <img src="/icon.png" alt="Logo" className={clsx(
                      "w-6 h-6 object-contain",
                      isActive ? "opacity-80" : "opacity-40 grayscale"
                    )} />
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className={clsx("text-base font-bold truncate", "text-foreground")}>
                        {company.name}
                      </h3>
                      {isActive && (
                        <span className={clsx(
                          "inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider shrink-0",
                          "bg-primary/10 text-primary"
                        )}>
                          Ativo
                        </span>
                      )}
                    </div>
                    {company.legal_name && (
                      <p className={clsx("text-sm truncate", "text-muted-foreground")}>
                        {company.legal_name}
                      </p>
                    )}
                    {company.tax_id && (
                      <p className={clsx("text-xs truncate", "text-muted-foreground")}>
                        CNPJ: {formatCnpj(company.tax_id)}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-2 pt-3 sm:pt-1 border-t sm:border-t-0 border-border/50 min-w-0">
                      {company.email && (
                        <span className={clsx("flex items-center gap-1.5 text-xs min-w-0 max-w-full", "text-muted-foreground")}>
                          <Mail className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{company.email}</span>
                        </span>
                      )}
                      {company.address?.city && company.address?.state && (
                        <span className={clsx("flex items-center gap-1.5 text-xs min-w-0 max-w-full", "text-muted-foreground")}>
                          <Globe className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{company.address.city}/{company.address.state}</span>
                        </span>
                      )}
                      <span className={clsx(
                        "inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider shrink-0",
                        "bg-muted text-muted-foreground"
                      )}>
                        {company.profile === "owner" ? "Dono" : "Membro"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex sm:shrink-0 w-full sm:w-auto mt-3 sm:mt-0">
                  {isActive ? (
                    <div className={clsx(
                      "w-full sm:w-10 h-10 rounded-xl sm:rounded-full flex items-center justify-center shrink-0 gap-2",
                      "bg-status-ok-soft text-status-ok"
                    )}>
                      <Check className="w-5 h-5" />
                      <span className="sm:hidden font-bold text-sm">Workspace Atual</span>
                    </div>
                  ) : (
                    <Button
                      variant="secondary"
                      onClick={() => handleSwitch(company.id)}
                      loading={isSwitching === company.id}
                      disabled={isSwitching !== null}
                      className="w-full sm:w-auto"
                    >
                      <ArrowRight className="w-4 h-4" />
                      Acessar
                    </Button>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}

        {companies.length === 0 && (
          <EmptyState
            icon={Building2}
            title="Nenhuma empresa cadastrada"
            message="Crie sua primeira imobiliária para começar a usar o sistema."
            action={
              <Button onClick={openModal}>
                <Plus className="w-4 h-4" />
                Cadastrar Empresa
              </Button>
            }
            className={clsx(
              "border-2 border-dashed",
              "border-border bg-card"
            )}
          />
        )}

        {companies.length > 0 && (
          <Button
            variant="outline"
            onClick={openModal}
            className="h-auto p-5 rounded-2xl border-2 border-dashed text-muted-foreground hover:border-primary/40 hover:text-primary hover:bg-primary/5 font-bold"
          >
            <Plus className="w-5 h-5" />
            Cadastrar Nova Empresa
          </Button>
        )}
      </div>

      <Dialog open={showModal} onOpenChange={(next) => { if (!next && !isLoading) setShowModal(false); }}>
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-xl">
          <div className="flex items-center gap-3 px-8 py-5 border-b border-border pr-12">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-muted">
              <img src="/icon.png" alt="Logo" className="w-5 h-5 object-contain opacity-50 grayscale" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-foreground">
                Nova Empresa
              </DialogTitle>
              <DialogDescription className="text-xs">
                Passo {step} de 3
              </DialogDescription>
            </div>
          </div>

          <div className="px-8 pt-5">
            <div className="flex gap-2">
              {[1, 2, 3].map((s) => (
                <div
                  key={s}
                  className={clsx(
                    "flex-1 h-1.5 rounded-full transition-colors",
                    s <= step
                      ? "bg-primary-600"
                      : "bg-muted"
                  )}
                />
              ))}
            </div>
          </div>

          <div className="px-8 py-6 max-h-[60vh] overflow-y-auto">
            {error && (
              <div className="mb-5 p-3 bg-status-critical-soft border border-status-critical/30 text-status-critical text-sm rounded-lg flex items-center gap-2">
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
                        "bg-muted"
                      )}>
                        <img src="/icon.png" alt="Logo" className="w-8 h-8 object-contain opacity-50 grayscale" />
                      </div>
                      <h3 className={clsx("text-xl font-bold mb-1", "text-foreground")}>
                        Dados da Empresa
                      </h3>
                      <p className={clsx("text-sm", "text-muted-foreground")}>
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
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className={labelCls}>CNPJ</label>
                        <input
                          type="text"
                          value={formData.tax_id}
                          onChange={(e) => updateForm("tax_id", formatCnpj(e.target.value))}
                          placeholder="00.000.000/0000-00"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Telefone</label>
                        <input
                          type="text"
                          value={formData.phone}
                          onChange={(e) => updateForm("phone", formatPhoneBR(e.target.value))}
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
                        "bg-primary/10 text-primary"
                      )}>
                        <MapPin className="w-7 h-7" />
                      </div>
                      <h3 className={clsx("text-xl font-bold mb-1", "text-foreground")}>
                        Endereço Comercial
                      </h3>
                      <p className={clsx("text-sm", "text-muted-foreground")}>
                        Onde fica a matriz da operação?
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className={labelCls}>CEP</label>
                        <input
                          type="text"
                          value={formData.address.zip_code}
                          onChange={(e) => updateAddress("zip_code", formatCep(e.target.value))}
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
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                        "bg-primary/10 text-primary"
                      )}>
                        <Users className="w-7 h-7" />
                      </div>
                      <h3 className={clsx("text-xl font-bold mb-1", "text-foreground")}>
                        Tamanho da Equipe
                      </h3>
                      <p className={clsx("text-sm", "text-muted-foreground")}>
                        Quantas pessoas usarão o sistema?
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {["1-10", "11-50", "51-200", "200+"].map((size) => (
                        <button
                          key={size}
                          onClick={() => updateForm("size", size)}
                          className={clsx(
                            "py-4 rounded-xl border text-sm font-bold transition-all",
                            formData.size === size
                              ? "bg-primary/10 border-primary text-primary shadow-sm"
                              : "bg-card border-border text-muted-foreground hover:border-muted-foreground/40"
                          )}
                        >
                          {size}
                        </button>
                      ))}
                    </div>

                    <div className={clsx(
                      "mt-6 p-4 rounded-xl flex items-start gap-3",
                      "bg-status-ok-soft text-status-ok"
                    )}>
                      <CheckCircle className={clsx("w-5 h-5 shrink-0 mt-0.5", "text-status-ok")} />
                      <div>
                        <h4 className="text-sm font-bold">Pronto para decolar!</h4>
                        <p className={clsx("text-xs mt-1", "text-status-ok")}>
                          Ao finalizar, criaremos seu ambiente seguro e isolado.
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          <div className={clsx(
            "px-8 py-5 border-t flex gap-3",
            "border-border"
          )}>
            {step > 1 && (
              <Button
                variant="outline"
                size="icon"
                onClick={() => setStep(step - 1)}
                disabled={isLoading}
                className="h-11 w-11 shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </Button>
            )}
            <Button
              size="lg"
              onClick={() => {
                if (step < 3) setStep(step + 1);
                else handleCreate();
              }}
              loading={isLoading}
              disabled={step === 1 && !formData.name}
              className="flex-1 group"
            >
              {step === 3 ? (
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
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
