import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Save } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { useBlocker, useSearchParams } from "react-router";
import { useAuth } from "../context/AuthContext";
import { usePermissionsContext } from "../context/PermissionsContext";
import { Button } from "../ui/button";
import { PageHeader } from "../ui/page-header";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { TABS, SETTINGS_TAB_GROUPS, type SettingsTab } from "./Settings/_constants";
import { type TabRef } from "./Settings/_shared";
import { ProfileTab } from "./Settings/ProfileTab";
import { CompanyTab } from "./Settings/CompanyTab";
import { AppearanceTab } from "./Settings/AppearanceTab";
import { PermissionsTab } from "./Settings/PermissionsTab";
import { NotificationsTab } from "./Settings/NotificationsTab";
import { IntegrationsTab } from "./Settings/IntegrationsTab";
import { CommissionTab } from "./Settings/CommissionTab";
import { AnalysisRulesTab } from "./Settings/AnalysisRulesTab";
import { GeneralTab } from "./Settings/GeneralTab";

export { type TabRef } from "./Settings/_shared";

function resolveSettingsTabFromQuery(raw: string | null): SettingsTab | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "team" || normalized === "equipe") return "company";
  if (normalized === "sale" || normalized === "venda" || normalized === "compra-e-venda") return "analysis_sale";
  if (normalized === "rent" || normalized === "locacao" || normalized === "aluguel") return "analysis_rent";
  const match = TABS.find((t) => t.id === normalized);
  return match ? match.id : null;
}

