import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Save } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { useAuth } from "../context/AuthContext";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { Button } from "../components/ui/button";
import { TABS, type SettingsTab } from "./Settings/_constants";
import { type TabRef } from "./Settings/_shared";
import { ProfileTab } from "./Settings/ProfileTab";
import { CompanyTab } from "./Settings/CompanyTab";
import { AppearanceTab } from "./Settings/AppearanceTab";
import { PermissionsTab } from "./Settings/PermissionsTab";
import { NotificationsTab } from "./Settings/NotificationsTab";
import { IntegrationsTab } from "./Settings/IntegrationsTab";
import { GeneralTab } from "./Settings/GeneralTab";

export { type TabRef } from "./Settings/_shared";

export function Settings() {
  const { refreshUserData, user } = useAuth();
  const { can } = usePermissionsContext();
  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
  const [isSaving, setIsSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const tabRef = useRef<TabRef>(null);

  const filteredTabs = useMemo(() => {
    return TABS.filter(tab => {
      if (user?.permission === 'owner' || user?.permission === 'admin') return true;
      return !tab.permission || can(tab.permission);
    });
  }, [can, user?.permission]);

  useEffect(() => {
    if (!filteredTabs.find(t => t.id === activeTab)) {
      setActiveTab(filteredTabs[0]?.id || "profile");
    }
  }, [filteredTabs, activeTab]);

  const markChanged = useCallback(() => setHasChanges(true), []);

  const handleSave = useCallback(async () => {
    if (!tabRef.current) return;
    setIsSaving(true);
    try {
      await tabRef.current.save();
      if (refreshUserData) await refreshUserData();
      setHasChanges(false);
      toast.success("Configuracoes salvas com sucesso!");
    } catch (error: any) {
      const status: number | undefined = error?.response?.status;
      const fields: Array<{ field: string; message: string }> | undefined = error?.response?.data?.data?.fields;
      const backendMessage: string | undefined = error?.response?.data?.message;
      const isNetworkError = error?.response === undefined || error?.code === 'ERR_NETWORK';

      // Mapeia o nome técnico do campo para um rótulo amigável em pt-BR.
      const fieldLabels: Record<string, string> = {
        name: 'Nome Fantasia',
        legal_name: 'Razão Social',
        tax_id: 'CNPJ',
        email: 'E-mail',
        phone: 'Telefone',
        'address.street': 'Logradouro',
        'address.number': 'Número',
        'address.district': 'Bairro',
        'address.city': 'Cidade',
        'address.state': 'Estado',
        'address.zip_code': 'CEP',
      };
      // Mapeia mensagens técnicas do backend para versões amigáveis.
      const friendly = (raw: string): string => {
        if (/cnpj/i.test(raw)) return 'CNPJ inválido. Verifique os dígitos verificadores.';
        if (/email/i.test(raw)) return 'E-mail inválido.';
        if (/required/i.test(raw)) return 'Campo obrigatório.';
        return raw;
      };

      if (status === 400 && Array.isArray(fields) && fields.length > 0) {
        const first = fields[0];
        const label = fieldLabels[first.field] || first.field;
        toast.error(`${label}: ${friendly(first.message)}`);
      } else if (isNetworkError) {
        toast.error('Sem conexão com o servidor. Verifique sua internet e tente novamente.');
      } else if (status && status >= 500) {
        toast.error('Não conseguimos salvar as configurações agora. Tente novamente em alguns instantes.');
      } else if (status === 400 && backendMessage) {
        toast.error(friendly(backendMessage));
      } else {
        toast.error(error?.message || 'Erro ao salvar configuracoes');
      }
    } finally {
      setIsSaving(false);
    }
  }, [refreshUserData]);

  return (
    <div className="h-full flex flex-col bg-muted ">
      <div className="flex-1 overflow-auto p-6 lg:p-8">
        <div className="max-w-6xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-foreground tracking-tight">Configuracoes</h1>
              <p className="text-sm text-muted-foreground mt-1">Gerencie as parametrizacoes e preferencias do seu sistema suitee.</p>
            </div>
            <div className="flex items-center gap-3">
              {hasChanges && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="px-3 py-1.5 bg-status-warning-soft text-status-warning text-xs font-bold rounded-full border border-status-warning/30"
                >
                  Alteracoes nao salvas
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
                Salvar Alteracoes
              </Button>
            </div>
          </div>

          {/* Tab Navigation + Content */}
          <div className="flex flex-col md:flex-row gap-6 items-start">
            {/* Sidebar Tabs */}
            <nav className="flex flex-row md:flex-col gap-1 w-full md:w-60 shrink-0 overflow-x-auto md:overflow-visible pb-2 md:pb-0 border-b md:border-b-0 border-border">
              {filteredTabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={clsx(
                      "flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold whitespace-nowrap transition-colors text-left w-full",
                      active
                        ? "bg-primary-50 text-primary-700"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    )}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Tab Content */}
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
                  {activeTab === "appearance" && <AppearanceTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "permissions" && <PermissionsTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "notifications" && <NotificationsTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "integrations" && <IntegrationsTab ref={tabRef} onChange={markChanged} />}
                  {activeTab === "general" && <GeneralTab ref={tabRef} onChange={markChanged} />}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
