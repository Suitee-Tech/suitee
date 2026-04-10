import React, { useState, useEffect, useRef, useImperativeHandle, forwardRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Save, User, Building, Key, Bell, CreditCard, 
  Palette, Shield, Webhook, Link2, Upload, Trash2, 
  Plus, ExternalLink, Mail, MessageSquare, AlertCircle, 
  CheckCircle2, Copy, RefreshCw, Eye, EyeOff, X, Code, Check
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../../../app/context/AuthContext";
import { useTheme } from "../../../app/context/ThemeContext";
import { settingsService, NotificationChannel, GeneralSettings, AppearanceSettings, Integration, WebhookEndpoint, CustomRole } from "../../../app/services/settings.service";
import { SectionCard } from "../components/SectionCard";
import { PortalIntegration, PORTAL_INFO } from "../../../app/services/portal.service";

export interface TabRef {
  save: () => Promise<void>;
}

export const CompanyTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const { user, companies, refreshUserData } = useAuth();
  const { updateTheme } = useTheme();
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("corretor");
  const [invitations, setInvitations] = useState<any[]>([]);
  const [teamMembers, setTeamMembers] = useState<any[]>([]);

  const loadInvitations = async () => {
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (currentCompany) {
      try {
        const [invData, memData] = await Promise.all([
          settingsService.listInvitations(currentCompany.id),
          settingsService.listCompanyMembers(currentCompany.id)
        ]);
        setInvitations(invData || []);
        setTeamMembers(memData || []);
      } catch (err) {
        console.error("Failed to load invitations or members", err);
      }
    }
  };

  const handleInviteUser = async () => {
    if (!inviteEmail) return;
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (!currentCompany) {
      toast.error("Empresa não encontrada.");
      return;
    }
    try {
      await settingsService.createInvitation(currentCompany.id, inviteEmail, inviteRole);
      toast.success(`Convite enviado para ${inviteEmail}`);
      setShowInviteModal(false);
      setInviteEmail("");
      setInviteRole("corretor");
      loadInvitations();
    } catch (error: any) {
      toast.error(error.response?.data?.message || error.message || "Erro ao enviar convite");
    }
  };

  const handleResendInvite = async (invitationId: string) => {
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (!currentCompany) return;
    try {
      await settingsService.resendInvitation(currentCompany.id, invitationId);
      toast.success("Convite reenviado com sucesso!");
      loadInvitations();
    } catch (error: any) {
      toast.error(error.response?.data?.message || error.message || "Erro ao reenviar convite");
    }
  };

  const handleCancelInvite = async (invitationId: string) => {
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (!currentCompany) return;
    try {
      await settingsService.cancelInvitation(currentCompany.id, invitationId);
      toast.success("Convite cancelado!");
      loadInvitations();
    } catch (error: any) {
      toast.error(error.response?.data?.message || error.message || "Erro ao cancelar convite");
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!window.confirm("Tem certeza que deseja remover este membro da empresa?")) return;
    const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
    if (!currentCompany) return;
    try {
      await settingsService.removeCompanyMember(currentCompany.id, memberId);
      toast.success("Membro removido com sucesso!");
      loadInvitations();
    } catch (error: any) {
      toast.error(error.response?.data?.message || error.message || "Erro ao remover membro");
    }
  };

  const [company, setCompany] = useState<CompanyFormState>({
    razaoSocial: "",
    nomeFantasia: "",
    cnpj: "",
    creci: "",
    email: "",
    phone: "",
    website: "",
    endereco: "",
    numero: "",
    complemento: "",
    bairro: "",
    cidade: "",
    estado: "",
    cep: "",
    horarioAbertura: "08:00",
    horarioFechamento: "18:00",
    diasOperacao: ["Seg", "Ter", "Qua", "Qui", "Sex"],
    logoPreview: undefined,
  });

  useEffect(() => {
    if (user && companies.length > 0) {
      const currentCompany = companies.find(c => c.id === user.current_company_id) || companies[0];
      if (currentCompany) {
        setCompany(prev => ({
          ...prev,
          razaoSocial: currentCompany.legal_name || currentCompany.name,
          nomeFantasia: currentCompany.name,
          cnpj: currentCompany.tax_id,
          email: currentCompany.email || "",
          phone: currentCompany.phone || "",
          endereco: currentCompany.address?.street || "",
          numero: currentCompany.address?.number || "",
          complemento: currentCompany.address?.complement || "",
          bairro: currentCompany.address?.district || "",
          cidade: currentCompany.address?.city || "",
          estado: currentCompany.address?.state || "",
          cep: currentCompany.address?.zip_code || "",
        }));

        // Load extra settings
        settingsService.getCompanySettings().then(settings => {
          setCompany(prev => ({
            ...prev,
            creci: settings.creci || prev.creci,
            website: settings.website || prev.website,
            horarioAbertura: settings.horarioAbertura || prev.horarioAbertura,
            horarioFechamento: settings.horarioFechamento || prev.horarioFechamento,
            diasOperacao: settings.diasOperacao?.length ? settings.diasOperacao : prev.diasOperacao,
            logoPreview: settings.logoPreview || prev.logoPreview,
          }));
        }).catch(err => console.error("Error loading company settings:", err));

        loadInvitations();
      }
    }
  }, [user, companies]);

  useImperativeHandle(ref, () => ({
    save: async () => {
      const currentCompany = companies.find(c => c.id === user?.current_company_id) || companies[0];
      if (!currentCompany) return;

      // Check validation before saving
      const hasErrors = REQUIRED_FIELDS.some((f) => getFieldError(f.key));
      if (hasErrors) {
        setShowAllErrors(true);
        const allTouched: Record<string, boolean> = {};
        REQUIRED_FIELDS.forEach((f) => { allTouched[f.key] = true; });
        setTouched((prev) => ({ ...prev, ...allTouched }));
        throw new Error("Preencha todos os campos obrigatorios do Perfil da Empresa antes de salvar.");
      }

      // Update basic company data
      await settingsService.updateCompanyAccount(currentCompany.id, {
        name: company.nomeFantasia,
        legal_name: company.razaoSocial,
        tax_id: company.cnpj,
        email: company.email || "contato@empresa.com", // fallback para evitar validation error
        phone: company.phone,
        address: {
          street: company.endereco,
          number: company.numero,
          complement: company.complemento,
          district: company.bairro,
          city: company.cidade,
          state: company.estado,
          zip_code: company.cep,
        }
      });

      // Update extra settings
      await settingsService.updateCompanySettings({
        creci: company.creci,
        website: company.website,
        horarioAbertura: company.horarioAbertura,
        horarioFechamento: company.horarioFechamento,
        diasOperacao: company.diasOperacao,
        logoPreview: company.logoPreview || "", // Send empty string instead of undefined to clear it on backend if needed
      });
    }
  }));

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [showAllErrors, setShowAllErrors] = useState(false);

  // Required fields definition
  const REQUIRED_FIELDS: { key: keyof CompanyFormState; label: string }[] = [
    { key: "razaoSocial", label: "Razao Social" },
    { key: "nomeFantasia", label: "Nome Fantasia" },
    { key: "cnpj", label: "CNPJ" },
    { key: "creci", label: "CRECI" },
    { key: "email", label: "E-mail de Contato" },
    { key: "phone", label: "Telefone" },
    { key: "endereco", label: "Logradouro" },
    { key: "numero", label: "Número" },
    { key: "bairro", label: "Bairro" },
    { key: "cidade", label: "Cidade" },
    { key: "estado", label: "Estado" },
    { key: "cep", label: "CEP" },
  ];

  // Validation
  const getFieldError = (key: keyof CompanyFormState): string | undefined => {
    const val = company[key];
    if (typeof val === "string" && val.trim() === "") {
      return "Campo obrigatorio";
    }
    if (key === "email" && typeof val === "string" && val.trim() !== "") {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(val)) return "E-mail invalido";
    }
    if (key === "cnpj" && typeof val === "string" && val.trim() !== "") {
      const cnpjClean = val.replace(/\D/g, "");
      if (cnpjClean.length !== 14) return "CNPJ deve ter 14 digitos";
    }
    if (key === "cep" && typeof val === "string" && val.trim() !== "") {
      const cepClean = val.replace(/\D/g, "");
      if (cepClean.length !== 8) return "CEP deve ter 8 digitos";
    }
    return undefined;
  };

  const shouldShowError = (key: keyof CompanyFormState): string | undefined => {
    const isRequired = REQUIRED_FIELDS.some((f) => f.key === key);
    if (!isRequired && !touched[key as keyof typeof touched]) return undefined;
    if (!touched[key as keyof typeof touched] && !showAllErrors) return undefined;
    return getFieldError(key);
  };

  const hasAnyError = REQUIRED_FIELDS.some((f) => getFieldError(f.key));

  const update = <K extends keyof CompanyFormState>(key: K, value: CompanyFormState[K]) => {
    setCompany((prev) => ({ ...prev, [key]: value }));
    setTouched((prev) => ({ ...prev, [key]: true }));
    onChange();
  };

  const logoInputRef = useRef<HTMLInputElement>(null);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const result = await settingsService.uploadCompanyLogo(file);
      update("logoPreview", result.logo_url);
      updateTheme("logoUrl", result.logo_url);
      toast.success("Logo carregado com sucesso!");
      if (refreshUserData) await refreshUserData();
    } catch (error: any) {
      toast.error(error.message || "Erro ao fazer upload do logo.");
    }
  };

  const toggleDia = (dia: string) => {
    const next = company.diasOperacao.includes(dia)
      ? company.diasOperacao.filter((d) => d !== dia)
      : [...company.diasOperacao, dia];
    update("diasOperacao", next);
  };

  const handleValidateAll = () => {
    setShowAllErrors(true);
    const allTouched: Record<string, boolean> = {};
    REQUIRED_FIELDS.forEach((f) => { allTouched[f.key] = true; });
    setTouched((prev) => ({ ...prev, ...allTouched }));

    if (hasAnyError) {
      toast.error("Preencha todos os campos obrigatorios antes de salvar.");
    } else {
      toast.success("Todos os campos estao preenchidos corretamente!");
    }
  };

  return (
    <div className="space-y-6">
      {/* Validation Summary Banner */}
      {showAllErrors && hasAnyError && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-start gap-3 p-4 bg-rose-50 border border-rose-200 rounded-2xl"
        >
          <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-rose-800">Campos obrigatorios pendentes</p>
            <p className="text-xs text-rose-600 mt-0.5">
              Preencha os campos destacados em vermelho: {REQUIRED_FIELDS.filter((f) => getFieldError(f.key)).map((f) => f.label).join(", ")}.
            </p>
          </div>
        </motion.div>
      )}

      <SectionCard
        title="Perfil da Empresa"
        subtitle="Informacoes basicas que aparecerao em contratos e propostas"
        actions={
          <button
            onClick={handleValidateAll}
            className={clsx(
              "flex items-center gap-2 px-3 py-1.5 text-xs font-bold rounded-lg transition-colors",
              showAllErrors && !hasAnyError
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : "bg-muted text-muted-foreground hover:bg-muted border border-border"
            )}
          >
            {showAllErrors && !hasAnyError ? (
              <><CheckCircle2 className="w-3.5 h-3.5" /> Validado</>
            ) : (
              <><AlertTriangle className="w-3.5 h-3.5" /> Validar Campos</>
            )}
          </button>
        }
      >
        <div className="space-y-6">
          {/* Logo */}
          <div className="flex items-center gap-6 pb-6 border-b border-border">
            <div className="w-24 h-24 rounded-2xl bg-muted border-2 border-dashed border-border flex items-center justify-center shrink-0 overflow-hidden">
              {company.logoPreview ? (
                <div className="w-full h-full flex items-center justify-center p-2 bg-card">
                  <CompanyLogo logoUrl={company.logoPreview} alt="Logo da Empresa" className="w-full h-full object-contain" />
                </div>
              ) : (
                <div className="w-full h-full bg-muted flex items-center justify-center opacity-50 p-4">
                  <img src={suiteeLogo} alt="Logo padrão Suitee" className="w-full h-full object-contain opacity-60 grayscale" />
                </div>
              )}
            </div>
            <div className="space-y-2">
              <input
                type="file"
                ref={logoInputRef}
                className="hidden"
                accept="image/png, image/jpeg, image/svg+xml"
                onChange={handleLogoUpload}
              />
              <button
                onClick={() => logoInputRef.current?.click()}
                className="flex items-center gap-2 px-4 py-2 bg-card border border-border rounded-xl text-sm font-bold text-foreground hover:bg-muted transition-colors"
              >
                <Upload className="w-4 h-4" />
                {company.logoPreview ? "Trocar Logo" : "Enviar Logo"}
              </button>
              <p className="text-[11px] text-muted-foreground">PNG ou SVG, max. 2MB. Fundo transparente recomendado.</p>
              {company.logoPreview && (
                <button onClick={() => { update("logoPreview", undefined); updateTheme("logoUrl", undefined); }} className="text-[11px] text-rose-600 hover:text-rose-700 font-bold">
                  Remover logo
                </button>
              )}
            </div>
          </div>

          {/* Fields */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Razao Social <span className="text-rose-500">*</span>
              </label>
              <SettingsInput value={company.razaoSocial} onChange={(v) => update("razaoSocial", v)} error={shouldShowError("razaoSocial")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Nome Fantasia <span className="text-rose-500">*</span>
              </label>
              <SettingsInput value={company.nomeFantasia} onChange={(v) => update("nomeFantasia", v)} error={shouldShowError("nomeFantasia")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                CNPJ <span className="text-rose-500">*</span>
              </label>
              <SettingsInput value={company.cnpj} onChange={(v) => update("cnpj", v)} icon={<Hash className="w-4 h-4" />} error={shouldShowError("cnpj")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                CRECI <span className="text-rose-500">*</span>
              </label>
              <SettingsInput value={company.creci} onChange={(v) => update("creci", v)} icon={<Shield className="w-4 h-4" />} error={shouldShowError("creci")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                E-mail de Contato <span className="text-rose-500">*</span>
              </label>
              <SettingsInput value={company.email} onChange={(v) => update("email", v)} type="email" icon={<Mail className="w-4 h-4" />} error={shouldShowError("email")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Telefone <span className="text-rose-500">*</span>
              </label>
              <SettingsInput value={company.phone} onChange={(v) => update("phone", v)} icon={<Phone className="w-4 h-4" />} error={shouldShowError("phone")} />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Website</label>
              <SettingsInput value={company.website} onChange={(v) => update("website", v)} icon={<Globe className="w-4 h-4" />} />
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Endereco" subtitle="Localizacao fisica da sede da imobiliaria" delay={0.05}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Logradouro <span className="text-rose-500">*</span>
            </label>
            <SettingsInput value={company.endereco} onChange={(v) => update("endereco", v)} icon={<MapPin className="w-4 h-4" />} error={shouldShowError("endereco")} />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Número <span className="text-rose-500">*</span>
              </label>
              <SettingsInput value={company.numero} onChange={(v) => update("numero", v)} error={shouldShowError("numero")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Complemento
              </label>
              <SettingsInput value={company.complemento} onChange={(v) => update("complemento", v)} />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Bairro <span className="text-rose-500">*</span>
            </label>
            <SettingsInput value={company.bairro} onChange={(v) => update("bairro", v)} error={shouldShowError("bairro")} />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Cidade <span className="text-rose-500">*</span>
            </label>
            <SettingsInput value={company.cidade} onChange={(v) => update("cidade", v)} error={shouldShowError("cidade")} />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Estado <span className="text-rose-500">*</span>
              </label>
              <SettingsInput value={company.estado} onChange={(v) => update("estado", v)} error={shouldShowError("estado")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                CEP <span className="text-rose-500">*</span>
              </label>
              <SettingsInput value={company.cep} onChange={(v) => update("cep", v)} error={shouldShowError("cep")} />
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Horario de Funcionamento" subtitle="Defina os dias e horarios de operacao da equipe" delay={0.1}>
        <div className="space-y-5">
          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 block">Dias de Operacao</label>
            <div className="flex flex-wrap gap-2">
              {DIAS_SEMANA.map((dia) => (
                <button
                  key={dia}
                  onClick={() => toggleDia(dia)}
                  className={clsx(
                    "w-12 h-10 rounded-xl text-xs font-bold transition-colors border",
                    company.diasOperacao.includes(dia)
                      ? "bg-primary-600 text-white border-primary-600"
                      : "bg-card text-muted-foreground border-border hover:border-border"
                  )}
                >
                  {dia}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 max-w-sm">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Abertura</label>
              <SettingsInput value={company.horarioAbertura} onChange={(v) => update("horarioAbertura", v)} type="time" icon={<Clock className="w-4 h-4" />} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Fechamento</label>
              <SettingsInput value={company.horarioFechamento} onChange={(v) => update("horarioFechamento", v)} type="time" icon={<Clock className="w-4 h-4" />} />
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Equipe da Empresa" subtitle="Gerencie os usuários que têm acesso a esta empresa" delay={0.15}>
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <p className="text-sm text-muted-foreground">
              Convide corretores, gerentes e assistentes para colaborar.
            </p>
            <button onClick={() => setShowInviteModal(true)} className="flex items-center gap-2 px-4 py-2 bg-primary-50 text-primary-700 text-sm font-bold rounded-xl border border-primary-200 hover:bg-primary-100 transition-colors">
              <UserPlus className="w-4 h-4" />
              Convidar Membro
            </button>
          </div>

          <div className="border border-border rounded-xl overflow-hidden bg-muted">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-card">
                  <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Usuário</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Papel</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Status</th>
                  <th className="text-right px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="bg-card">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {user?.avatar_url ? (
                        <img src={getMediaUrl(user.avatar_url)} alt={user?.fullname || (user as any)?.name} className="w-8 h-8 rounded-full object-cover" />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center font-bold text-xs">
                          {(user?.fullname || (user as any)?.name) ? ((user?.fullname || (user as any)?.name) as string).charAt(0).toUpperCase() : 'U'}
                        </div>
                      )}
                      <div>
                        <p className="font-bold text-foreground">{user?.fullname || (user as any)?.name} (Você)</p>
                        <p className="text-xs text-muted-foreground">{user?.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-1 bg-muted text-muted-foreground rounded-md text-xs font-medium capitalize">
                      {user?.permission === 'admin' || user?.permission === 'owner' ? 'Administrador' : user?.permission || 'Corretor'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-600">
                      <div className="w-1.5 h-1.5 rounded-full bg-emerald-500"></div> Ativo
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button className="p-1.5 text-muted-foreground hover:text-primary-600 transition-colors" disabled title="Não é possível remover a si mesmo">
                      <Settings2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>

                {/* Membros Ativos da Empresa */}
                {teamMembers.filter((m: any) => m.account_id !== user?.id).map((member: any, idx: number) => (
                  <tr key={`member-${idx}`} className="bg-card">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {member.avatar_url ? (
                          <img src={getMediaUrl(member.avatar_url)} alt={member.name} className="w-8 h-8 rounded-full object-cover" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs">
                            {member.name ? member.name.charAt(0).toUpperCase() : <User className="w-4 h-4" />}
                          </div>
                        )}
                        <div>
                          <p className="font-bold text-foreground">{member.name || "Membro da Equipe"}</p>
                          <p className="text-xs text-muted-foreground">{member.email || `ID: ${member.account_id.substring(0, 8)}...`}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-1 bg-muted text-muted-foreground rounded-md text-xs font-medium capitalize">
                        {member.profile === 'owner' || member.profile === 'admin' ? 'Administrador' : member.profile || 'Corretor'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-600">
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500"></div> Ativo
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right flex justify-end gap-1">
                      <button 
                        onClick={() => handleRemoveMember(member.account_id)}
                        className="p-1.5 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 rounded transition-colors" 
                        title="Remover Membro"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}

                {/* Convites Pendentes */}
                {invitations.filter((inv: any) => inv.status === 'pending').map((inv: any) => (
                  <tr key={inv.id} className="bg-card">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-xs">
                          {inv.email.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-bold text-foreground">Convidado</p>
                          <p className="text-xs text-muted-foreground">{inv.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-1 bg-muted text-muted-foreground rounded-md text-xs font-medium capitalize">
                        {inv.role}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`flex items-center gap-1.5 text-xs font-medium ${
                        inv.status === "pending" ? "text-amber-600" :
                        inv.status === "accepted" ? "text-emerald-600" :
                        "text-rose-600"
                      }`}>
                        <div className={`w-1.5 h-1.5 rounded-full ${
                          inv.status === "pending" ? "bg-amber-500" :
                          inv.status === "accepted" ? "bg-emerald-500" :
                          "bg-rose-500"
                        }`}></div> 
                        {inv.status === "pending" ? "Pendente" :
                         inv.status === "accepted" ? "Aceito" : "Cancelado"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right flex justify-end gap-1">
                      {inv.status === "pending" && (
                        <>
                          <button 
                            onClick={() => handleResendInvite(inv.id)}
                            className="p-1.5 text-muted-foreground hover:text-blue-600 hover:bg-blue-50 rounded transition-colors" 
                            title="Reenviar Convite"
                          >
                            <RefreshCw className="w-4 h-4" />
                          </button>
                          <button 
                            onClick={() => handleCancelInvite(inv.id)}
                            className="p-1.5 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 rounded transition-colors" 
                            title="Cancelar Convite"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Modal de Convite (Mock) */}
        <AnimatePresence>
          {showInviteModal && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="w-full max-w-md bg-card rounded-2xl shadow-xl border border-border overflow-hidden"
              >
                <div className="px-6 py-4 border-b border-border flex justify-between items-center">
                  <h3 className="font-bold text-foreground">Convidar novo membro</h3>
                  <button onClick={() => setShowInviteModal(false)} className="text-muted-foreground hover:text-muted-foreground">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="p-6 space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-muted-foreground uppercase">E-mail do usuário</label>
                    <SettingsInput
                      value={inviteEmail}
                      onChange={setInviteEmail}
                      placeholder="exemplo@imobiliaria.com"
                      type="email"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-muted-foreground uppercase">Perfil de Acesso</label>
                    <SettingsSelect
                      value={inviteRole}
                      onChange={setInviteRole}
                      options={[
                        { value: "admin", label: "Administrador" },
                        { value: "gerente", label: "Gerente de Vendas" },
                        { value: "corretor", label: "Corretor" },
                        { value: "assistente", label: "Assistente Administrativo" },
                      ]}
                    />
                  </div>
                </div>
                <div className="px-6 py-4 bg-muted border-t border-border flex justify-end gap-3">
                  <button onClick={() => setShowInviteModal(false)} className="px-4 py-2 text-sm font-bold text-muted-foreground hover:bg-muted rounded-xl transition-colors">
                    Cancelar
                  </button>
                  <button onClick={handleInviteUser} disabled={!inviteEmail} className="px-4 py-2 text-sm font-bold text-white bg-primary-600 hover:bg-primary-700 rounded-xl transition-colors disabled:opacity-50 flex items-center gap-2">
                    <Send className="w-4 h-4" /> Enviar Convite
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </SectionCard>
    </div>
  );
});