export function Settings() {
  const { refreshUserData, user } = useAuth();
  const { can } = usePermissionsContext();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    return resolveSettingsTabFromQuery(searchParams.get("section") ?? searchParams.get("tab")) ?? "profile";
  });

  useEffect(() => {
    const fromQuery = resolveSettingsTabFromQuery(searchParams.get("section") ?? searchParams.get("tab"));
    if (fromQuery) setActiveTab(fromQuery);
  }, [searchParams]);
  const [isSaving, setIsSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [pendingTab, setPendingTab] = useState<SettingsTab | null>(null);
  const blocker = useBlocker(hasChanges);
  const tabRef = useRef<TabRef>(null);

  const filteredTabs = useMemo(() => {
    return TABS.filter((tab) => {
      if (user?.permission === "owner" || user?.permission === "admin") return true;
      return !tab.permission || can(tab.permission);
    });
  }, [can, user?.permission]);

  useEffect(() => {
    if (!filteredTabs.find((t) => t.id === activeTab)) {
      setActiveTab(filteredTabs[0]?.id || "profile");
    }
  }, [filteredTabs, activeTab]);

  const markChanged = useCallback(() => setHasChanges(true), []);
  const clearChanged = useCallback(() => setHasChanges(false), []);

  // Trocar de aba desmonta a aba ativa. Sem esta guarda, a edição local era
  // descartada e o botão "Salvar" continuava habilitado, dando a impressão de
  // que o trabalho tinha sido salvo. A troca só acontece depois de uma decisão
  // explícita ou quando não há alterações pendentes.
  const requestTabChange = useCallback(
    (next: SettingsTab) => {
      if (next === activeTab || isSaving) return;
      if (hasChanges) {
        setPendingTab(next);
        return;
      }
      setActiveTab(next);
    },
    [activeTab, hasChanges, isSaving],
  );

  const discardAndSwitch = useCallback(() => {
    if (!pendingTab) return;
    tabRef.current?.discard?.();
    setActiveTab(pendingTab);
    setHasChanges(false);
    setPendingTab(null);
  }, [pendingTab]);

  useEffect(() => {
    if (!hasChanges) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasChanges]);

  const handleSave = useCallback(async () => {
    if (!tabRef.current) return;
    setIsSaving(true);
    try {
      await tabRef.current.save();
      setHasChanges(false);
      toast.success("Configurações salvas com sucesso!");
      if (
        refreshUserData &&
        (activeTab === "profile" || activeTab === "company" || activeTab === "permissions")
      ) {
        void Promise.resolve(refreshUserData()).catch(() => {});
      }
    } catch (error: any) {
      const status: number | undefined = error?.response?.status;
      const fields: Array<{ field: string; message: string }> | undefined = error?.response?.data?.data?.fields;
      const backendMessage: string | undefined = error?.response?.data?.message;
      const isNetworkError = error?.response === undefined || error?.code === "ERR_NETWORK";

      const fieldLabels: Record<string, string> = {
        name: "Nome Fantasia",
        legal_name: "Razão Social",
        tax_id: "CNPJ",
        email: "E-mail",
        phone: "Telefone",
        "address.street": "Logradouro",
        "address.number": "Número",
        "address.district": "Bairro",
        "address.city": "Cidade",
        "address.state": "Estado",
        "address.zip_code": "CEP",
      };
      const friendly = (raw: string): string => {
        if (/cnpj/i.test(raw)) return "CNPJ inválido. Verifique os dígitos verificadores.";
        if (/email/i.test(raw)) return "E-mail inválido.";
        if (/required/i.test(raw)) return "Campo obrigatório.";
        return raw;
      };

      if (status === 400 && Array.isArray(fields) && fields.length > 0) {
        const first = fields[0];
        const label = fieldLabels[first.field] || first.field;
        toast.error(`${label}: ${friendly(first.message)}`);
      } else if (isNetworkError) {
        toast.error("Sem conexão com o servidor. Verifique sua internet e tente novamente.");
      } else if (status && status >= 500) {
        toast.error("Não conseguimos salvar as configurações agora. Tente novamente em alguns instantes.");
      } else if (status === 403) {
        toast.error(backendMessage || "Você não tem permissão para alterar esta configuração.");
      } else if (status === 400 && backendMessage) {
        toast.error(friendly(backendMessage));
      } else {
        toast.error(error?.message || "Erro ao salvar configurações");
      }
    } finally {
      setIsSaving(false);
    }
  }, [activeTab, refreshUserData]);

  return (
    <div className="h-full flex flex-col bg-muted ">
      <div className="flex-1 overflow-auto p-4 sm:p-6">
        <div className="max-w-7xl mx-auto space-y-6">
          <PageHeader
            title="Configurações"
            description="Gerencie as parametrizações e preferências do seu sistema suitee."
          >
            <div className="flex items-center gap-3">
              {hasChanges && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="px-3 py-1.5 bg-status-warning-soft text-status-warning text-xs font-bold rounded-full border border-status-warning/30"
                >
                  Alterações não salvas
                </motion.span>
              )}
              <Button
                onClick={handleSave}
                loading={isSaving}
                loadingText="Salvando..."
                disabled={!hasChanges}
                className="min-w-[160px]"
              >
                <Save className="w-4 h-4" />
                Salvar Alterações
              </Button>
            </div>
          </PageHeader>

          <div className="flex flex-col md:flex-row gap-5 items-start">
            <nav aria-label="Seções de configurações" className="flex flex-row md:flex-col gap-3 w-full md:w-60 shrink-0 overflow-x-auto md:overflow-visible scrollbar-none pb-2 md:pb-0 border-b md:border-b-0 border-border">
              {SETTINGS_TAB_GROUPS.map((group, groupIndex) => {
                const groupTabs = filteredTabs.filter((tab) => tab.group === group.id);
                if (groupTabs.length === 0) return null;
                return (
                  <div
                    key={group.id}
                    className={clsx(
                      "flex flex-row md:flex-col gap-1 shrink-0 md:shrink md:w-full",
                      groupIndex > 0 && "border-l border-border pl-3 md:border-l-0 md:pl-0",
                    )}
                  >
                    <span className="hidden md:block px-4 pt-1 pb-1 text-micro font-bold uppercase tracking-wider text-muted-foreground">
                      {group.label}
                    </span>
                    {groupTabs.map((tab) => {
                      const Icon = tab.icon;
                      const active = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          onClick={() => requestTabChange(tab.id)}
                          className={clsx(
                            "flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-bold whitespace-nowrap transition-colors text-left w-full",
                            active ? "bg-primary-50 text-primary-700" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          <Icon className="w-[18px] h-[18px] shrink-0" />
                          <span className="truncate">{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </nav>

            <div className="flex-1 min-w-0 w-full">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                >
                  {activeTab === "profile" && <ProfileTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "company" && <CompanyTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "appearance" && <AppearanceTab ref={tabRef} onChange={markChanged} onClean={clearChanged} />}
                  {activeTab === "permissions" && <PermissionsTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "notifications" && <NotificationsTab key={`${user?.id}:${user?.current_company_id}`} ref={tabRef} onChange={markChanged} />}
                  {activeTab === "integrations" && <IntegrationsTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "commission" && <CommissionTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "analysis_sale" && (
                    <AnalysisRulesTab
                      key={`sale:${user?.id}:${user?.current_company_id}`}
                      dealType="SALE"
                      ref={tabRef}
                      onChange={markChanged}
                    />
                  )}
                  {activeTab === "analysis_rent" && (
                    <AnalysisRulesTab
                      key={`rent:${user?.id}:${user?.current_company_id}`}
                      dealType="RENT"
                      ref={tabRef}
                      onChange={markChanged}
                    />
                  )}
                  {activeTab === "general" && <GeneralTab key={`${user?.id}:${user?.current_company_id}`} ref={tabRef} onChange={markChanged} />}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={pendingTab !== null}
        title="Descartar alterações não salvas?"
        description={`As alterações em "${filteredTabs.find((tab) => tab.id === activeTab)?.label ?? "Configurações"}" serão perdidas se você trocar de aba. Salve antes de continuar ou descarte para abrir a outra aba.`}
        confirmLabel="Descartar e trocar"
        cancelLabel="Continuar editando"
        variant="warning"
        onCancel={() => setPendingTab(null)}
        onConfirm={discardAndSwitch}
      />

      <ConfirmDialog
        open={blocker.state === "blocked"}
        title="Sair sem salvar?"
        description="Você tem alterações em Configurações que ainda não foram salvas. Se sair agora, elas serão perdidas."
        confirmLabel="Sair sem salvar"
        cancelLabel="Continuar editando"
        variant="warning"
        onCancel={() => blocker.reset?.()}
        onConfirm={() => {
          tabRef.current?.discard?.();
          blocker.proceed?.();
        }}
      />
    </div>
  );
}

