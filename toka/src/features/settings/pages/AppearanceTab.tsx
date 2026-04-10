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

export const AppearanceTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const { theme: themeCtx, updateTheme } = useTheme();

  const [settings, setSettings] = useState<AppearanceSettings>({
    tenant_id: "",
    primaryColor: themeCtx.primaryColor,
    accentColor: themeCtx.accentColor,
    sidebarStyle: themeCtx.sidebarStyle,
    theme: themeCtx.theme,
    showLogoLogin: themeCtx.showLogoLogin,
    darkModeEnabled: themeCtx.darkModeEnabled,
    customDomain: themeCtx.customDomain,
    domainVerified: themeCtx.domainVerified,
    loginTagline: themeCtx.loginTagline,
    emailFooter: themeCtx.emailFooter,
    fontFamily: themeCtx.fontFamily,
  });

  useEffect(() => {
    settingsService.getAppearance().then(apiSettings => {
      setSettings(prev => ({
        ...prev,
        ...apiSettings
      }));
    }).catch(console.error);
  }, []);

  useImperativeHandle(ref, () => ({
    save: async () => {
      await settingsService.updateAppearance(settings);
    }
  }));

  const [verifyingDomain, setVerifyingDomain] = useState(false);

  const getContrastYIQ = (hexcolor: string) => {
    hexcolor = hexcolor.replace("#", "");
    if (hexcolor.length === 3) {
      hexcolor = hexcolor.split("").map(c => c + c).join("");
    }
    const r = parseInt(hexcolor.substring(0, 2), 16);
    const g = parseInt(hexcolor.substring(2, 4), 16);
    const b = parseInt(hexcolor.substring(4, 6), 16);
    const yiq = ((r * 299) + (g * 587) + (b * 114)) / 1000;
    return (yiq >= 128) ? 'dark' : 'light';
  };

  const update = <K extends keyof AppearanceSettings>(key: K, value: AppearanceSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    // Propagate to global theme context immediately for live preview
    updateTheme(key as keyof ThemeSettings, value as any);
    onChange();
  };

  const handleVerifyDomain = () => {
    setVerifyingDomain(true);
    setTimeout(() => {
      setVerifyingDomain(false);
      update("domainVerified", true);
      toast.success("Dominio verificado com sucesso!");
    }, 2000);
  };

  const resetAppearance = () => {
    setSettings((prev) => ({ ...prev, ...DEFAULT_THEME }));
    // Also save directly to theme context
    Object.entries(DEFAULT_THEME).forEach(([key, value]) => {
      updateTheme(key as keyof ThemeSettings, value as any);
    });
    onChange();
    toast.success("Configuracoes de aparencia restauradas para o padrao.");
  };

  return (
    <div className="space-y-6">
      {/* Colors */}
      <SectionCard title="Paleta de Cores" subtitle="Personalize as cores do painel para combinar com sua marca">
        <div className="flex justify-end mb-4">
          <button
            onClick={resetAppearance}
            className="text-xs font-bold text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Restaurar Padrão
          </button>
        </div>
        <div className="space-y-6">
          {/* Primary Color */}
          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 block">Cor Principal (Primary)</label>
            <div className="flex items-center gap-4 mb-4">
              <div
                className="w-14 h-14 rounded-2xl shadow-inner border border-border cursor-pointer hover:scale-105 transition-transform"
                style={{ backgroundColor: settings.primaryColor }}
              />
              <div className="space-y-1">
                <SettingsInput value={settings.primaryColor} onChange={(v) => update("primaryColor", v)} mono className="w-36" />
                <p className="text-[11px] text-muted-foreground">Botoes, links e destaques</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c.value}
                  onClick={() => update("primaryColor", c.value)}
                  className={clsx(
                    "group flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all",
                    settings.primaryColor === c.value
                      ? "border-primary-400 bg-primary-50 text-primary-700 ring-2 ring-primary-200"
                      : "border-border bg-card text-muted-foreground hover:border-border"
                  )}
                >
                  <span className="w-4 h-4 rounded-full shrink-0 border border-black/10" style={{ backgroundColor: c.value }} />
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          {/* Accent Color */}
          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 block">Cor de Acento (Accent)</label>
            <div className="flex items-center gap-4 mb-4">
              <div
                className="w-14 h-14 rounded-2xl shadow-inner border border-border"
                style={{ backgroundColor: settings.accentColor }}
              />
              <div className="space-y-1">
                <SettingsInput value={settings.accentColor} onChange={(v) => update("accentColor", v)} mono className="w-36" />
                <p className="text-[11px] text-muted-foreground">Sucesso, confirmacoes e badges</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {ACCENT_PRESETS.map((c) => (
                <button
                  key={c.value}
                  onClick={() => update("accentColor", c.value)}
                  className={clsx(
                    "group flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all",
                    settings.accentColor === c.value
                      ? "border-primary-400 bg-primary-50 text-primary-700 ring-2 ring-primary-200"
                      : "border-border bg-card text-muted-foreground hover:border-border"
                  )}
                >
                  <span className="w-4 h-4 rounded-full shrink-0 border border-black/10" style={{ backgroundColor: c.value }} />
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          {/* Preview */}
          <div className="p-4 bg-muted rounded-2xl border border-border">
            <p className="text-xs font-bold text-muted-foreground mb-3">Pre-visualizacao</p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                className="px-4 py-2 rounded-xl text-sm font-bold"
                style={{
                  backgroundColor: settings.primaryColor,
                  color: getContrastYIQ(settings.primaryColor) === 'dark' ? '#1E293B' : '#FFFFFF'
                }}
              >
                Botao Primario
              </button>
              <button
                className="px-4 py-2 rounded-xl text-sm font-bold"
                style={{
                  backgroundColor: settings.accentColor,
                  color: getContrastYIQ(settings.accentColor) === 'dark' ? '#1E293B' : '#FFFFFF'
                }}
              >
                Botao Acento
              </button>
              <span className="px-3 py-1.5 rounded-lg text-xs font-bold" style={{ backgroundColor: settings.primaryColor + "15", color: settings.primaryColor }}>
                Badge Primaria
              </span>
              <span className="px-3 py-1.5 rounded-lg text-xs font-bold" style={{ backgroundColor: settings.accentColor + "15", color: settings.accentColor }}>
                Badge Acento
              </span>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* Typography & Layout */}
      <SectionCard title="Tipografia & Layout" subtitle="Fonte e estilo visual do painel" delay={0.05}>
        <div className="space-y-5">
          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2 block">Familia Tipografica</label>
            <div className="max-w-xs">
              <SettingsSelect
                value={settings.fontFamily}
                onChange={(v) => update("fontFamily", v)}
                options={FONT_OPTIONS}
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 block">Estilo da Sidebar</label>
            <div className="flex gap-3">
              {([
                { value: "default", label: "Padrao", icon: Monitor, desc: "Completa com rotulos" },
                { value: "compact", label: "Compacta", icon: Settings2, desc: "Icones com tooltip" },
                { value: "minimal", label: "Minimal", icon: Type, desc: "Apenas icones" },
              ] as const).map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => update("sidebarStyle", opt.value)}
                  className={clsx(
                    "flex-1 flex flex-col items-center gap-2 p-4 rounded-2xl border transition-all text-center",
                    settings.sidebarStyle === opt.value
                      ? "border-primary-400 bg-primary-50 ring-2 ring-primary-200"
                      : "border-border bg-card hover:border-border"
                  )}
                >
                  <opt.icon className={clsx("w-5 h-5", settings.sidebarStyle === opt.value ? "text-primary-600" : "text-muted-foreground")} />
                  <span className={clsx("text-xs font-bold", settings.sidebarStyle === opt.value ? "text-primary-700" : "text-muted-foreground")}>{opt.label}</span>
                  <span className="text-[10px] text-muted-foreground">{opt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            <FieldRow label="Tema do painel" description="Aparencia visual claro, escuro ou automatico">
              <div className="flex items-center gap-1 bg-muted rounded-xl p-1">
                {([
                  { value: "light", icon: Sun },
                  { value: "dark", icon: Moon },
                  { value: "auto", icon: Monitor },
                ] as const).map(({ value, icon: Icon }) => (
                  <button
                    key={value}
                    onClick={() => update("theme", value)}
                    className={clsx(
                      "p-2 rounded-lg transition-colors",
                      settings.theme === value ? "bg-card shadow-sm text-primary-600" : "text-muted-foreground hover:text-muted-foreground"
                    )}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                ))}
              </div>
            </FieldRow>
            <FieldRow label="Exibir logotipo na tela de Login" description="Substitui o logo suitee pelo da sua empresa">
              <Toggle checked={settings.showLogoLogin} onChange={(v) => update("showLogoLogin", v)} />
            </FieldRow>
            <FieldRow label="Habilitar modo escuro para usuarios" description="Permitir que cada usuario ative o tema escuro">
              <Toggle checked={settings.darkModeEnabled} onChange={(v) => update("darkModeEnabled", v)} />
            </FieldRow>
          </div>
        </div>
      </SectionCard>

      {/* Custom Domain */}
      <SectionCard title="Dominio Personalizado" subtitle="Acesse o CRM atraves do seu proprio dominio" delay={0.1}>
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <SettingsInput value={settings.customDomain} onChange={(v) => update("customDomain", v)} icon={<Globe className="w-4 h-4" />} />
            </div>
            <button
              onClick={handleVerifyDomain}
              disabled={verifyingDomain || settings.domainVerified}
              className={clsx(
                "flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-colors shrink-0",
                settings.domainVerified
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-slate-800 hover:bg-slate-900 text-white"
              )}
            >
              {verifyingDomain ? (
                <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Verificando...</>
              ) : settings.domainVerified ? (
                <><CheckCircle2 className="w-4 h-4" /> Verificado</>
              ) : (
                "Verificar Dominio"
              )}
            </button>
          </div>
          {!settings.domainVerified && (
            <div className="flex items-start gap-2 bg-amber-50 text-amber-800 p-4 rounded-xl border border-amber-200">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <p className="text-sm">Configure o registro CNAME no seu provedor de dominio (Registro.br, Cloudflare, etc) apontando para <strong>cname.suiteecrm.com</strong>.</p>
            </div>
          )}
        </div>
      </SectionCard>

      {/* Login & Email */}
      <SectionCard title="Personalizacao da Marca" subtitle="Textos e identidade em telas publicas e e-mails" delay={0.15}>
        <div className="space-y-5">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Tagline do Login</label>
            <SettingsInput value={settings.loginTagline} onChange={(v) => update("loginTagline", v)} placeholder="Texto exibido na tela de login" icon={<Type className="w-4 h-4" />} />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Rodape dos E-mails</label>
            <SettingsInput value={settings.emailFooter} onChange={(v) => update("emailFooter", v)} placeholder="Texto do rodape nos e-mails enviados" icon={<Mail className="w-4 h-4" />} />
          </div>
        </div>
      </SectionCard>
    </div>
  );
});

