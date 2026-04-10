import React, { useState, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Save, User, Building, Key, Bell, CreditCard, Palette, Shield, Webhook, Link2 } from "lucide-react";
import { useAuth } from "../../../app/context/AuthContext";
import { toast } from "sonner";
import { ProfileTab } from "./ProfileTab";
import { CompanyTab } from "./CompanyTab";
import { AppearanceTab } from "./AppearanceTab";
import { PermissionsTab } from "./PermissionsTab";
import { NotificationsTab } from "./NotificationsTab";
import { IntegrationsTab } from "./IntegrationsTab";
import { GeneralTab } from "./GeneralTab";
import { TabRef } from "./ProfileTab"; // interface is same across all

type SettingsTab = "profile" | "company" | "appearance" | "permissions" | "notifications" | "integrations" | "general";

export function SettingsLayout() {
  const { refreshUserData } = useAuth();
  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
  const [isSaving, setIsSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const tabRef = useRef<TabRef>(null);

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
      toast.error(error.message || "Erro ao salvar configuracoes");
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
                  className="px-3 py-1.5 bg-amber-50 text-amber-700 text-xs font-bold rounded-full border border-amber-200"
                >
                  Alteracoes nao salvas
                </motion.span>
              )}
              <button
                onClick={handleSave}
                disabled={isSaving || !hasChanges}
                className={clsx(
                  "flex items-center gap-2 px-5 py-2.5 text-sm font-bold rounded-xl transition-colors shadow-sm min-w-[160px] justify-center",
                  hasChanges
                    ? "bg-primary-600 hover:bg-primary-700 text-white"
                    : "bg-muted text-muted-foreground cursor-not-allowed"
                )}
              >
                {isSaving ? (
                  <>
                    <span className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    Salvar Alteracoes
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Tab Navigation + Content */}
          <div className="flex flex-col md:flex-row gap-6 items-start">
            {/* Sidebar Tabs */}
            <nav className="flex flex-row md:flex-col gap-1 w-full md:w-60 shrink-0 overflow-x-auto md:overflow-visible pb-2 md:pb-0 border-b md:border-b-0 border-border">
              {TABS.map((tab) => {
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

// ============================================================
