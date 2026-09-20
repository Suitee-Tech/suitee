import { useState, useMemo, useEffect, forwardRef, useImperativeHandle } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Plus, Trash2, Check, Pencil, ChevronRight } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import {
  FUNCTIONAL_ROLES,
  ROLE_LABELS,
  PERMISSION_CATALOG,
  DEFAULT_MATRIX,
  type FunctionalRole,
} from "../../../lib/permissions/catalog";
import { useAgentsContext } from "../../context/AgentsContext";
import { useIsMobile } from "../../ui/use-mobile";
import { Button } from "../../ui/button";
import { settingsService, type CustomRole } from "../../services/settings.service";
import { SectionCard, SettingsInput, SettingsSelect, Badge, type TabRef } from "./_shared";
import { COLOR_PRESETS } from "./_constants";

export const PermissionsTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const isMobile = useIsMobile();
  const { refreshBrokers } = useAgentsContext();
  const [permissions, setPermissions] = useState<Record<string, Record<FunctionalRole, boolean>>>(DEFAULT_MATRIX);
  const [defaultRole, setDefaultRole] = useState<string>("corretor");
  const [mobileRole, setMobileRole] = useState<FunctionalRole>("corretor");
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([]);
  const [showAddRole, setShowAddRole] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleBase, setNewRoleBase] = useState("corretor");
  const [expandedModule, setExpandedModule] = useState<string | null>(null);
  const [deleteRole, setDeleteRole] = useState<CustomRole | null>(null);
  // A6/P0.2: a tela NÃO pode salvar antes de saber o que o servidor tem.
  // Antes, o estado iniciava em DEFAULT_MATRIX e a carga era `.catch(console.error)`;
  // uma falha transitória no GET + "Salvar" persistia a matriz inteira de
  // defaults — que, com os catálogos divergentes, ESCALAVA privilégios (ex.:
  // `cliente` ganhava `documents:write`). Agora o save é recusado até a carga
  // concluir com sucesso, e o motivo fica visível para o operador.
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    settingsService
      .getPermissions()
      .then((apiSettings) => {
        if (apiSettings.permissions && apiSettings.permissions.length > 0) {
          const matrix = { ...DEFAULT_MATRIX };
          apiSettings.permissions.forEach((p) => {
            if (matrix[p.id]) {
              matrix[p.id] = { ...matrix[p.id], ...p.roles } as Record<FunctionalRole, boolean>;
            }
          });
          setPermissions(matrix);
        }
        if (apiSettings.defaultRole) {
          setDefaultRole(apiSettings.defaultRole);
        }
        if (apiSettings.customRoles) {
          setCustomRoles(apiSettings.customRoles);
        }
        setLoadState("ready");
      })
      .catch((error) => {
        console.error(error);
        setLoadState("failed");
      });
  }, []);

  useImperativeHandle(ref, () => ({
    save: async () => {
      if (loadState !== "ready") {
        throw new Error(
          loadState === "failed"
            ? "Não foi possível carregar a matriz de permissões do servidor. Recarregue a página antes de salvar — salvar agora sobrescreveria a configuração atual com os padrões."
            : "A matriz de permissões ainda está carregando. Aguarde e tente novamente.",
        );
      }
      await settingsService.updatePermissions({
        defaultRole,
        permissions: PERMISSION_CATALOG.map((p) => ({
          id: p.id,
          label: p.label,
          module: p.module,
          roles: permissions[p.id],
        })),
        customRoles: customRoles,
      });
      refreshBrokers().catch(() => {});
    },
  }));

  const modules = useMemo(() => [...new Set(PERMISSION_CATALOG.map((p) => p.module))], []);

  const togglePermission = (id: string, role: FunctionalRole) => {
    setPermissions((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        [role]: !prev[id][role],
      },
    }));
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
      {loadState !== "ready" && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-300"
        >
          {loadState === "failed"
            ? "Não foi possível carregar a matriz de permissões deste tenant. Salvar está bloqueado para não sobrescrever a configuração atual com os padrões — recarregue a página."
            : "Carregando a matriz de permissões do servidor..."}
        </div>
      )}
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
                onChange={(v) => {
                  setDefaultRole(v);
                  onChange();
                }}
                options={FUNCTIONAL_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
              />
            </div>
          </div>

          <div className="space-y-3">
            {modules.map((module) => {
              const expanded = expandedModule === module || expandedModule === null;
              const modulePerms = PERMISSION_CATALOG.filter((p) => p.module === module);
              return (
                <div key={module} className="border border-border rounded-xl overflow-hidden">
                  <button
                    onClick={() => setExpandedModule(expandedModule === module ? null : module)}
                    className="w-full flex items-center justify-between px-4 py-3 bg-muted hover:bg-muted transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <ChevronRight
                        className={clsx("w-4 h-4 text-muted-foreground transition-transform", expanded && "rotate-90")}
                      />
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
                        className={clsx("overflow-hidden", !isMobile && "overflow-x-auto")}
                      >
                        {isMobile ? (
                          <div className="p-4 space-y-3">
                            <div className="flex items-center justify-between gap-3">
                              <div className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                                Editar perfil
                              </div>
                              <div className="w-44">
                                <SettingsSelect
                                  value={mobileRole}
                                  onChange={(v) => setMobileRole(v as FunctionalRole)}
                                  options={FUNCTIONAL_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
                                />
                              </div>
                            </div>
                            <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                              {modulePerms.map((perm) => (
                                <div
                                  key={perm.id}
                                  className="flex items-center justify-between gap-3 p-3 bg-muted/40 rounded-xl border border-border"
                                >
                                  <div className="text-sm font-medium text-foreground min-w-0">{perm.label}</div>
                                  <button onClick={() => togglePermission(perm.id, mobileRole)} className="shrink-0">
                                    <div
                                      className={clsx(
                                        "w-6 h-6 rounded-md flex items-center justify-center transition-colors",
                                        permissions[perm.id]?.[mobileRole]
                                          ? "bg-status-ok text-white"
                                          : "bg-muted text-muted-foreground/60 hover:bg-muted",
                                      )}
                                    >
                                      {permissions[perm.id]?.[mobileRole] && <Check className="w-3.5 h-3.5" />}
                                    </div>
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <table className="w-full text-sm min-w-[800px]">
                            <thead>
                              <tr className="border-b border-border bg-card">
                                <th className="text-left px-4 py-2.5 text-[11px] font-bold text-muted-foreground uppercase tracking-wider sticky left-0 bg-card z-10">
                                  Permissao
                                </th>
                                {FUNCTIONAL_ROLES.map((role) => (
                                  <th
                                    key={role}
                                    className="px-3 py-2.5 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-wider min-w-[100px]"
                                  >
                                    {ROLE_LABELS[role]}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                              {modulePerms.map((perm) => (
                                <tr key={perm.id} className="hover:bg-muted/50 transition-colors">
                                  <td className="px-4 py-3 text-foreground text-sm sticky left-0 bg-card/90 backdrop-blur-sm z-10">
                                    {perm.label}
                                  </td>
                                  {FUNCTIONAL_ROLES.map((role) => (
                                    <td key={role} className="px-3 py-3 text-center">
                                      <button onClick={() => togglePermission(perm.id, role)} className="mx-auto flex justify-center">
                                        <div
                                          className={clsx(
                                            "w-5 h-5 rounded-md flex items-center justify-center transition-colors",
                                            permissions[perm.id]?.[role]
                                              ? "bg-status-ok text-white"
                                              : "bg-muted text-muted-foreground/60 hover:bg-muted",
                                          )}
                                        >
                                          {permissions[perm.id]?.[role] && <Check className="w-3 h-3" />}
                                        </div>
                                      </button>
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Perfis Personalizados"
        subtitle="Crie perfis adicionais baseados nos perfis padrao"
        delay={0.05}
        actions={
          <Button
            onClick={() => setShowAddRole(true)}
            variant="outline"
            size="sm"
            className="border-primary/30 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary"
          >
            <Plus className="w-3.5 h-3.5" />
            Novo Perfil
          </Button>
        }
      >
        <div className="space-y-3">
          {customRoles.map((role) => (
            <div key={role.id} className="flex items-center justify-between p-4 bg-muted rounded-xl border border-border">
              <div className="flex items-center gap-3">
                <div className="w-3 h-3 rounded-full" style={{ backgroundColor: role.color }} />
                <div>
                  <p className="text-sm font-bold text-foreground">{role.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    Baseado em: {ROLE_LABELS[role.baseRole as FunctionalRole] || role.baseRole}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 text-muted-foreground hover:text-primary-600 hover:bg-primary-50"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setDeleteRole(role)}
                  className="size-8 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          ))}
          {customRoles.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-6">Nenhum perfil personalizado criado.</p>
          )}
        </div>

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
                    options={FUNCTIONAL_ROLES.map((role) => ({ value: role, label: `Baseado em: ${ROLE_LABELS[role]}` }))}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Button onClick={handleAddRole} disabled={!newRoleName.trim()}>
                    Criar Perfil
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setShowAddRole(false);
                      setNewRoleName("");
                    }}
                  >
                    Cancelar
                  </Button>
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