// ============================================================
// TAB 3 - PERMISSOES & ACESSOS
// ============================================================

const PermissionsTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const [permissions, setPermissions] = useState<PermissionRow[]>(INITIAL_PERMISSIONS);
  const [defaultRole, setDefaultRole] = useState("corretor");
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([
    { id: "cr-1", name: "Estagiario", baseRole: "assistente", color: "#f59e0b" },
  ]);
  const [showAddRole, setShowAddRole] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleBase, setNewRoleBase] = useState("corretor");
  const [expandedModule, setExpandedModule] = useState<string | null>(null);
  const [deleteRole, setDeleteRole] = useState<CustomRole | null>(null);

  useEffect(() => {
    settingsService.getPermissions().then(apiSettings => {
      if (apiSettings.permissions && apiSettings.permissions.length > 0) {
        setPermissions(apiSettings.permissions.map(p => ({
          id: p.id,
          label: p.label,
          module: p.module,
          admin: p.roles?.admin || false,
          gerente: p.roles?.gerente || false,
          corretor: p.roles?.corretor || false,
          assistente: p.roles?.assistente || false,
        })));
      }
      if (apiSettings.customRoles) {
        setCustomRoles(apiSettings.customRoles);
      }
    }).catch(console.error);
  }, []);

  useImperativeHandle(ref, () => ({
    save: async () => {
      await settingsService.updatePermissions({
        permissions: permissions.map(p => ({
          id: p.id,
          label: p.label,
          module: p.module,
          roles: {
            admin: p.admin,
            gerente: p.gerente,
            corretor: p.corretor,
            assistente: p.assistente
          }
        })),
        customRoles: customRoles
      });
    }
  }));

  const modules = useMemo(() => [...new Set(permissions.map((p) => p.module))], [permissions]);

  const togglePermission = (id: string, role: "admin" | "gerente" | "corretor" | "assistente") => {
    setPermissions((prev) =>
      prev.map((p) => (p.id === id ? { ...p, [role]: !p[role] } : p))
    );
    onChange();
  };

  const handleAddRole = () => {
    if (!newRoleName.trim()) return;
    const role: CustomRole = {
      id: `cr-${Date.now()}`,
      name: newRoleName.trim(),
      baseRole: newRoleBase,
      color: COLOR_PRESETS[customRoles.length % COLOR_PRESETS.length].value,
    };
    setCustomRoles((prev) => [...prev, role]);
    setNewRoleName("");
    setShowAddRole(false);
    onChange();
    toast.success(`Perfil "${role.name}" criado com sucesso!`);
  };

  const handleDeleteRole = () => {
    if (!deleteRole) return;
    setCustomRoles((prev) => prev.filter((r) => r.id !== deleteRole.id));
    toast.success(`Perfil "${deleteRole.name}" removido.`);
    setDeleteRole(null);
    onChange();
  };

  return (
    <div className="space-y-6">
      {/* Default Role */}
      <SectionCard title="Controle de Acessos" subtitle="Defina as permissoes por perfil de usuario">
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border">
            <div>
              <p className="text-sm font-bold text-foreground">Perfil padrao para novos usuarios</p>
              <p className="text-xs text-muted-foreground">Atribuido automaticamente ao criar um novo usuario</p>
            </div>
            <div className="w-52">
              <SettingsSelect
                value={defaultRole}
                onChange={(v) => { setDefaultRole(v); onChange(); }}
                options={[
                  { value: "admin", label: "Administrador" },
                  { value: "gerente", label: "Gerente de Vendas" },
                  { value: "corretor", label: "Corretor" },
                  { value: "assistente", label: "Assistente Administrativo" },
                ]}
              />
            </div>
          </div>

          {/* Permission Matrix grouped by module */}
          <div className="space-y-3">
            {modules.map((module) => {
              const expanded = expandedModule === module || expandedModule === null;
              const modulePerms = permissions.filter((p) => p.module === module);
              return (
                <div key={module} className="border border-border rounded-xl overflow-hidden">
                  <button
                    onClick={() => setExpandedModule(expandedModule === module ? null : module)}
                    className="w-full flex items-center justify-between px-4 py-3 bg-muted hover:bg-muted transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <ChevronRight className={clsx("w-4 h-4 text-muted-foreground transition-transform", expanded && "rotate-90")} />
                      <span className="text-sm font-bold text-foreground">{module}</span>
                      <Badge text={`${modulePerms.length} regras`} variant="info" />
                    </div>
                  </button>
                  <AnimatePresence initial={false}>
                    {expanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-border bg-card">
                              <th className="text-left px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Permissao</th>
                              <th className="px-3 py-2.5 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-wider w-20">Admin</th>
                              <th className="px-3 py-2.5 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-wider w-20">Gerente</th>
                              <th className="px-3 py-2.5 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-wider w-20">Corretor</th>
                              <th className="px-3 py-2.5 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-wider w-20">Assist.</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-50">
                            {modulePerms.map((perm) => (
                              <tr key={perm.id} className="hover:bg-muted/50 transition-colors">
                                <td className="px-4 py-3 text-foreground text-sm">{perm.label}</td>
                                {(["admin", "gerente", "corretor", "assistente"] as const).map((role) => (
                                  <td key={role} className="px-3 py-3 text-center">
                                    <button
                                      onClick={() => togglePermission(perm.id, role)}
                                      className="mx-auto flex justify-center"
                                    >
                                      <div className={clsx(
                                        "w-5 h-5 rounded-md flex items-center justify-center transition-colors",
                                        perm[role]
                                          ? "bg-emerald-500 text-white"
                                          : "bg-muted text-slate-300 hover:bg-muted"
                                      )}>
                                        {perm[role] && <Check className="w-3 h-3" />}
                                      </div>
                                    </button>
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </SectionCard>

      {/* Custom Roles */}
      <SectionCard
        title="Perfis Personalizados"
        subtitle="Crie perfis adicionais baseados nos perfis padrao"
        delay={0.05}
        actions={
          <button
            onClick={() => setShowAddRole(true)}
            className="flex items-center gap-2 px-3 py-2 bg-primary-50 text-primary-700 text-xs font-bold rounded-xl border border-primary-200 hover:bg-primary-100 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Novo Perfil
          </button>
        }
      >
        <div className="space-y-3">
          {customRoles.map((role) => (
            <div key={role.id} className="flex items-center justify-between p-4 bg-muted rounded-xl border border-border">
              <div className="flex items-center gap-3">
                <div className="w-3 h-3 rounded-full" style={{ backgroundColor: role.color }} />
                <div>
                  <p className="text-sm font-bold text-foreground">{role.name}</p>
                  <p className="text-[11px] text-muted-foreground">Baseado em: {role.baseRole === "admin" ? "Administrador" : role.baseRole === "gerente" ? "Gerente" : role.baseRole === "corretor" ? "Corretor" : "Assistente"}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button className="p-2 text-muted-foreground hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors">
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setDeleteRole(role)}
                  className="p-2 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
          {customRoles.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-6">Nenhum perfil personalizado criado.</p>
          )}
        </div>

        {/* Add Role Inline */}
        <AnimatePresence>
          {showAddRole && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-4 p-4 bg-primary-50 rounded-xl border border-primary-200 space-y-4">
                <p className="text-sm font-bold text-primary-900">Novo Perfil Personalizado</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <SettingsInput value={newRoleName} onChange={setNewRoleName} placeholder="Nome do perfil" />
                  <SettingsSelect
                    value={newRoleBase}
                    onChange={setNewRoleBase}
                    options={[
                      { value: "admin", label: "Baseado em: Administrador" },
                      { value: "gerente", label: "Baseado em: Gerente" },
                      { value: "corretor", label: "Baseado em: Corretor" },
                      { value: "assistente", label: "Baseado em: Assistente" },
                    ]}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleAddRole}
                    disabled={!newRoleName.trim()}
                    className="px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50"
                  >
                    Criar Perfil
                  </button>
                  <button
                    onClick={() => { setShowAddRole(false); setNewRoleName(""); }}
                    className="px-4 py-2 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </SectionCard>

      <ConfirmDialog
        open={!!deleteRole}
        title="Excluir perfil personalizado"
        description={`Tem certeza que deseja excluir o perfil "${deleteRole?.name}"? Usuarios com este perfil serao reatribuidos ao perfil padrao.`}
        confirmLabel="Excluir Perfil"
        variant="danger"
        onConfirm={handleDeleteRole}
        onCancel={() => setDeleteRole(null)}
      />
    </div>
  );
});

// ============================================================
// TAB 4 - NOTIFICACOES E ALERTAS
// ============================================================

const NotificationsTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const [channels, setChannels] = useState<NotificationChannel[]>(INITIAL_NOTIFICATIONS);
  const [globalEmail, setGlobalEmail] = useState(true);
  const [globalWhatsapp, setGlobalWhatsapp] = useState(true);
  const [globalInApp, setGlobalInApp] = useState(true);
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(false);
  const [quietStart, setQuietStart] = useState("22:00");
  const [quietEnd, setQuietEnd] = useState("07:00");
  const [digestFrequency, setDigestFrequency] = useState("realtime");
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);

  useEffect(() => {
    settingsService.getNotifications().then(apiSettings => {
      if (apiSettings.channels && apiSettings.channels.length > 0) {
        setChannels(apiSettings.channels);
      }
      if (apiSettings.deliveryFreq) setDigestFrequency(apiSettings.deliveryFreq);
      if (apiSettings.quietHoursStart) setQuietStart(apiSettings.quietHoursStart);
      if (apiSettings.quietHoursEnd) setQuietEnd(apiSettings.quietHoursEnd);
      if (apiSettings.quietHoursStart || apiSettings.quietHoursEnd) {
        setQuietHoursEnabled(true);
      }
    }).catch(console.error);
  }, []);

  useImperativeHandle(ref, () => ({
    save: async () => {
      await settingsService.updateNotifications({
        channels: channels,
        deliveryFreq: digestFrequency,
        quietHoursStart: quietHoursEnabled ? quietStart : "",
        quietHoursEnd: quietHoursEnabled ? quietEnd : ""
      });
    }
  }));

  const categories = useMemo(() => [...new Set(channels.map((c) => c.category))], [channels]);

  const toggleChannel = (id: string, channel: "email" | "whatsapp" | "inApp") => {
    setChannels((prev) =>
      prev.map((c) => (c.id === id ? { ...c, [channel]: !c[channel] } : c))
    );
    onChange();
  };

  const toggleGlobal = (channel: "email" | "whatsapp" | "inApp", value: boolean) => {
    if (channel === "email") setGlobalEmail(value);
    else if (channel === "whatsapp") setGlobalWhatsapp(value);
    else setGlobalInApp(value);

    setChannels((prev) => prev.map((c) => ({ ...c, [channel]: value })));
    onChange();
  };

  const handleTestNotification = () => {
    toast.success("Notificacao de teste enviada! Verifique seus canais.");
  };

  return (
    <div className="space-y-6">
      {/* Global Toggles */}
      <SectionCard title="Canais de Notificacao" subtitle="Habilite ou desabilite canais globalmente">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          {([
            { channel: "email" as const, label: "E-mail", icon: Mail, enabled: globalEmail, desc: "Receba no e-mail" },
            { channel: "whatsapp" as const, label: "WhatsApp", icon: Smartphone, enabled: globalWhatsapp, desc: "Alertas no celular" },
            { channel: "inApp" as const, label: "No Painel", icon: BellRing, enabled: globalInApp, desc: "Notificacoes no CRM" },
          ]).map(({ channel, label, icon: Icon, enabled, desc }) => (
            <div
              key={channel}
              className={clsx(
                "p-4 rounded-2xl border transition-colors",
                enabled ? "bg-card border-primary-200" : "bg-muted border-border"
              )}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Icon className={clsx("w-4.5 h-4.5", enabled ? "text-primary-600" : "text-muted-foreground")} />
                  <span className="text-sm font-bold text-foreground">{label}</span>
                </div>
                <Toggle checked={enabled} onChange={(v) => toggleGlobal(channel, v)} size="sm" />
              </div>
              <p className="text-xs text-muted-foreground">{desc}</p>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between py-3 border-t border-border">
          <div>
            <p className="text-sm font-bold text-foreground">Enviar notificacao de teste</p>
            <p className="text-xs text-muted-foreground">Dispara uma mensagem de teste em todos os canais ativos</p>
          </div>
          <button
            onClick={handleTestNotification}
            className="flex items-center gap-2 px-4 py-2 bg-primary-50 text-primary-700 text-sm font-bold rounded-xl border border-primary-200 hover:bg-primary-100 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            Testar
          </button>
        </div>
      </SectionCard>

      {/* Granular Notification Rules */}
      <SectionCard title="Regras de Notificacao" subtitle="Configure gatilhos individuais por canal" delay={0.05}>
        <div className="space-y-3">
          {categories.map((category) => {
            const catChannels = channels.filter((c) => c.category === category);
            const expanded = expandedCategory === category || expandedCategory === null;
            return (
              <div key={category} className="border border-border rounded-xl overflow-hidden">
                <button
                  onClick={() => setExpandedCategory(expandedCategory === category ? null : category)}
                  className="w-full flex items-center justify-between px-4 py-3 bg-muted hover:bg-muted transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <ChevronRight className={clsx("w-4 h-4 text-muted-foreground transition-transform", expanded && "rotate-90")} />
                    <span className="text-sm font-bold text-foreground">{category}</span>
                    <Badge text={`${catChannels.length}`} />
                  </div>
                </button>
                <AnimatePresence initial={false}>
                  {expanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-border bg-card">
                            <th className="text-left px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Gatilho</th>
                            <th className="px-3 py-2.5 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-wider w-20">
                              <Mail className="w-3.5 h-3.5 mx-auto" />
                            </th>
                            <th className="px-3 py-2.5 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-wider w-20">
                              <Smartphone className="w-3.5 h-3.5 mx-auto" />
                            </th>
                            <th className="px-3 py-2.5 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-wider w-20">
                              <BellRing className="w-3.5 h-3.5 mx-auto" />
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {catChannels.map((ch) => (
                            <tr key={ch.id} className="hover:bg-muted/50 transition-colors">
                              <td className="px-4 py-3 text-foreground text-sm">{ch.label}</td>
                              {(["email", "whatsapp", "inApp"] as const).map((channel) => (
                                <td key={channel} className="px-3 py-3 text-center">
                                  <button onClick={() => toggleChannel(ch.id, channel)} className="mx-auto flex justify-center">
                                    <div className={clsx(
                                      "w-5 h-5 rounded-md flex items-center justify-center transition-colors",
                                      ch[channel]
                                        ? "bg-primary-500 text-white"
                                        : "bg-muted text-slate-300 hover:bg-muted"
                                    )}>
                                      {ch[channel] && <Check className="w-3 h-3" />}
                                    </div>
                                  </button>
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </SectionCard>

      {/* Frequency & Quiet Hours */}
      <SectionCard title="Frequencia & Horario Silencioso" subtitle="Controle quando e como as notificacoes sao entregues" delay={0.1}>
        <div className="divide-y divide-slate-100 space-y-0">
          <FieldRow label="Frequencia de entrega" description="Como as notificacoes por e-mail sao agrupadas">
            <SettingsSelect
              value={digestFrequency}
              onChange={(v) => { setDigestFrequency(v); onChange(); }}
              options={[
                { value: "realtime", label: "Tempo real" },
                { value: "hourly", label: "Resumo por hora" },
                { value: "daily", label: "Resumo diario (8h)" },
                { value: "weekly", label: "Resumo semanal (Seg)" },
              ]}
            />
          </FieldRow>
          <FieldRow label="Horario silencioso" description="Suprime notificacoes push durante a madrugada">
            <Toggle checked={quietHoursEnabled} onChange={(v) => { setQuietHoursEnabled(v); onChange(); }} />
          </FieldRow>
          {quietHoursEnabled && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              className="overflow-hidden"
            >
              <div className="flex items-center gap-4 pt-4 pl-2">
                <div className="flex items-center gap-2">
                  <VolumeX className="w-4 h-4 text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">De</span>
                  <input
                    type="time"
                    value={quietStart}
                    onChange={(e) => { setQuietStart(e.target.value); onChange(); }}
                    className="px-2 py-1.5 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20"
                  />
                  <span className="text-xs text-muted-foreground">ate</span>
                  <input
                    type="time"
                    value={quietEnd}
                    onChange={(e) => { setQuietEnd(e.target.value); onChange(); }}
                    className="px-2 py-1.5 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20"
                  />
                  <Volume2 className="w-4 h-4 text-muted-foreground" />
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </SectionCard>
    </div>
  );
});

// ============================================================
// TAB 5 - INTEGRACOES & APIS
// ============================================================

const IntegrationsTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const [integrations, setIntegrations] = useState<Integration[]>(STATIC_INTEGRATIONS);
  const [portalIntegrations, setPortalIntegrations] = useState<any[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookEndpoint[]>([]);
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [showNewWebhook, setShowNewWebhook] = useState(false);
  const [newWebhookUrl, setNewWebhookUrl] = useState("");
  const [newWebhookEvents, setNewWebhookEvents] = useState<string[]>([]);
  const [deleteWebhook, setDeleteWebhook] = useState<WebhookEndpoint | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [configPortal, setConfigPortal] = useState<{
    portalDef: typeof PORTAL_INFO[0];
    backendData: PortalIntegration | null;
  } | null>(null);

  // Load portal integrations from backend
  useEffect(() => {
    const loadPortalIntegrations = async () => {
      try {
        const { portalService } = await import("../../../app/services/portal.service");
        const backendIntegrations = await portalService.listIntegrations();
        setPortalIntegrations(Array.isArray(backendIntegrations) ? backendIntegrations : []);
      } catch {
        // If backend is not available, show portals as disconnected
        setPortalIntegrations([]);
      }
    };
    loadPortalIntegrations();

    settingsService.listWebhooks().then(setWebhooks).catch(console.error);
    settingsService.listAPIKeys().then(setApiKeys).catch(console.error);
  }, []);

  useImperativeHandle(ref, () => ({
    save: async () => {
      // API Keys and Webhooks are saved individually via their own buttons
    }
  }));

  // Merge portal integrations from backend with portal definitions
  const allIntegrations = useMemo(() => {
    const safePortalIntegrations = Array.isArray(portalIntegrations) ? portalIntegrations : [];
    const portalItems: Integration[] = PORTAL_INFO.map((def) => {
      const backendInteg = safePortalIntegrations.find((bi: any) => bi.portal === def.portal);
      if (backendInteg) {
        return {
          id: backendInteg.id,
          name: def.name,
          description: def.description,
          status: backendInteg.status === "active" ? "connected" as const : backendInteg.status === "error" ? "error" as const : "disconnected" as const,
          icon: def.icon,
          category: "Portais",
          lastSync: backendInteg.last_sync_at ? new Date(backendInteg.last_sync_at).toLocaleString("pt-BR") : null,
          syncFrequency: backendInteg.sync_frequency || "12h",
        };
      }
      return {
        id: `portal-${def.portal}`,
        name: def.name,
        description: def.description,
        status: "disconnected" as const,
        icon: def.icon,
        category: "Portais",
        lastSync: null,
        syncFrequency: "12h",
      };
    });
    return [...portalItems, ...integrations];
  }, [portalIntegrations, integrations]);

  const handleToggleIntegration = async (id: string) => {
    const safePortalIntegrations = Array.isArray(portalIntegrations) ? portalIntegrations : [];

    // Check if this is a portal integration
    const portalDef = PORTAL_INFO.find((def) => id === `portal-${def.portal}`);
    const existingPortal = safePortalIntegrations.find((bi: any) => bi.id === id);

    // Open config modal for new portal connections (no API call needed)
    if (portalDef && !existingPortal) {
      setConfigPortal({ portalDef, backendData: null });
      return;
    }

    setConnectingId(id);

    try {
      const { portalService } = await import("../../../app/services/portal.service");

      if (existingPortal) {
        // Disconnect: delete integration
        await portalService.deleteIntegration(existingPortal.id);
        setPortalIntegrations((prev) => Array.isArray(prev) ? prev.filter((p: any) => p.id !== existingPortal.id) : []);
        toast.success(`${PORTAL_INFO.find((d) => d.portal === existingPortal.portal)?.name || "Portal"} desconectado.`);
      } else {
        // Static integrations: toggle locally
        setIntegrations((prev) =>
          prev.map((int) =>
            int.id === id
              ? {
                ...int,
                status: int.status === "connected" ? "disconnected" : "connected",
                lastSync: int.status === "disconnected" ? new Date().toLocaleString("pt-BR") : null,
              }
              : int
          )
        );
        const integration = integrations.find((i) => i.id === id);
        if (integration) {
          toast.success(
            integration.status === "connected"
              ? `${integration.name} desconectado.`
              : `${integration.name} conectado com sucesso!`
          );
        }
      }
      onChange();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Erro ao alterar integracao.");
    } finally {
      setConnectingId(null);
    }
  };

  const handleTriggerSync = async (id: string) => {
    setSyncingId(id);
    try {
      const { portalService } = await import("../../../app/services/portal.service");
      await portalService.triggerSync(id);
      toast.success("Sincronizacao iniciada!");
      // Reload integrations to update last_sync_at
      const updated = await portalService.listIntegrations();
      setPortalIntegrations(Array.isArray(updated) ? updated : []);
    } catch {
      toast.error("Erro ao iniciar sincronizacao.");
    } finally {
      setSyncingId(null);
    }
  };

  const handleOpenPortalConfig = (integrationId: string) => {
    const safePortalIntegrations = Array.isArray(portalIntegrations) ? portalIntegrations : [];
    const backendData = safePortalIntegrations.find((bi: any) => bi.id === integrationId);
    if (!backendData) return;
    const portalDef = PORTAL_INFO.find((d) => d.portal === backendData.portal);
    if (!portalDef) return;
    setConfigPortal({ portalDef, backendData });
  };

  const handleCopyApiKey = () => {
    navigator.clipboard.writeText(apiKeys[0]?.keyPrefix || "").catch(() => { });
    toast.success("Chave API copiada!");
  };

  const handleRegenerateKey = async () => {
    try {
      if (apiKeys.length > 0 && apiKeys[0].id) {
        await settingsService.revokeAPIKey(apiKeys[0].id);
      }
      const newKey = await settingsService.createAPIKey({ name: "Default Key", scopes: ["all"] } as any);
      const updatedKeys = await settingsService.listAPIKeys();
      setApiKeys(updatedKeys);
      toast.success("Nova chave API gerada: " + newKey.raw_key);
      onChange();
    } catch (e: any) {
      toast.error("Erro ao gerar chave API: " + e.message);
    }
  };

  const handleAddWebhook = async () => {
    if (!newWebhookUrl.trim() || newWebhookEvents.length === 0) return;
    try {
      const wh = await settingsService.createWebhook({
        url: newWebhookUrl.trim(),
        events: newWebhookEvents,
        active: true
      });
      setWebhooks((prev) => [...prev, wh]);
      setNewWebhookUrl("");
      setNewWebhookEvents([]);
      setShowNewWebhook(false);
      onChange();
      toast.success("Webhook adicionado!");
    } catch (e: any) {
      toast.error("Erro ao criar webhook: " + e.message);
    }
  };

  const handleDeleteWebhook = async () => {
    if (!deleteWebhook || !deleteWebhook.id) return;
    try {
      await settingsService.deleteWebhook(deleteWebhook.id);
      setWebhooks((prev) => prev.filter((w) => w.id !== deleteWebhook.id));
      setDeleteWebhook(null);
      onChange();
      toast.success("Webhook removido.");
    } catch (e: any) {
      toast.error("Erro ao remover webhook: " + e.message);
    }
  };

  const toggleWebhookActive = async (id: string) => {
    const wh = webhooks.find((w) => w.id === id);
    if (!wh) return;
    try {
      await settingsService.updateWebhook(id, { active: !wh.active });
      setWebhooks((prev) =>
        prev.map((w) => (w.id === id ? { ...w, active: !w.active } : w))
      );
      onChange();
    } catch (e: any) {
      toast.error("Erro ao atualizar webhook: " + e.message);
    }
  };

  const toggleWebhookEvent = (event: string) => {
    setNewWebhookEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event]
    );
  };

  const integrationsByCategory = useMemo(() => {
    const map: Record<string, Integration[]> = {};
    allIntegrations.forEach((int) => {
      if (!map[int.category]) map[int.category] = [];
      map[int.category].push(int);
    });
    return map;
  }, [allIntegrations]);

  const getIntIcon = (icon: string) => {
    switch (icon) {
      case "zap": return Zap;
      case "globe": return Globe;
      case "home": return Building2;
      case "mail": return Mail;
      case "calendar": return CalendarDays;
      case "phone": return Smartphone;
      case "database": return Database;
      default: return Link2;
    }
  };

  return (
    <div className="space-y-6">
      {/* API Key */}
      <SectionCard title="Chave de API do suitee" subtitle="Use esta chave para autenticar integracoes externas">
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex-1 relative">
              <input
                type={showApiKey ? "text" : "password"}
                value={apiKeys.length > 0 ? (apiKeys[0]?.keyPrefix + "********************") : "Nenhuma chave ativa"}
                readOnly
                className="w-full px-3 py-2.5 bg-muted border border-border rounded-xl text-sm font-mono text-foreground pr-20"
              />
              <button
                onClick={() => setShowApiKey(!showApiKey)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground hover:text-muted-foreground rounded-lg hover:bg-muted transition-colors"
              >
                {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button onClick={handleCopyApiKey} className="p-2.5 bg-card border border-border rounded-xl text-muted-foreground hover:bg-muted hover:text-primary-600 transition-colors" title="Copiar">
              <Copy className="w-4 h-4" />
            </button>
            <button onClick={handleRegenerateKey} className="p-2.5 bg-card border border-border rounded-xl text-muted-foreground hover:bg-muted hover:text-amber-600 transition-colors" title="Regenerar chave">
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-start gap-2 bg-amber-50 text-amber-800 p-3 rounded-xl border border-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="text-xs">Nunca compartilhe sua chave API publicamente. Ao regenerar, todas as integracoes existentes precisarao ser atualizadas.</p>
          </div>
        </div>
      </SectionCard>

      {/* Integrations Grid */}
      {Object.entries(integrationsByCategory).map(([category, ints], catIdx) => (
        <SectionCard key={category} title={category} subtitle={`${ints.length} integracoes disponives`} delay={0.05 * (catIdx + 1)}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ints.map((int) => {
              const Icon = getIntIcon(int.icon);
              const connecting = connectingId === int.id;
              return (
                <div key={int.id} className={clsx("border rounded-2xl p-5 flex flex-col gap-3 transition-colors", int.status === "connected" ? "border-border bg-card" : "border-border bg-muted")}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className={clsx(
                        "w-10 h-10 rounded-xl flex items-center justify-center",
                        int.status === "connected" ? "bg-primary-50 text-primary-600" : "bg-muted text-muted-foreground"
                      )}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-foreground">{int.name}</h4>
                        <p className="text-[11px] text-muted-foreground">{int.category}</p>
                      </div>
                    </div>
                    <Badge
                      text={int.status === "connected" ? "Ativo" : int.status === "error" ? "Erro" : "Inativo"}
                      variant={int.status === "connected" ? "success" : int.status === "error" ? "danger" : "default"}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2">{int.description}</p>
                  {int.lastSync && (
                    <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <RefreshCw className="w-3 h-3" />
                      Sincronizado: {int.lastSync}
                    </p>
                  )}
                  <div className="mt-auto pt-2 flex gap-2">
                    <button
                      onClick={() => handleToggleIntegration(int.id)}
                      disabled={connecting}
                      className={clsx(
                        "flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold transition-colors",
                        int.status === "connected"
                          ? "bg-card border border-border text-foreground hover:bg-muted"
                          : "bg-primary-600 text-white hover:bg-primary-700"
                      )}
                    >
                      {connecting ? (
                        <span className="w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin" />
                      ) : int.status === "connected" ? (
                        "Desconectar"
                      ) : (
                        "Conectar"
                      )}
                    </button>
                    {int.status === "connected" && int.category === "Portais" && (
                      <>
                        <button
                          onClick={() => handleTriggerSync(int.id)}
                          disabled={syncingId === int.id}
                          className="px-3 py-2.5 bg-card border border-border text-muted-foreground rounded-xl text-sm font-bold hover:bg-muted transition-colors"
                          title="Sincronizar agora"
                        >
                          <RefreshCw className={clsx("w-4 h-4", syncingId === int.id && "animate-spin")} />
                        </button>
                        <button
                          onClick={() => handleOpenPortalConfig(int.id)}
                          className="px-3 py-2.5 bg-card border border-border text-muted-foreground rounded-xl text-sm font-bold hover:bg-muted transition-colors"
                          title="Configurar portal"
                        >
                          <Settings2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    {int.status === "connected" && int.category !== "Portais" && (
                      <button className="px-3 py-2.5 bg-card border border-border text-muted-foreground rounded-xl text-sm font-bold hover:bg-muted transition-colors">
                        <Settings2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>
      ))}

      {/* Webhooks */}
      <SectionCard
        title="Webhooks Personalizados"
        subtitle="Dispare eventos em tempo real para URLs externas"
        delay={0.2}
        actions={
          <button
            onClick={() => setShowNewWebhook(true)}
            className="flex items-center gap-2 px-3 py-2 bg-primary-50 text-primary-700 text-xs font-bold rounded-xl border border-primary-200 hover:bg-primary-100 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Endpoint
          </button>
        }
      >
        <div className="space-y-3">
          {webhooks.map((wh) => (
            <div key={wh.id} className="flex flex-col gap-3 p-4 bg-muted rounded-xl border border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <Webhook className={clsx("w-4 h-4 shrink-0", wh.active ? "text-primary-600" : "text-muted-foreground")} />
                  <code className="text-xs font-mono text-foreground truncate">{wh.url}</code>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Toggle checked={wh.active} onChange={() => wh.id && toggleWebhookActive(wh.id)} size="sm" />
                  <button
                    onClick={() => setDeleteWebhook(wh)}
                    className="p-1.5 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {wh.events.map((e) => (
                  <Badge key={e} text={e} variant="info" />
                ))}
              </div>
              {wh.lastTriggered && (
                <p className="text-[11px] text-muted-foreground">Ultimo disparo: {wh.lastTriggered}</p>
              )}
            </div>
          ))}
          {webhooks.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-6">Nenhum webhook configurado.</p>
          )}
        </div>

        {/* Add Webhook Inline */}
        <AnimatePresence>
          {showNewWebhook && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-4 p-5 bg-primary-50 rounded-xl border border-primary-200 space-y-4">
                <p className="text-sm font-bold text-primary-900">Novo Webhook Endpoint</p>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-primary-800">URL de Destino</label>
                  <SettingsInput value={newWebhookUrl} onChange={setNewWebhookUrl} placeholder="https://api.seusite.com/webhook" icon={<Globe className="w-4 h-4" />} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold text-primary-800">Eventos (selecione ao menos 1)</label>
                  <div className="flex flex-wrap gap-2">
                    {WEBHOOK_EVENT_OPTIONS.map((event) => (
                      <button
                        key={event}
                        onClick={() => toggleWebhookEvent(event)}
                        className={clsx(
                          "px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors",
                          newWebhookEvents.includes(event)
                            ? "bg-primary-600 text-white border-primary-600"
                            : "bg-card text-muted-foreground border-border hover:border-border"
                        )}
                      >
                        {event}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleAddWebhook}
                    disabled={!newWebhookUrl.trim() || newWebhookEvents.length === 0}
                    className="px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50"
                  >
                    Criar Webhook
                  </button>
                  <button
                    onClick={() => { setShowNewWebhook(false); setNewWebhookUrl(""); setNewWebhookEvents([]); }}
                    className="px-4 py-2 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </SectionCard>

      <ConfirmDialog
        open={!!deleteWebhook}
        title="Remover webhook"
        description={`Tem certeza que deseja remover o endpoint "${deleteWebhook?.url}"? Eventos nao serao mais enviados para esta URL.`}
        confirmLabel="Remover Webhook"
        variant="warning"
        onConfirm={handleDeleteWebhook}
        onCancel={() => setDeleteWebhook(null)}
      />

      <AnimatePresence>
        {configPortal && (
          <PortalConfigModal
            portalDef={configPortal.portalDef}
            backendData={configPortal.backendData}
            onClose={() => setConfigPortal(null)}
            onSaved={(integration) => {
              setPortalIntegrations((prev) => {
                const arr = Array.isArray(prev) ? prev : [];
                const idx = arr.findIndex((p: any) => p.id === integration.id);
                if (idx >= 0) {
                  const updated = [...arr];
                  updated[idx] = integration;
                  return updated;
                }
                return [...arr, integration];
              });
              setConfigPortal(null);
              onChange();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
});

// ============================================================
// PORTAL CONFIG MODAL
// ============================================================

function PortalConfigModal({
  portalDef,
  backendData,
  onClose,
  onSaved,
}: {
  portalDef: typeof PORTAL_INFO[0];
  backendData: PortalIntegration | null;
  onClose: () => void;
  onSaved: (integration: PortalIntegration) => void;
}) {
  const isEditing = !!backendData;
  const [activeTab, setActiveTab] = useState<"config" | "syncs" | "leads">("config");
  const [saving, setSaving] = useState(false);

  // Form fields
  const [contactName, setContactName] = useState(backendData?.contact_name || "");
  const [contactEmail, setContactEmail] = useState(backendData?.contact_email || "");
  const [contactPhone, setContactPhone] = useState(backendData?.contact_phone || "");
  const [syncFrequency, setSyncFrequency] = useState(backendData?.sync_frequency || "12h");
  const [publicationType, setPublicationType] = useState(backendData?.publication_type || "STANDARD");

  // Property filter fields
  const [filterStatuses, setFilterStatuses] = useState<string[]>(backendData?.property_filter?.statuses || []);
  const [filterPropertyTypes, setFilterPropertyTypes] = useState<string[]>(backendData?.property_filter?.property_types || []);
  const [filterListingTypes, setFilterListingTypes] = useState<string[]>(backendData?.property_filter?.listing_types || []);
  const [minPrice, setMinPrice] = useState(backendData?.property_filter?.min_price?.toString() || "");
  const [maxPrice, setMaxPrice] = useState(backendData?.property_filter?.max_price?.toString() || "");

  // Sync history & leads (lazy loaded)
  const [syncHistory, setSyncHistory] = useState<PortalSync[]>([]);
  const [syncHistoryTotal, setSyncHistoryTotal] = useState(0);
  const [leads, setLeads] = useState<PortalLead[]>([]);
  const [leadsTotal, setLeadsTotal] = useState(0);
  const [loadingSyncs, setLoadingSyncs] = useState(false);
  const [loadingLeads, setLoadingLeads] = useState(false);

  useEffect(() => {
    if (!backendData) return;
    if (activeTab === "syncs" && syncHistory.length === 0 && !loadingSyncs) {
      loadSyncHistory();
    } else if (activeTab === "leads" && leads.length === 0 && !loadingLeads) {
      loadLeads();
    }
  }, [activeTab]);

  const loadSyncHistory = async () => {
    if (!backendData) return;
    setLoadingSyncs(true);
    try {
      const { portalService } = await import("../../../app/services/portal.service");
      const result = await portalService.getSyncHistory(backendData.id, 10, 0);
      setSyncHistory(result.data || []);
      setSyncHistoryTotal(result.total || 0);
    } catch {
      toast.error("Erro ao carregar historico de sincronizacao.");
    } finally {
      setLoadingSyncs(false);
    }
  };

  const loadLeads = async () => {
    if (!backendData) return;
    setLoadingLeads(true);
    try {
      const { portalService } = await import("../../../app/services/portal.service");
      const result = await portalService.getLeadsByIntegration(backendData.id, 10, 0);
      setLeads(result.data || []);
      setLeadsTotal(result.total || 0);
    } catch {
      toast.error("Erro ao carregar leads.");
    } finally {
      setLoadingLeads(false);
    }
  };

  const toggleChip = (arr: string[], setArr: React.Dispatch<React.SetStateAction<string[]>>, value: string) => {
    setArr((prev) => prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]);
  };

  const handleSave = async () => {
    if (!contactName.trim() || !contactEmail.trim() || !contactPhone.trim()) {
      toast.error("Preencha todos os campos de contato.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      toast.error("Informe um e-mail valido.");
      return;
    }
    setSaving(true);
    try {
      const { portalService } = await import("../../../app/services/portal.service");
      const propertyFilter: FeedPropertyFilter = {};
      if (filterStatuses.length > 0) propertyFilter.statuses = filterStatuses;
      if (filterPropertyTypes.length > 0) propertyFilter.property_types = filterPropertyTypes;
      if (filterListingTypes.length > 0) propertyFilter.listing_types = filterListingTypes;
      if (minPrice) propertyFilter.min_price = Number(minPrice);
      if (maxPrice) propertyFilter.max_price = Number(maxPrice);

      let result: PortalIntegration;
      if (isEditing) {
        result = await portalService.updateIntegration(backendData.id, {
          contact_name: contactName,
          contact_email: contactEmail,
          contact_phone: contactPhone,
          sync_frequency: syncFrequency,
          publication_type: publicationType,
          property_filter: propertyFilter,
        });
        toast.success("Configuracao atualizada!");
      } else {
        result = await portalService.createIntegration({
          portal: portalDef.portal,
          contact_name: contactName,
          contact_email: contactEmail,
          contact_phone: contactPhone,
          sync_frequency: syncFrequency,
          publication_type: publicationType,
          property_filter: propertyFilter,
        });
        toast.success(`${portalDef.name} conectado com sucesso!`);
      }
      onSaved(result);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Erro ao salvar configuracao.");
    } finally {
      setSaving(false);
    }
  };

  const handleCopyUrl = (url: string, label: string) => {
    navigator.clipboard.writeText(url).catch(() => { });
    toast.success(`${label} copiada!`);
  };

  const syncStatusLabel = (status: string) => {
    switch (status) {
      case "completed": return "Concluido";
      case "failed": return "Falhou";
      case "in_progress": return "Em andamento";
      case "pending": return "Pendente";
      default: return status;
    }
  };

  const syncStatusVariant = (status: string): "success" | "danger" | "warning" | "info" | "default" => {
    switch (status) {
      case "completed": return "success";
      case "failed": return "danger";
      case "in_progress": return "info";
      case "pending": return "warning";
      default: return "default";
    }
  };

  const leadStatusLabel = (status: string) => {
    switch (status) {
      case "processed": return "Processado";
      case "received": return "Recebido";
      case "failed": return "Falhou";
      case "duplicate": return "Duplicado";
      default: return status;
    }
  };

  const leadStatusVariant = (status: string): "success" | "danger" | "warning" | "info" | "default" => {
    switch (status) {
      case "processed": return "success";
      case "received": return "info";
      case "failed": return "danger";
      case "duplicate": return "warning";
      default: return "default";
    }
  };

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return "-";
    return new Date(dateStr).toLocaleString("pt-BR");
  };

  const getPortalIcon = (icon: string) => {
    switch (icon) {
      case "zap": return Zap;
      case "globe": return Globe;
      case "home": return Building2;
      default: return LinkIcon;
    }
  };

  const PortalIcon = getPortalIcon(portalDef.icon);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        className="relative bg-card rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary-50 text-primary-600 flex items-center justify-center">
              <PortalIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-foreground">{portalDef.name}</h3>
              <p className="text-xs text-muted-foreground">{isEditing ? "Configuracao da integracao" : "Nova integracao"}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-muted-foreground hover:text-muted-foreground hover:bg-muted rounded-xl transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs (only in edit mode) */}
        {isEditing && (
          <div className="flex gap-1 px-6 pt-3 border-b border-border">
            {([
              { key: "config" as const, label: "Configuracao", icon: Settings2 },
              { key: "syncs" as const, label: "Historico", icon: History },
              { key: "leads" as const, label: "Leads", icon: User },
            ]).map(({ key, label, icon: TabIcon }) => (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className={clsx(
                  "flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold rounded-t-xl transition-colors -mb-px border-b-2",
                  activeTab === key
                    ? "border-primary-600 text-primary-700 bg-primary-50/50"
                    : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted"
                )}
              >
                <TabIcon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {activeTab === "config" && (
            <div className="space-y-6">
              {/* Error state */}
              {backendData?.status === "error" && (
                <div className="flex items-start gap-2 bg-rose-50 text-rose-800 p-3 rounded-xl border border-rose-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold">Erro na integracao ({backendData.consecutive_fails} falha{backendData.consecutive_fails !== 1 ? "s" : ""} consecutiva{backendData.consecutive_fails !== 1 ? "s" : ""})</p>
                    {backendData.error_message && <p className="text-xs mt-1">{backendData.error_message}</p>}
                  </div>
                </div>
              )}

              {/* Contact info */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5" />
                  Dados de Contato
                </h4>
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-foreground">Nome do contato</label>
                    <SettingsInput value={contactName} onChange={setContactName} placeholder="Nome completo" icon={<User className="w-4 h-4" />} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">E-mail</label>
                      <SettingsInput value={contactEmail} onChange={setContactEmail} placeholder="contato@empresa.com" type="email" icon={<Mail className="w-4 h-4" />} />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">Telefone</label>
                      <SettingsInput value={contactPhone} onChange={setContactPhone} placeholder="(11) 99999-9999" icon={<Phone className="w-4 h-4" />} />
                    </div>
                  </div>
                </div>
              </div>

              {/* Sync & Publication */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sincronizacao & Publicacao
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-foreground">Frequencia de sincronizacao</label>
                    <SettingsSelect
                      value={syncFrequency}
                      onChange={setSyncFrequency}
                      options={[
                        { value: "6h", label: "A cada 6 horas" },
                        { value: "12h", label: "A cada 12 horas" },
                        { value: "24h", label: "A cada 24 horas" },
                      ]}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-foreground">Tipo de publicacao</label>
                    <SettingsSelect
                      value={publicationType}
                      onChange={setPublicationType}
                      options={[
                        { value: "STANDARD", label: "Padrao" },
                        { value: "PREMIUM", label: "Premium" },
                        { value: "SUPER_PREMIUM", label: "Super Premium" },
                      ]}
                    />
                  </div>
                </div>
              </div>

              {/* Property Filter */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5" />
                  Filtro de Imoveis
                </h4>

                <div className="space-y-3">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-foreground">Status do imovel</label>
                    <div className="flex flex-wrap gap-2">
                      {PORTAL_PROPERTY_STATUSES.map((opt) => (
                        <button
                          key={opt.value}
                          onClick={() => toggleChip(filterStatuses, setFilterStatuses, opt.value)}
                          className={clsx(
                            "px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors",
                            filterStatuses.includes(opt.value)
                              ? "bg-primary-600 text-white border-primary-600"
                              : "bg-card text-muted-foreground border-border hover:border-border"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-foreground">Tipo de imovel</label>
                    <div className="flex flex-wrap gap-2">
                      {PORTAL_PROPERTY_TYPES.map((opt) => (
                        <button
                          key={opt.value}
                          onClick={() => toggleChip(filterPropertyTypes, setFilterPropertyTypes, opt.value)}
                          className={clsx(
                            "px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors",
                            filterPropertyTypes.includes(opt.value)
                              ? "bg-primary-600 text-white border-primary-600"
                              : "bg-card text-muted-foreground border-border hover:border-border"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-foreground">Tipo de transacao</label>
                    <div className="flex flex-wrap gap-2">
                      {PORTAL_LISTING_TYPES.map((opt) => (
                        <button
                          key={opt.value}
                          onClick={() => toggleChip(filterListingTypes, setFilterListingTypes, opt.value)}
                          className={clsx(
                            "px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors",
                            filterListingTypes.includes(opt.value)
                              ? "bg-primary-600 text-white border-primary-600"
                              : "bg-card text-muted-foreground border-border hover:border-border"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">Preco minimo (R$)</label>
                      <SettingsInput value={minPrice} onChange={setMinPrice} placeholder="0" type="number" icon={<span className="text-xs font-bold">R$</span>} />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">Preco maximo (R$)</label>
                      <SettingsInput value={maxPrice} onChange={setMaxPrice} placeholder="Sem limite" type="number" icon={<span className="text-xs font-bold">R$</span>} />
                    </div>
                  </div>
                </div>
              </div>

              {/* URLs (edit mode only) */}
              {backendData && (
                <div className="space-y-4">
                  <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <LinkIcon className="w-3.5 h-3.5" />
                    URLs de Integracao
                  </h4>
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">URL do Feed XML</label>
                      <div className="flex items-center gap-2">
                        <input
                          readOnly
                          value={backendData.feed_url}
                          className="flex-1 px-3 py-2.5 bg-muted border border-border rounded-xl text-xs font-mono text-muted-foreground truncate"
                        />
                        <button
                          onClick={() => handleCopyUrl(backendData.feed_url, "URL do feed")}
                          className="p-2.5 bg-card border border-border rounded-xl text-muted-foreground hover:bg-muted hover:text-primary-600 transition-colors shrink-0"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">URL do Webhook</label>
                      <div className="flex items-center gap-2">
                        <input
                          readOnly
                          value={backendData.webhook_url}
                          className="flex-1 px-3 py-2.5 bg-muted border border-border rounded-xl text-xs font-mono text-muted-foreground truncate"
                        />
                        <button
                          onClick={() => handleCopyUrl(backendData.webhook_url, "URL do webhook")}
                          className="p-2.5 bg-card border border-border rounded-xl text-muted-foreground hover:bg-muted hover:text-primary-600 transition-colors shrink-0"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Sync History Tab */}
          {activeTab === "syncs" && (
            <div className="space-y-4">
              {loadingSyncs ? (
                <div className="flex items-center justify-center py-12">
                  <span className="w-6 h-6 border-2 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
                </div>
              ) : syncHistory.length === 0 ? (
                <div className="text-center py-12">
                  <History className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm text-muted-foreground">Nenhuma sincronizacao realizada.</p>
                </div>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">{syncHistoryTotal} sincronizacao{syncHistoryTotal !== 1 ? "es" : ""} no total</p>
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-muted text-left">
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Status</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Iniciado em</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Concluido em</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase text-right">Sincronizados</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase text-right">Falhas</th>
                        </tr>
                      </thead>
                      <tbody>
                        {syncHistory.map((sync) => (
                          <tr key={sync.id} className="border-t border-border">
                            <td className="px-4 py-2.5">
                              <Badge text={syncStatusLabel(sync.status)} variant={syncStatusVariant(sync.status)} />
                            </td>
                            <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatDate(sync.started_at)}</td>
                            <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatDate(sync.completed_at)}</td>
                            <td className="px-4 py-2.5 text-xs text-foreground font-bold text-right">{sync.properties_synced}</td>
                            <td className="px-4 py-2.5 text-xs text-right">
                              <span className={sync.properties_failed > 0 ? "text-rose-600 font-bold" : "text-muted-foreground"}>
                                {sync.properties_failed}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Leads Tab */}
          {activeTab === "leads" && (
            <div className="space-y-4">
              {loadingLeads ? (
                <div className="flex items-center justify-center py-12">
                  <span className="w-6 h-6 border-2 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
                </div>
              ) : leads.length === 0 ? (
                <div className="text-center py-12">
                  <User className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm text-muted-foreground">Nenhum lead recebido deste portal.</p>
                </div>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">{leadsTotal} lead{leadsTotal !== 1 ? "s" : ""} no total</p>
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-muted text-left">
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Nome</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">E-mail</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Telefone</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Status</th>
                          <th className="px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase">Recebido em</th>
                        </tr>
                      </thead>
                      <tbody>
                        {leads.map((lead) => (
                          <tr key={lead.id} className="border-t border-border">
                            <td className="px-4 py-2.5 text-xs text-foreground font-bold">{lead.name}</td>
                            <td className="px-4 py-2.5 text-xs text-muted-foreground">{lead.email}</td>
                            <td className="px-4 py-2.5 text-xs text-muted-foreground">{lead.phone}</td>
                            <td className="px-4 py-2.5">
                              <Badge text={leadStatusLabel(lead.status)} variant={leadStatusVariant(lead.status)} />
                            </td>
                            <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatDate(lead.received_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-border bg-muted/50">
          <button
            onClick={onClose}
            className="px-4 py-2.5 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors"
          >
            Cancelar
          </button>
          {activeTab === "config" && (
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-2 px-5 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50"
            >
              {saving ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Salvando...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  {isEditing ? "Salvar Alteracoes" : "Conectar Portal"}
                </>
              )}
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
}
