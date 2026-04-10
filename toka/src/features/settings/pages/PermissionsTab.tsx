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

export const PermissionsTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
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

